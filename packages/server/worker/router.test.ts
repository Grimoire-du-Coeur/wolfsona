import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env.js';
import { handleRequest } from './router.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';

interface Call {
  readonly name: string;
  readonly path: string;
  readonly method: string;
  readonly body: string;
  readonly upgrade: string | null;
}

/** Espace de noms simulé : `respond` décide de la réponse de chaque Durable Object. */
function makeEnv(
  respond: (call: Call) => Response,
  overrides: Partial<Env> = {},
): { env: Env; calls: Call[] } {
  const calls: Call[] = [];
  const namespace = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: async (request: Request): Promise<Response> => {
        const call: Call = {
          name: id,
          path: new URL(request.url).pathname,
          method: request.method,
          body: await request.text(),
          upgrade: request.headers.get('Upgrade'),
        };
        calls.push(call);
        return respond(call);
      },
    }),
  };
  const env: Env = {
    ROOMS: namespace as unknown as DurableObjectNamespace,
    NODE_ENV: 'production',
    CORS_ORIGINS: ORIGIN,
    SESSION_SECRET: SECRET,
    ...overrides,
  };
  return { env, calls };
}

const jsonReply = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status });

const get = (path: string, env: Env, init?: RequestInit): Promise<Response> =>
  handleRequest(new Request(`https://worker.example${path}`, init), env);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('routes HTTP', () => {
  it('GET /health, avec CORS pour une origine autorisée seulement', async () => {
    const { env, calls } = makeEnv(() => jsonReply(500, {}));
    const ok = await get('/health', env, { headers: { Origin: ORIGIN } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    const foreign = await get('/health', env, { headers: { Origin: 'http://evil.example' } });
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(foreign.headers.get('Vary')).toBe('Origin');
    expect((await get('/health', env)).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect((await get('/health', env, { method: 'POST' })).status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('répond au préflight OPTIONS', async () => {
    const { env } = makeEnv(() => jsonReply(500, {}));
    const response = await get('/rooms', env, { method: 'OPTIONS', headers: { Origin: ORIGIN } });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, OPTIONS');
  });

  it('POST /rooms crée un salon, et retire un code déjà pris', async () => {
    let attempts = 0;
    const { env, calls } = makeEnv(() => {
      attempts++;
      return attempts < 3 ? jsonReply(409, { code: 'ROOM_EXISTS' }) : jsonReply(201, {});
    });
    const response = await get('/rooms', env, { method: 'POST' });
    expect(response.status).toBe(201);
    const { code } = await response.json<{ code: string }>();
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.path)).toEqual(['/init', '/init', '/init']);
    expect(calls[2]?.name).toBe(code);
    expect(JSON.parse(calls[2]?.body ?? '{}')).toEqual({ code });
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
  });

  it('POST /rooms : 503 si le DO est en panne ou si tous les codes sont pris', async () => {
    const down = makeEnv(() => jsonReply(500, {}));
    expect((await get('/rooms', down.env, { method: 'POST' })).status).toBe(503);
    expect(down.calls).toHaveLength(1);
    const taken = makeEnv(() => jsonReply(409, {}));
    const response = await get('/rooms', taken.env, { method: 'POST' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'INTERNAL' });
    expect(taken.calls).toHaveLength(20);
    expect((await get('/rooms', taken.env)).status).toBe(405);
  });

  it('GET /rooms/:code relaie les informations publiques', async () => {
    const info = { code: 'AB2CD', status: 'lobby', players: 2 };
    const { env, calls } = makeEnv(() => jsonReply(200, info));
    const response = await get('/rooms/ab2cd', env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(info);
    expect(calls[0]).toMatchObject({ name: 'AB2CD', path: '/info' });
    expect((await get('/rooms/AB2CD', env, { method: 'POST' })).status).toBe(405);
  });

  it('GET /rooms/:code : 404 sans toucher un DO pour un code invalide, 404/503 sinon', async () => {
    const { env, calls } = makeEnv(() => jsonReply(404, {}));
    for (const path of ['/rooms/xx', '/rooms/ILOO0', '/rooms/ABCDEFG']) {
      const response = await get(path, env);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'ROOM_NOT_FOUND' });
    }
    expect(calls).toEqual([]);
    expect((await get('/rooms/AB2CD', env)).status).toBe(404);
    expect(calls).toHaveLength(1);
    const broken = makeEnv(() => jsonReply(500, {}));
    expect((await get('/rooms/AB2CD', broken.env)).status).toBe(503);
  });

  it('404 NOT_FOUND pour une route inconnue', async () => {
    const { env } = makeEnv(() => jsonReply(500, {}));
    const response = await get('/nope', env);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'NOT_FOUND' });
  });
});

describe('WebSocket', () => {
  const upgrade = (origin: string | null): RequestInit => ({
    headers: origin === null ? { Upgrade: 'websocket' } : { Upgrade: 'WebSocket', Origin: origin },
  });

  it('refuse une origine inconnue ou absente (403) avant tout appel au DO', async () => {
    const { env, calls } = makeEnv(() => jsonReply(200, {}));
    expect((await get('/rooms/AB2CD/ws', env, upgrade('http://evil.example'))).status).toBe(403);
    expect((await get('/rooms/AB2CD/ws', env, upgrade(null))).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('transmet l’upgrade au DO sous un chemin interne, code normalisé', async () => {
    const { env, calls } = makeEnv(() => jsonReply(404, { code: 'ROOM_NOT_FOUND' }));
    const response = await get('/rooms/ab2cd/ws', env, upgrade(ORIGIN));
    expect(response.status).toBe(404);
    expect(calls[0]).toMatchObject({ name: 'AB2CD', path: '/ws', method: 'GET' });
    expect(calls[0]?.upgrade).toBe('WebSocket');
  });

  it('404 pour un code mal formé ou un chemin qui n’est pas /ws', async () => {
    const { env, calls } = makeEnv(() => jsonReply(200, {}));
    expect((await get('/rooms/xx/ws', env, upgrade(ORIGIN))).status).toBe(404);
    expect((await get('/elsewhere', env, upgrade(ORIGIN))).status).toBe(404);
    expect(calls).toEqual([]);
  });
});

describe('configuration et pannes', () => {
  it('500 INTERNAL sans fuite si la configuration est invalide', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { env } = makeEnv(() => jsonReply(200, {}), { SESSION_SECRET: 'court' });
    const response = await get('/health', env);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"code":"INTERNAL"}');
    const logged = String(error.mock.calls[0]?.[0]);
    expect(logged).toContain('SESSION_SECRET_TOO_SHORT');
    expect(logged).not.toContain('court');
  });

  it('500 INTERNAL si le DO lève', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { env } = makeEnv(() => {
      throw new Error('boum');
    });
    const response = await get('/rooms/AB2CD', env, { headers: { Origin: ORIGIN } });
    expect(response.status).toBe(500);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(error).toHaveBeenCalled();
  });

  it('hors production, le joker * est honoré', async () => {
    const { env } = makeEnv(() => jsonReply(200, {}), {
      NODE_ENV: 'development',
      CORS_ORIGINS: '*',
    });
    const response = await get('/health', env, { headers: { Origin: 'http://autre.example' } });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://autre.example');
  });
});
