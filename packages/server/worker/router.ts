// Routeur du Worker : mêmes routes, mêmes codes de retour et même contrôle d'origine que
// l'adaptateur Node (`src/node/server.ts`). Le Worker ne garde AUCUN état : chaque salon est un
// Durable Object nommé par son code, auquel il transmet la requête sous un chemin interne.
import {
  CREATE_LIMIT_GLOBAL,
  CREATE_LIMIT_PER_IP,
  CREATE_MAX_KEYS,
  CREATE_WINDOW_MS,
  createRateLimiter,
  cryptoRng,
  generateRoomCode,
  isOriginAllowed,
  isValidRoomCode,
  normalizeRoomCode,
  readServerConfig,
  type ServerConfig,
} from '../src/core/index.js';
import { configSource, type Env } from './env.js';

const CODE_ATTEMPTS = 20;
const WS_PATH = /^\/rooms\/([^/]+)\/ws$/;
const ROOM_PATH = /^\/rooms\/([^/]+)$/;
/** Hôte fictif : les requêtes vers un Durable Object n'en ont pas de réel. */
const INTERNAL_ORIGIN = 'https://room.internal';

const RETRY_AFTER = String(Math.ceil(CREATE_WINDOW_MS / 1000));
const UNKNOWN_IP = 'inconnue';

// Limiteurs en mémoire : propres à CHAQUE isolat du Worker (ni partagés ni persistants), donc
// « au mieux ». Le binding `CREATE_LIMITER` (wrangler.toml) vient en complément.
function makeLimiters() {
  return {
    perIp: createRateLimiter({
      limit: CREATE_LIMIT_PER_IP,
      windowMs: CREATE_WINDOW_MS,
      maxKeys: CREATE_MAX_KEYS,
    }),
    global: createRateLimiter({
      limit: CREATE_LIMIT_GLOBAL,
      windowMs: CREATE_WINDOW_MS,
      maxKeys: 1,
    }),
  };
}
let limiters = makeLimiters();

/** Remet les limiteurs en mémoire à zéro (tests : chaque cas repart d'un état neuf). */
export function resetCreateLimiters(): void {
  limiters = makeLimiters();
}

/** `true` si la création est autorisée ; le binding Cloudflare, s'il existe, a le dernier mot. */
async function allowCreate(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP') ?? UNKNOWN_IP;
  const now = Date.now();
  if (!limiters.perIp.allow(ip, now) || !limiters.global.allow('global', now)) return false;
  if (env.CREATE_LIMITER === undefined) return true;
  try {
    return (await env.CREATE_LIMITER.limit({ key: ip })).success;
  } catch {
    // Binding en panne : on continue avec le seul limiteur en mémoire. Pas d'IP dans le journal.
    console.error('[wolfsona] binding CREATE_LIMITER indisponible, limiteur en mémoire seul');
    return true;
  }
}

function corsHeaders(request: Request, config: ServerConfig): Record<string, string> {
  const origin = request.headers.get('Origin') ?? undefined;
  if (
    origin === undefined ||
    !isOriginAllowed(origin, config.corsOrigins, { allowWildcard: config.allowWildcardOrigin })
  ) {
    return { Vary: 'Origin' };
  }
  return {
    Vary: 'Origin',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
  };
}

function json(request: Request, config: ServerConfig, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request, config),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function roomStub(env: Env, code: string): DurableObjectStub {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

function internal(path: string, init?: RequestInit): Request {
  return new Request(`${INTERNAL_ORIGIN}${path}`, init);
}

async function createRoom(env: Env): Promise<string | null> {
  const rng = cryptoRng();
  for (let i = 0; i < CODE_ATTEMPTS; i++) {
    const code = generateRoomCode(rng);
    const response = await roomStub(env, code).fetch(
      internal('/init', { method: 'POST', body: JSON.stringify({ code }) }),
    );
    if (response.status === 201) return code;
    // 409 : code déjà pris, on en tire un autre. Toute autre réponse est une panne.
    if (response.status !== 409) return null;
  }
  return null;
}

async function route(request: Request, env: Env, config: ServerConfig): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const reply = (status: number, body: unknown): Response => json(request, config, status, body);

  // WebSocket : CORS ne la protège pas, l'origine est donc vérifiée ici, avant tout.
  if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
    const origin = request.headers.get('Origin') ?? undefined;
    if (
      !isOriginAllowed(origin, config.corsOrigins, { allowWildcard: config.allowWildcardOrigin })
    ) {
      return new Response('Forbidden', { status: 403 });
    }
    const match = WS_PATH.exec(path);
    const rawCode = match?.[1];
    if (rawCode === undefined || !isValidRoomCode(rawCode)) {
      return new Response('Not Found', { status: 404 });
    }
    // Requête neuve vers un chemin interne : le client ne choisit jamais la route du DO.
    return roomStub(env, normalizeRoomCode(rawCode)).fetch(
      new Request(`${INTERNAL_ORIGIN}/ws`, request),
    );
  }

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, config) });
  }
  if (path === '/health') {
    return method === 'GET' ? reply(200, { ok: true }) : reply(405, { code: 'METHOD_NOT_ALLOWED' });
  }
  if (path === '/rooms') {
    if (method !== 'POST') return reply(405, { code: 'METHOD_NOT_ALLOWED' });
    const origin = request.headers.get('Origin') ?? undefined;
    if (
      origin === undefined ||
      !isOriginAllowed(origin, config.corsOrigins, { allowWildcard: config.allowWildcardOrigin })
    ) {
      return reply(403, { code: 'FORBIDDEN' });
    }
    if (!(await allowCreate(request, env))) {
      return new Response(JSON.stringify({ code: 'RATE_LIMITED' }), {
        status: 429,
        headers: {
          ...corsHeaders(request, config),
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Retry-After': RETRY_AFTER,
        },
      });
    }
    const code = await createRoom(env);
    return code === null ? reply(503, { code: 'INTERNAL' }) : reply(201, { code });
  }
  const match = ROOM_PATH.exec(path);
  if (match !== null) {
    if (method !== 'GET') return reply(405, { code: 'METHOD_NOT_ALLOWED' });
    const rawCode = match[1] ?? '';
    // Un code mal formé n'atteint jamais un Durable Object : rien n'est créé ni stocké.
    if (!isValidRoomCode(rawCode)) return reply(404, { code: 'ROOM_NOT_FOUND' });
    const response = await roomStub(env, normalizeRoomCode(rawCode)).fetch(internal('/info'));
    if (response.status === 404) return reply(404, { code: 'ROOM_NOT_FOUND' });
    if (response.status !== 200) return reply(503, { code: 'INTERNAL' });
    // Informations publiques seulement : jamais de pseudos, de rôles ni d'identifiants.
    return reply(200, await response.json());
  }
  return reply(404, { code: 'NOT_FOUND' });
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const parsed = readServerConfig(configSource(env));
  if (!parsed.ok) {
    // Nom de la variable fautive, jamais sa valeur (c'est parfois un secret).
    console.error(`[wolfsona] configuration invalide : ${parsed.code} (${parsed.variable})`);
    return new Response(JSON.stringify({ code: 'INTERNAL' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  try {
    return await route(request, env, parsed.config);
  } catch (error) {
    console.error('[wolfsona] erreur du Worker', error);
    return json(request, parsed.config, 500, { code: 'INTERNAL' });
  }
}
