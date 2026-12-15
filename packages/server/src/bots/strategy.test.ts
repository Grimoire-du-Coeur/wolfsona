import { readFileSync } from 'node:fs';
import {
  apply,
  createGame,
  createGameWithRoles,
  ROLE_IDS,
  ROLES,
  viewFor,
  type Action,
  type GameState,
  type PlayerView,
  type RoleId,
} from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { seededRng } from '../core/testing/seeded-rng.js';
import type { ClientAction } from '../protocol/index.js';
import { dayPower, decide, turnKey } from './strategy.js';

/** Convertit l'action du protocole en action du moteur (comme le fait le salon). */
function toEngine(playerId: string, action: ClientAction): Action {
  switch (action.kind) {
    case 'night':
      return action.options === undefined
        ? { type: 'night', playerId, targets: action.targets }
        : { type: 'night', playerId, targets: action.targets, options: action.options };
    case 'day':
      return action.options === undefined
        ? { type: 'day', playerId, targets: action.targets }
        : { type: 'day', playerId, targets: action.targets, options: action.options };
    case 'vote':
      return { type: 'vote', playerId, target: action.target };
    case 'deathAction':
      return { type: 'deathAction', playerId, targets: action.targets };
  }
}

function start(roles: readonly RoleId[]): GameState {
  const result = createGameWithRoles(roles.map((role, i) => ({ id: `p${String(i)}`, role })));
  if (!result.ok) throw new Error(result.code);
  return result.state;
}

function viewOf(state: GameState, id: string): PlayerView {
  const view = viewFor(state, id);
  if (view === null) throw new Error('joueur inconnu');
  return view;
}

function step(state: GameState, action: Action): GameState {
  const result = apply(state, action, seededRng(1));
  if (!result.ok) throw new Error(`${JSON.stringify(action)} refusée : ${result.code}`);
  return result.state;
}

/** Fait jouer chaque joueur dont c'est le tour jusqu'à la fin de la nuit courante. */
function playUntil(state: GameState, stop: (s: GameState) => boolean, seed: number): GameState {
  let current = state;
  const done = new Set<string>();
  for (let i = 0; i < 80 && !stop(current); i++) {
    let moved = false;
    for (const p of current.players) {
      const view = viewOf(current, p.id);
      const mark = `${p.id}|${String(turnKey(view))}|${view.you.role}`;
      const action = done.has(mark) ? null : decide(view, seed, 0);
      if (action !== null) {
        done.add(mark);
        current = step(current, toEngine(p.id, action));
        moved = true;
        break;
      }
    }
    if (!moved) current = step(current, { type: 'timeout' });
  }
  return current;
}

const PASSIVE: RoleId[] = [
  'EMPEROR',
  'CHARIOT',
  'JUSTICE',
  'STRENGTH',
  'HANGED_MAN',
  'TEMPERANCE',
  'STAR',
  'WORLD',
  'FOOL',
  'TOWER',
];

const ROLES_A: RoleId[] = [
  'MOON',
  'MOON',
  'MAGICIAN',
  'PRIESTESS',
  'EMPRESS',
  'EMPEROR',
  'HIEROPHANT',
  'LOVERS',
  'CHARIOT',
  'JUSTICE',
  'HERMIT',
  'FORTUNE',
];
const ROLES_B: RoleId[] = [
  'MOON',
  'MOON',
  'STRENGTH',
  'HANGED_MAN',
  'DEATH',
  'TEMPERANCE',
  'DEVIL',
  'TOWER',
  'STAR',
  'SUN',
  'JUDGEMENT',
  'WORLD',
];

/** Vue de nuit où `id` doit jouer, avec un roleState surchargé. */
function nightView(
  roles: readonly RoleId[],
  id: string,
  roleState: Record<string, unknown> = {},
): PlayerView {
  const base = viewOf(start(roles), id);
  return {
    ...base,
    phase: 'night',
    yourTurn: true,
    you: { ...base.you, roleState: { ...base.you.roleState, ...roleState } },
  };
}

function nightTargets(view: PlayerView, seed: number): readonly string[] {
  const action = decide(view, seed, 0);
  if (action?.kind !== 'night') throw new Error('attendu : night');
  return action.targets;
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 3);

describe('turnKey', () => {
  it('identifie le tour par manche et phase', () => {
    const state = start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']);
    expect(turnKey(viewOf(state, 'p0'))).toBe('1:night');
  });

  it("vaut null quand ce n'est pas son tour", () => {
    const state = start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']);
    expect(turnKey(viewOf(state, 'p2'))).toBeNull();
    expect(decide(viewOf(state, 'p2'), 1, 0)).toBeNull();
  });

  it('inclut le mort en attente en deathTriggers et vaut null à la fin', () => {
    const base = viewOf(start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']), 'p0');
    const trig: PlayerView = {
      ...base,
      phase: 'deathTriggers',
      yourTurn: true,
      pendingDeathAction: 'p5',
    };
    expect(turnKey(trig)).toBe('1:deathTriggers:p5');
    expect(turnKey({ ...trig, pendingDeathAction: null })).toBe('1:deathTriggers:none');
    expect(turnKey({ ...trig, phase: 'ended' })).toBeNull();
    expect(decide({ ...trig, phase: 'ended' }, 1, 0)).toBeNull();
  });
});

describe('decide, la nuit', () => {
  const roles: RoleId[] = [
    'MOON',
    'MOON',
    'PRIESTESS',
    'DEATH',
    'FOOL',
    'FOOL',
    'TOWER',
    'LOVERS',
    'HERMIT',
  ];
  const state = start(roles);

  it('LOVERS : deux vivants distincts', () => {
    for (const seed of SEEDS) {
      const action = decide(viewOf(state, 'p7'), seed, 0);
      expect(action?.kind).toBe('night');
      if (action?.kind !== 'night') continue;
      expect(action.targets).toHaveLength(2);
      expect(new Set(action.targets).size).toBe(2);
    }
  });

  it('MOON : toujours une proie vivante non MOON', () => {
    const s = playUntil(state, (g) => viewOf(g, 'p0').yourTurn, 5);
    for (const seed of SEEDS) {
      const action = decide(viewOf(s, 'p0'), seed, 0);
      expect(action).toMatchObject({ kind: 'night' });
      if (action?.kind !== 'night') continue;
      expect(action.targets).toHaveLength(1);
      expect(['p0', 'p1']).not.toContain(action.targets[0]);
    }
  });

  it('MOON sans proie : cibles vides', () => {
    const view = viewOf(start(['MOON', 'MOON', 'FOOL', 'FOOL', 'FOOL', 'FOOL']), 'p0');
    const lonely: PlayerView = {
      ...view,
      players: view.players.map((p) =>
        p.id === 'p0' || p.id === 'p1' ? p : { ...p, alive: false },
      ),
    };
    expect(decide(lonely, 1, 0)).toEqual({ kind: 'night', targets: [] });
  });

  it('PRIESTESS : exactement un autre vivant', () => {
    const s = playUntil(state, (g) => viewOf(g, 'p2').yourTurn, 5);
    for (const seed of SEEDS) {
      const action = decide(viewOf(s, 'p2'), seed, 0);
      if (action?.kind !== 'night') throw new Error('attendu : night');
      expect(action.targets).toHaveLength(1);
      expect(action.targets[0]).not.toBe('p2');
      expect(action.options).toBeUndefined();
    }
  });

  it('HERMIT : aucune cible, options peek ou vide', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const s = playUntil(state, (g) => viewOf(g, 'p8').yourTurn, seed);
      const action = decide(viewOf(s, 'p8'), seed, 0);
      if (action?.kind !== 'night') throw new Error('attendu : night');
      expect(action.targets).toEqual([]);
      seen.add(JSON.stringify(action.options));
    }
    expect([...seen].sort()).toEqual(['["peek"]', '[]']);
  });

  it('DEATH : save seulement avec attaque, poison seulement si non épuisé', () => {
    const base = viewOf(state, 'p3');
    const mk = (attacks: string[] | null, roleState: Record<string, unknown>): PlayerView => ({
      ...base,
      yourTurn: true,
      attacks,
      you: { ...base.you, roleState },
    });
    let saved = false;
    let poisoned = false;
    for (const seed of SEEDS) {
      const none = decide(mk(null, {}), seed, 0);
      if (none?.kind !== 'night') throw new Error('attendu : night');
      expect(none.options ?? []).not.toContain('save');
      const attacked = decide(mk(['p4'], {}), seed, 0);
      if (attacked?.kind !== 'night') throw new Error('attendu : night');
      saved ||= attacked.options?.includes('save') === true;
      poisoned ||= attacked.targets.length === 1;
      const spent = decide(mk(['p4'], { healUsed: true, poisonUsed: true }), seed, 0);
      expect(spent).toEqual({ kind: 'night', targets: [], options: [] });
    }
    expect(saved).toBe(true);
    expect(poisoned).toBe(true);
  });

  it('FOOL et TOWER : rien la nuit', () => {
    for (const id of ['p4', 'p5', 'p6']) {
      expect(decide({ ...viewOf(state, id), yourTurn: true }, 1, 0)).toBeNull();
    }
  });

  it('rôles sans étape de nuit : rien la nuit', () => {
    const base = { ...viewOf(state, 'p0'), yourTurn: true };
    for (const role of PASSIVE) {
      expect(decide({ ...base, you: { ...base.you, role } }, 1, 0), role).toBeNull();
    }
  });
});

describe('decide, les 15 arcanes de l extension', () => {
  it('EMPRESS et MAGICIAN : un vivant (soi possible), jamais le précédent', () => {
    for (const [id, key] of [
      ['p4', 'lastProtected'],
      ['p2', 'lastVeiled'],
    ] as const) {
      let self = false;
      for (const seed of SEEDS) {
        const targets = nightTargets(nightView(ROLES_A, id, { [key]: 'p0' }), seed);
        expect(targets).toHaveLength(1);
        expect(targets[0]).not.toBe('p0');
        self ||= targets[0] === id;
      }
      expect(self).toBe(true);
    }
  });

  it('SUN : un autre vivant, jamais le dernier éclairé', () => {
    for (const seed of SEEDS) {
      const targets = nightTargets(nightView(ROLES_B, 'p9', { lit: 'p3' }), seed);
      expect(targets).toHaveLength(1);
      expect(targets[0]).not.toBe('p9');
      expect(targets[0]).not.toBe('p3');
    }
  });

  it('FORTUNE et DEVIL : au plus un autre vivant', () => {
    for (const [roles, id] of [
      [ROLES_A, 'p11'],
      [ROLES_B, 'p6'],
    ] as const) {
      for (const seed of SEEDS) {
        const targets = nightTargets(nightView(roles, id), seed);
        expect(targets.length).toBeLessThanOrEqual(1);
        expect(targets).not.toContain(id);
      }
    }
  });

  it('HIEROPHANT : cible parfois, jamais une fois la conversion utilisée', () => {
    let aimed = false;
    for (const seed of SEEDS) {
      const targets = nightTargets(nightView(ROLES_A, 'p6'), seed);
      expect(targets).not.toContain('p6');
      aimed ||= targets.length === 1;
      expect(nightTargets(nightView(ROLES_A, 'p6', { conversionUsed: true }), seed)).toEqual([]);
    }
    expect(aimed).toBe(true);
  });

  it('JUDGEMENT : seulement un mort autre que soi, rien si personne ou pouvoir épuisé', () => {
    const base = nightView(ROLES_B, 'p10');
    const withDead = (dead: readonly string[]): PlayerView => ({
      ...base,
      players: base.players.map((p) => (dead.includes(p.id) ? { ...p, alive: false } : p)),
    });
    let aimed = false;
    for (const seed of SEEDS) {
      const targets = nightTargets(withDead(['p3', 'p4', 'p10']), seed);
      expect(targets.length).toBeLessThanOrEqual(1);
      for (const t of targets) expect(['p3', 'p4']).toContain(t);
      aimed ||= targets.length === 1;
      expect(nightTargets(base, seed)).toEqual([]);
      const spent = { ...withDead(['p3']), you: { ...base.you, roleState: { revivalUsed: true } } };
      expect(nightTargets(spent, seed)).toEqual([]);
    }
    expect(aimed).toBe(true);
  });

  it('STAR en deathTriggers : un autre vivant ou personne', () => {
    const base = nightView(ROLES_B, 'p8');
    const trig: PlayerView = {
      ...base,
      phase: 'deathTriggers',
      pendingDeathAction: 'p8',
      you: { ...base.you, alive: false },
      players: base.players.map((p) => (p.id === 'p8' ? { ...p, alive: false } : p)),
    };
    for (const seed of SEEDS) {
      const action = decide(trig, seed, 0);
      if (action?.kind !== 'deathAction') throw new Error('attendu : deathAction');
      expect(action.targets.length).toBeLessThanOrEqual(1);
      expect(action.targets).not.toContain('p8');
    }
  });

  it('garde : tout rôle avec une étape de nuit obtient une action', () => {
    const base = nightView(ROLES_A, 'p0');
    for (const role of ROLE_IDS) {
      if (ROLES[role].nightPriority === undefined) continue;
      const view = { ...base, you: { ...base.you, role } };
      expect(decide(view, 1, 0), role).not.toBeNull();
    }
  });
});

describe('dayPower', () => {
  const dayView = (roleState: Record<string, unknown> = {}): PlayerView => ({
    ...nightView(ROLES_B, 'p5', roleState),
    phase: 'day',
  });
  const annul = { kind: 'day', targets: [], options: ['annul'] };

  it('null hors Tempérance, hors du jour, ou pouvoir épuisé / déjà déclaré', () => {
    const base = dayView();
    for (const seed of SEEDS) {
      expect(dayPower({ ...nightView(ROLES_B, 'p3'), phase: 'day' }, seed, 0)).toBeNull();
      expect(dayPower({ ...base, phase: 'night' }, seed, 0)).toBeNull();
      expect(dayPower({ ...base, yourTurn: false }, seed, 0)).toBeNull();
      expect(dayPower(dayView({ annulUsed: true }), seed, 0)).toBeNull();
      expect(dayPower(dayView({ annulRound: base.round }), seed, 0)).toBeNull();
    }
  });

  it('déclare annul pour certaines graines seulement, de façon déterministe', () => {
    const results = SEEDS.map((seed) => dayPower(dayView(), seed, 2));
    expect(results.filter((a) => a !== null).length).toBeGreaterThan(0);
    expect(results.filter((a) => a === null).length).toBeGreaterThan(0);
    for (const a of results) if (a !== null) expect(a).toEqual(annul);
    expect(SEEDS.map((seed) => dayPower(dayView(), seed, 2))).toEqual(results);
  });

  it('ne modifie pas la décision de vote', () => {
    const view = dayView();
    for (const seed of SEEDS) {
      const before = decide(view, seed, 2);
      dayPower(view, seed, 2);
      expect(decide(view, seed, 2)).toEqual(before);
    }
  });
});

describe('decide, le jour et la mort', () => {
  it('jour : vote contre un autre vivant, ou blanc dans une minorité de cas', () => {
    const base = viewOf(start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']), 'p4');
    const day: PlayerView = { ...base, phase: 'day', yourTurn: true };
    let blanks = 0;
    for (let seed = 0; seed < 400; seed++) {
      const action = decide(day, seed, 0);
      if (action?.kind !== 'vote') throw new Error('attendu : vote');
      if (action.target === null) blanks++;
      else expect(action.target).not.toBe('p4');
    }
    expect(blanks).toBeGreaterThan(20);
    expect(blanks).toBeLessThan(120);
  });

  it('jour, seul en vie : vote blanc', () => {
    const base = viewOf(start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']), 'p4');
    const alone: PlayerView = {
      ...base,
      phase: 'day',
      yourTurn: true,
      players: base.players.map((p) => (p.id === 'p4' ? p : { ...p, alive: false })),
    };
    expect(decide(alone, 1, 0)).toEqual({ kind: 'vote', target: null });
  });

  it('La Tour en deathTriggers : un autre vivant ou personne', () => {
    const base = viewOf(
      start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'TOWER', 'FOOL', 'FOOL']),
      'p4',
    );
    const trig: PlayerView = {
      ...base,
      phase: 'deathTriggers',
      yourTurn: true,
      pendingDeathAction: 'p4',
      you: { ...base.you, alive: false },
      players: base.players.map((p) => (p.id === 'p4' ? { ...p, alive: false } : p)),
    };
    let empty = 0;
    let aimed = 0;
    for (let seed = 0; seed < 100; seed++) {
      const action = decide(trig, seed, 0);
      if (action?.kind !== 'deathAction') throw new Error('attendu : deathAction');
      if (action.targets.length === 0) empty++;
      else {
        aimed++;
        expect(action.targets).toHaveLength(1);
        expect(action.targets[0]).not.toBe('p4');
      }
    }
    expect(empty).toBeGreaterThan(0);
    expect(aimed).toBeGreaterThan(0);
  });
});

describe('pureté et déterminisme', () => {
  const view = viewOf(start(['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL']), 'p0');
  const day: PlayerView = { ...view, phase: 'day', yourTurn: true };

  it('même entrée, même sortie, sans muter la vue', () => {
    const copy = structuredClone(day);
    const first = decide(day, 42, 3);
    expect(decide(day, 42, 3)).toEqual(first);
    expect(day).toEqual(copy);
  });

  it('graines et index différents donnent des décisions différentes', () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 30; seed++) outcomes.add(JSON.stringify(decide(day, seed, 0)));
    expect(outcomes.size).toBeGreaterThan(1);
    const byIndex = new Set<string>();
    for (let index = 0; index < 30; index++) byIndex.add(JSON.stringify(decide(day, 1, index)));
    expect(byIndex.size).toBeGreaterThan(1);
  });

  it('strategy.ts ne contient ni Math.random ni Date.now', () => {
    const source = readFileSync(new URL('./strategy.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('Math.random');
    expect(source).not.toContain('Date.now');
  });
});

describe('validité face au moteur réel', () => {
  for (const players of [6, 7, 8, 9, 12]) {
    it(`parties complètes à ${String(players)} joueurs : aucune action refusée`, () => {
      for (const seed of SEEDS) {
        const ids = Array.from({ length: players }, (_, i) => `p${String(i)}`);
        const created = createGame(ids, seededRng(seed));
        if (!created.ok) throw new Error(created.code);
        let state = created.state;
        const done = new Set<string>();
        for (let i = 0; i < 5000 && state.phase.kind !== 'ended'; i++) {
          let moved = false;
          for (const [index, id] of ids.entries()) {
            const view = viewOf(state, id);
            const mark = `${id}|${String(turnKey(view))}|${view.you.role}`;
            const action = done.has(mark) ? null : decide(view, seed, index);
            if (action === null) continue;
            done.add(mark);
            state = step(state, toEngine(id, action));
            moved = true;
            break;
          }
          if (!moved) state = step(state, { type: 'timeout' });
        }
        expect(state.phase.kind).toBe('ended');
      }
    });
  }

  for (const [name, roles] of [
    ['A', ROLES_A],
    ['B', ROLES_B],
  ] as const) {
    it(`parties complètes avec la liste ${name} : aucune action refusée, sans timeout de nuit`, () => {
      const ids = roles.map((_, i) => `p${String(i)}`);
      for (const seed of SEEDS) {
        let state = start(roles);
        const done = new Set<string>();
        for (let i = 0; i < 5000 && state.phase.kind !== 'ended'; i++) {
          let moved = false;
          for (const [index, id] of ids.entries()) {
            const view = viewOf(state, id);
            const mark = `${id}|${String(turnKey(view))}|${view.you.role}`;
            const power = done.has(`${mark}|day`) ? null : dayPower(view, seed, index);
            if (power !== null) {
              done.add(`${mark}|day`);
              state = step(state, toEngine(id, power));
              moved = true;
              break;
            }
            const action = done.has(mark) ? null : decide(view, seed, index);
            if (action === null) continue;
            done.add(mark);
            state = step(state, toEngine(id, action));
            moved = true;
            break;
          }
          if (!moved) {
            // Un timeout n'est toléré qu'en dehors des étapes de nuit.
            expect(state.phase.kind, `timeout de nuit, graine ${String(seed)}`).not.toBe('night');
            state = step(state, { type: 'timeout' });
          }
        }
        expect(state.phase.kind).toBe('ended');
      }
    });
  }
});
