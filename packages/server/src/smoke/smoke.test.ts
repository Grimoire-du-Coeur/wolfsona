// Le smoke test contre un vrai serveur Node sur le port 0.
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_CONFIG, createHmacSigner, type ServerConfig } from '../core/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';
import { createServer, type NodeServer } from '../node/server.js';
import { parseArgs } from './cli.js';
import { runSmoke } from './smoke.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';

function config(corsOrigins: string[]): ServerConfig {
  return {
    port: 0,
    corsOrigins,
    allowWildcardOrigin: false,
    trustProxy: false,
    sessionSecret: SECRET,
    nodeEnv: 'test',
    room: DEFAULT_ROOM_CONFIG,
  };
}

describe('runSmoke', () => {
  let server: NodeServer | undefined;
  let base = '';

  async function start(
    corsOrigins: string[],
    createLimit?: { perIp: number; global: number; windowMs: number },
  ): Promise<void> {
    server = createServer({
      config: config(corsOrigins),
      ...(createLimit === undefined ? {} : { createLimit }),
      signer: createHmacSigner(SECRET),
      rng: seededRng(11),
      heartbeatMs: 1000,
      log: () => undefined,
    });
    const { port } = await server.listen(0);
    base = `http://127.0.0.1:${String(port)}`;
  }

  beforeEach(() => {
    server = undefined;
  });

  afterEach(async () => {
    await server?.close();
  });

  it('passe toutes les étapes sur un serveur correctement configuré', async () => {
    await start([ORIGIN]);
    const lines: string[] = [];
    const result = await runSmoke({
      serverUrl: `${base}/`,
      clientOrigin: ORIGIN,
      timeoutMs: 5000,
      idleMs: 50,
      log: (line) => lines.push(line),
    });
    expect(result.steps.filter((s) => !s.ok)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.steps.map((s) => s.name)).toEqual([
      'health',
      'cors-preflight',
      'create-room-refusee',
      'create-room',
      'ws-origin-refusee',
      'join',
      'room-info',
      'deconnexion',
      'resume',
      'idle',
      'leave',
    ]);
    expect(lines).toHaveLength(11);
  });

  it("saute l'étape idle par défaut", async () => {
    await start([ORIGIN]);
    const result = await runSmoke({
      serverUrl: base,
      clientOrigin: ORIGIN,
      timeoutMs: 5000,
      log: () => undefined,
    });
    expect(result.ok).toBe(true);
    expect(result.steps.some((s) => s.name === 'idle')).toBe(false);
  });

  it("échoue à l'étape cors-preflight si l'origine n'est pas autorisée", async () => {
    await start(['http://autre.example']);
    const result = await runSmoke({
      serverUrl: base,
      clientOrigin: ORIGIN,
      timeoutMs: 5000,
      log: () => undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.steps.map((s) => s.name)).toEqual(['health', 'cors-preflight']);
    expect(result.steps[1]?.ok).toBe(false);
  });

  it('échoue à create-room avec un message clair quand la création est limitée (429)', async () => {
    await start([ORIGIN], { perIp: 0, global: 0, windowMs: 60_000 });
    const result = await runSmoke({
      serverUrl: base,
      clientOrigin: ORIGIN,
      timeoutMs: 5000,
      log: () => undefined,
    });
    expect(result.ok).toBe(false);
    const last = result.steps.at(-1);
    expect(last).toMatchObject({ name: 'create-room', ok: false });
    expect(last?.detail).toContain('429');
    expect(last?.detail).toContain('60');
    expect(result.steps.slice(0, -1).every((s) => s.ok)).toBe(true);
    expect(result.steps.map((s) => s.name)).toContain('create-room-refusee');
  });

  describe('serveur factice qui crée un salon sans Origin', () => {
    let stub: Server | undefined;

    afterEach(async () => {
      const current = stub;
      stub = undefined;
      if (current) {
        await new Promise<void>((resolve) => {
          current.close(() => {
            resolve();
          });
          current.closeAllConnections();
        });
      }
    });

    it('échoue à create-room-refusee si le serveur crée un salon sans Origin', async () => {
      stub = createHttpServer((req, res) => {
        const origin = req.headers.origin;
        if (req.method === 'GET' && req.url === '/health') {
          res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
        } else if (req.method === 'OPTIONS') {
          res
            .writeHead(204, {
              ...(origin === undefined ? {} : { 'access-control-allow-origin': origin }),
              'access-control-allow-methods': 'GET, POST, OPTIONS',
              'access-control-allow-headers': 'content-type',
            })
            .end();
        } else if (req.method === 'POST' && req.url === '/rooms') {
          res.writeHead(201, { 'content-type': 'application/json' }).end('{"code":"ABCDE"}');
        } else {
          res.writeHead(404).end();
        }
      });
      const listening = stub;
      await new Promise<void>((resolve) => {
        listening.listen(0, '127.0.0.1', resolve);
      });
      const { port } = listening.address() as AddressInfo;
      const result = await runSmoke({
        serverUrl: `http://127.0.0.1:${String(port)}`,
        clientOrigin: ORIGIN,
        timeoutMs: 5000,
        log: () => undefined,
      });
      expect(result.ok).toBe(false);
      expect(result.steps.map((s) => s.name)).toEqual([
        'health',
        'cors-preflight',
        'create-room-refusee',
      ]);
      expect(result.steps[2]?.ok).toBe(false);
    });
  });

  it('échoue proprement si le serveur est injoignable', async () => {
    await start([ORIGIN]);
    const url = base;
    await server?.close();
    server = undefined;
    const result = await runSmoke({
      serverUrl: url,
      clientOrigin: ORIGIN,
      timeoutMs: 500,
      log: () => undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toMatchObject({ name: 'health', ok: false });
  });
});

describe('parseArgs', () => {
  const ok = ['--server', 'https://api.example.com/', '--origin', 'https://app.example.com'];

  it('accepte les arguments minimaux et retire la barre finale', () => {
    expect(parseArgs(ok)).toEqual({
      ok: true,
      options: {
        serverUrl: 'https://api.example.com',
        clientOrigin: 'https://app.example.com',
        timeoutMs: 10_000,
      },
    });
  });

  it("normalise l'origine (casse, barre finale, port par défaut)", () => {
    const origin = (value: string): unknown => {
      const parsed = parseArgs(['--server', 'https://api.example.com', '--origin', value]);
      return parsed.ok ? parsed.options.clientOrigin : parsed;
    };
    expect(origin('https://App.Example.com/')).toBe('https://app.example.com');
    expect(origin('https://a.example:443')).toBe('https://a.example');
  });

  it('lit --idle (secondes) et --timeout (ms)', () => {
    const parsed = parseArgs([...ok, '--idle', '90', '--timeout', '3000']);
    expect(parsed).toMatchObject({ ok: true, options: { idleMs: 90_000, timeoutMs: 3000 } });
  });

  it.each([
    [['--origin', 'https://a.example']],
    [['--server', 'https://a.example']],
    [['--server', 'pas une url', '--origin', 'https://a.example']],
    [['--server', 'ftp://a.example', '--origin', 'https://a.example']],
    [['--server', 'https://a.example', '--origin', 'ftp://a.example']],
    [[...ok, '--timeout', '0']],
    [[...ok, '--timeout', 'abc']],
    [[...ok, '--idle', '-1']],
    [[...ok, '--inconnu', 'x']],
    [[...ok, '--idle']],
    [['--server', 'https://api.example.com', '--origin', 'https://a.example/jeu']],
    [['--server', 'https://api.example.com', '--origin', 'https://a.example/?x=1']],
    [['--server', 'https://api.example.com', '--origin', 'https://u:p@a.example']],
  ])('refuse %j', (argv) => {
    expect(parseArgs(argv)).toMatchObject({ ok: false });
  });
});
