import { createGameWithRoles, type PlayerId, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import {
  Rig,
  everyoneVotes,
  forcedRoles,
  setRoles,
  untilDay,
  type Client,
} from './testing/harness.js';

const CHOSEN: readonly RoleId[] = ['MOON', 'TEMPERANCE', 'FOOL', 'FOOL', 'FOOL', 'FOOL'];
const ANNUL = { type: 'action', action: { kind: 'day', targets: [], options: ['annul'] } } as const;

/** Un salon de 6 démarré avec les rôles choisis `CHOSEN` (distribution mélangée par la graine). */
async function chosenGame(seed = 1): Promise<Rig> {
  const rig = await Rig.withPlayers(6, { seed });
  await setRoles(rig.host0, CHOSEN);
  await rig.host0.send({ type: 'start' });
  expect(rig.state.status).toBe('playing');
  return rig;
}

function holder(rig: Rig, role: RoleId): Client {
  const id = rig.game.players.find((p) => p.role === role)?.id;
  const client = rig.clients.find((c) => c.playerId === id);
  if (client === undefined) throw new Error(`personne n'a ${role}`);
  return client;
}

const roleState = (rig: Rig, id: PlayerId | null): Record<string, unknown> =>
  rig.game.players.find((p) => p.id === id)?.roleState ?? {};

describe('action de jour relayée', () => {
  it("pose annulRound, ne notifie que l'acteur, sans toucher au minuteur ni au vote", async () => {
    const rig = await chosenGame();
    await untilDay(rig);
    const tem = holder(rig, 'TEMPERANCE');
    const before = rig.state;
    const counts = rig.clients.map((c) => c.messages.length);
    const round = rig.game.round;

    await tem.send(ANNUL);

    expect(tem.errors).toEqual([]);
    expect(roleState(rig, tem.playerId)['annulRound']).toBe(round);
    expect(rig.state.deadline).toBe(before.deadline);
    expect(rig.state.timerKey).toBe(before.timerKey);
    expect(rig.game.phase.kind).toBe('day');
    expect(rig.game.log.some((e) => e.event.kind === 'sentenceLifted')).toBe(false);
    const received = rig.clients.filter((c, i) => c.messages.length > (counts[i] ?? 0));
    expect(received).toEqual([tem]);
    expect(tem.since(counts[rig.clients.indexOf(tem)] ?? 0).map((m) => m.type)).toEqual(['state']);
  });

  it('lève la sentence quand le village condamne : événement public, personne ne meurt', async () => {
    const rig = await chosenGame();
    await untilDay(rig);
    const tem = holder(rig, 'TEMPERANCE');
    await tem.send(ANNUL);
    const target = rig.clients.find((c) => c !== tem);
    await everyoneVotes(rig, target);
    expect(rig.game.log.filter((e) => e.event.kind === 'sentenceLifted')).toHaveLength(1);
    expect(rig.game.players.every((p) => p.alive)).toBe(true);
    expect(roleState(rig, tem.playerId)['annulUsed']).toBe(true);
  });

  it('refuse un second usage avec ABILITY_SPENT', async () => {
    const rig = await chosenGame();
    await untilDay(rig);
    const tem = holder(rig, 'TEMPERANCE');
    await tem.send(ANNUL);
    await everyoneVotes(
      rig,
      rig.clients.find((c) => c !== tem),
    );
    await untilDay(rig);
    await tem.send({ ...ANNUL, action: { ...ANNUL.action }, ref: 'again' });
    expect(tem.lastError).toBe('ABILITY_SPENT');
    expect(tem.of('error').at(-1)?.ref).toBe('again');
  });
});

describe('action de jour refusée', () => {
  it('GAME_NOT_STARTED au salon', async () => {
    const rig = await Rig.withPlayers(6);
    await rig.host0.send({ ...ANNUL, ref: 'r' });
    expect(rig.host0.errors).toEqual(['GAME_NOT_STARTED']);
    expect(rig.host0.of('error')[0]?.ref).toBe('r');
  });

  it('NOT_A_PLAYER pour un membre hors partie', async () => {
    const rig = await Rig.withPlayers(7, {
      createGameFn: (ids) =>
        createGameWithRoles(ids.slice(0, 6).map((id, i) => ({ id, role: CHOSEN[i] ?? 'FOOL' }))),
    });
    await rig.host0.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
    await rig.seats[6].send(ANNUL);
    expect(rig.seats[6].errors).toEqual(['NOT_A_PLAYER']);
  });

  it('WRONG_PHASE la nuit', async () => {
    const rig = await chosenGame();
    expect(rig.game.phase.kind).toBe('night');
    const before = rig.state;
    await holder(rig, 'TEMPERANCE').send(ANNUL);
    expect(holder(rig, 'TEMPERANCE').lastError).toBe('WRONG_PHASE');
    expect(rig.state).toBe(before);
  });

  it('PLAYER_DEAD pour un joueur mort', async () => {
    const rig = await Rig.withPlayers(6, { createGameFn: forcedRoles(CHOSEN) });
    await rig.host0.send({ type: 'start' });
    // P0 est La Lune, P1 La Tempérance : la Lune la tue.
    await rig.seats[0].send({
      type: 'action',
      action: { kind: 'night', targets: [rig.seats[1].playerId] },
    });
    await untilDay(rig);
    expect(rig.game.players.find((p) => p.id === rig.seats[1].playerId)?.alive).toBe(false);
    await rig.seats[1].send(ANNUL);
    expect(rig.seats[1].lastError).toBe('PLAYER_DEAD');
  });

  it('NOT_YOUR_TURN pour un rôle sans pouvoir de jour', async () => {
    const rig = await chosenGame();
    await untilDay(rig);
    const fool = holder(rig, 'FOOL');
    await fool.send(ANNUL);
    expect(fool.lastError).toBe('NOT_YOUR_TURN');
  });

  it('INVALID_CHOICE et INVALID_TARGET', async () => {
    const rig = await chosenGame();
    await untilDay(rig);
    const tem = holder(rig, 'TEMPERANCE');
    const before = rig.state;
    await tem.send({ type: 'action', action: { kind: 'day', targets: [] } });
    await tem.send({ type: 'action', action: { kind: 'day', targets: [], options: ['autre'] } });
    const other = rig.clients.find((c) => c !== tem)?.playerId;
    await tem.send({
      type: 'action',
      action: { kind: 'day', targets: [other], options: ['annul'] },
    });
    expect(tem.errors).toEqual(['INVALID_CHOICE', 'INVALID_CHOICE', 'INVALID_TARGET']);
    expect(rig.state).toBe(before);
  });
});
