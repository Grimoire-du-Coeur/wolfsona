import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

function make(state = new FakeState(), environment: Env = env) {
  const object = new RoomDurableObject(state as unknown as DurableObjectState, environment);
  return { state, object };
}

async function request(
  object: RoomDurableObject,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return object.fetch(new Request(`https://room.internal${path}`, init));
}

const initRoom = (object: RoomDurableObject, code = CODE): Promise<Response> =>
  request(object, '/init', { method: 'POST', body: JSON.stringify({ code }) });

/** Ouvre une WebSocket comme le Worker la transmet ; renvoie la prise serveur. */
async function connect(
  object: RoomDurableObject,
  state: FakeState,
): Promise<{ response: Response; socket: FakeSocket }> {
  const before = state.sockets.length;
  const response = await request(object, '/ws', { headers: { Upgrade: 'websocket' } });
  return { response, socket: state.sockets[before] ?? new FakeSocket() };
}

const say = (object: RoomDurableObject, socket: FakeSocket, message: unknown): Promise<void> =>
  object.webSocketMessage(
    socket as unknown as WebSocket,
    typeof message === 'string' ? message : JSON.stringify(message),
  );

const stored = (storage: FakeStorage): RoomState =>
  JSON.parse(storage.data.get('state') as string) as RoomState;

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

describe('création et lecture', () => {
  it('crée le salon, refuse un second /init, et enregistre un instantané JSON', async () => {
    const { state, object } = make();
    await state.ready();
    const created = await initRoom(object);
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ code: CODE });
    expect(typeof state.storage.data.get('state')).toBe('string');
    expect(stored(state.storage).code).toBe(CODE);
    expect((await initRoom(object)).status).toBe(409);
    const info = await request(object, '/info');
    expect(await info.json()).toEqual({ code: CODE, status: 'lobby', players: 0 });
  });

  it('refuse un code mal formé ou un corps illisible', async () => {
    const { object } = make();
    expect((await initRoom(object, 'nope')).status).toBe(400);
    expect((await request(object, '/init', { method: 'POST', body: '{' })).status).toBe(400);
    expect((await request(object, '/init', { method: 'POST', body: '"x"' })).status).toBe(400);
  });

  it('refuse deux /init simultanés', async () => {
    const { object } = make();
    const [a, b] = await Promise.all([initRoom(object), initRoom(object, 'EF3GH')]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it("n'écrit rien pour un salon inconnu (info, ws, route inconnue)", async () => {
    const { state, object } = make();
    await state.ready();
    expect((await request(object, '/info')).status).toBe(404);
    const ws = await request(object, '/ws', { headers: { Upgrade: 'websocket' } });
    expect(ws.status).toBe(404);
    expect((await request(object, '/ws')).status).toBe(426);
    expect((await request(object, '/nope')).status).toBe(404);
    expect(state.storage.writes).toBe(0);
    expect(state.storage.alarmWrites).toBe(0);
    expect(state.storage.data.size).toBe(0);
    expect(state.sockets).toHaveLength(0);
  });

  it('refuse tout si la configuration est invalide', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { state, object } = make(new FakeState(), { ...env, CORS_ORIGINS: 'pas une origine' });
    expect((await initRoom(object)).status).toBe(500);
    await object.alarm();
    const socket = new FakeSocket();
    await say(object, socket, 'x');
    await object.webSocketClose(socket as unknown as WebSocket);
    expect(state.blocked).toHaveLength(0);
    expect(error).toHaveBeenCalled();
  });
});

describe("connexions (API d'hibernation)", () => {
  it("accepte la socket, enregistre l'attachement à l'identification", async () => {
    const { state, object } = make();
    await initRoom(object);
    const { response, socket } = await connect(object, state);
    expect(response.status).toBe(101);
    expect(socket.attachment).toMatchObject({ playerId: null });
    await say(object, socket, { type: 'join', name: 'Alice', ref: 'r1' });
    const welcome = socket.messages[0];
    expect(welcome?.type).toBe('welcome');
    const playerId = welcome?.type === 'welcome' ? welcome.playerId : '';
    expect(socket.attachment).toMatchObject({ playerId });
    expect(stored(state.storage).members.map((m) => m.name)).toEqual(['Alice']);
  });

  it("n'écrit pas l'état quand rien ne change", async () => {
    const { state, object } = make();
    await initRoom(object);
    const { socket } = await connect(object, state);
    await say(object, socket, { type: 'join', name: 'Alice' });
    const writes = state.storage.writes;
    await say(object, socket, { type: 'start' }); // refusé : pas assez de joueurs
    expect(state.storage.writes).toBe(writes);
  });

  it('refuse un message binaire (BAD_MESSAGE) et ferme', async () => {
    const { state, object } = make();
    await initRoom(object);
    const { socket } = await connect(object, state);
    await object.webSocketMessage(socket as unknown as WebSocket, new ArrayBuffer(3));
    expect(socket.messages.at(-1)).toEqual({ type: 'error', code: 'BAD_MESSAGE' });
    expect(socket.closedWith).toBe(1003);
  });

  it('refuse un message trop grand avant tout traitement', async () => {
    const { state, object } = make();
    await initRoom(object);
    const { socket } = await connect(object, state);
    await say(object, socket, 'x'.repeat(5000));
    expect(socket.messages.at(-1)).toEqual({ type: 'error', code: 'MESSAGE_TOO_LARGE' });
    expect(socket.closedWith).toBe(1009);
    // 1400 caractères de 3 octets : plus de 4096 octets, moins de 4096 caractères.
    const other = (await connect(object, state)).socket;
    await say(object, other, '€'.repeat(1400));
    expect(other.messages.at(-1)).toEqual({ type: 'error', code: 'MESSAGE_TOO_LARGE' });
    // Une prise déjà morte ne fait pas échouer le refus.
    const dead = (await connect(object, state)).socket;
    dead.broken = true;
    await say(object, dead, 'x'.repeat(5000));
    expect(dead.closedWith).toBe(1009);
  });

  it('ignore les messages d’une socket sans attachement lisible', async () => {
    const { state, object } = make();
    await initRoom(object);
    const orphan = new FakeSocket();
    await say(object, orphan, { type: 'join', name: 'Zed' });
    await object.webSocketClose(orphan as unknown as WebSocket);
    expect(orphan.sent).toEqual([]);
    expect(stored(state.storage).members).toEqual([]);
  });

  it('marque le joueur déconnecté à la fermeture ou à l’erreur', async () => {
    const { state, object } = make();
    await initRoom(object);
    const a = (await connect(object, state)).socket;
    const b = (await connect(object, state)).socket;
    await say(object, a, { type: 'join', name: 'Alice' });
    await say(object, b, { type: 'join', name: 'Bob' });
    expect(stored(state.storage).members.map((m) => m.connected)).toEqual([true, true]);
    await object.webSocketClose(a as unknown as WebSocket);
    await object.webSocketError(b as unknown as WebSocket);
    expect(stored(state.storage).members.map((m) => m.connected)).toEqual([false, false]);
  });

  it('salon plein de connexions : la plus ancienne anonyme est évincée, sans écriture, même après hibernation', async () => {
    const first = make();
    await initRoom(first.object);
    // 11 joueurs identifiés (les plus anciens), puis 21 connexions anonymes : 32, le plafond.
    const members: FakeSocket[] = [];
    for (let i = 0; i < 11; i++) {
      const socket = (await connect(first.object, first.state)).socket;
      await say(first.object, socket, { type: 'join', name: `Joueur${String(i)}` });
      members.push(socket);
    }
    const anonymous: FakeSocket[] = [];
    for (let i = 0; i < 21; i++) anonymous.push((await connect(first.object, first.state)).socket);
    expect(first.state.sockets).toHaveLength(32);
    for (const socket of [...members, ...anonymous]) expect(socket.closedWith).toBeNull();

    // Le DO s'endort puis se réveille sur le même stockage et les mêmes sockets.
    const woken = make(new FakeState(first.state.storage, first.state.sockets));
    await woken.state.ready();
    const { writes, alarmWrites } = woken.state.storage;
    const cache = (woken.object as unknown as { sockets: Map<string, unknown> }).sockets;
    const connIdOf = (socket: FakeSocket): string =>
      (socket.attachment as { connId: string }).connId;
    expect(cache.size).toBe(32);

    const { response, socket: fresh } = await connect(woken.object, woken.state);
    expect(response.status).toBe(101);
    // Ouvrir une connexion n'écrit rien (ni put, ni setAlarm) : pas de minuterie par connexion.
    expect(woken.state.storage.writes).toBe(writes);
    expect(woken.state.storage.alarmWrites).toBe(alarmWrites);
    // Une et une seule socket est évincée : une anonyme, avec closed NOT_AUTHENTICATED (code générique).
    const evicted = anonymous.filter((s) => s.closedWith !== null);
    expect(evicted).toHaveLength(1);
    const [victim] = evicted as [FakeSocket];
    expect(victim.messages).toEqual([{ type: 'closed', code: 'NOT_AUTHENTICATED' }]);
    expect(victim.closedWith).toBe(4000);
    for (const socket of members) expect(socket.closedWith).toBeNull();
    expect(fresh.closedWith).toBeNull();
    expect(fresh.messages).toEqual([]);
    // La nouvelle connexion peut s'identifier.
    await say(woken.object, fresh, { type: 'join', name: 'Nouvelle' });
    expect(fresh.messages[0]?.type).toBe('welcome');
    // Le webSocketClose de la socket évincée la retire du cache, sans effet sur le salon.
    const victimId = connIdOf(victim);
    expect(cache.has(victimId)).toBe(true);
    const snapshot = woken.state.storage.data.get('state');
    await woken.object.webSocketClose(victim as unknown as WebSocket);
    expect(cache.has(victimId)).toBe(false);
    expect(stored(woken.state.storage).members).toHaveLength(12);
    expect(woken.state.storage.data.get('state')).toBe(snapshot);
  });

  it('une reprise de session ferme l’ancienne connexion', async () => {
    const { state, object } = make();
    await initRoom(object);
    const a = (await connect(object, state)).socket;
    await say(object, a, { type: 'join', name: 'Alice' });
    const token = a.messages[0]?.type === 'welcome' ? a.messages[0].token : '';
    const b = (await connect(object, state)).socket;
    await say(object, b, { type: 'resume', token });
    expect(a.closedWith).toBe(4001);
    expect(b.messages[0]?.type).toBe('welcome');
    expect(b.attachment).toMatchObject({ playerId: expect.any(String) as unknown });
  });
});

describe('hibernation', () => {
  it('reprend l’instantané et les connexions depuis les attachements', async () => {
    const first = make();
    await initRoom(first.object);
    const a = (await connect(first.object, first.state)).socket;
    const b = (await connect(first.object, first.state)).socket;
    await say(first.object, a, { type: 'join', name: 'Alice' });
    await say(first.object, b, { type: 'join', name: 'Bob' });
    const snapshot = first.state.storage.data.get('state');
    const alarmWrites = first.state.storage.alarmWrites;

    // Le DO s'endort : mémoire perdue, constructeur rejoué sur le même stockage et les mêmes sockets.
    const woken = make(new FakeState(first.state.storage, first.state.sockets));
    await woken.state.ready();
    expect(first.state.storage.data.get('state')).toBe(snapshot); // rien de réécrit
    expect(first.state.storage.alarmWrites).toBe(alarmWrites); // alarme déjà armée : pas réarmée à vide

    const before = a.sent.length;
    await say(woken.object, b, { type: 'chat', channel: 'public', text: 'salut' });
    expect(a.messages.slice(before).some((m) => m.type === 'chat')).toBe(true);
    expect(b.messages.some((m) => m.type === 'chat')).toBe(true);
  });

  it('marque déconnectés les joueurs dont la socket a disparu pendant le sommeil', async () => {
    const first = make();
    await initRoom(first.object);
    const a = (await connect(first.object, first.state)).socket;
    await say(first.object, a, { type: 'join', name: 'Alice' });
    const woken = make(new FakeState(first.state.storage, []));
    await woken.state.ready();
    expect(stored(first.state.storage).members.map((m) => m.connected)).toEqual([false]);
  });

  it('ferme les sockets sans attachement lisible, et celles d’un salon détruit', async () => {
    const first = make();
    await initRoom(first.object);
    const a = (await connect(first.object, first.state)).socket;
    const orphan = new FakeSocket();
    orphan.attachment = 'illisible';
    const woken = make(new FakeState(first.state.storage, [a, orphan]));
    await woken.state.ready();
    expect(orphan.closedWith).toBe(1000);
    expect(a.closedWith).toBeNull();

    const nothing = make(new FakeState(new FakeStorage(), [a]));
    await nothing.state.ready();
    expect(a.closedWith).toBe(4003);
    a.closedWith = null;
    const dead = new FakeSocket();
    dead.closedWith = 1000; // `close` lève : ignoré
    await make(new FakeState(new FakeStorage(), [dead])).state.ready();
  });

  it('un instantané illisible est une panne : 500, jamais écrasé', async () => {
    const storage = new FakeStorage();
    storage.data.set('state', '{"v":2}');
    const { state, object } = make(new FakeState(storage));
    await state.ready();
    expect((await request(object, '/info')).status).toBe(500);
    expect((await initRoom(object)).status).toBe(500);
    expect(storage.data.get('state')).toBe('{"v":2}');
  });
});

describe('alarme', () => {
  it('arme l’alarme sur wakeAt et la consomme à l’expiration, puis détruit tout', async () => {
    const { state, object } = make();
    await initRoom(object);
    const wakeAt = stored(state.storage).wakeAt;
    expect(wakeAt).not.toBeNull();
    expect(state.storage.alarm).toBe(wakeAt);

    const { socket } = await connect(object, state);
    await say(object, socket, { type: 'join', name: 'Alice' });
    await object.webSocketClose(socket as unknown as WebSocket);
    const rearmed = state.storage.alarm;
    expect(rearmed).not.toBeNull();

    vi.setSystemTime((rearmed ?? 0) + 1);
    await object.alarm();
    expect(state.storage.data.size).toBe(0);
    expect(state.storage.alarm).toBeNull();
    expect((await request(object, '/info')).status).toBe(404);
  });

  it('une alarme sans salon ne fait rien', async () => {
    const { state, object } = make();
    await object.alarm();
    expect(state.storage.writes).toBe(0);
  });

  it('le code d’un salon détruit peut être réutilisé', async () => {
    const { state, object } = make();
    await initRoom(object);
    vi.setSystemTime((state.storage.alarm ?? 0) + 1);
    await object.alarm();
    expect((await initRoom(object)).status).toBe(201);
  });
});
