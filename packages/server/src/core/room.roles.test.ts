import { ROLE_IDS, compositionFor, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { handle } from './room.js';
import { seededRng } from './testing/seeded-rng.js';
import { ROLES_6_NEW, T0, Rig, playToEnd, setRoles, startedGame } from './testing/harness.js';

const sortedLikeRegistry = (roles: readonly RoleId[]): RoleId[] =>
  ROLE_IDS.flatMap((id) => roles.filter((r) => r === id));

const lobbyRoles = (rig: Rig, index: number): unknown =>
  rig.seats[index]?.of('lobby').at(-1)?.roles;

const assigned = (rig: Rig): RoleId[] => rig.game.players.map((p) => p.role);

describe('setRoles : refus', () => {
  it("refuse un non-hôte avec NOT_HOST, même référence d'état", async () => {
    const rig = await Rig.withPlayers(6);
    const before = rig.state;
    await setRoles(rig.seats[1], ROLES_6_NEW, 'r1');
    expect(rig.seats[1].errors).toEqual(['NOT_HOST']);
    expect(rig.seats[1].of('error')[0]?.ref).toBe('r1');
    expect(rig.state).toBe(before);
  });

  it('refuse en partie avec GAME_ALREADY_STARTED', async () => {
    const rig = await startedGame();
    const before = rig.state;
    await setRoles(rig.host0, ROLES_6_NEW);
    expect(rig.host0.lastError).toBe('GAME_ALREADY_STARTED');
    expect(rig.state).toBe(before);
  });

  it('refuse en fin de partie avec GAME_ALREADY_STARTED', async () => {
    const rig = await startedGame();
    await playToEnd(rig, rig.clients, { seed: 2 });
    expect(rig.state.status).toBe('ended');
    await setRoles(rig.host0, ROLES_6_NEW);
    expect(rig.host0.lastError).toBe('GAME_ALREADY_STARTED');
  });

  it('refuse une liste trop courte avec BAD_PLAYER_COUNT', async () => {
    const rig = await Rig.withPlayers(6);
    const before = rig.state;
    await setRoles(rig.host0, ROLES_6_NEW.slice(0, 5));
    await setRoles(rig.host0, []);
    expect(rig.host0.errors).toEqual(['BAD_PLAYER_COUNT', 'BAD_PLAYER_COUNT']);
    expect(rig.state).toBe(before);
  });

  it('refuse une liste trop longue avec BAD_PLAYER_COUNT', async () => {
    const rig = await Rig.withPlayers(6, { config: { maxPlayers: 7 } });
    const before = rig.state;
    await setRoles(rig.host0, [...ROLES_6_NEW, 'FOOL', 'FOOL']);
    expect(rig.host0.errors).toEqual(['BAD_PLAYER_COUNT']);
    expect(rig.state).toBe(before);
  });

  it.each([
    ['identifiant inconnu', ['MOON', 'TEMPERANCE', 'EMPEROR', 'DEVIL', 'FOOL', 'NOPE']],
    ['deux Papesses', ['MOON', 'PRIESTESS', 'PRIESTESS', 'FOOL', 'FOOL', 'FOOL']],
    ['six Mats (village gagne)', ['FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL']],
    ['Magicien seul côté loups', ['MAGICIAN', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL']],
    ['six Lunes (loups gagnent)', ['MOON', 'MOON', 'MOON', 'MOON', 'MOON', 'MOON']],
  ])('refuse %s avec INVALID_COMPOSITION', async (_nom, roles) => {
    const rig = await Rig.withPlayers(6);
    const before = rig.state;
    await setRoles(rig.host0, roles, 'x');
    expect(rig.host0.errors).toEqual(['INVALID_COMPOSITION']);
    expect(rig.host0.of('error')[0]?.ref).toBe('x');
    expect(rig.state).toBe(before);
    expect(rig.state.roles ?? null).toBeNull();
  });

  it('accepte le Diable comme seule menace', async () => {
    const rig = await Rig.withPlayers(6);
    await setRoles(rig.host0, ['DEVIL', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL']);
    expect(rig.host0.errors).toEqual([]);
    expect(rig.state.roles).toEqual(
      ['FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'DEVIL'].sort(
        (a, b) => ROLE_IDS.indexOf(a as RoleId) - ROLE_IDS.indexOf(b as RoleId),
      ),
    );
  });
});

describe('setRoles : diffusion', () => {
  it("diffuse la liste triée dans l'ordre du registre à chaque connecté", async () => {
    const rig = await Rig.withPlayers(6);
    const shuffled: RoleId[] = ['FOOL', 'DEVIL', 'MOON', 'FOOL', 'EMPEROR', 'TEMPERANCE'];
    await setRoles(rig.host0, shuffled);
    const expected = sortedLikeRegistry(shuffled);
    for (let i = 0; i < 6; i++) expect(lobbyRoles(rig, i)).toEqual(expected);
    expect(rig.state.roles).toEqual(expected);
  });

  it('sans choix, lobby.roles vaut null', async () => {
    const rig = await Rig.withPlayers(6);
    for (let i = 0; i < 6; i++) expect(lobbyRoles(rig, i)).toBeNull();
  });

  it('null efface et rediffuse ; null répété ne diffuse rien', async () => {
    const rig = await Rig.withPlayers(6);
    await setRoles(rig.host0, ROLES_6_NEW);
    await setRoles(rig.host0, null);
    expect(rig.state.roles).toBeNull();
    for (let i = 0; i < 6; i++) expect(lobbyRoles(rig, i)).toBeNull();
    const before = rig.state;
    const count = rig.seats[1].messages.length;
    await setRoles(rig.host0, null);
    expect(rig.state).toBe(before);
    expect(rig.seats[1].messages.length).toBe(count);
  });

  it('un choix identique ne diffuse rien et garde la référence', async () => {
    const rig = await Rig.withPlayers(6);
    await setRoles(rig.host0, ROLES_6_NEW);
    const before = rig.state;
    const counts = rig.seats.slice(0, 6).map((c) => c.messages.length);
    await setRoles(rig.host0, [...ROLES_6_NEW].reverse());
    expect(rig.state).toBe(before);
    expect(rig.seats.slice(0, 6).map((c) => c.messages.length)).toEqual(counts);
  });
});

describe('start avec des rôles choisis', () => {
  it('refuse BAD_PLAYER_COUNT si les connectés diffèrent de la liste', async () => {
    const rig = await Rig.withPlayers(7);
    await setRoles(rig.host0, ROLES_6_NEW);
    await rig.host0.send({ type: 'start', ref: 's' });
    expect(rig.host0.lastError).toBe('BAD_PLAYER_COUNT');
    expect(rig.state.status).toBe('lobby');
    await rig.seats[6].drop();
    await rig.host0.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
  });

  it('distribue exactement le multiensemble choisi', async () => {
    const rig = await Rig.withPlayers(6);
    await setRoles(rig.host0, ROLES_6_NEW);
    await rig.host0.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
    expect(assigned(rig).sort()).toEqual([...ROLES_6_NEW].sort());
  });

  it("l'emporte sur createGameFn", async () => {
    const rig = await Rig.withPlayers(6, {
      createGameFn: () => {
        throw new Error('ne doit pas être appelé');
      },
    });
    await setRoles(rig.host0, ROLES_6_NEW);
    await rig.host0.send({ type: 'start' });
    expect(rig.state.status).toBe('playing');
  });

  it("mélange selon la graine, et pas dans l'ordre de la liste", async () => {
    const seen = new Set<string>();
    let sameAsList = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const rig = await Rig.withPlayers(6, { seed });
      await setRoles(rig.host0, ROLES_6_NEW);
      await rig.host0.send({ type: 'start' });
      const roles = assigned(rig);
      seen.add(roles.join());
      if (roles.join() === sortedLikeRegistry(ROLES_6_NEW).join()) sameAsList++;
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(sameAsList).toBeLessThan(6);
  });

  it('un même seed donne la même affectation', async () => {
    const run = async (): Promise<string> => {
      const rig = await Rig.withPlayers(6, { seed: 9 });
      await setRoles(rig.host0, ROLES_6_NEW);
      await rig.host0.send({ type: 'start' });
      return assigned(rig).join();
    };
    expect(await run()).toBe(await run());
  });

  it('sans choix ou après null, la composition par défaut est inchangée', async () => {
    const plain = await Rig.withPlayers(6, { seed: 3 });
    await plain.host0.send({ type: 'start' });
    const cleared = await Rig.withPlayers(6, { seed: 3 });
    await setRoles(cleared.host0, ROLES_6_NEW);
    await setRoles(cleared.host0, null);
    await cleared.host0.send({ type: 'start' });
    expect(assigned(plain).sort()).toEqual([...(compositionFor(6) ?? [])].sort());
    expect(assigned(cleared)).toEqual(assigned(plain));
  });
});

describe('persistance du choix', () => {
  it("survit à join, leave, kick et changement d'hôte", async () => {
    const rig = await Rig.withPlayers(7);
    await setRoles(rig.host0, ROLES_6_NEW);
    const expected = sortedLikeRegistry(ROLES_6_NEW);
    await rig.fill(1);
    expect(rig.state.roles).toEqual(expected);
    await rig.seats[7].send({ type: 'leave' });
    expect(rig.state.roles).toEqual(expected);
    await rig.host0.send({ type: 'kick', playerId: rig.seats[6].playerId });
    expect(rig.state.roles).toEqual(expected);
    await rig.host0.drop();
    expect(rig.state.hostId).toBe(rig.seats[1].playerId);
    expect(rig.state.roles).toEqual(expected);
    expect(lobbyRoles(rig, 1)).toEqual(expected);
  });

  it('est visible pendant et après la partie, et survit à playAgain', async () => {
    const rig = await Rig.withPlayers(6);
    await setRoles(rig.host0, ROLES_6_NEW);
    const expected = sortedLikeRegistry(ROLES_6_NEW);
    await rig.host0.send({ type: 'start' });
    expect(lobbyRoles(rig, 2)).toEqual(expected);
    expect(rig.state.roles).toEqual(expected);
    await playToEnd(rig, rig.clients, { seed: 2 });
    expect(rig.state.status).toBe('ended');
    expect(rig.state.roles).toEqual(expected);
    await rig.host0.send({ type: 'playAgain' });
    expect(rig.state.status).toBe('lobby');
    expect(rig.state.roles).toEqual(expected);
    expect(lobbyRoles(rig, 3)).toEqual(expected);
  });

  it('un ancien instantané sans le champ se lit comme null', async () => {
    const rig = await Rig.withPlayers(6);
    const { roles, ...old } = rig.state;
    expect(roles).toBeNull();
    const next = handle(old, { type: 'tick', now: T0 }, { rng: seededRng(1), config: rig.config });
    expect(next.effects).toEqual([]);
    expect(next.state.roles ?? null).toBeNull();
  });
});
