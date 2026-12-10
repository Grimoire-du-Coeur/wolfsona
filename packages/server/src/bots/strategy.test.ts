import { readFileSync } from 'node:fs';
import {
  apply,
  createGame,
  createGameWithRoles,
  viewFor,
  type Action,
  type GameState,
  type PlayerView,
  type RoleId,
} from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { seededRng } from '../core/testing/seeded-rng.js';
import type { ClientAction } from '../protocol/index.js';
import { decide, turnKey } from './strategy.js';

/** Convertit l'action du protocole en action du moteur (comme le fait le salon). */
function toEngine(playerId: string, action: ClientAction): Action {
  switch (action.kind) {
    case 'night':
      return action.options === undefined
        ? { type: 'night', playerId, targets: action.targets }
        : { type: 'night', playerId, targets: action.targets, options: action.options };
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
});
