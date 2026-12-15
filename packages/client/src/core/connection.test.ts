import { describe, expect, it } from 'vitest';
import {
  RECONNECT_MAX_MS,
  RECONNECT_MIN_MS,
  createConnection,
  readSession,
  reconnectDelay,
  sessionKey,
} from './connection.js';
import type { SocketHandlers, StoragePort } from './ports.js';
import type { ClientEvent } from './store.js';

class FakeSocket {
  sent: unknown[] = [];
  closed = false;
  constructor(
    readonly url: string,
    readonly handlers: SocketHandlers,
  ) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.closed = true;
  }
  open(): void {
    this.handlers.onOpen();
  }
  receive(message: unknown): void {
    this.handlers.onMessage(typeof message === 'string' ? message : JSON.stringify(message));
  }
  drop(code = 1006): void {
    this.handlers.onClose(code);
  }
}

function setup(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StoragePort = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
  const sockets: FakeSocket[] = [];
  const events: ClientEvent[] = [];
  const timers = new Map<number, { fn: () => void; delay: number }>();
  let nextTimer = 1;
  let now = 1000;
  const connection = createConnection({
    endpoints: { http: 'http://srv.test', ws: 'ws://srv.test' },
    openSocket: (url, handlers) => {
      const socket = new FakeSocket(url, handlers);
      sockets.push(socket);
      return socket;
    },
    storage,
    clock: () => now,
    scheduler: {
      schedule: (fn, delay) => {
        const id = nextTimer++;
        timers.set(id, { fn, delay });
        return id;
      },
      cancel: (handle) => void timers.delete(handle as number),
    },
    dispatch: (event) => events.push(event),
  });
  const last = (): FakeSocket => {
    const socket = sockets[sockets.length - 1];
    if (socket === undefined) throw new Error('aucune socket');
    return socket;
  };
  const fireTimer = (): number => {
    const entry = [...timers.entries()][0];
    if (entry === undefined) throw new Error('aucun minuteur');
    timers.delete(entry[0]);
    entry[1].fn();
    return entry[1].delay;
  };
  return {
    connection,
    storage,
    data,
    sockets,
    events,
    timers,
    last,
    fireTimer,
    tick: (ms: number) => void (now += ms),
  };
}

const welcome = (token: string) => ({ type: 'welcome', playerId: 'p1', token, code: 'ABCDE' });
const stored = (token: string) => JSON.stringify({ token, playerId: 'p1' });
const types = (events: readonly ClientEvent[]) =>
  events.map((e) => (e.type === 'message' ? `message:${e.message.type}` : e.type));

describe('reconnectDelay', () => {
  it('double de 0,5 s jusqu’à 10 s', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(reconnectDelay)).toEqual([
      RECONNECT_MIN_MS,
      1000,
      2000,
      4000,
      8000,
      RECONNECT_MAX_MS,
      RECONNECT_MAX_MS,
      RECONNECT_MAX_MS,
    ]);
  });
});

describe('ouverture', () => {
  it('envoie join sans jeton, avec une URL sans jeton', () => {
    const t = setup();
    expect(t.connection.connect('abc de', 'Alice')).toBe(true);
    expect(t.last().url).toBe('ws://srv.test/rooms/ABCDE/ws');
    t.last().open();
    expect(t.last().sent).toEqual([{ type: 'join', name: 'Alice' }]);
    expect(types(t.events)).toEqual(['open']);
  });

  it('envoie resume avec le jeton mémorisé, jamais dans l’URL', () => {
    const t = setup({ [sessionKey('ABCDE')]: stored('secret') });
    t.connection.connect('ABCDE', null);
    t.last().open();
    expect(t.last().sent).toEqual([{ type: 'resume', token: 'secret' }]);
    expect(t.last().url).not.toContain('secret');
  });

  it('refuse sans jeton ni pseudo', () => {
    const t = setup();
    expect(t.connection.connect('ABCDE', null)).toBe(false);
    expect(t.sockets).toHaveLength(0);
  });

  it('ignore un jeton mémorisé illisible', () => {
    const t = setup({ [sessionKey('ABCDE')]: '{pas du json' });
    expect(readSession(t.storage, 'ABCDE')).toBeNull();
    expect(t.connection.connect('ABCDE', null)).toBe(false);
    t.data.set(sessionKey('ABCDE'), '{"token":3}');
    expect(t.connection.connect('ABCDE', null)).toBe(false);
    t.data.set(sessionKey('ABCDE'), '3');
    expect(t.connection.connect('ABCDE', null)).toBe(false);
  });

  it('ne fait rien si une socket obsolète parle encore', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    const old = t.last();
    t.connection.connect('ABCDE', 'Alice');
    old.open();
    old.receive(welcome('x'));
    old.drop();
    expect(t.events).toEqual([]);
    expect(old.closed).toBe(true);
  });
});

describe('jeton', () => {
  it('est mémorisé et remplacé à chaque welcome (C4)', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive(welcome('un'));
    expect(JSON.parse(t.data.get('wolfsona.session.ABCDE') ?? 'null')).toEqual({
      token: 'un',
      playerId: 'p1',
    });
    t.last().receive(welcome('deux'));
    expect(readSession(t.storage, 'ABCDE')?.token).toBe('deux');
  });

  it('un message ordinaire est transmis au store avec l’heure locale', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.tick(250);
    t.last().receive({
      type: 'chat',
      message: { id: 'm', channel: 'public', from: 'p1', name: 'A', text: 'x', at: 1 },
    });
    t.last().receive({ type: 'pong' });
    t.last().receive('pas du json');
    expect(t.events.at(-1)).toMatchObject({ type: 'message', at: 1250 });
    expect(types(t.events)).toEqual(['open', 'message:chat']);
  });
});

describe('reconnexion', () => {
  it('délai croissant, remise à zéro au welcome', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive(welcome('un'));
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      t.last().drop();
      delays.push(t.fireTimer());
    }
    expect(delays).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000]);
    expect(types(t.events).filter((e) => e === 'reconnecting')).toHaveLength(7);

    // La nouvelle socket reprend avec le jeton, puis le compteur repart de zéro.
    t.last().open();
    expect(t.last().sent).toEqual([{ type: 'resume', token: 'un' }]);
    t.last().receive(welcome('deux'));
    t.last().drop();
    expect(t.fireTimer()).toBe(500);
    t.last().open();
    expect(t.last().sent).toEqual([{ type: 'resume', token: 'deux' }]);
  });

  it('rejoue join si aucun jeton n’a jamais été reçu', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().drop();
    t.fireTimer();
    t.last().open();
    expect(t.last().sent).toEqual([{ type: 'join', name: 'Alice' }]);
  });

  it('un nouveau connect annule la reconnexion en attente', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().drop();
    expect(t.timers.size).toBe(1);
    t.connection.connect('ABCDE', 'Alice');
    expect(t.timers.size).toBe(0);
  });
});

describe('fins définitives', () => {
  it.each(['SESSION_REPLACED', 'KICKED', 'ROOM_EXPIRED', 'ROOM_NOT_FOUND'] as const)(
    '%s : aucune reconnexion',
    (code) => {
      const t = setup({ [sessionKey('ABCDE')]: stored('tok') });
      t.connection.connect('ABCDE', null);
      t.last().open();
      t.last().receive({ type: 'closed', code });
      t.last().drop(4000);
      expect(t.timers.size).toBe(0);
      expect(t.sockets).toHaveLength(1);
      expect(types(t.events)).toEqual(['open', 'message:closed', 'close']);
      // Seule SESSION_REPLACED garde un jeton utile (l'autre fenêtre est la même session).
      expect(t.data.has(sessionKey('ABCDE'))).toBe(code === 'SESSION_REPLACED');
    },
  );

  it('BAD_TOKEN efface le jeton, ramène au formulaire avec le code, sans reconnexion', () => {
    const t = setup({ [sessionKey('ABCDE')]: stored('vieux') });
    t.connection.connect('ABCDE', null);
    t.last().open();
    t.last().receive({ type: 'error', code: 'BAD_TOKEN' });
    expect(t.data.has(sessionKey('ABCDE'))).toBe(false);
    expect(types(t.events)).toEqual(['open', 'message:error', 'toForm']);
    expect(t.events.at(-1)).toEqual({ type: 'toForm', code: 'ABCDE' });
    expect(t.last().closed).toBe(true);
    t.last().drop();
    expect(t.timers.size).toBe(0);
  });

  it('ROOM_FULL en closed (limite de connexions) reste réessayable', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive({ type: 'closed', code: 'ROOM_FULL' });
    t.last().drop(4004);
    expect(t.timers.size).toBe(1);
  });

  it('join refusé avant welcome : message transmis, socket fermée, close, aucune reconnexion', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive({ type: 'error', code: 'NAME_TAKEN' });
    expect(t.last().closed).toBe(true);
    expect(types(t.events)).toEqual(['open', 'message:error', 'close']);
    t.last().drop();
    expect(t.timers.size).toBe(0);
    expect(t.sockets).toHaveLength(1);
    // Un nouvel essai repart d'une socket neuve.
    t.connection.connect('ABCDE', 'Bob');
    expect(t.sockets).toHaveLength(2);
  });

  it('closed NOT_AUTHENTICATED avant welcome : ignoré, socket fermée, aucune reconnexion', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive({ type: 'closed', code: 'NOT_AUTHENTICATED' });
    expect(types(t.events)).toEqual(['open', 'close']);
    expect(t.last().closed).toBe(true);
    t.last().drop(4001);
    expect(t.timers.size).toBe(0);
  });

  it('une erreur après welcome ne coupe rien', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive(welcome('tok'));
    t.last().receive({ type: 'error', code: 'NAME_TAKEN' });
    expect(t.last().closed).toBe(false);
    expect(types(t.events)).toEqual(['open', 'message:welcome', 'message:error']);
  });

  it('closed NOT_AUTHENTICATED après welcome reste transmis', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive(welcome('tok'));
    t.last().receive({ type: 'closed', code: 'NOT_AUTHENTICATED' });
    expect(types(t.events)).toContain('message:closed');
  });
});

describe('accusé de révélation', () => {
  const lobby = (status: string) => ({
    type: 'lobby',
    code: 'ABCDE',
    status,
    hostId: 'p1',
    players: [{ id: 'p1', name: 'Alice', connected: true, isHost: true }],
    minPlayers: 6,
    maxPlayers: 12,
    roles: null,
  });

  it('effacé au retour au salon, conservé tant que la partie court', () => {
    const t = setup({ 'wolfsona.reveal.ABCDE': 'p1' });
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    t.last().receive(lobby('playing'));
    expect(t.data.has('wolfsona.reveal.ABCDE')).toBe(true);
    t.last().receive(lobby('ended'));
    expect(t.data.has('wolfsona.reveal.ABCDE')).toBe(true);
    t.last().receive(lobby('lobby'));
    expect(t.data.has('wolfsona.reveal.ABCDE')).toBe(false);
  });
});

describe('envoi et départ', () => {
  it('send ajoute un ref distinct et n’envoie rien hors connexion', () => {
    const t = setup();
    expect(t.connection.send({ type: 'start' })).toBeNull();
    t.connection.connect('ABCDE', 'Alice');
    expect(t.connection.send({ type: 'start' })).toBeNull();
    t.last().open();
    const a = t.connection.send({ type: 'start' });
    const b = t.connection.sendAction({ kind: 'vote', target: null });
    expect(a).not.toBeNull();
    expect(b).not.toBe(a);
    expect(t.last().sent.slice(1)).toEqual([
      { type: 'start', ref: a },
      { type: 'action', action: { kind: 'vote', target: null }, ref: b },
    ]);
    t.last().drop();
    expect(t.connection.send({ type: 'start' })).toBeNull();
  });

  it('setRoles est émis avec un ref, et refusé hors connexion', () => {
    const t = setup();
    expect(t.connection.send({ type: 'setRoles', roles: ['FOOL'] })).toBeNull();
    t.connection.connect('ABCDE', 'Alice');
    t.last().open();
    const a = t.connection.send({ type: 'setRoles', roles: ['FOOL', 'MAGICIAN'] });
    const b = t.connection.send({ type: 'setRoles', roles: null });
    const c = t.connection.sendAction({ kind: 'day', targets: [], options: ['annul'] });
    expect(t.last().sent.slice(1)).toEqual([
      { type: 'setRoles', roles: ['FOOL', 'MAGICIAN'], ref: a },
      { type: 'setRoles', roles: null, ref: b },
      { type: 'action', action: { kind: 'day', targets: [], options: ['annul'] }, ref: c },
    ]);
    t.last().drop();
    expect(t.connection.send({ type: 'setRoles', roles: null })).toBeNull();
  });

  it('leave au salon d’attente efface le jeton et ramène au formulaire', () => {
    const t = setup({ [sessionKey('ABCDE')]: stored('tok') });
    t.connection.connect('ABCDE', null);
    t.last().open();
    t.last().receive({
      type: 'lobby',
      code: 'ABCDE',
      status: 'lobby',
      hostId: 'p1',
      players: [],
      minPlayers: 6,
      maxPlayers: 12,
      roles: null,
    });
    t.connection.leave();
    expect(t.last().sent.at(-1)).toEqual({ type: 'leave' });
    expect(t.data.has(sessionKey('ABCDE'))).toBe(false);
    expect(t.events.at(-1)).toEqual({ type: 'toForm', code: 'ABCDE' });
    expect(t.last().closed).toBe(true);
    expect(t.timers.size).toBe(0);
  });

  it('leave en partie garde le jeton (le serveur ne fait que déconnecter)', () => {
    const t = setup({ [sessionKey('ABCDE')]: stored('tok') });
    t.connection.connect('ABCDE', null);
    t.last().open();
    t.last().receive({
      type: 'lobby',
      code: 'ABCDE',
      status: 'playing',
      hostId: 'p1',
      players: [],
      minPlayers: 6,
      maxPlayers: 12,
      roles: null,
    });
    t.connection.leave();
    expect(t.data.has(sessionKey('ABCDE'))).toBe(true);
  });

  it('leave avant tout connect, et dispose, sont sans effet visible', () => {
    const t = setup();
    t.connection.leave();
    expect(t.events).toEqual([]);
    t.connection.connect('ABCDE', 'Alice');
    t.connection.dispose();
    expect(t.last().closed).toBe(true);
    expect(t.events).toEqual([]);
  });

  it('leave avant l’ouverture de la socket n’envoie rien', () => {
    const t = setup();
    t.connection.connect('ABCDE', 'Alice');
    t.connection.leave();
    expect(t.last().sent).toEqual([]);
  });
});
