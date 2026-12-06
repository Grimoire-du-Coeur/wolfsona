// Hôte : minuteurs (horloge injectée), cadence des envois, chat.
import type { RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { Client, everyoneVotes, Rig, startedGame, T0, untilDay } from './testing/harness.js';

const ONE_WOLF: readonly RoleId[] = ['MOON', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL'];
const WITH_TOWER: readonly RoleId[] = [
  'MOON',
  'MOON',
  'PRIESTESS',
  'DEATH',
  'TOWER',
  'FOOL',
  'FOOL',
];
const SHORT = { nightStepMs: 5000, dayMs: 7000, deathActionMs: 3000 };

const seats = (rig: Rig): Client[] => rig.clients;
const id = (client: Client | undefined): string => client?.playerId ?? '';

describe('minuteurs', () => {
  it('les durées viennent de la configuration injectée', async () => {
    const rig = await startedGame(WITH_TOWER, { config: SHORT });
    expect(rig.state.deadline).toBe(T0 + SHORT.nightStepMs);
    expect(rig.scheduler.current).toBe(T0 + SHORT.nightStepMs);
    await untilDay(rig);
    expect(rig.state.deadline).toBe(rig.clock.now + SHORT.dayMs);
    await everyoneVotes(rig, seats(rig)[4]);
    expect(rig.game.phase.kind).toBe('deathTriggers');
    expect(rig.state.deadline).toBe(rig.clock.now + SHORT.deathActionMs);
    // La mort d'un pouvoir est publique : tous les vivants voient l'échéance.
    for (const c of seats(rig).filter((s) => s.view?.you.alive === true)) {
      expect(c.lastState?.deadline).toBe(rig.state.deadline);
    }
    // La Tour ne tire pas : l'échéance passe la main (nuit suivante, durée de nuit).
    await rig.expire();
    expect(rig.game.phase.kind).toBe('night');
    expect(rig.state.deadline).toBe(rig.clock.now + SHORT.nightStepMs);
  });

  it('l’expiration envoie un timeout : l’étape de nuit se résout et l’échéance est réarmée', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    const first = rig.state.deadline ?? 0;
    const key = rig.state.timerKey;
    await rig.expire();
    expect(rig.state.timerKey).not.toBe(key);
    expect(rig.state.deadline).toBe(first + SHORT.nightStepMs);
    expect(rig.scheduler.current).toBe(rig.state.deadline);
    expect(rig.game.phase).toMatchObject({ kind: 'night', step: 1 });
  });

  it('un réveil prématuré ne fait rien (état, envois, sauvegardes) mais réarme le réveil', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    const state = rig.state;
    const sent = rig.allMessages.length;
    const saves = rig.storage.saves;
    rig.clock.set((state.deadline ?? 0) - 1);
    await rig.host.onWake();
    expect(rig.state).toBe(state);
    expect(rig.allMessages).toHaveLength(sent);
    expect(rig.storage.saves).toBe(saves);
    expect(rig.scheduler.calls.at(-1)).toBe(state.wakeAt);
    expect(rig.scheduler.calls.filter((w) => w === state.wakeAt).length).toBeGreaterThan(1);
  });

  it('un vote, même modifié, ne repousse pas l’échéance du jour', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    await untilDay(rig);
    const deadline = rig.state.deadline;
    const key = rig.state.timerKey;
    const [p0, p1, p2] = rig.seats;
    rig.clock.advance(1000);
    await p0.send({ type: 'action', action: { kind: 'vote', target: id(p1) } });
    rig.clock.advance(1000);
    await p0.send({ type: 'action', action: { kind: 'vote', target: id(p2) } });
    expect(rig.game.phase).toMatchObject({ kind: 'day', votes: { [id(p0)]: id(p2) } });
    expect(rig.state.deadline).toBe(deadline);
    expect(rig.state.timerKey).toBe(key);
    expect(rig.scheduler.current).toBe(deadline);
  });

  it('un réveil tardif ne résout qu’une étape et réarme depuis maintenant', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    rig.clock.set(T0 + 10 * SHORT.nightStepMs);
    await rig.host.onWake();
    expect(rig.game.phase).toMatchObject({ kind: 'night', step: 1 });
    expect(rig.state.deadline).toBe(rig.clock.now + SHORT.nightStepMs);
  });

  it('aucune échéance en fin de partie ; le salon expire ensuite', async () => {
    const rig = await startedGame(ONE_WOLF, { config: SHORT });
    await untilDay(rig);
    await everyoneVotes(rig, seats(rig)[0]);
    expect(rig.state.status).toBe('ended');
    expect(rig.state.deadline).toBeNull();
    expect(rig.state.timerKey).toBeNull();
    const endedAt = rig.state.endedAt ?? 0;
    expect(rig.state.wakeAt).toBe(endedAt + rig.config.endedTtlMs);
    expect(rig.scheduler.current).toBe(rig.state.wakeAt);
    for (const c of seats(rig)) {
      expect(c.lastState).toMatchObject({ deadline: null, view: { phase: 'ended' } });
    }
    const state = rig.state;
    await rig.host.onWake();
    expect(rig.state).toBe(state);
    // Tout le monde, mort compris, peut écrire en public après la partie.
    await seats(rig)[0]?.chat('public', 'gg');
    for (const c of seats(rig)) expect(c.of('chat').at(-1)?.message.text).toBe('gg');
  });

  it('un réveil qui échoue à réarmer est retenté trois fois, puis à l’événement suivant', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    // Un échec isolé est rattrapé dans le même événement (3 tentatives immédiates).
    rig.scheduler.failNext = true;
    await rig.expire();
    expect(rig.scheduler.current).toBe(rig.state.wakeAt);
    // Un échec persistant laisse le réveil non armé ; l'événement suivant le retente.
    rig.scheduler.failAlways = true;
    const before = rig.scheduler.calls.length;
    await rig.expire();
    expect(rig.scheduler.calls).toHaveLength(before);
    expect(rig.host.wakeArmed).toBe(false);
    expect(rig.state.timerKey).not.toBeNull();
    rig.scheduler.failAlways = false;
    await seats(rig)[1]?.chat('wolves', 'x');
    expect(rig.host.wakeArmed).toBe(true);
    expect(rig.scheduler.current).toBe(rig.state.wakeAt);
  });
});

describe('cadence nocturne', () => {
  it('une étape qui se résout ne dérange que les joueurs dont la vue change', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    const [p0, p1, p2, p3, p4, p5] = rig.seats;
    // Au lancement : l'échéance de nuit n'est communiquée qu'aux loups, dont c'est le tour.
    for (const c of [p0, p1]) expect(c.lastState).toMatchObject({ view: { yourTurn: true } });
    for (const c of [p0, p1]) expect(c.lastState?.deadline).toBe(rig.state.deadline);
    for (const c of [p2, p3, p4, p5]) expect(c.lastState).toMatchObject({ deadline: null });

    // Un loup se décide : seul son allié voit le changement.
    let mark = seats(rig).map((c) => c.messages.length);
    await p0.send({ type: 'action', action: { kind: 'night', targets: [id(p4)] } });
    const grown = seats(rig).map((c, i) => c.messages.length - (mark[i] ?? 0));
    expect(grown).toEqual([0, 1, 0, 0, 0, 0]);

    // La Lune est résolue : La Papesse prend la main, les loups passent la main.
    mark = seats(rig).map((c) => c.messages.length);
    await p1.send({ type: 'action', action: { kind: 'night', targets: [id(p4)] } });
    for (const c of [p3, p4, p5]) expect(c.since(mark[seats(rig).indexOf(c)] ?? 0)).toEqual([]);
    expect(p2.since(mark[2] ?? 0).map((m) => m.type)).toEqual(['state']);
    expect(p2.lastState).toMatchObject({ view: { yourTurn: true }, deadline: rig.state.deadline });
    for (const c of [p0, p1]) {
      expect(c.since(mark[seats(rig).indexOf(c)] ?? 0)).toHaveLength(1);
      expect(c.lastState).toMatchObject({ deadline: null, view: { yourTurn: false } });
    }

    // La Papesse expire : La Mort prend la main ; les autres ne reçoivent rien.
    mark = seats(rig).map((c) => c.messages.length);
    await rig.expire();
    for (const c of [p0, p1, p4, p5]) expect(c.since(mark[seats(rig).indexOf(c)] ?? 0)).toEqual([]);
    expect(p3.since(mark[3] ?? 0)).toHaveLength(1);
    expect(p3.lastState).toMatchObject({ view: { yourTurn: true }, deadline: rig.state.deadline });
    expect(p2.lastState).toMatchObject({ deadline: null, view: { yourTurn: false } });

    // L'aube : le jour est public, tous les vivants reçoivent l'échéance.
    await rig.expire();
    for (const c of seats(rig).filter((s) => s.view?.you.alive === true)) {
      expect(c.lastState).toMatchObject({ view: { phase: 'day' }, deadline: rig.state.deadline });
    }
    expect(rig.state.deadline).not.toBeNull();
  });
});

describe('chat', () => {
  it('canaux, droits et historique, de la première nuit à la mort d’un loup', async () => {
    const rig = await startedGame();
    const [p0, p1, p2, p3, p4, p5] = rig.seats;
    const delivered = (c: Client, from: number) =>
      c.since(from).flatMap((m) => (m.type === 'chat' ? [m.message.text] : []));
    const marks = () => seats(rig).map((c) => c.messages.length);
    const heard = (mark: number[]) => seats(rig).map((c, i) => delivered(c, mark[i] ?? 0));

    // Nuit 1 : le public est fermé, les loups seuls entendent les loups.
    await p0.chat('public', 'a');
    expect(p0.lastError).toBe('CHAT_CLOSED');
    await p2.chat('wolves', 'a');
    expect(p2.lastError).toBe('CHAT_FORBIDDEN');
    await p4.chat('dead', 'a');
    expect(p4.lastError).toBe('CHAT_FORBIDDEN');
    let mark = marks();
    await p0.chat('wolves', 'on mord P4');
    expect(heard(mark)).toEqual([['on mord P4'], ['on mord P4'], [], [], [], []]);

    // Les loups choisissent P4 ; La Papesse et La Mort passent ; l'aube emporte P4.
    await p0.send({ type: 'action', action: { kind: 'night', targets: [id(p4)] } });
    await p1.send({ type: 'action', action: { kind: 'night', targets: [id(p4)] } });
    await untilDay(rig);
    expect(rig.game.players.find((p) => p.id === id(p4))?.alive).toBe(false);

    // Jour 1 : les loups sont muets ; le mort n'écrit que chez les morts, seul.
    await p0.chat('wolves', 'a');
    expect(p0.lastError).toBe('CHAT_CLOSED');
    await p2.chat('wolves', 'a');
    expect(p2.lastError).toBe('CHAT_FORBIDDEN');
    await p4.chat('public', 'a');
    expect(p4.lastError).toBe('CHAT_FORBIDDEN');
    await p2.chat('dead', 'a');
    expect(p2.lastError).toBe('CHAT_FORBIDDEN');
    mark = marks();
    await p4.chat('dead', 'je suis mort');
    expect(heard(mark)).toEqual([[], [], [], [], ['je suis mort'], []]);
    // Le mort lit le public.
    mark = marks();
    await p2.chat('public', 'salut');
    expect(heard(mark).map((h) => h.length)).toEqual([1, 1, 1, 1, 1, 1]);
    // Texte vide, trop long, ou énorme.
    await p2.chat('public', '  \n ');
    await p2.chat('public', 'x'.repeat(501));
    expect(p2.errors.slice(-2)).toEqual(['TEXT_INVALID', 'TEXT_INVALID']);
    mark = marks();
    await p2.chat('public', 'x'.repeat(500));
    expect(heard(mark)[0]?.[0]).toHaveLength(500);
    await p2.chat('public', 'x'.repeat(2001));
    expect(p2.lastError).toBe('BAD_MESSAGE');

    // Jour 1 : on élimine P5 ; nuit 2 : les morts se parlent entre eux.
    await everyoneVotes(rig, p5);
    expect(rig.game.phase.kind).toBe('night');
    mark = marks();
    await p4.chat('dead', 'entre morts');
    expect(heard(mark)).toEqual([[], [], [], [], ['entre morts'], ['entre morts']]);
    mark = marks();
    await p1.chat('wolves', 'avant la mort');
    expect(heard(mark).map((h) => h.length)).toEqual([1, 1, 0, 0, 0, 0]);

    // Nuit 2 sans victime, jour 2 : on élimine P0 (un loup).
    await untilDay(rig);
    await everyoneVotes(rig, p0);
    expect(rig.game.players.find((p) => p.id === id(p0))?.alive).toBe(false);
    expect(rig.game.phase.kind).toBe('night');

    // Nuit 3 : un loup mort n'écrit plus ni ne reçoit les messages des loups.
    await p0.chat('wolves', 'depuis la tombe');
    expect(p0.lastError).toBe('CHAT_FORBIDDEN');
    mark = marks();
    await p1.chat('wolves', 'seul');
    expect(heard(mark)).toEqual([[], ['seul'], [], [], [], []]);

    // Rejeu d'historique : le loup mort retrouve ce qu'il a eu le droit de lire, rien de plus.
    await p0.drop();
    await p0.resume();
    const history = p0
      .of('chatHistory')
      .at(-1)
      ?.messages.map((m) => m.text);
    expect(history).toEqual(['on mord P4', 'salut', 'x'.repeat(500), 'avant la mort']);
    // Un non-loup ne voit jamais les messages des loups.
    await p2.drop();
    await p2.resume();
    expect(
      p2
        .of('chatHistory')
        .at(-1)
        ?.messages.map((m) => m.channel),
    ).toEqual(['public', 'public']);
    // Les morts retrouvent le canal des morts.
    await p4.drop();
    await p4.resume();
    expect(
      p4
        .of('chatHistory')
        .at(-1)
        ?.messages.filter((m) => m.channel === 'dead')
        .map((m) => m.text),
    ).toEqual(['je suis mort', 'entre morts']);
    expect(p3.view?.you.alive).toBe(true);
  });

  it('en salle d’attente seul le public est ouvert', async () => {
    const rig = await Rig.withPlayers(2);
    const [a, b] = rig.seats;
    await a.chat('public', 'bonjour');
    await a.chat('wolves', 'x');
    await a.chat('dead', 'x');
    expect(a.errors).toEqual(['CHAT_CLOSED', 'CHAT_CLOSED']);
    expect(b.of('chat')[0]?.message).toMatchObject({
      text: 'bonjour',
      name: 'P0',
      channel: 'public',
    });
  });
});
