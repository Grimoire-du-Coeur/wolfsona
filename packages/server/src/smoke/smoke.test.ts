// Le smoke test contre un vrai serveur Node sur le port 0.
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
    sessionSecret: SECRET,
    nodeEnv: 'test',
    room: DEFAULT_ROOM_CONFIG,
  };
}

describe('runSmoke', () => {
  let server: NodeServer | undefined;
  let base = '';

  async function start(corsOrigins: string[]): Promise<void> {
    server = createServer({
      config: config(corsOrigins),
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
      'create-room',
      'ws-origin-refusee',
      'join',
      'room-info',
      'deconnexion',
      'resume',
      'idle',
      'leave',
    ]);
    expect(lines).toHaveLength(10);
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
  ])('refuse %j', (argv) => {
    expect(parseArgs(argv)).toMatchObject({ ok: false });
  });
});
