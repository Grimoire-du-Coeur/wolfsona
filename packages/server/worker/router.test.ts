import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import toml from '../wrangler.toml?raw';
import type { Env } from './env.js';
import { handleRequest, resetCreateLimiters } from './router.js';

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

/** POST /rooms avec une origine autorisée et, par défaut, une IP donnée. */
const create = (env: Env, ip = '203.0.113.1', origin: string | null = ORIGIN): Promise<Response> =>
  get('/rooms', env, {
    method: 'POST',
    headers: { ...(origin === null ? {} : { Origin: origin }), 'CF-Connecting-IP': ip },
  });

beforeEach(() => {
  // Les limiteurs en mémoire vivent au niveau du module : on repart de zéro à chaque test.
  resetCreateLimiters();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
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
    const response = await create(env);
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
    expect((await create(down.env)).status).toBe(503);
    expect(down.calls).toHaveLength(1);
    const taken = makeEnv(() => jsonReply(409, {}));
    const response = await create(taken.env);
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

describe('POST /rooms : Origin et limites', () => {
  const ok = (): Response => jsonReply(201, {});
  const limited = async (response: Response): Promise<void> => {
    expect(response.status).toBe(429);
    expect(await response.text()).toBe('{"code":"RATE_LIMITED"}');
    expect(response.headers.get('Retry-After')).toBe('60');
  };

  it.each([
    ['sans Origin', null],
    ['origine non autorisée', 'http://evil.example'],
  ])('403 FORBIDDEN %s, sans appeler le DO ni consommer le quota', async (_nom, origin) => {
    const { env, calls } = makeEnv(ok);
    for (let i = 0; i < 6; i++) {
      const response = await create(env, '203.0.113.1', origin);
      expect(response.status).toBe(403);
      expect(await response.text()).toBe('{"code":"FORBIDDEN"}');
    }
    expect(calls).toEqual([]);
    expect((await create(env)).status).toBe(201);
  });

  it('429 RATE_LIMITED + Retry-After à la 6e création de la même IP, fenêtre rouverte après 60 s', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { env, calls } = makeEnv(ok);
    for (let i = 0; i < 5; i++) expect((await create(env)).status).toBe(201);
    const response = await create(env);
    await limited(response);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(calls).toHaveLength(5);
    expect((await create(env, '203.0.113.2')).status).toBe(201);
    vi.setSystemTime(1_000_000 + 60_000);
    expect((await create(env)).status).toBe(201);
  });

  it('plafond global : 429 au-delà de 12 créations, toutes IP confondues', async () => {
    const { env, calls } = makeEnv(ok);
    for (let i = 0; i < 12; i++) {
      expect((await create(env, `198.51.100.${String(i)}`)).status).toBe(201);
    }
    await limited(await create(env, '198.51.100.99'));
    expect(calls).toHaveLength(12);
  });

  it('sans IP, les requêtes partagent la clé de repli', async () => {
    const { env } = makeEnv(ok);
    const anonymous = (): Promise<Response> =>
      get('/rooms', env, { method: 'POST', headers: { Origin: ORIGIN } });
    for (let i = 0; i < 5; i++) expect((await anonymous()).status).toBe(201);
    expect((await anonymous()).status).toBe(429);
  });

  it('binding CREATE_LIMITER : success:false => 429 sans appeler le DO', async () => {
    const limit = vi.fn(() => Promise.resolve({ success: false }));
    const { env, calls } = makeEnv(ok, { CREATE_LIMITER: { limit } });
    await limited(await create(env, '203.0.113.7'));
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.7' });
    expect(calls).toEqual([]);
  });

  it('binding qui lève : journal sans IP ; le limiteur en mémoire s’applique', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const limit = vi.fn(() => Promise.reject(new Error('panne 203.0.113.9')));
    const { env, calls } = makeEnv(ok, { CREATE_LIMITER: { limit } });
    for (let i = 0; i < 5; i++) expect((await create(env, '203.0.113.9')).status).toBe(201);
    expect((await create(env, '203.0.113.9')).status).toBe(429);
    expect(calls).toHaveLength(5);
    expect(JSON.stringify(error.mock.calls)).not.toContain('203.0.113.9');
  });

  it.each([
    ['absent', undefined],
    ['success:true', { limit: vi.fn(() => Promise.resolve({ success: true })) }],
  ])(
    'binding %s : le limiteur en mémoire s’applique (le binding n’est pas consulté au refus)',
    async (_nom, binding) => {
      const { env } = makeEnv(ok, binding === undefined ? {} : { CREATE_LIMITER: binding });
      for (let i = 0; i < 5; i++) expect((await create(env)).status).toBe(201);
      expect((await create(env)).status).toBe(429);
      if (binding !== undefined) expect(binding.limit).toHaveBeenCalledTimes(5);
    },
  );
});

describe('wrangler.toml', () => {
  it('CORS_ORIGINS ne désigne plus un nom réservable (pages.dev)', () => {
    const line = /^CORS_ORIGINS\s*=.*$/m.exec(toml)?.[0] ?? '';
    expect(line).not.toBe('');
    expect(line).not.toContain('pages.dev');
    expect(line).toContain('client.invalid');
  });

  it('déclare le binding CREATE_LIMITER à 5 par 60 s', () => {
    expect(toml).toMatch(/\[\[ratelimits\]\]\s*\nname = "CREATE_LIMITER"/);
    expect(toml).toMatch(/\[ratelimits\.simple\]\s*\nlimit = 5\s*\nperiod = 60/);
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
