// Durable Object : ce qui se passe quand l'hibernation, le stockage ou la plateforme déraillent
// (issue #12). Mêmes doublures que room-do.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomState } from '../src/core/index.js';
import type { ServerMessage } from '../src/protocol/index.js';
import type { Env } from './env.js';
import { RoomDurableObject } from './room-do.js';
import { FakeSocket, FakeState, FakeStorage } from './testing/fakes.js';

const CODE = 'AB2CD';
const T0 = 1_800_000_000_000;
const env: Env = {
  ROOMS: {} as unknown as DurableObjectNamespace,
  NODE_ENV: 'development',
  CORS_ORIGINS: 'http://localhost:5173',
  SESSION_SECRET: 'secret-de-test-0123456789-abcdefghij',
};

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
const call = (object: RoomDurableObject, path: string, init?: RequestInit): Promise<Response> =>
  object.fetch(new Request(`https://room.internal${path}`, init));
const initRoom = (object: RoomDurableObject): Promise<Response> =>
  call(object, '/init', { method: 'POST', body: JSON.stringify({ code: CODE }) });
const WS = { headers: { Upgrade: 'websocket' } };
async function connect(object: RoomDurableObject, state: FakeState): Promise<FakeSocket> {
  const before = state.sockets.length;
  await call(object, '/ws', WS);
  return state.sockets[before] ?? new FakeSocket();
}
const say = (object: RoomDurableObject, socket: FakeSocket, message: unknown): Promise<void> =>
  object.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(message));
const stored = (storage: FakeStorage): RoomState =>
  JSON.parse(storage.data.get('state') as string) as RoomState;
const types = (socket: FakeSocket): ServerMessage['type'][] => socket.messages.map((m) => m.type);

/** Un salon avec `count` joueurs connectés (Joueur 0, 1, …), chacun sur sa socket. */
async function lobby(count: number) {
  const first = make();
  await initRoom(first.object);
  const seats: FakeSocket[] = [];
  for (let i = 0; i < count; i++) {
    const socket = await connect(first.object, first.state);
    await say(first.object, socket, { type: 'join', name: `Joueur${String(i)}` });
    seats.push(socket);
  }
  return { ...first, seats };
}
const playerOf = (socket: FakeSocket): string =>
  (socket.attachment as { playerId: string }).playerId;
const tokenOf = (socket: FakeSocket): string => {
  const welcome = socket.messages.find((m) => m.type === 'welcome');
  return welcome?.type === 'welcome' ? welcome.token : '';
};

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

describe('(1) hôte disparu pendant le sommeil', () => {
  it('le lobby passe au joueur suivant, qui peut lancer la partie', async () => {
    const { state, seats } = await lobby(7);
    const [a, b, ...others] = seats as [FakeSocket, FakeSocket, ...FakeSocket[]];
    const woken = make(new FakeState(state.storage, [b, ...others])); // la socket de A a disparu
    await woken.state.ready();
    const lobbyMessage = b.messages.filter((m) => m.type === 'lobby').at(-1);
    expect(lobbyMessage?.type === 'lobby' && lobbyMessage.hostId).toBe(playerOf(b));
    const players = lobbyMessage?.type === 'lobby' ? lobbyMessage.players : [];
    expect(players.find((p) => p.id === playerOf(a))?.connected).toBe(false);
    await say(woken.object, b, { type: 'start' });
    expect(b.messages.some((m) => m.type === 'error' && m.code === 'NOT_HOST')).toBe(false);
    expect(stored(state.storage).status).toBe('playing');
  });

  it('un réveil sans changement ne dit rien et ne réécrit rien', async () => {
    const { state, seats } = await lobby(6);
    const snapshot = state.storage.data.get('state');
    const alarmWrites = state.storage.alarmWrites;
    const sent = seats.map((s) => s.sent.length);
    const woken = make(new FakeState(state.storage, state.sockets));
    await woken.state.ready();
    expect(seats.map((s) => s.sent.length)).toEqual(sent);
    expect(state.storage.data.get('state')).toBe(snapshot);
    expect(state.storage.alarmWrites).toBe(alarmWrites);
  });
});

describe('(2) alarme rejouée', () => {
  async function lostAlarm() {
    const { state, object } = make();
    await initRoom(object);
    state.storage.alarm = null; // l'alarme a été consommée par la plateforme
    return { state, object };
  }

  it('alarm() rejette tant que setAlarm échoue, puis arme au rappel', async () => {
    const { state, object } = await lostAlarm();
    state.storage.failSetAlarm = Infinity;
    await expect(object.alarm()).rejects.toThrow();
    state.storage.failSetAlarm = 0;
    await object.alarm();
    expect(state.storage.alarm).toBe(stored(state.storage).wakeAt);
  });

  it('un ou deux échecs seulement : armé dans le même événement', async () => {
    for (const failures of [1, 2]) {
      const { state, object } = await lostAlarm();
      state.storage.failSetAlarm = failures;
      await object.alarm();
      expect(state.storage.alarm).toBe(stored(state.storage).wakeAt);
    }
  });
});

describe('(3) lecture du stockage en échec', () => {
  it('ne ferme rien, répond 500, puis se rétablit quand la lecture revient', async () => {
    const { state, seats } = await lobby(2);
    const [a, b] = seats as [FakeSocket, FakeSocket];
    const snapshot = state.storage.data.get('state');
    const attachment = structuredClone(a.attachment);
    const writes = state.storage.writes;
    state.storage.failGet = true;
    const woken = make(new FakeState(state.storage, state.sockets));
    await woken.state.ready();
    for (const socket of [a, b]) {
      expect(socket.closedWith).toBeNull();
      expect(socket.messages.some((m) => m.type === 'closed')).toBe(false);
    }
    const info = await call(woken.object, '/info');
    expect([info.status, await info.json()]).toEqual([500, { code: 'INTERNAL' }]);
    const ws = await call(woken.object, '/ws', WS);
    expect([ws.status, await ws.json()]).toEqual([500, { code: 'INTERNAL' }]);
    expect((await initRoom(woken.object)).status).toBe(500);
    expect(state.storage.data.get('state')).toBe(snapshot);
    expect(state.storage.writes).toBe(writes);

    const before = a.sent.length;
    await say(woken.object, a, { type: 'chat', channel: 'public', text: 'salut' });
    expect(a.messages.slice(before)).toEqual([{ type: 'error', code: 'INTERNAL' }]);
    expect(a.closedWith).toBeNull();
    expect(a.attachment).toEqual(attachment);
    await expect(woken.object.alarm()).rejects.toThrow();
    await woken.object.webSocketClose(b as unknown as WebSocket);
    await woken.object.webSocketError(b as unknown as WebSocket);
    expect(state.storage.data.get('state')).toBe(snapshot);

    state.storage.failGet = false;
    const back = await call(woken.object, '/info');
    expect(back.status).toBe(200);
    await say(woken.object, a, { type: 'chat', channel: 'public', text: 'salut' });
    expect(types(a)).toContain('chat');
    expect(a.closedWith).toBeNull();
  });

  it('une lecture en panne au moment du message est rejouée avant le traitement', async () => {
    const { state, seats } = await lobby(1);
    const [a] = seats as [FakeSocket];
    state.storage.failGet = true;
    const woken = make(new FakeState(state.storage, state.sockets));
    await woken.state.ready();
    state.storage.failGet = false;
    const before = a.sent.length;
    await say(woken.object, a, { type: 'chat', channel: 'public', text: 'coucou' });
    expect(types(a).slice(before)).toContain('chat');
  });

  it.each([['{"v":2}'], ['pas du json']])(
    'un instantané illisible (%s) est une panne : 500, jamais écrasé ni supprimé',
    async (raw) => {
      const storage = new FakeStorage();
      storage.data.set('state', raw);
      const socket = new FakeSocket();
      socket.attachment = { connId: 'c1', playerId: null };
      const { state, object } = make(new FakeState(storage, [socket]));
      await state.ready();
      expect((await call(object, '/info')).status).toBe(500);
      expect((await initRoom(object)).status).toBe(500);
      expect((await call(object, '/ws', WS)).status).toBe(500);
      await expect(object.alarm()).rejects.toThrow();
      expect(storage.data.get('state')).toBe(raw);
      expect(storage.writes).toBe(0);
      expect(socket.closedWith).toBeNull();
    },
  );
});

describe('(4) reprise dans un salon expiré avant l’alarme', () => {
  it('un seul closed ROOM_EXPIRED, fermeture 4003, aucun welcome', async () => {
    const { state, object, seats } = await lobby(1);
    const [a] = seats as [FakeSocket];
    const token = tokenOf(a);
    await object.webSocketClose(a as unknown as WebSocket);
    vi.setSystemTime((state.storage.alarm ?? 0) + 1); // échu, l'alarme n'a pas encore sonné
    const b = await connect(object, state);
    await say(object, b, { type: 'resume', token });
    expect(b.messages).toEqual([{ type: 'closed', code: 'ROOM_EXPIRED' }]);
    expect(b.closedWith).toBe(4003);
  });
});

describe('(5) connexion remplacée', () => {
  it('vide le joueur de l’ancien attachement, qui ne revient pas à l’hibernation', async () => {
    const { state, object, seats } = await lobby(2);
    const [a, c] = seats as [FakeSocket, FakeSocket];
    const oldAttachment = a.attachment as { connId: string };
    const b = await connect(object, state);
    await say(object, b, { type: 'resume', token: tokenOf(a) });
    expect(a.closedWith).toBe(4001);
    expect(a.attachment).toEqual({ connId: oldAttachment.connId, playerId: null });

    // Hibernation : l'ancienne socket (fermée) est la dernière de la liste.
    const woken = make(new FakeState(state.storage, [c, b, a]));
    await woken.state.ready();
    expect(b.messages.some((m) => m.type === 'closed')).toBe(false);
    const before = b.sent.length;
    await say(woken.object, c, { type: 'chat', channel: 'public', text: 'toujours là ?' });
    expect(types(b).slice(before)).toContain('chat');
    expect(b.closedWith).toBeNull();
  });
});

describe('(6) auto-réponse ping/pong', () => {
  it('un DO au code inconnu ne l’appelle pas et n’écrit rien', async () => {
    const { state, object } = make();
    await state.ready();
    expect((await call(object, '/info')).status).toBe(404);
    expect((await call(object, '/ws', WS)).status).toBe(404);
    expect(state.autoResponseCalls).toBe(0);
    expect(state.storage.writes).toBe(0);
    expect(state.storage.alarmWrites).toBe(0);
  });

  it('deux connexions successives ne la posent qu’une fois', async () => {
    const { state, object } = make();
    await initRoom(object);
    await connect(object, state);
    await connect(object, state);
    expect(state.autoResponseCalls).toBe(1);
    expect(state.autoResponse).toEqual({ request: 'ping', response: 'pong' });
  });
});
