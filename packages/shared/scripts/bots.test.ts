import {
  ROLE_IDS,
  apply,
  createGameWithRoles,
  viewFor,
  type Action,
  type GameState,
  type PlayerView,
  type RoleId,
} from '@wolfsona/shared';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { BOTS, botFor } from './bots.js';
import { seededRng } from './rng.js';
import type { Bot, BotMemory } from './types.js';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Partie à 8 : le rôle testé en p0, deux Lunes (trois si c'est lui), le reste en Mats. */
function start(role: RoleId): GameState {
  const roles: RoleId[] = role === 'MOON' ? ['MOON', 'MOON', 'MOON'] : [role, 'MOON', 'MOON'];
  while (roles.length < 8) roles.push('FOOL');
  const result = createGameWithRoles(roles.map((r, i) => ({ id: `p${String(i)}`, role: r })));
  if (!result.ok) throw new Error(`création refusée : ${result.code}`);
  return result.state;
}

function send(state: GameState, action: Action, seed = 1): GameState {
  const result = apply(state, action, seededRng(seed));
  if (!result.ok) throw new Error(`${action.type} refusé : ${result.code}`);
  return result.state;
}

function viewOf(state: GameState, id: string): PlayerView {
  const view = viewFor(state, id);
  if (view === null) throw new Error(`joueur inconnu : ${id}`);
  return view;
}

function stepRole(state: GameState): RoleId | undefined {
  return state.phase.kind === 'night' ? state.phase.order[state.phase.step] : undefined;
}

/** Un Mat vivant, autre que `except` : la victime désignée par les Lunes. */
function prey(state: GameState, except: string): string {
  const fool = state.players.find((p) => p.alive && p.role === 'FOOL' && p.id !== except);
  if (fool === undefined) throw new Error('plus de Mat vivant');
  return fool.id;
}

type Stop = (state: GameState, view: PlayerView) => boolean;

/**
 * Joue la partie (Lunes qui frappent `victim`, jour sans élimination, tirs ignorés) jusqu'à ce que
 * `stop` soit vrai pour la vue de `id`.
 */
function drive(
  from: GameState,
  id: string,
  stop: Stop,
  victim: (state: GameState) => string | null = () => null,
): GameState {
  let state = from;
  for (let i = 0; i < 200; i++) {
    const view = viewOf(state, id);
    if (stop(state, view)) return state;
    const phase = state.phase;
    if (phase.kind === 'ended') throw new Error('partie terminée avant le moment voulu');
    if (phase.kind === 'night' && stepRole(state) === 'MOON') {
      const target = victim(state);
      const wolf = state.players.find((p) => p.alive && p.role === 'MOON');
      if (target !== null && wolf !== undefined) {
        for (const p of state.players.filter((q) => q.alive && q.role === 'MOON')) {
          state = send(state, { type: 'night', playerId: p.id, targets: [target] });
        }
        continue;
      }
    }
    if (phase.kind === 'day') {
      for (const p of state.players.filter((q) => q.alive)) {
        state = send(state, { type: 'vote', playerId: p.id, target: null });
      }
      continue;
    }
    state = send(state, { type: 'timeout' });
  }
  throw new Error('moment voulu jamais atteint');
}

const myTurnAtNight: Stop = (_s, v) => v.phase === 'night' && v.yourTurn;
const isDay: Stop = (_s, v) => v.phase === 'day';
const vs = (state: GameState) => prey(state, 'p0');

const NIGHT_ROLES: readonly RoleId[] = [
  'MOON',
  'MAGICIAN',
  'PRIESTESS',
  'EMPRESS',
  'HIEROPHANT',
  'LOVERS',
  'HERMIT',
  'FORTUNE',
  'DEATH',
  'DEVIL',
  'SUN',
];

describe('registre des robots', () => {
  it('fournit un robot pour chaque rôle', () => {
    expect(Object.keys(BOTS).sort()).toEqual([...ROLE_IDS].sort());
    for (const role of ROLE_IDS) expect(botFor(role)).toBe(BOTS[role]);
  });

  it('ne reçoit que la vue d’un joueur, jamais l’état de la partie', () => {
    expectTypeOf<Parameters<Bot>[0]>().toEqualTypeOf<PlayerView>();
    expectTypeOf<Parameters<Bot>[0]>().not.toEqualTypeOf<GameState>();
    expectTypeOf<Parameters<Bot>[3]>().toEqualTypeOf<BotMemory>();
  });
});

describe('vote', () => {
  it.each(ROLE_IDS)('%s : un bulletin valide pour le moteur', (role) => {
    const state = drive(start(role), 'p0', isDay);
    for (const seed of SEEDS) {
      const action = botFor(role)(viewOf(state, 'p0'), 'vote', seededRng(seed), new Map());
      expect(action).not.toBeNull();
      expect(action?.type).toBe('vote');
      expect(apply(state, action as Action, seededRng(1)).ok).toBe(true);
    }
  });

  it('les Lunes ne votent jamais contre la meute', () => {
    const state = drive(start('MOON'), 'p0', isDay);
    for (const seed of SEEDS) {
      const action = botFor('MOON')(viewOf(state, 'p0'), 'vote', seededRng(seed), new Map());
      expect(action).toMatchObject({ type: 'vote' });
      const target = action?.type === 'vote' ? action.target : null;
      expect(['p1', 'p2']).not.toContain(target);
    }
  });

  it('vote pour un joueur su loup (Papesse)', () => {
    let state = start('PRIESTESS');
    state = drive(state, 'p0', myTurnAtNight);
    state = send(state, { type: 'night', playerId: 'p0', targets: ['p1'] });
    state = drive(state, 'p0', isDay);
    for (const seed of SEEDS) {
      const action = botFor('PRIESTESS')(viewOf(state, 'p0'), 'vote', seededRng(seed), new Map());
      expect(action).toEqual({ type: 'vote', playerId: 'p0', target: 'p1' });
    }
  });

  it('s’abstient sans aucun suspect, hors de son tour ou une fois mort', () => {
    const state = drive(start('FOOL'), 'p0', isDay);
    const view = viewOf(state, 'p0');
    const alone = { ...view, players: view.players.filter((p) => p.id === 'p0') };
    expect(botFor('FOOL')(alone, 'vote', seededRng(1), new Map())).toBeNull();
    const night = viewOf(start('FOOL'), 'p0');
    expect(botFor('FOOL')(night, 'vote', seededRng(1), new Map())).toBeNull();
    const dead = { ...view, you: { ...view.you, alive: false } };
    expect(botFor('FOOL')(dead, 'vote', seededRng(1), new Map())).toBeNull();
  });

  it('un robot ignore une vue qui n’est pas celle de son rôle', () => {
    const state = drive(start('FOOL'), 'p0', isDay);
    expect(botFor('MOON')(viewOf(state, 'p0'), 'vote', seededRng(1), new Map())).toBeNull();
  });
});

describe('pouvoirs de nuit', () => {
  it.each(NIGHT_ROLES)('%s : action valide pour le moteur', (role) => {
    const state = drive(start(role), 'p0', myTurnAtNight, vs);
    for (const seed of SEEDS) {
      const action = botFor(role)(viewOf(state, 'p0'), 'night', seededRng(seed), new Map());
      expect(action).not.toBeNull();
      expect(action?.type).toBe('night');
      expect(apply(state, action as Action, seededRng(seed)).ok).toBe(true);
    }
  });

  it.each(ROLE_IDS.filter((r) => !NIGHT_ROLES.includes(r)))(
    '%s : aucune action de nuit',
    (role) => {
      const state = start(role);
      expect(botFor(role)(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toBeNull();
    },
  );

  it('la même graine donne la même décision', () => {
    for (const role of NIGHT_ROLES) {
      const state = drive(start(role), 'p0', myTurnAtNight, vs);
      const decide = (seed: number) =>
        botFor(role)(viewOf(state, 'p0'), 'night', seededRng(seed), new Map());
      for (const seed of [3, 4, 5]) expect(decide(seed)).toEqual(decide(seed));
    }
  });

  it('s’abstient hors de son tour', () => {
    const state = start('HERMIT');
    expect(botFor('HERMIT')(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toBeNull();
  });

  it('les Lunes visent hors meute', () => {
    const state = drive(start('MOON'), 'p0', myTurnAtNight);
    for (const seed of SEEDS) {
      const action = botFor('MOON')(viewOf(state, 'p0'), 'night', seededRng(seed), new Map());
      const target = action?.type === 'night' ? action.targets[0] : undefined;
      expect(['p1', 'p2', 'p0']).not.toContain(target);
    }
  });

  it('L’Ermite utilise toujours son pouvoir', () => {
    const state = drive(start('HERMIT'), 'p0', myTurnAtNight);
    expect(botFor('HERMIT')(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toEqual({
      type: 'night',
      playerId: 'p0',
      targets: [],
      options: ['peek'],
    });
  });

  it('La Papesse ne sonde pas deux fois le même joueur tant qu’il en reste', () => {
    const rng = seededRng(7);
    const memory: BotMemory = new Map();
    let state = drive(start('PRIESTESS'), 'p0', myTurnAtNight, vs);
    const seen = new Set<string>();
    for (let night = 0; night < 3; night++) {
      const action = botFor('PRIESTESS')(viewOf(state, 'p0'), 'night', rng, memory);
      expect(action?.type).toBe('night');
      const target = action?.type === 'night' ? action.targets[0] : undefined;
      expect(target).toBeDefined();
      expect(seen.has(target as string)).toBe(false);
      seen.add(target as string);
      state = send(state, action as Action);
      state = drive(state, 'p0', myTurnAtNight, vs);
    }
  });

  it.each([
    ['MAGICIAN', 'lastVeiled'],
    ['EMPRESS', 'lastProtected'],
    ['SUN', 'lit'],
  ] as const)('%s : jamais la même cible deux nuits de suite', (role, key) => {
    for (const seed of SEEDS) {
      const rng = seededRng(seed);
      let state = drive(start(role), 'p0', myTurnAtNight, vs);
      let previous: string | undefined;
      for (let night = 0; night < 4; night++) {
        const view = viewOf(state, 'p0');
        const action = botFor(role)(view, 'night', rng, new Map());
        expect(action?.type).toBe('night');
        const target = action?.type === 'night' ? action.targets[0] : undefined;
        if (previous !== undefined) expect(target).not.toBe(previous);
        expect(view.you.roleState[key] ?? undefined).toBe(previous);
        previous = target;
        state = send(state, action as Action, seed);
        state = drive(state, 'p0', myTurnAtNight, vs);
      }
    }
  });

  it('Le Pape ne convertit qu’une fois', () => {
    let state = drive(start('HIEROPHANT'), 'p0', myTurnAtNight, vs);
    const first = botFor('HIEROPHANT')(viewOf(state, 'p0'), 'night', seededRng(2), new Map());
    expect(first).not.toBeNull();
    state = send(state, first as Action);
    state = drive(state, 'p0', myTurnAtNight, vs);
    expect(botFor('HIEROPHANT')(viewOf(state, 'p0'), 'night', seededRng(2), new Map())).toBeNull();
  });

  it('Les Amoureux ne agissent que la première nuit', () => {
    let state = drive(start('LOVERS'), 'p0', myTurnAtNight, vs);
    const action = botFor('LOVERS')(viewOf(state, 'p0'), 'night', seededRng(2), new Map());
    expect(action).toMatchObject({ type: 'night' });
    const targets = action?.type === 'night' ? action.targets : [];
    expect(new Set(targets).size).toBe(2);
    state = send(state, action as Action);
    state = drive(state, 'p0', isDay, vs);
    const night2 = drive(state, 'p0', (_s, v) => v.round === 2, vs);
    expect(botFor('LOVERS')(viewOf(night2, 'p0'), 'night', seededRng(2), new Map())).toBeNull();
  });

  it('La Mort sauve la victime des loups, une seule fois', () => {
    let state = drive(start('DEATH'), 'p0', myTurnAtNight, vs);
    const view = viewOf(state, 'p0');
    expect(view.attacks).toEqual([vs(state)]);
    const action = botFor('DEATH')(view, 'night', seededRng(1), new Map());
    expect(action).toEqual({ type: 'night', playerId: 'p0', targets: [], options: ['save'] });
    state = send(state, action as Action);
    state = drive(state, 'p0', myTurnAtNight, vs);
    expect(botFor('DEATH')(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toBeNull();
  });

  it('La Mort s’abstient quand personne n’est attaqué et qu’aucun loup n’est connu', () => {
    const state = drive(start('DEATH'), 'p0', myTurnAtNight);
    expect(botFor('DEATH')(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toBeNull();
  });

  it('Le Jugement ressuscite un mort du village et seulement alors', () => {
    let state = drive(start('JUDGEMENT'), 'p0', myTurnAtNight, vs);
    expect(botFor('JUDGEMENT')(viewOf(state, 'p0'), 'night', seededRng(1), new Map())).toBeNull();
    state = drive(state, 'p0', (_s, v) => v.round === 2 && v.phase === 'night' && v.yourTurn, vs);
    const dead = state.players.find((p) => !p.alive);
    expect(dead).toBeDefined();
    const action = botFor('JUDGEMENT')(viewOf(state, 'p0'), 'night', seededRng(1), new Map());
    expect(action).toEqual({ type: 'night', playerId: 'p0', targets: [dead?.id] });
    expect(apply(state, action as Action, seededRng(1)).ok).toBe(true);
  });
});

describe('pouvoir de jour : Tempérance', () => {
  it('déclare l’annulation quand elle mène dans les bulletins', () => {
    let state = drive(start('TEMPERANCE'), 'p0', isDay);
    for (const id of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'vote', playerId: id, target: 'p0' });
    }
    for (const seed of SEEDS) {
      const view = viewOf(state, 'p0');
      const action = botFor('TEMPERANCE')(view, 'day', seededRng(seed), new Map());
      expect(action).toEqual({ type: 'day', playerId: 'p0', targets: [], options: ['annul'] });
      expect(apply(state, action as Action, seededRng(1)).ok).toBe(true);
    }
  });

  it('sans menace, n’agit qu’avec la probabilité fixe', () => {
    const state = drive(start('TEMPERANCE'), 'p0', isDay);
    const decisions = SEEDS.concat(SEEDS.map((s) => s + 100)).map((seed) =>
      botFor('TEMPERANCE')(viewOf(state, 'p0'), 'day', seededRng(seed), new Map()),
    );
    expect(decisions.some((a) => a === null)).toBe(true);
    expect(decisions.some((a) => a !== null)).toBe(true);
    for (const action of decisions) {
      if (action !== null) expect(apply(state, action, seededRng(1)).ok).toBe(true);
    }
  });

  it('n’agit pas deux fois le même jour', () => {
    let state = drive(start('TEMPERANCE'), 'p0', isDay);
    state = send(state, { type: 'day', playerId: 'p0', targets: [], options: ['annul'] });
    state = send(state, { type: 'vote', playerId: 'p1', target: 'p0' });
    expect(botFor('TEMPERANCE')(viewOf(state, 'p0'), 'day', seededRng(1), new Map())).toBeNull();
  });

  it('les autres rôles n’ont aucun pouvoir de jour', () => {
    const state = drive(start('FOOL'), 'p0', isDay);
    expect(botFor('FOOL')(viewOf(state, 'p0'), 'day', seededRng(1), new Map())).toBeNull();
  });
});

describe('pouvoirs à la mort', () => {
  function dying(role: RoleId): GameState {
    return drive(
      start(role),
      'p0',
      (s) => s.phase.kind === 'deathTriggers',
      () => 'p0',
    );
  }

  it.each(['TOWER', 'STAR'] as const)('%s : tir ou révélation valide', (role) => {
    const state = dying(role);
    for (const seed of SEEDS) {
      const view = viewOf(state, 'p0');
      expect(view.pendingDeathAction).toBe('p0');
      const action = botFor(role)(view, 'deathAction', seededRng(seed), new Map());
      expect(action).toMatchObject({ type: 'deathAction', playerId: 'p0' });
      expect(apply(state, action as Action, seededRng(seed)).ok).toBe(true);
    }
  });

  it('La Tour s’abstient sans suspect, l’Étoile sans inconnu', () => {
    const tower = viewOf(dying('TOWER'), 'p0');
    const alone = { ...tower, players: tower.players.filter((p) => p.id === 'p0') };
    expect(botFor('TOWER')(alone, 'deathAction', seededRng(1), new Map())).toBeNull();
    const star = viewOf(dying('STAR'), 'p0');
    const known = { ...star, players: star.players.map((p) => ({ ...p, role: 'FOOL' as const })) };
    expect(botFor('STAR')(known, 'deathAction', seededRng(1), new Map())).toBeNull();
  });

  it('ne tire pas quand ce n’est pas son tour', () => {
    const view = viewOf(start('TOWER'), 'p0');
    expect(botFor('TOWER')(view, 'deathAction', seededRng(1), new Map())).toBeNull();
  });
});
