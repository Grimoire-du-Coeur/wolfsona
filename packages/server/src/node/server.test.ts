// Test d'intégration de l'adaptateur Node : vrai serveur HTTP + vraies WebSockets sur le port 0.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { DEFAULT_ROOM_CONFIG, createHmacSigner, type ServerConfig } from '../core/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';
import type { ServerMessage } from '../protocol/index.js';
import { createServer, type NodeServer } from './server.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';
const TIMEOUT_MS = 5000;

const config: ServerConfig = {
  port: 0,
  corsOrigins: [ORIGIN],
  allowWildcardOrigin: false,
  sessionSecret: SECRET,
  nodeEnv: 'test',
  room: DEFAULT_ROOM_CONFIG,
};

class Client {
  readonly messages: ServerMessage[] = [];
  private readonly waiters: (() => void)[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      this.messages.push(JSON.parse((data as Buffer).toString('utf8')) as ServerMessage);
      for (const wake of this.waiters.splice(0)) wake();
    });
  }

  static async connect(
    url: string,
    origin: string | null = ORIGIN,
    autoPong = true,
  ): Promise<Client> {
    const ws = new WebSocket(url, { autoPong, ...(origin === null ? {} : { origin }) });
    const client = new Client(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => {
        resolve();
      });
      ws.once('error', reject);
    });
    return client;
  }

  send(message: object): void {
    this.ws.send(JSON.stringify(message));
  }

  /** Attend (délai max) un message qui satisfait le prédicat, déjà reçu ou à venir. */
  async waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      for (const message of this.messages) {
        if (message.type !== type) continue;
        const typed = message as Extract<ServerMessage, { type: T }>;
        if (predicate(typed)) return typed;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`message « ${type} » non reçu`);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`message « ${type} » non reçu`));
        }, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise((resolve) => {
      this.ws.once('close', () => {
        resolve();
      });
      this.ws.close();
    });
  }
}

describe('serveur Node', () => {
  let server: NodeServer;
  let base: string;
  let wsBase: string;
  const clients: Client[] = [];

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
    wsBase = `ws://127.0.0.1:${String(port)}`;
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
    await server.close();
  });

  async function newRoom(): Promise<string> {
    const res = await fetch(`${base}/rooms`, { method: 'POST', headers: { Origin: ORIGIN } });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { code: string };
    return body.code;
  }

  async function open(code: string): Promise<Client> {
    const client = await Client.connect(`${wsBase}/rooms/${code}/ws`);
    clients.push(client);
    return client;
  }

  it('répond à /health', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('répond 404 pour un salon inconnu et pour une route inconnue, 405 pour une mauvaise méthode', async () => {
    const unknown = await fetch(`${base}/rooms/INCONNU`);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ code: 'ROOM_NOT_FOUND' });
    expect((await fetch(`${base}/rooms/AB2CD`)).status).toBe(404);
    expect((await fetch(`${base}/nulle-part`)).status).toBe(404);
    expect((await fetch(`${base}/rooms`)).status).toBe(405);
    expect((await fetch(`${base}/health`, { method: 'POST' })).status).toBe(405);
  });

  it("n'expose que des informations publiques sur un salon", async () => {
    const code = await newRoom();
    const res = await fetch(`${base}/rooms/${code.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code, status: 'lobby', players: 0 });
  });

  it('gère CORS : origine autorisée seulement, OPTIONS en 204', async () => {
    const allowed = await fetch(`${base}/health`, { headers: { Origin: ORIGIN } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const denied = await fetch(`${base}/health`, { headers: { Origin: 'http://evil.example' } });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${base}/rooms`, {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('refuse une origine absente de CORS_ORIGINS à l’upgrade (403)', async () => {
    const code = await newRoom();
    await expect(
      Client.connect(`${wsBase}/rooms/${code}/ws`, 'http://evil.example'),
    ).rejects.toThrow(/403/);
    await expect(Client.connect(`${wsBase}/rooms/${code}/ws`, null)).rejects.toThrow(/403/);
  });

  it('refuse un upgrade vers un salon ou un chemin inconnu (404)', async () => {
    await expect(Client.connect(`${wsBase}/rooms/AB2CD/ws`)).rejects.toThrow(/404/);
    await expect(Client.connect(`${wsBase}/rooms/INCONNU/ws`)).rejects.toThrow(/404/);
    await expect(Client.connect(`${wsBase}/ailleurs`)).rejects.toThrow(/404/);
  });

  it('fait jouer 6 clients : welcome puis une vue propre à chacun', async () => {
    const code = await newRoom();
    const players: Client[] = [];
    for (let i = 0; i < 6; i++) {
      const client = await open(code);
      client.send({ type: 'join', name: `Joueur${String(i)}`, ref: 'r1' });
      await client.waitFor('welcome');
      players.push(client);
    }
    const welcomes = await Promise.all(players.map((p) => p.waitFor('welcome')));
    expect(new Set(welcomes.map((w) => w.playerId)).size).toBe(6);
    for (const w of welcomes) expect(w.code).toBe(code);

    const lobby = await players[0]?.waitFor('lobby', (m) => m.players.length === 6);
    expect(lobby?.hostId).toBe(welcomes[0]?.playerId);
    expect(await (await fetch(`${base}/rooms/${code}`)).json()).toEqual({
      code,
      status: 'lobby',
      players: 6,
    });

    players[0]?.send({ type: 'start' });
    const states = await Promise.all(players.map((p) => p.waitFor('state')));
    states.forEach((state, i) => {
      const own = welcomes[i]?.playerId;
      expect(state.view.you.id).toBe(own);
      expect(state.view.players).toHaveLength(6);
      // La vue ne révèle un rôle qu'à son propriétaire (et à ses alliés légitimes).
      expect(state.view.players.find((p) => p.id === own)?.role).toBe(state.view.you.role);
      expect(state.view.players.filter((p) => p.role !== null).length).toBeLessThan(6);
    });
    // Les messages reçus ne contiennent jamais la partie complète.
    for (const p of players) {
      for (const message of p.messages) expect(message).not.toHaveProperty('game');
    }
    expect(await (await fetch(`${base}/rooms/${code}`)).json()).toMatchObject({
      status: 'playing',
    });
  });

  it('refuse un message trop gros en fermant la connexion (1009)', async () => {
    const code = await newRoom();
    const client = await open(code);
    const closed = new Promise<number>((resolve) => {
      client.ws.once('close', (c) => {
        resolve(c);
      });
    });
    client.ws.send('x'.repeat(10_000));
    expect(await closed).toBe(1009);
  });

  it('ferme une connexion binaire (1003) et répond BAD_MESSAGE au JSON invalide', async () => {
    const code = await newRoom();
    const text = await open(code);
    text.send({ nimporte: 'quoi' });
    expect((await text.waitFor('error')).code).toBe('BAD_MESSAGE');
    const binary = await open(code);
    const closed = new Promise<number>((resolve) => {
      binary.ws.once('close', (c) => {
        resolve(c);
      });
    });
    binary.ws.send(Buffer.from([1, 2, 3]));
    expect(await closed).toBe(1003);
  });

  it('termine une connexion qui ne répond pas aux pings', async () => {
    const code = await newRoom();
    // Ce client ne répond jamais aux pings : le battement doit couper la connexion.
    const client = await Client.connect(`${wsBase}/rooms/${code}/ws`, ORIGIN, false);
    clients.push(client);
    const closed = new Promise<void>((resolve) => {
      client.ws.once('close', () => {
        resolve();
      });
    });
    await closed;
  });

  it('close() est propre même avec des connexions ouvertes', async () => {
    const code = await newRoom();
    const client = await open(code);
    const closed = new Promise<void>((resolve) => {
      client.ws.once('close', () => {
        resolve();
      });
    });
    await server.close();
    await closed;
    await expect(fetch(`${base}/health`)).rejects.toThrow();
  });
});
