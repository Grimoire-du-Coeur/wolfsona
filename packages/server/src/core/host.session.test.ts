// Hôte : file série, identification, salon d'attente, reprise de session.
import { viewFor } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { closeCodeFor, type ServerMessage } from '../protocol/index.js';
import { RoomHost } from './host.js';
import { generateRoomCode, isValidRoomCode, ROOM_CODE_ALPHABET } from './ids.js';
import { createHmacSigner, type TokenSigner } from './session.js';
import { Client, Rig, startedGame, TEST_CODE, TEST_SECRET, T0 } from './testing/harness.js';
import { seededRng } from './testing/seeded-rng.js';

const types = (messages: readonly ServerMessage[]) => messages.map((m) => m.type);

describe('identification', () => {
  it('join : welcome (jeton valide) puis liste et historique, sans doublon', async () => {
    const rig = await Rig.started();
    const alice = rig.newClient();
    await alice.join('Alice', 'r1');
    expect(types(alice.messages)).toEqual(['welcome', 'lobby', 'chatHistory']);
    const [welcome] = alice.of('welcome');
    expect(welcome?.code).toBe(TEST_CODE);
    expect(welcome?.playerId).toBe(alice.playerId);
    const verified = await rig.signer.verify(welcome?.token ?? '', T0, TEST_CODE);
    expect(verified).toMatchObject({ ok: true, payload: { p: alice.playerId, c: TEST_CODE } });
    expect(rig.host.attachments.get(alice.connId)).toBe(alice.playerId);
    expect(rig.storage.stored).toBe(rig.state);
  });

  it('refuse un join : le bon code, la ref renvoyée, la connexion reste utilisable', async () => {
    const rig = await Rig.withPlayers(2);
    const intruder = rig.newClient();
    await intruder.join('p1', 'ref-a'); // pseudo déjà pris (P1, sans tenir compte de la casse)
    expect(intruder.of('error')).toEqual([{ type: 'error', code: 'NAME_TAKEN', ref: 'ref-a' }]);
    expect(rig.host.attachments.has(intruder.connId)).toBe(false);
    await intruder.send({ type: 'start' });
    expect(intruder.lastError).toBe('NOT_AUTHENTICATED');
    await intruder.send({ type: 'join', name: 'Nouveau' });
    expect(intruder.of('welcome')).toHaveLength(1);
    expect(rig.state.members).toHaveLength(3);
  });

  it('un message avant identification : NOT_AUTHENTICATED, sauf join et resume', async () => {
    const rig = await Rig.withPlayers(2);
    const ghost = rig.newClient();
    await ghost.open();
    const before = rig.state;
    for (const message of [
      { type: 'start', ref: 'a' },
      { type: 'action', action: { kind: 'vote', target: null }, ref: 'b' },
      { type: 'chat', channel: 'public', text: 'hi', ref: 'c' },
      { type: 'leave' },
      { type: 'kick', playerId: 'x' },
      { type: 'playAgain' },
    ]) {
      await ghost.send(message);
    }
    expect(ghost.errors).toEqual(Array<string>(6).fill('NOT_AUTHENTICATED'));
    expect(ghost.of('error')[0]).toHaveProperty('ref', 'a');
    expect(rig.state).toBe(before);
  });

  it('join ou resume sur une connexion déjà identifiée : ALREADY_AUTHENTICATED', async () => {
    const rig = await Rig.withPlayers(2);
    const [a] = rig.seats;
    await a.send({ type: 'join', name: 'Autre', ref: 'j' });
    await a.send({ type: 'resume', token: a.token ?? 'x', ref: 'k' });
    expect(a.of('error')).toEqual([
      { type: 'error', code: 'ALREADY_AUTHENTICATED', ref: 'j' },
      { type: 'error', code: 'ALREADY_AUTHENTICATED', ref: 'k' },
    ]);
    expect(rig.state.members).toHaveLength(2);
  });

  it('refuse un join dans un salon plein, sans fermer la connexion', async () => {
    const rig = await Rig.withPlayers(12);
    const late = rig.newClient();
    await late.join('Treize');
    expect(late.errors).toEqual(['ROOM_FULL']);
    expect(late.closeCodes).toEqual([]);
    expect(rig.state.members).toHaveLength(12);
  });

  it('un message sur une connexion inconnue, ou avant create, est ignoré ou refusé', async () => {
    const rig = new Rig();
    const early = rig.newClient();
    await early.open();
    expect(early.of('closed')).toEqual([{ type: 'closed', code: 'ROOM_NOT_FOUND' }]);
    expect(early.closeCodes).toEqual([closeCodeFor('ROOM_NOT_FOUND')]);
    await rig.host.onMessage('inconnue', '{"type":"start"}');
    await rig.host.onClose('inconnue');
    await rig.host.onWake();
    expect(rig.allMessages).toHaveLength(1);
    expect(rig.host.state).toBeNull();
  });

  it('plafond de connexions : la plus ancienne anonyme est évincée, jamais une identifiée', async () => {
    const rig = await Rig.started({ config: { maxConnectionsPerRoom: 3 } });
    const [a, b, c, d, e] = [0, 1, 2, 3, 4].map(() => rig.newClient()) as [
      Client,
      Client,
      Client,
      Client,
      Client,
    ];
    for (const client of [a, b, c]) await client.open();
    // 4e connexion : admise, la plus ancienne anonyme (a) est fermée.
    await d.join('Dora', 'r1');
    expect(d.of('welcome')).toHaveLength(1);
    expect(d.of('closed')).toEqual([]);
    expect(a.of('closed')).toEqual([{ type: 'closed', code: 'NOT_AUTHENTICATED' }]);
    expect(a.closeCodes).toEqual([closeCodeFor('NOT_AUTHENTICATED')]);
    expect(b.of('closed')).toEqual([]);
    expect(c.of('closed')).toEqual([]);
    expect(rig.host.connectionCount).toBe(3);
    // Le onClose qui suit la fermeture de la connexion évincée n'a aucun effet.
    const before = rig.allMessages.length;
    await a.drop();
    expect(rig.host.connectionCount).toBe(3);
    expect(rig.allMessages).toHaveLength(before);
    expect(rig.host.state?.members.map((m) => m.name)).toEqual(['Dora']);
    // Une identifiée n'est jamais évincée : b, c (anonymes) partent d'abord, dans l'ordre.
    await e.open();
    expect(b.of('closed')).toEqual([{ type: 'closed', code: 'NOT_AUTHENTICATED' }]);
    expect(c.of('closed')).toEqual([]);
    expect(d.of('closed')).toEqual([]);
    await rig.newClient().open();
    expect(c.of('closed')).toEqual([{ type: 'closed', code: 'NOT_AUTHENTICATED' }]);
    expect(d.of('closed')).toEqual([]);
    expect(rig.host.connectionCount).toBe(3);
  });

  it('plafond de connexions : toutes identifiées, la suivante reçoit closed ROOM_FULL', async () => {
    const rig = await Rig.started({ config: { maxConnectionsPerRoom: 3 } });
    const members = [rig.newClient(), rig.newClient(), rig.newClient()];
    for (const [i, m] of members.entries()) await m.join(`Joueur${String(i)}`);
    const late = rig.newClient();
    await late.open();
    expect(late.of('closed')).toEqual([{ type: 'closed', code: 'ROOM_FULL' }]);
    expect(late.closeCodes).toEqual([closeCodeFor('ROOM_FULL')]);
    for (const m of members) expect(m.of('closed')).toEqual([]);
    expect(rig.host.connectionCount).toBe(3);
    // Rouvrir la même connexion ne compte pas deux fois.
    await rig.host.onOpen(members[0]?.connId ?? '');
    expect(rig.host.connectionCount).toBe(3);
    // Une place libérée se reprend.
    await members[0]?.drop();
    const retry = rig.newClient();
    await retry.join('Retry');
    expect(retry.of('welcome')).toHaveLength(1);
  });

  it('plafond de connexions : un join refusé laisse la connexion anonyme, donc évinçable', async () => {
    const rig = await Rig.started({ config: { maxConnectionsPerRoom: 2 } });
    const alice = rig.newClient();
    await alice.join('Alice');
    const clash = rig.newClient();
    await clash.join('Alice'); // NAME_TAKEN : reste non identifiée
    expect(clash.lastError).toBe('NAME_TAKEN');
    await rig.newClient().open();
    expect(clash.of('closed')).toEqual([{ type: 'closed', code: 'NOT_AUTHENTICATED' }]);
    expect(alice.of('closed')).toEqual([]);
  });

  it('deux joueurs ne partagent jamais un identifiant (tirage identique rejoué)', async () => {
    let drawn = 0;
    // Les deux premiers tirages d'identifiant (16 valeurs chacun) sont identiques.
    const rng = () => (drawn++ < 32 ? 0.1 : 0.1 + 0.03 * ((drawn % 25) + 1));
    const rig = await Rig.started({ rng });
    await rig.fill(2);
    const ids = rig.state.members.map((m) => m.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('un générateur dégénéré échoue proprement en INTERNAL', async () => {
    const rig = await Rig.started({ rng: () => 0.1 });
    const [first] = await rig.fill(1);
    expect(first?.of('welcome')).toHaveLength(1);
    const second = rig.newClient();
    await second.join('Deux', 'z');
    expect(second.of('error')).toEqual([{ type: 'error', code: 'INTERNAL', ref: 'z' }]);
    expect(rig.state.members).toHaveLength(1);
    expect(rig.host.attachments.size).toBe(1);
  });
});

describe('file série', () => {
  it('ne mélange jamais deux entrées autour de la vérification asynchrone d’un jeton', async () => {
    const real = createHmacSigner(TEST_SECRET);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const signer: TokenSigner = {
      sign: (payload) => real.sign(payload),
      verify: async (token, now, code) => {
        await gate;
        return real.verify(token, now, code);
      },
    };
    const rig = await Rig.withPlayers(3, { signer });
    const [, bob, carol] = rig.seats;
    await bob.drop();
    const back = rig.newClient();
    back.learn(bob.playerId ?? '', bob.token ?? '');
    await back.open();
    const resuming = back.send({ type: 'resume', token: back.token ?? '' });
    const speaking = carol.chat('public', 'bonjour');
    for (let i = 0; i < 25; i++) await Promise.resolve();
    // Le chat attend la fin de la reprise : rien n'a bougé, personne n'a rien reçu.
    expect(rig.state.chat).toHaveLength(0);
    expect(back.messages).toHaveLength(0);
    release();
    await Promise.all([resuming, speaking]);
    const received = types(back.messages);
    expect(received.indexOf('welcome')).toBeLessThan(received.indexOf('chat'));
    expect(back.of('chat')[0]?.message.text).toBe('bonjour');
  });

  it('les promesses des méthodes publiques ne rejettent jamais, même si tout échoue', async () => {
    const rig = await Rig.withPlayers(2);
    rig.storage.failSaves = true;
    rig.storage.failLoads = true;
    rig.scheduler.failNext = true;
    const [a] = rig.seats;
    await expect(a.chat('public', 'x')).resolves.toBeUndefined();
    await expect(rig.host.restore()).resolves.toBe('failed');
    await expect(rig.host.onWake()).resolves.toBeUndefined();
    await expect(rig.host.reconcile([])).resolves.toBeUndefined();
    await expect(a.drop()).resolves.toBeUndefined();
  });
});

describe('salon d’attente', () => {
  it('codes de salon courts et valides', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const code = generateRoomCode(seededRng(seed));
      expect(code).toHaveLength(5);
      expect(Array.from(code).every((c) => ROOM_CODE_ALPHABET.includes(c))).toBe(true);
      expect(isValidRoomCode(code)).toBe(true);
      expect(isValidRoomCode(` ${code.toLowerCase()} `)).toBe(true);
    }
    for (const bad of ['', 'ABCD', 'ABCDEF', 'ABCD0', 'ABCDI', 'abc d']) {
      expect(isValidRoomCode(bad)).toBe(false);
    }
  });

  it('pseudo : longueur, unicité insensible à la casse, refus sans effet de bord', async () => {
    const rig = await Rig.started();
    const names: [string, string | null][] = [
      ['', 'NAME_INVALID'],
      ['   \t ', 'NAME_INVALID'],
      ['x'.repeat(21), 'NAME_INVALID'],
      ['x'.repeat(20), null],
      ['Zoé', null],
      ['ZOÉ', 'NAME_TAKEN'],
      ['zoé', 'NAME_TAKEN'],
      ['  Zoé ', 'NAME_TAKEN'],
      ['Zo\u0000é2', null],
    ];
    for (const [name, expected] of names) {
      const client = rig.newClient();
      await client.join(name);
      expect(client.lastError ?? null).toBe(expected);
    }
    expect(rig.state.members.map((m) => m.name)).toEqual(['x'.repeat(20), 'Zoé', 'Zoé2']);
  });

  it('le 13e joueur est refusé', async () => {
    const rig = await Rig.withPlayers(12);
    const extra = rig.newClient();
    await extra.join('Extra');
    expect(extra.lastError).toBe('ROOM_FULL');
  });

  it('démarrage : refusé à un non-hôte et hors de 6 à 12 connectés', async () => {
    const rig = await Rig.withPlayers(5);
    const [host, second] = rig.seats;
    await host.send({ type: 'start', ref: 's1' });
    expect(host.of('error').at(-1)).toEqual({
      type: 'error',
      code: 'NOT_ENOUGH_PLAYERS',
      ref: 's1',
    });
    await rig.fill(2);
    await second.send({ type: 'start' });
    expect(second.lastError).toBe('NOT_HOST');
    // Sept membres, mais deux déconnectés : 5 connectés seulement.
    await rig.clients[5]?.drop();
    await rig.clients[6]?.drop();
    await host.send({ type: 'start' });
    expect(host.lastError).toBe('NOT_ENOUGH_PLAYERS');
    expect(rig.state.status).toBe('lobby');
    await rig.clients[5]?.resume();
    await host.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
    // Les déconnectés sont retirés au lancement.
    expect(rig.state.members).toHaveLength(6);
  });

  it('arrivée refusée après le lancement ; le lancement ne se répète pas', async () => {
    const rig = await startedGame();
    const late = rig.newClient();
    await late.join('Retard');
    expect(late.lastError).toBe('GAME_ALREADY_STARTED');
    await rig.host0.send({ type: 'start' });
    expect(rig.host0.lastError).toBe('GAME_ALREADY_STARTED');
  });

  it('transfert d’hôte : le plus ancien connecté, sans retour de l’ancien', async () => {
    const rig = await Rig.withPlayers(3);
    const [a, b, c] = rig.seats;
    await a.drop();
    expect(rig.state.hostId).toBe(b.playerId);
    const lobby = c.of('lobby').at(-1);
    expect(lobby?.hostId).toBe(b.playerId);
    expect(lobby?.players.map((p) => [p.connected, p.isHost])).toEqual([
      [false, false],
      [true, true],
      [true, false],
    ]);
    await a.resume();
    expect(rig.state.hostId).toBe(b.playerId);
    await a.send({ type: 'start' });
    expect(a.lastError).toBe('NOT_HOST');
  });

  it('exclusion : hôte seulement, cible fermée en KICKED, jeton ensuite refusé', async () => {
    const rig = await Rig.withPlayers(4);
    const [a, b, c, d] = rig.seats;
    await b.send({ type: 'kick', playerId: c.playerId, ref: 'k' });
    expect(b.of('error')[0]).toEqual({ type: 'error', code: 'NOT_HOST', ref: 'k' });
    await a.send({ type: 'kick', playerId: 'inconnu' });
    await a.send({ type: 'kick', playerId: a.playerId });
    expect(a.errors).toEqual(['NOT_A_PLAYER', 'NOT_A_PLAYER']);
    await a.send({ type: 'kick', playerId: c.playerId });
    expect(c.of('closed')).toEqual([{ type: 'closed', code: 'KICKED' }]);
    expect(c.closeCodes).toEqual([closeCodeFor('KICKED')]);
    expect(rig.state.members.map((m) => m.id)).toEqual([a.playerId, b.playerId, d.playerId]);
    expect(d.of('lobby').at(-1)?.players).toHaveLength(3);
    await c.drop();
    await c.resume();
    expect(c.lastError).toBe('BAD_TOKEN');
  });

  it('départ : le membre est retiré et sa connexion fermée normalement', async () => {
    const rig = await Rig.withPlayers(3);
    const [a, b] = rig.seats;
    await b.send({ type: 'leave' });
    expect(b.closeCodes).toEqual([1000]);
    expect(rig.state.members.map((m) => m.id)).toEqual([a.playerId, rig.clients[2]?.playerId]);
    await b.drop();
    expect(rig.state.members).toHaveLength(2);
    expect(rig.host.attachments.has(b.connIds[0] ?? '')).toBe(false);
  });

  it('un départ en pleine partie est une simple déconnexion', async () => {
    const rig = await startedGame();
    const leaver = rig.clients[3];
    await leaver?.send({ type: 'leave' });
    expect(rig.state.members).toHaveLength(6);
    expect(rig.state.members[3]?.connected).toBe(false);
    await leaver?.resume();
    expect(leaver?.view?.you.id).toBe(leaver?.playerId);
  });
});

describe('reprise de session', () => {
  it('un jeton valide rend la vue de la phase en cours et l’historique autorisé', async () => {
    const rig = await startedGame();
    const wolf = rig.clients[0] as Client;
    const fool = rig.clients[4] as Client;
    await wolf.chat('wolves', 'secret des loups');
    await fool.drop();
    await fool.resume();
    const welcomeAt = types(fool.messages).lastIndexOf('welcome');
    const after = fool.since(welcomeAt);
    expect(types(after)).toEqual(['welcome', 'lobby', 'state', 'chatHistory']);
    const state = fool.lastState;
    expect(state?.view).toEqual(viewFor(rig.game, fool.playerId ?? ''));
    expect(fool.of('chatHistory').at(-1)?.messages).toEqual([]);
    await wolf.drop();
    await wolf.resume();
    expect(
      wolf
        .of('chatHistory')
        .at(-1)
        ?.messages.map((m) => m.text),
    ).toEqual(['secret des loups']);
    expect(wolf.lastState?.view.you.role).toBe('MOON');
  });

  it('un joueur déconnecté reste dans la partie ; son vote manquant devient blanc', async () => {
    const rig = await startedGame();
    for (let i = 0; i < 20 && rig.game.phase.kind !== 'day'; i++) await rig.expire();
    expect(rig.game.phase.kind).toBe('day');
    const [p0, p1, p2, p3, p4, p5] = rig.seats;
    await p5.drop();
    expect(rig.state.members[5]?.connected).toBe(false);
    for (const voter of [p0, p1, p2, p3])
      await voter.send({ type: 'action', action: { kind: 'vote', target: p4.playerId } });
    // p4 n'a pas voté non plus ; p5 est parti : l'échéance tranche, p4 a 4 voix.
    expect(rig.game.phase.kind).toBe('day');
    await rig.expire();
    expect(rig.game.players.find((p) => p.id === p4.playerId)?.alive).toBe(false);
    expect(rig.game.players.find((p) => p.id === p5.playerId)?.alive).toBe(true);
    expect(rig.state.members.find((m) => m.id === p5.playerId)?.connected).toBe(false);
    await p5.resume();
    expect(p5.lastState?.view.you.alive).toBe(true);
  });

  it('refuse un jeton altéré, expiré, d’un autre salon, d’un autre secret ou illisible', async () => {
    const rig = await Rig.withPlayers(3);
    const [bob] = rig.seats;
    const token = bob.token ?? '';
    const [body = '', signature = ''] = token.split('.');
    const flip = (text: string) => (text.startsWith('A') ? 'B' : 'A') + text.slice(1);
    const other = createHmacSigner('un-tout-autre-secret-0123456789-xyz', rig.config.tokenTtlMs);
    const ghost = 'p_inconnu0000000000';
    const bad: Record<string, string> = {
      corps: `${flip(body)}.${signature}`,
      signature: `${body}.${flip(signature)}`,
      illisible: 'pas-un-jeton',
      autreSecret: await other.sign({ c: TEST_CODE, p: bob.playerId ?? '', iat: rig.clock.now }),
      autreSalon: await rig.signer.sign({ c: 'ZZZZZ', p: bob.playerId ?? '', iat: rig.clock.now }),
      inconnu: await rig.signer.sign({ c: TEST_CODE, p: ghost, iat: rig.clock.now }),
    };
    for (const [label, value] of Object.entries(bad)) {
      const probe = rig.newClient();
      await probe.open();
      await probe.send({ type: 'resume', token: value, ref: label });
      expect(probe.of('error'), label).toEqual([{ type: 'error', code: 'BAD_TOKEN', ref: label }]);
      await probe.send({ type: 'start' });
      expect(probe.lastError, label).toBe('NOT_AUTHENTICATED');
    }
    // Expiré : on avance l'horloge de plus que la durée de vie.
    rig.clock.advance(rig.config.tokenTtlMs + 1);
    const late = rig.newClient();
    await late.open();
    await late.send({ type: 'resume', token });
    expect(late.lastError).toBe('BAD_TOKEN');
    expect(rig.host.attachments.size).toBe(3);
  });

  it('une seconde connexion avec le même jeton remplace la première', async () => {
    const rig = await Rig.withPlayers(3);
    const [, bob] = rig.seats;
    const first = bob.connId;
    const twin = rig.newClient();
    twin.learn(bob.playerId ?? '', bob.token ?? '');
    await twin.resume();
    expect(bob.of('closed')).toEqual([{ type: 'closed', code: 'SESSION_REPLACED' }]);
    expect(bob.closeCodes).toEqual([closeCodeFor('SESSION_REPLACED')]);
    expect(rig.host.attachments.get(twin.connId)).toBe(bob.playerId);
    expect(rig.host.attachments.has(first)).toBe(false);
    // La fermeture tardive de l'ancienne connexion ne déconnecte pas le joueur repris.
    await bob.drop();
    expect(rig.state.members[1]?.connected).toBe(true);
    // Les messages suivants ne vont qu'à la nouvelle connexion.
    const before = bob.messages.length;
    await rig.clients[2]?.chat('public', 'coucou');
    expect(bob.messages.length).toBe(before);
    expect(twin.of('chat')).toHaveLength(1);
    // L'ancienne connexion ne peut plus rien faire.
    await rig.host.onMessage(first, '{"type":"chat","channel":"public","text":"fantôme"}');
    expect(rig.state.chat).toHaveLength(1);
  });

  it('le jeton est renouvelé passé la moitié de sa durée de vie, pas avant', async () => {
    const rig = await Rig.withPlayers(2);
    const [, bob] = rig.seats;
    const original = bob.token ?? '';
    await bob.drop();
    rig.clock.advance(rig.config.tokenTtlMs / 2 - 1);
    await bob.resume(original);
    expect(bob.of('welcome').at(-1)?.token).toBe(original);
    await bob.drop();
    rig.clock.advance(10);
    await bob.resume(original);
    const renewed = bob.of('welcome').at(-1)?.token ?? '';
    expect(renewed).not.toBe(original);
    const check = await rig.signer.verify(renewed, rig.clock.now, TEST_CODE);
    expect(check).toMatchObject({ ok: true, payload: { iat: rig.clock.now } });
    // Le jeton renouvelé est le seul à rester valable assez longtemps.
    rig.clock.advance(rig.config.tokenTtlMs - 100);
    await bob.drop();
    await bob.resume(renewed);
    expect(bob.lastError).toBeUndefined();
  });

  it('la déconnexion est annoncée aux autres et rien ne change si elle est répétée', async () => {
    const rig = await Rig.withPlayers(3);
    const [a, b] = rig.seats;
    await b.drop();
    expect(a.of('lobby').at(-1)?.players[1]?.connected).toBe(false);
    const state = rig.state;
    await rig.host.onClose(b.connIds[0] ?? '');
    expect(rig.state).toBe(state);
  });

  it('refuse les connexions d’un salon détruit', async () => {
    const rig = await Rig.withPlayers(1);
    await rig.clients[0]?.drop();
    rig.clock.advance(rig.config.lobbyIdleMs);
    await rig.host.onWake();
    expect(rig.host.state).toBeNull();
    const host = new RoomHost({
      storage: rig.storage,
      scheduler: rig.scheduler,
      connections: rig.connections,
      clock: rig.clock.read,
      rng: seededRng(1),
      signer: rig.signer,
      config: rig.config,
    });
    await expect(host.restore()).resolves.toBe('absent');
    const late = rig.newClient();
    await late.open();
    expect(late.of('closed')).toEqual([{ type: 'closed', code: 'ROOM_EXPIRED' }]);
  });
});
