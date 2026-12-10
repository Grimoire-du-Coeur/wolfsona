import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_IDS, type RoleId } from '@wolfsona/shared';
import type { RoomState } from '../src/core/index.js';
import type { Env } from './env.js';
import { RoomDurableObject } from './room-do.js';
import { FakeSocket, FakeState, FakeStorage } from './testing/fakes.js';

const CODE = 'AB2CD';
const SECRET = 'secret-de-test-0123456789-abcdefghij';
const T0 = 1_800_000_000_000;

const env: Env = {
  ROOMS: {} as unknown as DurableObjectNamespace,
  NODE_ENV: 'development',
  CORS_ORIGINS: 'http://localhost:5173',
  SESSION_SECRET: SECRET,
};

// Choix volontairement dans le désordre : le salon doit les trier dans l'ordre de ROLE_IDS.
const CHOSEN: RoleId[] = ['TEMPERANCE', 'FOOL', 'DEVIL', 'MOON', 'EMPEROR', 'MOON'];
const sortedChosen = ROLE_IDS.flatMap((id) => CHOSEN.filter((r) => r === id));

// Node refuse un statut 101 et ne connaît ni WebSocketPair ni WebSocketRequestResponsePair.
class FakeResponse extends Response {
  override readonly webSocket: WebSocket | null;
  private readonly upgrade: boolean;
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    const upgrade = init?.status === 101;
    super(upgrade ? null : body, upgrade ? {} : init);
    this.upgrade = upgrade;
    this.webSocket = init?.webSocket ?? null;
  }
  override get status(): number {
    return this.upgrade ? 101 : super.status;
  }
}
class FakePair {
  0 = new FakeSocket();
  1 = new FakeSocket();
}
class FakeAutoResponse {
  constructor(
    readonly request: string,
    readonly response: string,
  ) {}
}

function make(state = new FakeState()) {
  const object = new RoomDurableObject(state as unknown as DurableObjectState, env);
  return { state, object };
}

const request = (object: RoomDurableObject, path: string, init?: RequestInit): Promise<Response> =>
  object.fetch(new Request(`https://room.internal${path}`, init));

const initRoom = (object: RoomDurableObject): Promise<Response> =>
  request(object, '/init', { method: 'POST', body: JSON.stringify({ code: CODE }) });

async function connect(object: RoomDurableObject, state: FakeState): Promise<FakeSocket> {
  const before = state.sockets.length;
  await request(object, '/ws', { headers: { Upgrade: 'websocket' } });
  return state.sockets[before] ?? new FakeSocket();
}

const say = (object: RoomDurableObject, socket: FakeSocket, message: unknown): Promise<void> =>
  object.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(message));

const stored = (storage: FakeStorage): RoomState =>
  JSON.parse(storage.data.get('state') as string) as RoomState;

type Lobby = Extract<FakeSocket['messages'][number], { type: 'lobby' }>;
const lastLobby = (socket: FakeSocket): Lobby | undefined =>
  socket.messages.filter((m): m is Lobby => m.type === 'lobby').at(-1);

/** Salon avec `count` joueurs connectés ; le premier (Joueur0) est l'hôte. */
async function lobby(count: number) {
  const first = make();
  await initRoom(first.object);
  const sockets: FakeSocket[] = [];
  for (let i = 0; i < count; i++) {
    const socket = await connect(first.object, first.state);
    await say(first.object, socket, { type: 'join', name: `Joueur${String(i)}` });
    sockets.push(socket);
  }
  return { ...first, sockets };
}

/** Rôles distribués dans l'instantané persisté, triés. */
const dealt = (storage: FakeStorage): string[] =>
  (stored(storage).game?.players ?? []).map((p) => p.role).sort();

beforeEach(() => {
  vi.stubGlobal('Response', FakeResponse);
  vi.stubGlobal('WebSocketPair', FakePair);
  vi.stubGlobal('WebSocketRequestResponsePair', FakeAutoResponse);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('persistance des rôles choisis', () => {
  it("écrit `roles` (trié) dans l'instantané après un setRoles de l'hôte", async () => {
    const { state, object, sockets } = await lobby(6);
    const host = sockets[0] as FakeSocket;
    expect(lastLobby(host)?.roles).toBeNull();
    expect(stored(state.storage).v).toBe(1);

    await say(object, host, { type: 'setRoles', roles: CHOSEN });
    expect(host.messages.filter((m) => m.type === 'error')).toEqual([]);
    expect(stored(state.storage).roles).toEqual(sortedChosen);
    expect(stored(state.storage).v).toBe(1);
    expect(lastLobby(host)?.roles).toEqual(sortedChosen);
    expect(lastLobby(sockets[3] as FakeSocket)?.roles).toEqual(sortedChosen);

    // Un refus (non-hôte) ne touche pas à l'instantané.
    await say(object, sockets[1] as FakeSocket, { type: 'setRoles', roles: null });
    expect(stored(state.storage).roles).toEqual(sortedChosen);
  });

  it('un nouveau DO relit les rôles, les renvoie au reconnecté et lance la partie avec eux', async () => {
    const first = await lobby(6);
    const host = first.sockets[0] as FakeSocket;
    await say(first.object, host, { type: 'setRoles', roles: CHOSEN });
    const playerId = host.messages.find((m) => m.type === 'welcome');
    const token = playerId?.type === 'welcome' ? playerId.token : '';
    expect(token).not.toBe('');

    // Hibernation complète : plus aucune socket, nouveau DO sur le même stockage.
    const woken = make(new FakeState(first.state.storage, []));
    await woken.state.ready();
    expect(stored(first.state.storage).roles).toEqual(sortedChosen);

    const back = await connect(woken.object, woken.state);
    await say(woken.object, back, { type: 'resume', token });
    expect(lastLobby(back)?.roles).toEqual(sortedChosen);

    // Les cinq autres se reconnectent à leur tour pour que tous soient présents.
    for (const old of first.sockets.slice(1)) {
      const welcome = old.messages.find((m) => m.type === 'welcome');
      const t = welcome?.type === 'welcome' ? welcome.token : '';
      const socket = await connect(woken.object, woken.state);
      await say(woken.object, socket, { type: 'resume', token: t });
    }
    await say(woken.object, back, { type: 'start' });
    expect(back.messages.filter((m) => m.type === 'error')).toEqual([]);
    expect(stored(woken.state.storage).status).toBe('playing');
    expect(dealt(woken.state.storage)).toEqual([...CHOSEN].sort());
  });

  it('charge un ancien instantané sans champ `roles` comme `roles: null`', async () => {
    const first = await lobby(6);
    await say(first.object, first.sockets[0] as FakeSocket, { type: 'setRoles', roles: CHOSEN });
    const welcomes = first.sockets.map((s) => {
      const w = s.messages.find((m) => m.type === 'welcome');
      return w?.type === 'welcome' ? w.token : '';
    });

    // Instantané ancien : le champ `roles` n'existe pas du tout.
    const legacy = stored(first.state.storage) as unknown as Record<string, unknown>;
    delete legacy.roles;
    expect('roles' in legacy).toBe(false);
    expect(legacy.v).toBe(1);
    const storage = new FakeStorage();
    storage.data.set('state', JSON.stringify(legacy));

    const woken = make(new FakeState(storage, []));
    await woken.state.ready();
    const info = await request(woken.object, '/info');
    expect(info.status).toBe(200);
    expect(await info.json()).toEqual({ code: CODE, status: 'lobby', players: 6 });

    const sockets: FakeSocket[] = [];
    for (const token of welcomes) {
      const socket = await connect(woken.object, woken.state);
      await say(woken.object, socket, { type: 'resume', token });
      sockets.push(socket);
    }
    const host = sockets[0] as FakeSocket;
    expect(lastLobby(host)?.roles).toBeNull();

    await say(woken.object, host, { type: 'start' });
    expect(host.messages.filter((m) => m.type === 'error')).toEqual([]);
    const roles = dealt(storage);
    expect(roles).toHaveLength(6);
    // Composition par défaut à 6 joueurs : aucun des nouveaux arcanes choisis plus haut.
    expect(roles).not.toEqual([...CHOSEN].sort());
    expect(roles).not.toContain('TEMPERANCE');
  });
});
