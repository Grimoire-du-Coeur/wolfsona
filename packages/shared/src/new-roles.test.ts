import { describe, expect, it } from 'vitest';
import { apply, createGameWithRoles, type Action } from './engine.js';
import type { RoleId } from './registry.js';
import type { Rng } from './rng.js';
import {
  apparentCampOf,
  at,
  findPlayer,
  type ErrorCode,
  type GameState,
  type PlayerId,
} from './state.js';

function start(roles: Record<PlayerId, RoleId>): GameState {
  const result = createGameWithRoles(Object.entries(roles).map(([id, role]) => ({ id, role })));
  if (!result.ok) throw new Error(result.code);
  return result.state;
}

function act(state: GameState, action: Action, rng: Rng = () => 0): GameState {
  const result = apply(state, action, rng);
  if (!result.ok) throw new Error(`${action.type} refusé : ${result.code}`);
  return result.state;
}

function rejects(state: GameState, action: Action, code: ErrorCode): void {
  expect(apply(state, action, () => 0)).toEqual({ ok: false, code });
}

const night = (playerId: PlayerId, targets: PlayerId[] = [], options: string[] = []): Action => ({
  type: 'night',
  playerId,
  targets,
  options,
});

function runNight(state: GameState, rng: Rng, ...actions: Action[]): GameState {
  let s = state;
  const pending = [...actions];
  while (s.phase.kind === 'night') {
    const role = at(s.phase.order, s.phase.step);
    const current = s;
    const i = pending.findIndex(
      (a) => a.type === 'night' && findPlayer(current, a.playerId)?.role === role,
    );
    if (i === -1) {
      s = act(s, { type: 'timeout' }, rng);
    } else {
      s = act(s, at(pending, i), rng);
      pending.splice(i, 1);
    }
  }
  return s;
}

const roles: Record<PlayerId, RoleId> = {
  m: 'MAGICIAN',
  w: 'MOON',
  f: 'FORTUNE',
  j: 'JUDGEMENT',
  p: 'PRIESTESS',
  x: 'FOOL',
};

describe('Le Bateleur', () => {
  it('valide ses choix', () => {
    const s = toStep(start(roles), 'MAGICIAN');
    rejects(s, night('m', ['x'], ['peek']), 'INVALID_CHOICE');
    rejects(s, night('m', ['x', 'p']), 'INVALID_TARGET');
    rejects(s, night('m', ['zz']), 'INVALID_TARGET');
    expect(apply(s, night('m', ['m']), () => 0).ok).toBe(true);
    expect(apply(s, night('m'), () => 0).ok).toBe(true);
  });

  it('inverse le camp apparent pour un tour, sans événement ni roleState', () => {
    const s = start(roles);
    const after = runNight(s, () => 0, night('m', ['x']));
    const x = findPlayer(after, 'x');
    expect(x?.disguise).toEqual({ camp: 'wolves', round: 1 });
    expect(x?.roleState).toEqual({});
    expect(findPlayer(after, 'm')?.roleState).toEqual({ lastVeiled: 'x' });
    expect(after.log.some((e) => e.event.kind === 'inspection')).toBe(false);
    const wolf = runNight(s, () => 0, night('m', ['w']));
    const moon = findPlayer(wolf, 'w');
    expect(moon !== undefined && apparentCampOf(wolf, moon)).toBe('village');
    expect(moon?.disguise?.camp).toBe('village');
  });

  it("interdit la même cible deux nuits de suite ; s'abstenir remet à zéro", () => {
    const s = start(roles);
    const n1 = runNight(s, () => 0, night('m', ['x']));
    const start2 = toStep(toNight(n1), 'MAGICIAN');
    rejects(start2, night('m', ['x']), 'INVALID_TARGET');
    const n2 = runNight(start2, () => 0);
    expect(findPlayer(n2, 'm')?.roleState['lastVeiled']).toBeNull();
  });
});

function toNight(state: GameState): GameState {
  let s = state;
  while (s.phase.kind === 'day') {
    s = s.players
      .filter((p) => p.alive)
      .reduce((acc, p) => act(acc, { type: 'vote', playerId: p.id, target: null }), s);
  }
  return s;
}

function toStep(state: GameState, role: RoleId): GameState {
  let s = state;
  while (s.phase.kind === 'night' && at(s.phase.order, s.phase.step) !== role) {
    s = act(s, { type: 'timeout' });
  }
  return s;
}

describe('La Roue de Fortune', () => {
  it('valide ses choix', () => {
    const s = toStep(start(roles), 'FORTUNE');
    rejects(s, night('f', ['x'], ['a']), 'INVALID_CHOICE');
    rejects(s, night('f', ['x', 'p']), 'INVALID_TARGET');
    rejects(s, night('f', ['f']), 'INVALID_TARGET');
    expect(apply(s, night('f'), () => 0).ok).toBe(true);
  });

  it('ne tire rien sans cible', () => {
    let calls = 0;
    const rng: Rng = () => {
      calls++;
      return 0;
    };
    const after = runNight(start({ f: 'FORTUNE', w: 'MOON', x: 'FOOL', y: 'FOOL' }), rng);
    expect(after.log.some((e) => e.event.kind === 'fortune')).toBe(false);
    expect(calls).toBe(0);
  });

  it('sonde, protège ou rend insoupçonnable selon le tirage', () => {
    const base = start({ f: 'FORTUNE', w: 'MOON', x: 'FOOL', y: 'FOOL' });
    const probe = runNight(base, () => 0, night('f', ['w']));
    expect(probe.log.some((e) => e.event.kind === 'inspection' && e.event.camp === 'wolves')).toBe(
      true,
    );
    const shield = runNight(base, () => 0.5, night('f', ['x']), night('w', ['x']));
    expect(shield.log.some((e) => e.event.kind === 'death')).toBe(false);
    const lit = runNight(base, () => 0.99, night('f', ['x']));
    expect(findPlayer(lit, 'f')?.roleState).toEqual({ lit: 'x', litRound: 1 });
    const other = runNight(base, () => 0, night('f', ['x']));
    expect(findPlayer(other, 'f')?.roleState).toEqual({ lit: null, litRound: null });
  });
});

describe('Le Jugement', () => {
  const base = (): GameState => {
    const s = start({ j: 'JUDGEMENT', w: 'MOON', x: 'FOOL', y: 'FOOL', z: 'FOOL' });
    return runNight(s, () => 0, night('w', ['x']));
  };

  it('ressuscite un mort tel quel, une seule fois', () => {
    const dead = base();
    expect(findPlayer(dead, 'x')?.alive).toBe(false);
    const d = toStep(toNight(dead), 'JUDGEMENT');
    rejects(d, night('j', ['j']), 'INVALID_TARGET');
    rejects(d, night('j', ['y']), 'INVALID_TARGET');
    rejects(d, night('j', ['x'], ['o']), 'INVALID_CHOICE');
    rejects(d, night('j', ['x', 'y']), 'INVALID_TARGET');
    const after = runNight(d, () => 0, night('j', ['x']));
    expect(findPlayer(after, 'x')?.alive).toBe(true);
    expect(findPlayer(after, 'x')?.role).toBe('FOOL');
    expect(after.log.some((e) => e.event.kind === 'revived')).toBe(true);
    expect(findPlayer(after, 'j')?.roleState['revivalUsed']).toBe(true);
    const again = toStep(toNight(after), 'JUDGEMENT');
    rejects(again, night('j', ['x']), 'ABILITY_SPENT');
  });
});
