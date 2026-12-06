// Hôte : entrées malformées, persistance, expiration, nouvelle partie, pannes internes.
import { viewFor, type PlayerId, type RoleId, type Rng } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { closeCodeFor, KNOWN_PROTOCOL_CODES } from '../protocol/index.js';
import { RoomHost } from './host.js';
import { visibleSnapshot, type RoomState } from './room.js';
import type { TokenSigner } from './session.js';
import {
  Client,
  everyoneVotes,
  ManualClock,
  MemoryStorage,
  playToEnd,
  Rig,
  startedGame,
  TEST_CODE,
  untilDay,
} from './testing/harness.js';
import { seededRng } from './testing/seeded-rng.js';

const ONE_WOLF: readonly RoleId[] = ['MOON', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL'];
const seats = (rig: Rig): Client[] => rig.clients;
const id = (client: Client | undefined): string => client?.playerId ?? '';

// ── Entrées aléatoires et malformées ──────────────────────────────────────────────

function randomText(rng: Rng, max = 12): string {
  const alphabet = 'abcXYZ019 _-é\u0000{}[]":,\\/\n😀';
  const chars = Array.from(alphabet);
  const length = Math.floor(rng() * max);
  let out = '';
  for (let i = 0; i < length; i++) out += chars[Math.floor(rng() * chars.length)] ?? '';
  return out;
}

function junk(rng: Rng, depth = 0): unknown {
  switch (Math.floor(rng() * 8)) {
    case 0:
      return null;
    case 1:
      return Math.floor(rng() * 2000) - 1000;
    case 2:
      return rng() < 0.5;
    case 3:
      return randomText(rng);
    case 4:
      return depth < 2
        ? Array.from({ length: Math.floor(rng() * 4) }, () => junk(rng, depth + 1))
        : [];
    case 5: {
      const out: Record<string, unknown> = {};
      if (depth < 2) for (let i = 0; i < 3; i++) out[randomText(rng, 5)] = junk(rng, depth + 1);
      return out;
    }
    case 6:
      return 'x'.repeat(5000);
    default:
      return undefined;
  }
}

const FUZZ_TYPES = [
  'join',
  'resume',
  'start',
  'action',
  'chat',
  'kick',
  'playAgain',
  'timeout',
  'x',
];
const FUZZ_KINDS = ['night', 'vote', 'deathAction', 'timeout', 'dance'];

function fuzzMessage(rng: Rng): string {
  const roll = rng();
  if (roll < 0.15) return randomText(rng, 40);
  if (roll < 0.2) return JSON.stringify(junk(rng));
  const pickOne = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)] as T;
  const action: Record<string, unknown> = {
    kind: rng() < 0.2 ? junk(rng) : pickOne(FUZZ_KINDS),
    // Au moins une cible invalide : l'action ne peut jamais être valide.
    targets: [`zz${randomText(rng, 4)}`, junk(rng)],
    target: junk(rng),
    options: junk(rng),
    playerId: junk(rng),
  };
  const message: Record<string, unknown> = {
    type: rng() < 0.1 ? junk(rng) : pickOne(FUZZ_TYPES),
    name: junk(rng),
    token: junk(rng),
    channel: junk(rng),
    text: junk(rng),
    playerId: junk(rng),
    ref: rng() < 0.5 ? 'r' : junk(rng),
    action: rng() < 0.7 ? action : junk(rng),
  };
  return JSON.stringify(message);
}

describe('entrées malformées', () => {
  it('quelques milliers d’entrées aléatoires : aucune exception, état et stockage inchangés', async () => {
    const rig = await startedGame();
    const attacker = seats(rig)[2] as Client; // La Papesse : jamais son tour la première étape
    const stranger = rig.newClient();
    await stranger.open();
    const state = rig.state;
    const saves = rig.storage.saves;
    const sent = rig.allMessages.length;
    const rng = seededRng(2024);
    for (let i = 0; i < 4000; i++) {
      const raw = fuzzMessage(rng);
      const from = i % 3 === 0 ? stranger : attacker;
      await from.sendRaw(raw);
    }
    // Entrées qui ne sont pas des chaînes, sur une connexion inconnue, trop grosses.
    await rig.host.onMessage(attacker.connId, 42 as unknown as string);
    await rig.host.onMessage('inconnue', '{}');
    await attacker.sendRaw('x'.repeat(5000));
    expect(attacker.errors.at(-1)).toBe('MESSAGE_TOO_LARGE');

    expect(rig.state).toBe(state);
    expect(rig.storage.saves).toBe(saves);
    const replies = rig.allMessages.slice(sent);
    expect(replies.length).toBeGreaterThan(3000);
    for (const entry of replies) {
      expect(entry.message.type).toBe('error');
      expect([attacker.connId, stranger.connId]).toContain(entry.connId);
      if (entry.message.type === 'error') {
        expect(KNOWN_PROTOCOL_CODES).toContain(entry.message.code);
      }
    }
    expect(rig.game.phase).toMatchObject({ kind: 'night', step: 0 });
  });

  it('un client ne peut fournir ni playerId dans une action ni envoyer timeout', async () => {
    const rig = await startedGame();
    for (let i = 0; i < 20 && rig.game.phase.kind !== 'day'; i++) await rig.expire();
    const [p0, , p2, p3, p4] = rig.seats;
    // Un `playerId` glissé dans l'action est ignoré : le vote est celui de l'émetteur.
    await p2.send({
      type: 'action',
      action: { kind: 'vote', target: id(p4), playerId: id(p3) },
    });
    expect(rig.game.phase).toMatchObject({ kind: 'day', votes: { [id(p2)]: id(p4) } });
    expect(Object.keys(rig.game.phase.kind === 'day' ? rig.game.phase.votes : {})).toEqual([
      id(p2),
    ]);
    const state = rig.state;
    await p0.send({ type: 'action', action: { kind: 'timeout' } });
    await p0.send({ type: 'timeout' });
    await p0.send({ type: 'action', action: { type: 'timeout' } });
    expect(p0.errors.slice(-3)).toEqual(['BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE']);
    expect(rig.state).toBe(state);
  });
});

// ── Persistance ───────────────────────────────────────────────────────────────────

describe('persistance', () => {
  it('JSON puis nouvel hôte : mêmes vues, même échéance, la partie se termine normalement', async () => {
    const first = await Rig.withPlayers(7, { seed: 3 });
    await first.host0.send({ type: 'start' });
    await playToEnd(first, first.clients, { seed: 5, chat: true, stopAfter: 6 });
    expect(first.state.status).toBe('playing');
    const snapshot = JSON.parse(JSON.stringify(first.state)) as RoomState;
    expect(snapshot).toEqual(first.state);

    const storage = new MemoryStorage();
    storage.stored = snapshot;
    const second = new Rig({ seed: 9, storage, clock: new ManualClock(first.clock.now) });
    await expect(second.host.restore()).resolves.toBe('restored');
    expect(second.host.state).toEqual(snapshot);
    expect(second.scheduler.current).toBe(snapshot.wakeAt);
    expect(second.state.deadline).toBe(first.state.deadline);

    const resumed = first.clients.map((old) => {
      const fresh = second.newClient();
      fresh.learn(id(old), old.token ?? '');
      return { old, fresh };
    });
    for (const { old, fresh } of resumed) {
      await fresh.resume();
      expect(fresh.view).toEqual(old.view);
      expect(fresh.view).toEqual(
        viewFor(snapshot.game as NonNullable<typeof snapshot.game>, id(old)),
      );
      expect(fresh.lastState?.deadline).toBe(visibleSnapshot(snapshot, id(old)).deadline);
      expect(fresh.lastState?.deadline).toBe(old.lastState?.deadline);
      expect(fresh.of('chatHistory').at(-1)?.messages).toEqual(
        snapshot.chat
          .filter((m) => m.to.includes(id(old)))
          .map((m) => ({
            id: m.id,
            channel: m.channel,
            from: m.from,
            name: m.name,
            text: m.text,
            at: m.at,
          })),
      );
    }
    await playToEnd(second, second.clients, { seed: 6 });
    expect(second.state.status).toBe('ended');
    expect(second.game.phase.kind).toBe('ended');
    expect(second.state.deadline).toBeNull();
  });

  it('reconcile aligne les connexions ouvertes sur l’état restauré', async () => {
    const first = await Rig.withPlayers(3);
    const snapshot = JSON.parse(JSON.stringify(first.state)) as RoomState;
    const [a, b, c] = first.seats;
    const storage = new MemoryStorage();
    storage.stored = snapshot;
    const rig = new Rig({ storage, clock: new ManualClock(first.clock.now) });
    expect(await rig.host.restore()).toBe('restored');
    expect(rig.state.members.every((m) => m.connected)).toBe(true);

    await rig.host.reconcile([]);
    expect(rig.state.members.some((m) => m.connected)).toBe(false);
    expect(rig.state.emptySince).not.toBeNull();
    expect(rig.host.attachments.size).toBe(0);
    expect(storage.stored).toBe(rig.state);

    await rig.host.reconcile([
      { connId: 'k1', playerId: id(a) },
      { connId: 'k2', playerId: id(b) },
      { connId: 'k3', playerId: null },
      { connId: 'k4', playerId: 'p_inconnu' },
      { connId: 'k5', playerId: id(a) },
    ]);
    expect(Object.fromEntries(rig.host.attachments)).toEqual({ k2: id(b), k5: id(a) });
    expect(rig.host.connectionCount).toBe(4);
    expect(rig.state.members.map((m) => m.connected)).toEqual([true, true, false]);
    expect(rig.connections.log.some((l) => l.connId === 'k1' && l.message.type === 'closed')).toBe(
      true,
    );
    expect(rig.scheduler.current).toBe(rig.state.wakeAt);
    // Les connexions restituées sont utilisables.
    await rig.host.onMessage(
      'k2',
      JSON.stringify({ type: 'chat', channel: 'public', text: 'je suis là' }),
    );
    expect(rig.state.chat.map((m) => [m.from, m.text])).toEqual([[id(b), 'je suis là']]);
    expect(id(c)).not.toBe('');
  });

  it('restore distingue l’absence d’instantané (absent) d’un stockage en panne (failed)', async () => {
    const rig = new Rig();
    expect(await rig.host.restore()).toBe('absent');
    rig.storage.failLoads = true;
    expect(await rig.host.restore()).toBe('failed');
    expect(rig.host.state).toBeNull();
    await rig.host.reconcile([{ connId: 'x', playerId: null }]);
    expect(rig.host.connectionCount).toBe(0);
  });
});

// ── Expiration, nouvelle partie ───────────────────────────────────────────────────

describe('expiration du salon', () => {
  it('lobby vide : détruit à lobbyIdleMs, connexions anonymes fermées, plus rien ne passe', async () => {
    const rig = await Rig.withPlayers(2);
    const ghost = rig.newClient();
    await ghost.open();
    for (const c of seats(rig).slice(0, 2)) await c.drop();
    expect(rig.state.wakeAt).toBe(rig.clock.now + rig.config.lobbyIdleMs);
    rig.clock.advance(rig.config.lobbyIdleMs - 1);
    await rig.host.onWake();
    expect(rig.host.state).not.toBeNull();
    rig.clock.advance(1);
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    expect(rig.storage.deletes).toBe(1);
    expect(rig.storage.stored).toBeNull();
    expect(rig.scheduler.current).toBeNull();
    expect(ghost.of('closed')).toEqual([{ type: 'closed', code: 'ROOM_EXPIRED' }]);
    expect(ghost.closeCodes).toEqual([closeCodeFor('ROOM_EXPIRED')]);
    expect(rig.host.connectionCount).toBe(0);
    await rig.host.onWake();
    await ghost.sendRaw('{"type":"start"}');
    expect(rig.storage.deletes).toBe(1);
  });

  it('partie terminée : détruite après endedTtlMs, tous les connectés prévenus', async () => {
    const rig = await startedGame(ONE_WOLF);
    await untilDay(rig);
    await everyoneVotes(rig, seats(rig)[0]);
    expect(rig.state.status).toBe('ended');
    rig.clock.advance(rig.config.endedTtlMs);
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    for (const c of seats(rig)) {
      expect(c.closedCode).toBe('ROOM_EXPIRED');
      expect(c.closeCodes).toEqual([closeCodeFor('ROOM_EXPIRED')]);
    }
  });

  it('âge maximal : une partie en cours est détruite au réveil', async () => {
    const rig = await startedGame();
    rig.clock.set(rig.state.createdAt + rig.config.roomMaxAgeMs);
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    expect(rig.storage.deletes).toBe(1);
    for (const c of seats(rig)) expect(c.closedCode).toBe('ROOM_EXPIRED');
  });

  it('un message reçu après l’échéance d’âge ferme la connexion de l’émetteur', async () => {
    const rig = await startedGame();
    rig.clock.set(rig.state.createdAt + rig.config.roomMaxAgeMs + 5);
    const speaker = seats(rig)[2] as Client;
    await speaker.chat('public', 'trop tard');
    expect(speaker.closedCode).toBe('ROOM_EXPIRED');
    expect(rig.host.state).toBeNull();
  });

  it('un join dans un salon expiré mais pas encore détruit est refusé', async () => {
    const rig = await Rig.withPlayers(1);
    await seats(rig)[0]?.drop();
    rig.clock.advance(rig.config.lobbyIdleMs + 1);
    const late = rig.newClient();
    await late.open();
    await late.send({ type: 'join', name: 'Tard' });
    expect(late.closedCode).toBe('ROOM_EXPIRED');
    expect(late.of('welcome')).toEqual([]);
    expect(rig.host.attachments.size).toBe(0);
  });

  it('une reprise dans un salon expiré est refusée de la même façon', async () => {
    const rig = await Rig.withPlayers(2);
    const [a, b] = rig.seats;
    await a.drop();
    await b.drop();
    rig.clock.advance(rig.config.lobbyIdleMs + 1);
    await a.resume();
    expect(a.closedCode).toBe('ROOM_EXPIRED');
    expect(rig.host.state).toBeNull();
  });
});

describe('nouvelle partie', () => {
  it('playAgain : hôte seulement, partie terminée seulement, mêmes membres et même code', async () => {
    const rig = await startedGame(ONE_WOLF);
    const [host, other] = rig.seats;
    await host.send({ type: 'playAgain', ref: 'p' });
    expect(host.of('error').at(-1)).toEqual({ type: 'error', code: 'GAME_NOT_ENDED', ref: 'p' });
    await other.chat('dead', 'x');
    await untilDay(rig);
    await everyoneVotes(rig, host);
    expect(rig.state.status).toBe('ended');
    await host.chat('public', 'gg');
    await other.send({ type: 'playAgain' });
    expect(other.lastError).toBe('NOT_HOST');

    await host.send({ type: 'playAgain' });
    expect(rig.state).toMatchObject({ status: 'lobby', game: null, code: TEST_CODE, chat: [] });
    expect(rig.state.members).toHaveLength(6);
    for (const c of seats(rig)) {
      expect(c.of('chatHistory').at(-1)).toEqual({ type: 'chatHistory', messages: [] });
      expect(c.of('lobby').at(-1)?.status).toBe('lobby');
    }
    expect(rig.state.deadline).toBeNull();
    await host.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
    expect(seats(rig)[3]?.view?.round).toBe(1);
  });
});

// ── Pannes internes ───────────────────────────────────────────────────────────────

describe('exceptions converties en INTERNAL', () => {
  it('une fabrique de partie qui lève : INTERNAL, salon d’attente conservé', async () => {
    const rig = await Rig.withPlayers(6, {
      createGameFn: () => {
        throw new RangeError('boom');
      },
    });
    const before = rig.state;
    await rig.host0.send({ type: 'start', ref: 's' });
    expect(rig.host0.of('error').at(-1)).toEqual({ type: 'error', code: 'INTERNAL', ref: 's' });
    expect(rig.state).toBe(before);
  });

  it('un état corrompu : l’exception du moteur ne s’échappe pas, l’état est conservé', async () => {
    const source = await startedGame();
    const game = source.game;
    const phase = game.phase;
    if (phase.kind !== 'night') throw new Error('nuit attendue');
    const corrupted: RoomState = {
      ...source.state,
      game: { ...game, phase: { ...phase, order: [] } },
    };
    const storage = new MemoryStorage();
    storage.stored = corrupted;
    const rig = new Rig({ storage, clock: new ManualClock(source.clock.now) });
    await rig.host.restore();
    const victim = rig.newClient();
    const old = source.clients[2] as Client;
    victim.learn(id(old), old.token ?? '');
    await victim.open();
    await victim.send({ type: 'resume', token: old.token, ref: 'rr' });
    expect(victim.of('error')).toEqual([{ type: 'error', code: 'INTERNAL', ref: 'rr' }]);
    expect(victim.of('welcome')).toEqual([]);
    expect(rig.host.state).toBe(corrupted);
    expect(rig.host.attachments.size).toBe(0);
    expect(storage.saves).toBe(0);
    await expect(rig.host.onWake()).resolves.toBeUndefined();
    expect(rig.host.state).toBe(corrupted);
  });

  it('un stockage en panne : INTERNAL, rien n’est diffusé, l’état précédent est conservé', async () => {
    const rig = await Rig.withPlayers(3);
    const [a, b] = rig.seats;
    const state = rig.state;
    const heard = b.messages.length;
    rig.storage.failSaves = true;
    await a.send({ type: 'chat', channel: 'public', text: 'perdu', ref: 'c' });
    expect(a.of('error').at(-1)).toEqual({ type: 'error', code: 'INTERNAL', ref: 'c' });
    expect(rig.state).toBe(state);
    expect(b.messages).toHaveLength(heard);
    rig.storage.failSaves = false;
    await a.chat('public', 'retrouvé');
    expect(b.of('chat').map((m) => m.message.text)).toEqual(['retrouvé']);
    expect(rig.state.chat).toHaveLength(1);
  });

  it('une signature qui échoue : le join est refusé proprement', async () => {
    const failing: TokenSigner = {
      sign: () => Promise.reject(new Error('sign')),
      verify: () => Promise.reject(new Error('verify')),
    };
    const rig = await Rig.started({ signer: failing });
    const joiner = rig.newClient();
    await joiner.join('Alice', 'j');
    expect(joiner.of('error')).toEqual([{ type: 'error', code: 'INTERNAL', ref: 'j' }]);
    expect(rig.state.members).toEqual([]);
    expect(rig.host.attachments.size).toBe(0);
    await joiner.send({ type: 'resume', token: 'abc' });
    expect(joiner.errors).toEqual(['INTERNAL', 'INTERNAL']);
  });

  it('une prise défaillante ne bloque ni la diffusion ni le traitement', async () => {
    const rig = await Rig.withPlayers(3);
    const [a, b, c] = rig.seats;
    rig.connections.broken.add(b.connId);
    await a.chat('public', 'pour tous');
    expect(c.of('chat').at(-1)?.message.text).toBe('pour tous');
    expect(rig.state.chat).toHaveLength(1);
    await a.send({ type: 'kick', playerId: id(b) });
    expect(rig.state.members.map((m) => m.id)).toEqual([id(a), id(c)]);
  });

  it('un stockage qui refuse la suppression : la destruction est retentée au réveil suivant', async () => {
    const rig = await Rig.withPlayers(1);
    await seats(rig)[0]?.drop();
    rig.clock.advance(rig.config.lobbyIdleMs);
    const realDelete = rig.storage.delete.bind(rig.storage);
    rig.storage.delete = () => Promise.reject(new Error('delete'));
    await rig.host.onWake();
    expect(rig.host.state).not.toBeNull();
    rig.storage.delete = realDelete;
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    expect(rig.storage.deletes).toBe(1);
  });

  it('create remplace un salon détruit', async () => {
    const rig = await Rig.withPlayers(1);
    await seats(rig)[0]?.drop();
    rig.clock.advance(rig.config.lobbyIdleMs);
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    await rig.host.create('ZZ9ZZ');
    expect(rig.host.state?.code).toBe('ZZ9ZZ');
    const host = new RoomHost({
      storage: rig.storage,
      scheduler: rig.scheduler,
      connections: rig.connections,
      clock: rig.clock.read,
      rng: seededRng(4),
      signer: rig.signer,
      config: rig.config,
    });
    expect(await host.restore()).toBe('restored');
    expect(host.state?.code).toBe('ZZ9ZZ');
  });

  it('les identifiants de joueur ne révèlent ni pseudo ni ordre', async () => {
    const rig = await Rig.withPlayers(3);
    const ids: PlayerId[] = seats(rig).map(id);
    for (const playerId of ids) expect(playerId).toMatch(/^p_[a-z0-9]{16}$/);
  });
});
