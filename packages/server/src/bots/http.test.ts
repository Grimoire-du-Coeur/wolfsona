import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_CONFIG, createHmacSigner, type ServerConfig } from '../core/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';
import { createServer, type NodeServer } from '../node/server.js';
import { createRoom, getRoom, httpBase, wsUrl } from './http.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';

const config: ServerConfig = {
  port: 0,
  corsOrigins: [ORIGIN],
  allowWildcardOrigin: false,
  sessionSecret: SECRET,
  nodeEnv: 'test',
  room: DEFAULT_ROOM_CONFIG,
};

describe('conversions d URL', () => {
  it('httpBase convertit ws et wss, retire la barre finale', () => {
    expect(httpBase('ws://localhost:3000')).toBe('http://localhost:3000');
    expect(httpBase('wss://exemple.org/')).toBe('https://exemple.org');
    expect(httpBase('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(httpBase('https://exemple.org')).toBe('https://exemple.org');
  });

  it('wsUrl convertit http et https, conserve ws et wss', () => {
    expect(wsUrl('http://localhost:3000', 'ABCDE')).toBe('ws://localhost:3000/rooms/ABCDE/ws');
    expect(wsUrl('https://exemple.org/', 'ABCDE')).toBe('wss://exemple.org/rooms/ABCDE/ws');
    expect(wsUrl('ws://127.0.0.1:8080', 'ABCDE')).toBe('ws://127.0.0.1:8080/rooms/ABCDE/ws');
    expect(wsUrl('wss://exemple.org', 'ABCDE')).toBe('wss://exemple.org/rooms/ABCDE/ws');
  });

  it('wsUrl encode le code', () => {
    expect(wsUrl('http://h', 'a/b c')).toBe('ws://h/rooms/a%2Fb%20c/ws');
  });
});

describe('createRoom et getRoom contre un vrai serveur', () => {
  let server: NodeServer;
  let base: string;

  beforeEach(async () => {
    server = createServer({
      config,
      signer: createHmacSigner(SECRET),
      rng: seededRng(7),
      heartbeatMs: 50,
      log: () => undefined,
    });
    const { port } = await server.listen(0);
    base = `http://127.0.0.1:${String(port)}`;
  });

  afterEach(async () => {
    await server.close();
  });

  it('crée un salon puis le retrouve', async () => {
    const code = await createRoom(base, ORIGIN);
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(await getRoom(base, code, ORIGIN)).toEqual({
      exists: true,
      status: 'lobby',
      players: 0,
    });
  });

  it('accepte une base ws et une barre finale', async () => {
    const code = await createRoom(`${base.replace('http', 'ws')}/`, ORIGIN);
    expect((await getRoom(base, code.toLowerCase(), ORIGIN)).exists).toBe(true);
  });

  it('getRoom renvoie exists false pour un salon inconnu', async () => {
    expect(await getRoom(base, 'ZZZZZ', ORIGIN)).toEqual({ exists: false });
  });

  it('refuse une réponse non 2xx avec un message français', async () => {
    await expect(createRoom(`${base}/inexistant`, ORIGIN)).rejects.toThrow(/Création du salon/);
    await expect(getRoom(`${base}/x/y`, 'ABCDE', ORIGIN)).resolves.toEqual({ exists: false });
  });

  it('le HTTP ne filtre pas l Origin (seul l upgrade WebSocket le fait)', async () => {
    const code = await createRoom(base, 'http://evil.example');
    expect((await getRoom(base, code, 'http://evil.example')).exists).toBe(true);
  });

  it('une Origin refusée est rejetée à l upgrade WebSocket', async () => {
    const code = await createRoom(base, ORIGIN);
    const { default: WebSocket } = await import('ws');
    const error = await new Promise<Error>((resolve) => {
      const ws = new WebSocket(wsUrl(base, code), { headers: { Origin: 'http://evil.example' } });
      ws.on('error', resolve);
    });
    expect(error.message).toMatch(/403/);
  });

  it('erreur si le serveur est injoignable', async () => {
    await server.close();
    await expect(createRoom(base, ORIGIN)).rejects.toThrow();
  });
});
