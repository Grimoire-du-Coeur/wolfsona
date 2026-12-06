import { describe, expect, it } from 'vitest';
import { apply, createGameWithRoles, type Action } from './engine.js';
import type { RoleId } from './registry.js';
import type { Rng } from './rng.js';
import { findPlayer, type ErrorCode, type GameState, type PlayerId } from './state.js';

const first: Rng = () => 0;

function start(roles: Record<PlayerId, RoleId>): GameState {
  const result = createGameWithRoles(Object.entries(roles).map(([id, role]) => ({ id, role })));
  if (!result.ok) throw new Error(result.code);
  return result.state;
}

function act(state: GameState, action: Action): GameState {
  const result = apply(state, action, first);
  if (!result.ok) throw new Error(`${action.type} refusé : ${result.code}`);
  return result.state;
}

function rejects(state: GameState, action: Action, code: ErrorCode): void {
  expect(apply(state, action, first)).toEqual({ ok: false, code });
}

const night = (playerId: PlayerId, targets: PlayerId[] = []): Action => ({
  type: 'night',
  playerId,
  targets,
  options: [],
});
const vote = (playerId: PlayerId, target: PlayerId | null): Action => ({
  type: 'vote',
  playerId,
  target,
});
const day = (
  playerId: PlayerId,
  options: string[] = ['annul'],
  targets: PlayerId[] = [],
): Action => ({
  type: 'day',
  playerId,
  targets,
  options,
});

/** Passe la nuit (minuteur expiré) pour arriver au jour. */
function toDay(state: GameState, actions: Action[] = []): GameState {
  let s = actions.reduce(act, state);
  while (s.phase.kind === 'night') s = act(s, { type: 'timeout' });
  return s;
}

/** Tous les vivants votent : `against` contre `target`, les autres blanc. */
function ballot(state: GameState, target: PlayerId, against: readonly PlayerId[]): GameState {
  return state.players
    .filter((p) => p.alive)
    .reduce(
      (acc, p) => act(acc, vote(p.id, against.includes(p.id) && p.id !== target ? target : null)),
      state,
    );
}

const lifted = (s: GameState) => s.log.filter((e) => e.event.kind === 'sentenceLifted');
const alive = (s: GameState, id: PlayerId) => findPlayer(s, id)?.alive;

const TABLE: Record<PlayerId, RoleId> = {
  wolf: 'MOON',
  emp: 'EMPEROR',
  tem: 'TEMPERANCE',
  sun: 'SUN',
  a: 'FOOL',
  b: 'FOOL',
  c: 'FOOL',
};

describe("L'Empereur", () => {
  it('révèle son rôle à tous avant la première nuit', () => {
    const s = start(TABLE);
    const index = s.log.findIndex((e) => e.event.kind === 'roleRevealed');
    expect(s.log[index]).toEqual({
      event: { kind: 'roleRevealed', player: 'emp', role: 'EMPEROR' },
      visibleTo: 'all',
    });
    expect(index).toBeLessThan(s.log.findIndex((e) => e.event.kind === 'phaseStarted'));
  });

  it('pèse double au vote : son bulletin égale deux bulletins simples', () => {
    const s = toDay(start(TABLE));
    // b : emp (2) ; c : a (1) + wolf (1) -> égalité, personne.
    const ballots: [PlayerId, PlayerId | null][] = [
      ['emp', 'b'],
      ['a', 'c'],
      ['wolf', 'c'],
      ['tem', null],
      ['sun', null],
      ['b', null],
      ['c', null],
    ];
    const tie = ballots.reduce((acc, [p, t]) => act(acc, vote(p, t)), s);
    expect(alive(tie, 'b') && alive(tie, 'c')).toBe(true);
    // Un seul bulletin simple de plus contre b : emp (2) contre c (1) : b meurt.
    const dead = ballot(toDay(start(TABLE)), 'b', ['emp']);
    expect(alive(dead, 'b')).toBe(false);
  });

  it('laisse les bulletins blancs sans poids', () => {
    const v = ballot(toDay(start(TABLE)), 'b', ['a']);
    expect(alive(v, 'b')).toBe(false);
  });
});

describe('Tempérance', () => {
  const unanimous = (s: GameState, target: PlayerId): GameState =>
    ballot(
      s,
      target,
      s.players.map((p) => p.id),
    );

  it('lève la sentence une seule fois, sans nommer son auteur', () => {
    let s = toDay(start(TABLE));
    s = act(s, day('tem'));
    s = act(s, day('tem'));
    s = unanimous(s, 'a');
    expect(alive(s, 'a')).toBe(true);
    expect(lifted(s)).toHaveLength(1);
    expect(lifted(s)[0]).toEqual({
      event: { kind: 'sentenceLifted', player: 'a' },
      visibleTo: 'all',
    });
    expect(findPlayer(s, 'tem')?.roleState['annulUsed']).toBe(true);
    s = toDay(s);
    rejects(s, day('tem'), 'ABILITY_SPENT');
  });

  it("ne s'applique pas un autre jour que celui de la déclaration", () => {
    let s = toDay(start(TABLE));
    s = act(s, day('tem'));
    s = act(s, { type: 'timeout' }); // jour sans élimination
    s = toDay(s);
    s = unanimous(s, 'a');
    expect(alive(s, 'a')).toBe(false);
  });

  it('peut se sauver elle-même', () => {
    let s = toDay(start(TABLE));
    s = act(s, day('tem'));
    s = unanimous(s, 'tem');
    expect(alive(s, 'tem')).toBe(true);
  });

  it('valide ses déclarations', () => {
    const s = toDay(start(TABLE));
    rejects(s, day('tem', []), 'INVALID_CHOICE');
    rejects(s, day('tem', ['annul', 'x']), 'INVALID_CHOICE');
    rejects(s, day('tem', ['annul'], ['a']), 'INVALID_TARGET');
    rejects(s, day('a'), 'NOT_YOUR_TURN');
    rejects(s, day('ghost'), 'UNKNOWN_PLAYER');
    rejects(start(TABLE), day('tem'), 'WRONG_PHASE');
  });

  it('refuse un pouvoir de jour à un joueur mort', () => {
    let s = start({ wolf: 'MOON', tem: 'TEMPERANCE', a: 'FOOL', b: 'FOOL' });
    s = toDay(s, [night('wolf', ['tem'])]);
    expect(alive(s, 'tem')).toBe(false);
    rejects(s, day('tem'), 'PLAYER_DEAD');
  });
});

describe('Le Soleil', () => {
  const sunNight = (s: GameState, target: PlayerId[]): GameState => {
    let n = act(s, night('wolf', ['a']));
    n = act(n, night('sun', target));
    return n;
  };
  const sunOnly = (target: PlayerId[]): GameState => {
    const s = start(TABLE);
    // Ordre de nuit : Loup (30) puis Soleil (60).
    return toDay(sunNight(s, target));
  };

  it("rend le joueur éclairé inéliminable au vote du jour suivant, sans l'avertir", () => {
    const s0 = start({ wolf: 'MOON', sun: 'SUN', a: 'FOOL', b: 'FOOL', c: 'FOOL' });
    let s = toDay(s0, [night('wolf'), night('sun', ['a'])]);
    s = ballot(s, 'a', ['wolf', 'sun', 'b', 'c']);
    expect(alive(s, 'a')).toBe(true);
    expect(lifted(s)).toHaveLength(1);
    expect(lifted(s)[0]?.visibleTo).toBe('all');
  });

  it("tient même si Le Soleil est tué cette nuit-là, et n'épargne pas les autres", () => {
    const s0 = start({ wolf: 'MOON', sun: 'SUN', a: 'FOOL', b: 'FOOL', c: 'FOOL' });
    let s = toDay(s0, [night('wolf', ['sun']), night('sun', ['a'])]);
    expect(alive(s, 'sun')).toBe(false); // le loup agit avant lui mais ses coups tombent à l'aube
    s = ballot(s, 'a', ['wolf', 'b', 'c']);
    expect(alive(s, 'a')).toBe(true);
  });

  it('valide ses cibles, sans répétition et sans soi-même', () => {
    const s0 = start(TABLE);
    const atSun = act(s0, night('wolf', ['a']));
    rejects(atSun, night('sun', ['sun']), 'INVALID_TARGET');
    rejects(atSun, night('sun', ['a', 'b']), 'INVALID_TARGET');
    rejects(atSun, night('sun', ['ghost']), 'INVALID_TARGET');
    rejects(
      atSun,
      { type: 'night', playerId: 'sun', targets: [], options: ['x'] },
      'INVALID_CHOICE',
    );
    const d = sunOnly(['b']);
    expect(d.phase.kind).toBe('day');
  });

  it('interdit la même cible deux nuits de suite et libère en passant', () => {
    const s0 = start({ wolf: 'MOON', sun: 'SUN', a: 'FOOL', b: 'FOOL', c: 'FOOL' });
    let s = toDay(s0, [night('wolf'), night('sun', ['a'])]);
    s = ballot(s, 'a', []);
    expect(s.phase.kind).toBe('night');
    const atSun = act(s, night('wolf'));
    rejects(atSun, night('sun', ['a']), 'INVALID_TARGET');
    // Ne choisir personne lève l'immunité : le vote peut alors frapper `a`.
    s = toDay(atSun, [night('sun')]);
    s = ballot(s, 'a', ['wolf', 'sun', 'b', 'c']);
    expect(alive(s, 'a')).toBe(false);
  });
});

describe('Interception', () => {
  it("consulte l'interception avant la résistance innée (Chariot non consommé)", () => {
    const s0 = start({ wolf: 'MOON', sun: 'SUN', car: 'CHARIOT', a: 'FOOL', b: 'FOOL' });
    let s = toDay(s0, [night('wolf'), night('sun', ['car'])]);
    s = ballot(s, 'car', ['wolf', 'sun', 'a', 'b']);
    expect(alive(s, 'car')).toBe(true);
    expect(findPlayer(s, 'car')?.roleState['shieldUsed']).toBe(false);
  });

  it("ne s'applique pas aux attaques de la nuit", () => {
    const s0 = start({ wolf: 'MOON', sun: 'SUN', a: 'FOOL', b: 'FOOL', c: 'FOOL' });
    const s = toDay(s0, [night('wolf', ['a']), night('sun', ['a'])]);
    expect(alive(s, 'a')).toBe(false);
  });
});
