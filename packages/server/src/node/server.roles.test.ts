// Bout en bout par WebSocket : composition choisie par l'hôte (setRoles) et action de jour.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { ROLE_IDS } from '@wolfsona/shared';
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
  trustProxy: false,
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

  static async connect(url: string): Promise<Client> {
    const ws = new WebSocket(url, { origin: ORIGIN });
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

describe('serveur Node : composition choisie et action de jour', () => {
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

  /** Crée un salon et y fait entrer `count` joueurs ; le premier est l'hôte. */
  async function lobbyWith(count: number): Promise<Client[]> {
    const res = await fetch(`${base}/rooms`, { method: 'POST', headers: { Origin: ORIGIN } });
    expect(res.status).toBe(201);
    const { code } = (await res.json()) as { code: string };
    const players: Client[] = [];
    for (let i = 0; i < count; i++) {
      const client = await Client.connect(`${wsBase}/rooms/${code}/ws`);
      clients.push(client);
      client.send({ type: 'join', name: `Joueur${String(i)}`, ref: 'j' });
      await client.waitFor('welcome');
      players.push(client);
    }
    await players[0]?.waitFor('lobby', (m) => m.players.length === count);
    return players;
  }

  const CHOSEN = ['FOOL', 'TEMPERANCE', 'MOON', 'FOOL', 'MOON', 'FOOL'];
  const sorted = ROLE_IDS.flatMap((id) => CHOSEN.filter((r) => r === id));

  it("diffuse la composition choisie par l'hôte, triée dans l'ordre du registre", async () => {
    const players = await lobbyWith(6);
    expect(CHOSEN).not.toEqual(sorted);
    players[0]?.send({ type: 'setRoles', roles: CHOSEN, ref: 'r1' });
    for (const player of players) {
      const lobby = await player.waitFor('lobby', (m) => m.roles !== null);
      expect(lobby.roles).toEqual(sorted);
      expect(lobby.roles).toContain('TEMPERANCE');
    }
    expect(players[0]?.messages.filter((m) => m.type === 'error')).toEqual([]);
  });

  it('refuse setRoles à un non-hôte (NOT_HOST) avec sa ref, sans rien diffuser', async () => {
    const players = await lobbyWith(6);
    players[1]?.send({ type: 'setRoles', roles: CHOSEN, ref: 'pas-hote' });
    const error = await players[1]?.waitFor('error', (m) => m.ref === 'pas-hote');
    expect(error?.code).toBe('NOT_HOST');
    // L'échec n'a rien diffusé : le premier lobby avec roles est celui du choix de l'hôte.
    players[0]?.send({ type: 'setRoles', roles: CHOSEN, ref: 'hote' });
    for (const player of players) {
      const lobby = await player.waitFor('lobby', (m) => m.roles !== null);
      expect(lobby.roles).toEqual(sorted);
      expect(player.messages.filter((m) => m.type === 'lobby' && m.roles !== null)).toHaveLength(1);
    }
  });

  it("renvoie GAME_NOT_STARTED pour une action de jour dans le salon d'attente", async () => {
    const players = await lobbyWith(6);
    players[1]?.send({
      type: 'action',
      action: { kind: 'day', targets: [], options: ['annul'] },
      ref: 'jour',
    });
    const error = await players[1]?.waitFor('error', (m) => m.ref === 'jour');
    expect(error?.code).toBe('GAME_NOT_STARTED');
  });
});
