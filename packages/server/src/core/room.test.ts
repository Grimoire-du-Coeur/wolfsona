import { campOf, ROLES, viewFor, type GameState, type PlayerId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import type { ClientMessage, ServerMessage } from '../protocol/index.js';
import { DEFAULT_ROOM_CONFIG, type RoomConfig } from './config.js';
import {
  createRoom,
  handle,
  isWolfChannelMember,
  reconcileConnections,
  visibleSnapshot,
  type Effect,
  type RoomEvent,
  type RoomState,
} from './room.js';
import { seededRng } from './testing/seeded-rng.js';

const config = DEFAULT_ROOM_CONFIG;
const T0 = 1_000_000;

/** Petit banc d'essai : applique des événements et mémorise les effets reçus. */
class Bench {
  state: RoomState;
  effects: Effect[] = [];
  now = T0;
  readonly rng = seededRng(11);

  constructor(readonly roomConfig: RoomConfig = config) {
    this.state = createRoom('AB2CD', T0, roomConfig);
  }

  run(event: RoomEvent): Effect[] {
    const result = handle(this.state, event, { rng: this.rng, config: this.roomConfig });
    this.state = result.state;
    this.effects = [...result.effects];
    return this.effects;
  }
  join(id: PlayerId, name = id) {
    return this.run({ type: 'join', now: this.now, playerId: id, name });
  }
  say(playerId: PlayerId, message: ClientMessage) {
    return this.run({ type: 'message', now: this.now, playerId, message });
  }
  tick() {
    return this.run({ type: 'tick', now: this.now });
  }
  fill(count: number): PlayerId[] {
    const ids = Array.from({ length: count }, (_, i) => `p${String(i)}`);
    for (const id of ids) this.join(id);
    return ids;
  }
  /** Avance jusqu'à l'échéance courante et déclenche le minuteur. */
  expireTimer() {
    this.now = this.state.deadline ?? this.now;
    return this.tick();
  }
  get game(): GameState {
    if (this.state.game === null) throw new Error('pas de partie');
    return this.state.game;
  }
  sent(to: PlayerId, type: ServerMessage['type']): ServerMessage[] {
    return this.effects.flatMap((e) =>
      e.type === 'send' && e.to === to && e.message.type === type ? [e.message] : [],
    );
  }
}

function started(count = 6): Bench {
  const bench = new Bench();
  const ids = bench.fill(count);
  bench.say(ids[0] ?? '', { type: 'start' });
  return bench;
}

const errorOf = (effects: readonly Effect[], to: PlayerId) =>
  effects.flatMap((e) =>
    e.type === 'send' && e.to === to && e.message.type === 'error' ? [e.message.code] : [],
  );

describe('salon d’attente', () => {
  it('le premier membre est hôte et le salon est annoncé à tous', () => {
    const bench = new Bench();
    bench.join('a', 'Alice');
    expect(bench.state.hostId).toBe('a');
    bench.join('b', 'Bob');
    const lobby = bench.sent('a', 'lobby');
    expect(lobby).toHaveLength(1);
    expect(lobby[0]).toMatchObject({ code: 'AB2CD', hostId: 'a', status: 'lobby' });
    expect(bench.sent('b', 'chatHistory')).toHaveLength(1);
  });

  it('annonce les bornes de la config du salon dans le message lobby', () => {
    const bench = new Bench({ ...DEFAULT_ROOM_CONFIG, minPlayers: 7, maxPlayers: 9 });
    bench.join('a', 'Alice');
    expect(bench.sent('a', 'lobby')[0]).toMatchObject({ minPlayers: 7, maxPlayers: 9 });
  });

  it('nettoie les pseudos et refuse invalides et doublons sans tenir compte de la casse', () => {
    const bench = new Bench();
    bench.join('a', '  Al \t ice\u0000 ');
    expect(bench.state.members[0]?.name).toBe('Al ice');
    expect(errorOf(bench.join('b', 'AL ICE'), 'b')).toEqual(['NAME_TAKEN']);
    expect(errorOf(bench.join('b', '   '), 'b')).toEqual(['NAME_INVALID']);
    expect(errorOf(bench.join('b', 'x'.repeat(21)), 'b')).toEqual(['NAME_INVALID']);
    expect(bench.state.members).toHaveLength(1);
  });

  it('refuse pseudos invisibles et doublons déguisés (Unicode)', () => {
    const bench = new Bench();
    bench.join('a', 'alice');
    expect(errorOf(bench.join('b', 'Alice\u200B'), 'b')).toEqual(['NAME_TAKEN']);
    expect(errorOf(bench.join('b', '\uFF21lice'), 'b')).toEqual(['NAME_TAKEN']);
    expect(errorOf(bench.join('b', 'ALICE'), 'b')).toEqual(['NAME_TAKEN']);
    for (const raw of ['\u200B', '\u2800', '\u3164', '\u200D']) {
      expect(errorOf(bench.join('b', raw), 'b')).toEqual(['NAME_INVALID']);
    }
    for (const raw of ['\u034F', '\uFE0F', '\u{E0100}', '\u17B4']) {
      expect(errorOf(bench.join('b', raw), 'b')).toEqual(['NAME_INVALID']);
    }
    expect(errorOf(bench.join('b', 'Alice\uFE0F'), 'b')).toEqual(['NAME_TAKEN']);
    expect(errorOf(bench.join('b', 'Alice\u034F'), 'b')).toEqual(['NAME_TAKEN']);
    bench.join('c', 'Straße');
    expect(errorOf(bench.join('d', 'STRASSE'), 'd')).toEqual(['NAME_TAKEN']);
    bench.join('e', 'Eve\u202E');
    expect(bench.state.members.find((m) => m.id === 'e')?.name).toBe('Eve');
  });

  it('refuse le 13e membre', () => {
    const bench = new Bench();
    bench.fill(12);
    expect(errorOf(bench.join('p12'), 'p12')).toEqual(['ROOM_FULL']);
  });

  it('transmet le rôle d’hôte au plus ancien connecté, sans retour', () => {
    const bench = new Bench();
    bench.fill(3);
    bench.run({ type: 'disconnect', now: T0, playerId: 'p0' });
    expect(bench.state.hostId).toBe('p1');
    bench.run({ type: 'connect', now: T0, playerId: 'p0' });
    expect(bench.state.hostId).toBe('p1');
    bench.say('p1', { type: 'leave' });
    expect(bench.state.hostId).toBe('p0');
    expect(bench.state.members.map((m) => m.id)).toEqual(['p0', 'p2']);
  });

  it('exclut par l’hôte seulement', () => {
    const bench = new Bench();
    bench.fill(3);
    expect(errorOf(bench.say('p1', { type: 'kick', playerId: 'p2' }), 'p1')).toEqual(['NOT_HOST']);
    bench.say('p0', { type: 'kick', playerId: 'p2' });
    expect(bench.state.members.map((m) => m.id)).toEqual(['p0', 'p1']);
    expect(bench.sent('p2', 'closed')[0]).toEqual({ type: 'closed', code: 'KICKED' });
    expect(bench.effects).toContainEqual({ type: 'close', playerId: 'p2', code: 'KICKED' });
  });

  it('refuse l’arrivée après le lancement et un message d’un inconnu', () => {
    const bench = started();
    expect(errorOf(bench.join('late'), 'late')).toEqual(['GAME_ALREADY_STARTED']);
    expect(errorOf(bench.say('ghost', { type: 'start' }), 'ghost')).toEqual(['NOT_AUTHENTICATED']);
    expect(errorOf(bench.say('p0', { type: 'join', name: 'x' }), 'p0')).toEqual([
      'ALREADY_AUTHENTICATED',
    ]);
  });

  it('un rejeu du même join se comporte comme une connexion', () => {
    const bench = new Bench();
    bench.fill(2);
    bench.run({ type: 'disconnect', now: T0, playerId: 'p1' });
    bench.join('p1', 'autre');
    expect(bench.state.members[1]).toMatchObject({ name: 'p1', connected: true });
  });

  it('une connexion d’un inconnu est fermée', () => {
    const bench = new Bench();
    const effects = bench.run({ type: 'connect', now: T0, playerId: 'zz' });
    expect(effects).toContainEqual({ type: 'close', playerId: 'zz', code: 'BAD_TOKEN' });
  });
});

describe('start', () => {
  it('est réservé à l’hôte et exige 6 connectés', () => {
    const bench = new Bench();
    bench.fill(5);
    expect(errorOf(bench.say('p0', { type: 'start', ref: 'r' }), 'p0')).toEqual([
      'NOT_ENOUGH_PLAYERS',
    ]);
    bench.join('p5');
    expect(errorOf(bench.say('p1', { type: 'start' }), 'p1')).toEqual(['NOT_HOST']);
    bench.run({ type: 'disconnect', now: T0, playerId: 'p5' });
    expect(errorOf(bench.say('p0', { type: 'start' }), 'p0')).toEqual(['NOT_ENOUGH_PLAYERS']);
  });

  it('ne distribue que les connectés et retire les autres', () => {
    const bench = new Bench();
    bench.fill(7);
    bench.run({ type: 'disconnect', now: T0, playerId: 'p6' });
    bench.say('p0', { type: 'start' });
    expect(bench.state.status).toBe('playing');
    expect(bench.state.members).toHaveLength(6);
    expect(bench.game.players.map((p) => p.id)).not.toContain('p6');
    expect(errorOf(bench.say('p0', { type: 'start' }), 'p0')).toEqual(['GAME_ALREADY_STARTED']);
  });

  it('envoie à chaque joueur exactement sa vue, et l’échéance de nuit au seul joueur concerné', () => {
    const bench = started();
    let withDeadline = 0;
    for (const m of bench.state.members) {
      const [state] = bench.sent(m.id, 'state');
      if (state?.type !== 'state') throw new Error('pas de state');
      expect(state.view).toEqual(viewFor(bench.game, m.id));
      if (state.view.yourTurn) {
        expect(state.deadline).toBe(bench.state.deadline);
        withDeadline++;
      } else expect(state.deadline).toBeNull();
    }
    expect(withDeadline).toBeGreaterThan(0);
  });
});

describe('minuteur', () => {
  it('un tick prématuré ne change rien (même référence)', () => {
    const bench = started();
    const before = bench.state;
    bench.now = (before.deadline ?? 0) - 1;
    expect(bench.tick()).toEqual([]);
    expect(bench.state).toBe(before);
  });

  it('un timeout avance la partie puis réarme l’échéance', () => {
    const bench = started();
    const first = bench.state.deadline ?? 0;
    const key = bench.state.timerKey;
    bench.expireTimer();
    expect(bench.state.timerKey).not.toBe(key);
    expect(bench.state.deadline).toBe(first + config.nightStepMs);
    expect(bench.state.wakeAt).toBe(bench.state.deadline);
  });

  it('arrive au jour ; un vote ne repousse pas l’échéance ; le vote est public', () => {
    const bench = started();
    for (let i = 0; i < 20 && bench.game.phase.kind !== 'day'; i++) bench.expireTimer();
    expect(bench.game.phase.kind).toBe('day');
    const deadline = bench.state.deadline;
    expect(deadline).toBe(bench.now + config.dayMs);
    bench.now += 1000;
    const voter = bench.game.players.find((p) => p.alive)?.id ?? '';
    const effects = bench.say(voter, { type: 'action', action: { kind: 'vote', target: null } });
    expect(errorOf(effects, voter)).toEqual([]);
    expect(bench.state.deadline).toBe(deadline);
    // Chaque vivant reçoit un nouvel état : les votes changent leur vue.
    expect(effects.filter((e) => e.type === 'send' && e.message.type === 'state')).toHaveLength(6);
    // Le jour, l'échéance est publique.
    const [state] = bench.sent(voter, 'state');
    expect(state).toMatchObject({ deadline });
  });
});

describe('action', () => {
  it('relaie une erreur du moteur au seul émetteur', () => {
    const bench = started();
    const effects = bench.say('p0', {
      type: 'action',
      action: { kind: 'vote', target: null },
      ref: 'x',
    });
    expect(effects).toEqual([
      { type: 'send', to: 'p0', message: { type: 'error', code: 'WRONG_PHASE', ref: 'x' } },
    ]);
  });

  it('refuse hors partie', () => {
    const bench = new Bench();
    bench.fill(2);
    expect(
      errorOf(bench.say('p0', { type: 'action', action: { kind: 'vote', target: null } }), 'p0'),
    ).toEqual(['GAME_NOT_STARTED']);
  });

  it('une exception ou un refus de la fabrique de partie est relayé sans casser le salon', () => {
    const bench = new Bench();
    const ids = bench.fill(6);
    const start: RoomEvent = {
      type: 'message',
      now: T0,
      playerId: 'p0',
      message: { type: 'start' },
    };
    const boom = handle(bench.state, start, {
      rng: bench.rng,
      config,
      createGameFn: () => {
        throw new RangeError('boom');
      },
    });
    expect(errorOf(boom.effects, 'p0')).toEqual(['INTERNAL']);
    expect(boom.state.status).toBe('lobby');
    const refused = handle(bench.state, start, {
      rng: bench.rng,
      config,
      createGameFn: () => ({ ok: false, code: 'INVALID_COMPOSITION' }),
    });
    expect(errorOf(refused.effects, 'p0')).toEqual(['INVALID_COMPOSITION']);
    expect(ids).toHaveLength(6);
  });

  it('un membre absent de la partie reçoit NOT_A_PLAYER', () => {
    const bench = started();
    const game = bench.game;
    bench.state = { ...bench.state, game: { ...game, players: game.players.slice(1) } };
    expect(
      errorOf(bench.say('p0', { type: 'action', action: { kind: 'vote', target: null } }), 'p0'),
    ).toEqual(['NOT_A_PLAYER']);
  });
});

describe('chat', () => {
  it('retire les contrôles bidi mais garde un emoji composé par ZWJ', () => {
    const bench = new Bench();
    bench.fill(2);
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    bench.say('p0', { type: 'chat', channel: 'public', text: `a\u202Eb ${family}` });
    expect(bench.sent('p1', 'chat')[0]).toMatchObject({ message: { text: `ab ${family}` } });
  });

  it('public ouvert en salon d’attente ; texte nettoyé et borné', () => {
    const bench = new Bench();
    bench.fill(2);
    const effects = bench.say('p0', { type: 'chat', channel: 'public', text: '  salut \n  tous ' });
    expect(bench.sent('p1', 'chat')[0]).toMatchObject({
      message: { text: 'salut tous', from: 'p0' },
    });
    expect(effects.filter((e) => e.type === 'send')).toHaveLength(2);
    expect(errorOf(bench.say('p0', { type: 'chat', channel: 'public', text: '  ' }), 'p0')).toEqual(
      ['TEXT_INVALID'],
    );
    expect(
      errorOf(bench.say('p0', { type: 'chat', channel: 'public', text: 'x'.repeat(501) }), 'p0'),
    ).toEqual(['TEXT_INVALID']);
    expect(errorOf(bench.say('p0', { type: 'chat', channel: 'wolves', text: 'x' }), 'p0')).toEqual([
      'CHAT_CLOSED',
    ]);
  });

  it('la nuit : public fermé, loups entre eux seulement', () => {
    const bench = started();
    const wolves = bench.game.players.filter((p) => isWolfChannelMember(bench.game, p.id));
    const others = bench.game.players.filter((p) => !isWolfChannelMember(bench.game, p.id));
    expect(wolves.length).toBeGreaterThan(0);
    for (const p of wolves) expect(campOf(p.role)).toBe('wolves');
    expect(wolves.every((p) => ROLES[p.role].knowsAllies)).toBe(true);
    const w = wolves[0]?.id ?? '';
    const o = others[0]?.id ?? '';
    expect(errorOf(bench.say(w, { type: 'chat', channel: 'public', text: 'a' }), w)).toEqual([
      'CHAT_CLOSED',
    ]);
    expect(errorOf(bench.say(o, { type: 'chat', channel: 'wolves', text: 'a' }), o)).toEqual([
      'CHAT_FORBIDDEN',
    ]);
    expect(errorOf(bench.say(w, { type: 'chat', channel: 'dead', text: 'a' }), w)).toEqual([
      'CHAT_FORBIDDEN',
    ]);
    const effects = bench.say(w, { type: 'chat', channel: 'wolves', text: 'on mord' });
    const recipients = effects.flatMap((e) =>
      e.type === 'send' && e.message.type === 'chat' ? [e.to] : [],
    );
    expect(recipients.sort()).toEqual(wolves.map((p) => p.id).sort());
    // Historique à la reconnexion : un non-loup ne voit jamais le canal des loups.
    bench.run({ type: 'connect', now: bench.now, playerId: o });
    expect(bench.sent(o, 'chatHistory')).toEqual([{ type: 'chatHistory', messages: [] }]);
    bench.run({ type: 'connect', now: bench.now, playerId: w });
    expect(bench.sent(w, 'chatHistory')[0]).toMatchObject({ messages: [{ text: 'on mord' }] });
  });

  it('un mort lit tout mais n’écrit que sur le canal des morts, que les vivants ne reçoivent pas', () => {
    const bench = started();
    for (let i = 0; i < 20 && bench.game.phase.kind !== 'day'; i++) bench.expireTimer();
    const game = bench.game;
    const dead = game.players[0]?.id ?? '';
    const living = game.players.slice(1).map((p) => p.id);
    const killed = {
      ...game,
      players: game.players.map((p) => (p.id === dead ? { ...p, alive: false } : p)),
    };
    bench.state = { ...bench.state, game: killed };
    expect(errorOf(bench.say(dead, { type: 'chat', channel: 'public', text: 'a' }), dead)).toEqual([
      'CHAT_FORBIDDEN',
    ]);
    expect(
      errorOf(
        bench.say(living[0] ?? '', { type: 'chat', channel: 'dead', text: 'a' }),
        living[0] ?? '',
      ),
    ).toEqual(['CHAT_FORBIDDEN']);
    const effects = bench.say(dead, { type: 'chat', channel: 'dead', text: 'coucou' });
    expect(
      effects
        .filter((e) => e.type === 'send' && e.message.type === 'chat')
        .map((e) => (e as { to: string }).to),
    ).toEqual([dead]);
    const open = bench.say(living[0] ?? '', { type: 'chat', channel: 'public', text: 'jour' });
    expect(open.some((e) => e.type === 'send' && e.to === dead && e.message.type === 'chat')).toBe(
      true,
    );
  });

  it('borne l’historique', () => {
    const bench = new Bench();
    bench.fill(2);
    for (let i = 0; i < 205; i++)
      bench.say('p0', { type: 'chat', channel: 'public', text: String(i) });
    expect(bench.state.chat).toHaveLength(200);
    expect(bench.state.chat[0]?.text).toBe('5');
  });
});

describe('playAgain, fin, expiration', () => {
  const ended = (bench: Bench): void => {
    const game = bench.game;
    bench.state = {
      ...bench.state,
      status: 'ended',
      endedAt: bench.now,
      game: { ...game, phase: { kind: 'ended', winner: 'village' } },
    };
  };

  it('playAgain : hôte, partie terminée, même code et mêmes membres', () => {
    const bench = started();
    expect(errorOf(bench.say('p0', { type: 'playAgain' }), 'p0')).toEqual(['GAME_NOT_ENDED']);
    bench.say('p0', { type: 'chat', channel: 'wolves', text: 'x' });
    ended(bench);
    expect(errorOf(bench.say('p1', { type: 'playAgain' }), 'p1')).toEqual(['NOT_HOST']);
    bench.say('p0', { type: 'playAgain' });
    expect(bench.state).toMatchObject({ status: 'lobby', game: null, code: 'AB2CD', chat: [] });
    expect(bench.state.members).toHaveLength(6);
    expect(bench.sent('p3', 'chatHistory')).toEqual([{ type: 'chatHistory', messages: [] }]);
  });

  it('en fin de partie : pas d’échéance, tick sans effet, public pour tous', () => {
    const bench = started();
    ended(bench);
    bench.say('p0', { type: 'leave' });
    const view = visibleSnapshot(bench.state, 'p1');
    expect(view.deadline).toBeNull();
    const before = bench.state;
    bench.now += 1;
    bench.tick();
    expect(bench.state.deadline).toBe(before.deadline);
  });

  it('un salon d’attente sans connexion expire après lobbyIdleMs', () => {
    const bench = new Bench();
    bench.fill(2);
    bench.run({ type: 'disconnect', now: T0, playerId: 'p0' });
    bench.run({ type: 'disconnect', now: T0 + 10, playerId: 'p1' });
    expect(bench.state.emptySince).toBe(T0 + 10);
    expect(bench.state.wakeAt).toBe(T0 + 10 + config.lobbyIdleMs);
    bench.now = T0 + 10 + config.lobbyIdleMs - 1;
    bench.tick();
    expect(bench.state.expired).toBe(false);
    bench.now += 1;
    bench.tick();
    expect(bench.state.expired).toBe(true);
    expect(bench.effects.at(-1)).toEqual({ type: 'destroy' });
    // Un salon déjà expiré refuse tout et prévient l'émetteur.
    const effects = bench.say('p0', { type: 'start' });
    expect(effects).toContainEqual({ type: 'close', playerId: 'p0', code: 'ROOM_EXPIRED' });
  });

  it('une partie en cours sans connexion n’expire qu’à roomMaxAgeMs', () => {
    const bench = started();
    for (const m of bench.state.members) bench.run({ type: 'disconnect', now: T0, playerId: m.id });
    expect(bench.state.wakeAt).toBe(
      Math.min(bench.state.deadline ?? Infinity, T0 + config.roomMaxAgeMs),
    );
    bench.now = T0 + config.lobbyIdleMs * 10;
    bench.tick();
    expect(bench.state.expired).toBe(false);
    bench.now = T0 + config.roomMaxAgeMs;
    bench.run({ type: 'connect', now: bench.now, playerId: 'p0' });
    expect(bench.state.expired).toBe(true);
    expect(bench.effects).toContainEqual({ type: 'close', playerId: 'p0', code: 'ROOM_EXPIRED' });
  });

  it('une partie terminée expire après endedTtlMs ; les connectés sont fermés', () => {
    const bench = started();
    ended(bench);
    bench.now += config.endedTtlMs;
    bench.tick();
    expect(bench.state.expired).toBe(true);
    const closed = bench.effects.filter((e) => e.type === 'close');
    expect(closed).toHaveLength(6);
  });
});

describe('reconcileConnections', () => {
  it('aligne les drapeaux et garde la référence si rien ne change', () => {
    const bench = new Bench();
    bench.fill(3);
    const same = reconcileConnections(bench.state, ['p0', 'p1', 'p2'], T0, config);
    expect(same).toBe(bench.state);
    const next = reconcileConnections(bench.state, ['p2'], T0, config);
    expect(next.members.map((m) => m.connected)).toEqual([false, false, true]);
    expect(next.hostId).toBe('p2');
    expect(bench.state.members.every((m) => m.connected)).toBe(true);
    const none = reconcileConnections(next, [], T0 + 5, config);
    expect(none.emptySince).toBe(T0 + 5);
  });
});

describe('pureté', () => {
  it('ne mute pas l’état reçu et renvoie la même référence sans changement', () => {
    const bench = started();
    const frozen = JSON.stringify(bench.state);
    const before = bench.state;
    bench.say('p3', { type: 'start' });
    bench.say('p3', { type: 'chat', channel: 'public', text: 'x' });
    bench.run({ type: 'disconnect', now: T0, playerId: 'p3' });
    expect(JSON.stringify(before)).toBe(frozen);
    const idle = bench.state;
    bench.run({ type: 'disconnect', now: T0, playerId: 'p3' });
    expect(bench.state).toBe(idle);
  });

  it('l’état est du JSON pur', () => {
    const bench = started();
    expect(JSON.parse(JSON.stringify(bench.state))).toEqual(bench.state);
  });
});
