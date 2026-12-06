import { describe, expect, it } from 'vitest';
import { apply, checkVictory, createGame, createGameWithRoles, type Action } from './engine.js';
import type { RoleId } from './registry.js';
import type { Rng } from './rng.js';
import { at, findPlayer, type ErrorCode, type GameState, type PlayerId } from './state.js';
import { viewFor } from './view.js';

// ── Outils ────────────────────────────────────────────────────────────────────

const first: Rng = () => 0;

/** Générateur déterministe (congruentiel linéaire) pour les tirages réalistes. */
function seeded(seed: number): Rng {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

function start(roles: Record<PlayerId, RoleId>): GameState {
  const result = createGameWithRoles(Object.entries(roles).map(([id, role]) => ({ id, role })));
  if (!result.ok) throw new Error(result.code);
  return result.state;
}

function act(state: GameState, action: Action, rng: Rng = first): GameState {
  const result = apply(state, action, rng);
  if (!result.ok) throw new Error(`${action.type} refusé : ${result.code}`);
  return result.state;
}

function rejects(state: GameState, action: Action, code: ErrorCode): void {
  expect(apply(state, action, first)).toEqual({ ok: false, code });
}

const night = (playerId: PlayerId, targets: PlayerId[] = [], options: string[] = []): Action => ({
  type: 'night',
  playerId,
  targets,
  options,
});
const vote = (playerId: PlayerId, target: PlayerId | null): Action => ({
  type: 'vote',
  playerId,
  target,
});
const shoot = (playerId: PlayerId, targets: PlayerId[] = []): Action => ({
  type: 'deathAction',
  playerId,
  targets,
});
const timeout: Action = { type: 'timeout' };

function step(state: GameState): RoleId | null {
  return state.phase.kind === 'night' ? at(state.phase.order, state.phase.step) : null;
}

/** Passe les étapes de nuit (minuteur expiré) jusqu'à celle de `role`. */
function skipTo(state: GameState, role: RoleId): GameState {
  let s = state;
  while (step(s) !== role) {
    if (s.phase.kind !== 'night') throw new Error(`étape ${role} jamais atteinte`);
    s = act(s, timeout);
  }
  return s;
}

/** Termine la nuit en cours sans autre action. */
function endNight(state: GameState): GameState {
  let s = state;
  while (s.phase.kind === 'night') s = act(s, timeout);
  return s;
}

const isAlive = (s: GameState, id: PlayerId) => findPlayer(s, id)?.alive;
const winner = (s: GameState) => (s.phase.kind === 'ended' ? s.phase.winner : null);
const events = (s: GameState) => s.log.map((e) => e.event);

/** La table complète : les 7 rôles, deux loups, un villageois. */
const FULL: Record<PlayerId, RoleId> = {
  wolf1: 'MOON',
  wolf2: 'MOON',
  seer: 'PRIESTESS',
  witch: 'DEATH',
  hunter: 'TOWER',
  cupid: 'LOVERS',
  hermit: 'HERMIT',
  fool: 'FOOL',
};

/** Les deux loups dévorent `target`. */
function wolvesEat(state: GameState, target: PlayerId): GameState {
  const s = skipTo(state, 'MOON');
  return act(act(s, night('wolf1', [target])), night('wolf2', [target]));
}

/** Tous les vivants votent contre `target` (qui, lui, vote blanc). */
function lynch(state: GameState, target: PlayerId): GameState {
  let s = state;
  for (const p of s.players.filter((pl) => pl.alive)) {
    s = act(s, vote(p.id, p.id === target ? null : target));
  }
  return s;
}

// ── Création ──────────────────────────────────────────────────────────────────

describe('création de partie', () => {
  it('distribue la composition prévue et commence la première nuit', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const result = createGame(ids, seeded(42));
    if (!result.ok) throw new Error(result.code);
    const roles = result.state.players.map((p) => p.role).sort();
    expect(roles).toEqual(['DEATH', 'FOOL', 'FOOL', 'MOON', 'MOON', 'PRIESTESS', 'TOWER']);
    expect(result.state.round).toBe(1);
    expect(result.state.phase.kind).toBe('night');
  });

  it('est rejouable à l’identique avec le même générateur', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    expect(createGame(ids, seeded(7))).toEqual(createGame(ids, seeded(7)));
  });

  it('refuse un effectif hors composition ou un joueur en double', () => {
    expect(createGame(['a', 'b', 'c', 'd', 'e'], first)).toEqual({
      ok: false,
      code: 'BAD_PLAYER_COUNT',
    });
    expect(createGame(['a', 'a', 'c', 'd', 'e', 'f'], first)).toEqual({
      ok: false,
      code: 'DUPLICATE_PLAYER',
    });
    expect(
      createGameWithRoles([
        { id: 'a', role: 'MOON' },
        { id: 'a', role: 'FOOL' },
      ]),
    ).toEqual({ ok: false, code: 'DUPLICATE_PLAYER' });
  });

  it('refuse deux exemplaires d’un rôle unique', () => {
    expect(
      createGameWithRoles([
        { id: 'a', role: 'PRIESTESS' },
        { id: 'b', role: 'PRIESTESS' },
        { id: 'c', role: 'MOON' },
      ]),
    ).toEqual({ ok: false, code: 'INVALID_COMPOSITION' });
  });

  it('donne à La Mort ses deux potions', () => {
    expect(findPlayer(start(FULL), 'witch')?.roleState).toEqual({
      healUsed: false,
      poisonUsed: false,
    });
  });

  it('ne reste pas bloquée sur une nuit sans acteur', () => {
    const s = start({ a: 'FOOL', b: 'FOOL' });
    expect(winner(s)).toBe('village');
  });
});

// ── Nuit ──────────────────────────────────────────────────────────────────────

describe('ordre de la nuit', () => {
  it('suit les priorités, Les Amoureux seulement la première nuit', () => {
    const s = start(FULL);
    expect(s.phase.kind === 'night' && s.phase.order).toEqual([
      'LOVERS',
      'MOON',
      'HERMIT',
      'PRIESTESS',
      'DEATH',
    ]);
    const night2 = act(endNight(s), timeout);
    expect(night2.round).toBe(2);
    expect(night2.phase.kind === 'night' && night2.phase.order).toEqual([
      'MOON',
      'HERMIT',
      'PRIESTESS',
      'DEATH',
    ]);
  });

  it('retire les rôles morts de la nuit suivante', () => {
    let s = wolvesEat(start(FULL), 'seer');
    s = endNight(s);
    expect(isAlive(s, 'seer')).toBe(false);
    s = act(s, timeout); // jour sans élimination
    expect(s.phase.kind === 'night' && s.phase.order).not.toContain('PRIESTESS');
  });

  it('refuse les actions hors de son tour, hors phase, ou de joueurs inconnus', () => {
    const s = skipTo(start(FULL), 'MOON');
    rejects(s, night('seer', ['wolf1']), 'NOT_YOUR_TURN');
    rejects(s, night('ghost', ['seer']), 'UNKNOWN_PLAYER');
    rejects(s, vote('seer', 'wolf1'), 'WRONG_PHASE');
    rejects(s, shoot('hunter', ['wolf1']), 'WRONG_PHASE');
  });
});

describe('La Lune — les loups', () => {
  it('attend tous les loups, puis désigne la victime de la majorité', () => {
    let s = skipTo(start(FULL), 'MOON');
    s = act(s, night('wolf1', ['fool']));
    expect(step(s)).toBe('MOON');
    s = act(s, night('wolf1', ['seer'])); // changement d'avis
    s = act(s, night('wolf2', ['seer']));
    expect(step(s)).toBe('HERMIT');
    s = endNight(s);
    expect(isAlive(s, 'seer')).toBe(false);
    expect(events(s)).toContainEqual({
      kind: 'death',
      player: 'seer',
      role: 'PRIESTESS',
      cause: 'night',
    });
  });

  it('tire au sort en cas d’égalité', () => {
    let s = skipTo(start(FULL), 'MOON');
    s = act(s, night('wolf1', ['fool']));
    s = act(s, night('wolf2', ['seer']), () => 0.99);
    s = endNight(s);
    expect(isAlive(s, 'seer')).toBe(false);
    expect(isAlive(s, 'fool')).toBe(true);
  });

  it('ne tue personne si aucun loup ne vote', () => {
    const s = endNight(start(FULL));
    expect(s.players.every((p) => p.alive)).toBe(true);
    expect(events(s)).toContainEqual({ kind: 'wolvesChoice', target: null });
  });

  it('interdit de viser un loup, un mort ou plusieurs joueurs', () => {
    const s = skipTo(start(FULL), 'MOON');
    rejects(s, night('wolf1', ['wolf2']), 'INVALID_TARGET');
    rejects(s, night('wolf1', ['seer', 'fool']), 'INVALID_TARGET');
    rejects(s, night('wolf1', ['nobody']), 'INVALID_TARGET');
    rejects(s, night('wolf1', ['seer'], ['peek']), 'INVALID_CHOICE');
  });
});

describe('La Papesse', () => {
  it('apprend le camp de sa cible, en privé', () => {
    let s = skipTo(start(FULL), 'PRIESTESS');
    s = act(s, night('seer', ['wolf2']));
    const entry = s.log.find((e) => e.event.kind === 'inspection');
    expect(entry).toEqual({
      event: { kind: 'inspection', target: 'wolf2', camp: 'wolves' },
      visibleTo: ['seer'],
    });
  });

  it('doit viser exactement un autre joueur vivant', () => {
    const s = skipTo(start(FULL), 'PRIESTESS');
    rejects(s, night('seer', []), 'INVALID_TARGET');
    rejects(s, night('seer', ['seer']), 'INVALID_TARGET');
    rejects(s, night('seer', ['wolf1'], ['x']), 'INVALID_CHOICE');
  });
});

describe("L'Ermite", () => {
  it('aperçoit un loup s’il entrouvre les yeux', () => {
    let s = skipTo(start(FULL), 'HERMIT');
    s = act(s, night('hermit', [], ['peek']), () => 0.99);
    expect(s.log.find((e) => e.event.kind === 'glimpse')).toEqual({
      event: { kind: 'glimpse', player: 'wolf2' },
      visibleTo: ['hermit'],
    });
  });

  it('ne voit rien s’il garde les yeux fermés', () => {
    let s = skipTo(start(FULL), 'HERMIT');
    s = act(s, night('hermit'));
    expect(events(s).some((e) => e.kind === 'glimpse')).toBe(false);
  });

  it('refuse une cible ou une option inconnue', () => {
    const s = skipTo(start(FULL), 'HERMIT');
    rejects(s, night('hermit', ['wolf1']), 'INVALID_TARGET');
    rejects(s, night('hermit', [], ['stare']), 'INVALID_CHOICE');
  });
});

describe('Les Amoureux', () => {
  it('lient deux joueurs qui se découvrent', () => {
    const s = act(start(FULL), night('cupid', ['seer', 'wolf1']));
    expect(s.bonds).toEqual([{ kind: 'love', players: ['seer', 'wolf1'] }]);
    expect(s.log.filter((e) => e.event.kind === 'bonded')).toEqual([
      { event: { kind: 'bonded', partner: 'wolf1', partnerRole: 'MOON' }, visibleTo: ['seer'] },
      {
        event: { kind: 'bonded', partner: 'seer', partnerRole: 'PRIESTESS' },
        visibleTo: ['wolf1'],
      },
    ]);
  });

  it('peuvent inclure Cupidon, mais jamais deux fois le même joueur', () => {
    const s = start(FULL);
    expect(apply(s, night('cupid', ['cupid', 'fool']), first).ok).toBe(true);
    rejects(s, night('cupid', ['fool', 'fool']), 'INVALID_TARGET');
    rejects(s, night('cupid', ['fool']), 'INVALID_TARGET');
    rejects(s, night('cupid', ['fool', 'ghost']), 'INVALID_TARGET');
    rejects(s, night('cupid', ['fool', 'seer'], ['x']), 'INVALID_CHOICE');
  });
});

// ── Cas exigés par CONTRIBUTING.md ────────────────────────────────────────────

describe('La Mort — deux rôles sur la même cible la même nuit', () => {
  it('voit la victime des loups et peut la sauver', () => {
    let s = skipTo(wolvesEat(start(FULL), 'fool'), 'DEATH');
    expect(viewFor(s, 'witch')?.attacks).toEqual(['fool']);
    s = act(s, night('witch', [], ['save']));
    expect(isAlive(s, 'fool')).toBe(true);
    expect(s.phase.kind).toBe('day');
    expect(findPlayer(s, 'witch')?.roleState['healUsed']).toBe(true);
  });

  it('empoisonner la victime des loups ne la tue qu’une fois', () => {
    let s = skipTo(wolvesEat(start(FULL), 'fool'), 'DEATH');
    s = act(s, night('witch', ['fool']));
    expect(events(s).filter((e) => e.kind === 'death')).toHaveLength(1);
  });

  it('peut sauver et empoisonner la même nuit, puis n’a plus de potion', () => {
    let s = skipTo(wolvesEat(start(FULL), 'fool'), 'DEATH');
    s = act(s, night('witch', ['wolf1'], ['save']));
    expect(isAlive(s, 'fool')).toBe(true);
    expect(isAlive(s, 'wolf1')).toBe(false);
    s = act(s, timeout); // jour
    s = act(skipTo(s, 'MOON'), night('wolf2', ['seer']));
    s = skipTo(s, 'DEATH');
    rejects(s, night('witch', [], ['save']), 'ABILITY_SPENT');
    rejects(s, night('witch', ['wolf2']), 'ABILITY_SPENT');
  });

  it('ne peut pas sauver sans victime, ni viser deux joueurs ou elle-même', () => {
    const s = skipTo(start(FULL), 'DEATH');
    expect(viewFor(s, 'witch')?.attacks).toEqual([]);
    rejects(s, night('witch', [], ['save']), 'INVALID_CHOICE');
    rejects(s, night('witch', ['wolf1', 'wolf2']), 'INVALID_TARGET');
    rejects(s, night('witch', ['witch']), 'INVALID_TARGET');
    rejects(s, night('witch', [], ['revive']), 'INVALID_CHOICE');
  });

  it('peut se sauver elle-même', () => {
    let s = skipTo(wolvesEat(start(FULL), 'witch'), 'DEATH');
    s = act(s, night('witch', [], ['save']));
    expect(isAlive(s, 'witch')).toBe(true);
  });
});

describe('un joueur qui meurt avec une action en attente', () => {
  it('la victime des loups agit encore cette nuit : les morts ne tombent qu’à l’aube', () => {
    let s = skipTo(wolvesEat(start(FULL), 'seer'), 'PRIESTESS');
    s = act(s, night('seer', ['wolf1']));
    s = endNight(s);
    expect(isAlive(s, 'seer')).toBe(false);
    expect(events(s)).toContainEqual({ kind: 'inspection', target: 'wolf1', camp: 'wolves' });
  });

  it('un mort ne peut plus voter ni agir', () => {
    let s = endNight(wolvesEat(start(FULL), 'seer'));
    rejects(s, vote('seer', 'wolf1'), 'PLAYER_DEAD');
    s = act(s, timeout);
    rejects(s, night('seer', ['wolf1']), 'PLAYER_DEAD');
  });

  it('La Tour tuée la nuit tire avant que le jour commence', () => {
    let s = endNight(wolvesEat(start(FULL), 'hunter'));
    expect(s.phase).toEqual({ kind: 'deathTriggers', queue: ['hunter'], next: 'day' });
    expect(viewFor(s, 'hunter')?.yourTurn).toBe(true);
    expect(viewFor(s, 'fool')?.pendingDeathAction).toBe('hunter');
    rejects(s, shoot('fool', ['wolf1']), 'NOT_YOUR_TURN');
    rejects(s, shoot('ghost', ['wolf1']), 'UNKNOWN_PLAYER');
    rejects(s, shoot('hunter', ['hunter']), 'INVALID_TARGET');
    rejects(s, shoot('hunter', ['wolf1', 'wolf2']), 'INVALID_TARGET');
    s = act(s, shoot('hunter', ['wolf1']));
    expect(isAlive(s, 'wolf1')).toBe(false);
    expect(s.phase.kind).toBe('day');
  });

  it('La Tour qui laisse filer son minuteur ne tire pas', () => {
    let s = endNight(wolvesEat(start(FULL), 'hunter'));
    s = act(s, timeout);
    expect(s.phase.kind).toBe('day');
    expect(s.players.filter((p) => !p.alive).map((p) => p.id)).toEqual(['hunter']);
  });

  it('La Tour peut choisir de ne viser personne', () => {
    let s = endNight(wolvesEat(start(FULL), 'hunter'));
    s = act(s, shoot('hunter'));
    expect(s.phase.kind).toBe('day');
  });
});

describe('la chaîne La Tour → Les Amoureux', () => {
  it('La Tour abat un amoureux : l’autre meurt de chagrin', () => {
    let s = act(start(FULL), night('cupid', ['seer', 'fool']));
    s = lynch(endNight(s), 'hunter');
    s = act(s, shoot('hunter', ['seer']));
    expect(isAlive(s, 'seer')).toBe(false);
    expect(isAlive(s, 'fool')).toBe(false);
    expect(events(s)).toContainEqual({
      kind: 'death',
      player: 'fool',
      role: 'FOOL',
      cause: 'grief',
    });
  });

  it('La Tour amoureuse meurt de chagrin et tire quand même', () => {
    let s = act(start(FULL), night('cupid', ['hunter', 'fool']));
    s = endNight(wolvesEat(s, 'fool'));
    expect(isAlive(s, 'hunter')).toBe(false);
    expect(s.phase.kind).toBe('deathTriggers');
    s = act(s, shoot('hunter', ['wolf2']));
    expect(isAlive(s, 'wolf2')).toBe(false);
  });
});

describe('la victoire au moment exact où le dernier loup meurt', () => {
  /** Une partie réduite : un loup, La Tour, deux villageois. */
  const SMALL: Record<PlayerId, RoleId> = {
    wolf: 'MOON',
    hunter: 'TOWER',
    a: 'FOOL',
    b: 'FOOL',
  };

  it('par le vote du village', () => {
    const s = lynch(endNight(start(SMALL)), 'wolf');
    expect(winner(s)).toBe('village');
    expect(events(s).at(-1)).toEqual({ kind: 'gameOver', winner: 'village' });
  });

  it('par le tir de La Tour, seulement une fois le tir résolu', () => {
    let s = lynch(endNight(start(SMALL)), 'hunter');
    expect(s.phase.kind).toBe('deathTriggers');
    expect(winner(s)).toBeNull();
    s = act(s, shoot('hunter', ['wolf']));
    expect(winner(s)).toBe('village');
  });

  it('par le chagrin d’un amoureux', () => {
    let s = act(start(FULL), night('cupid', ['wolf1', 'fool']));
    s = endNight(s);
    s = lynch(s, 'wolf2');
    expect(winner(s)).toBeNull();
    s = endNight(s);
    s = lynch(s, 'fool'); // fool meurt, wolf1 le suit : plus aucun loup
    expect(isAlive(s, 'wolf1')).toBe(false);
    expect(winner(s)).toBe('village');
  });

  it('les loups gagnent quand il ne reste qu’eux', () => {
    let s = start({ wolf: 'MOON', a: 'FOOL', b: 'FOOL' });
    s = act(s, night('wolf', ['a']));
    s = lynch(s, 'b');
    expect(winner(s)).toBe('wolves');
  });

  it('personne ne gagne si tout le monde meurt', () => {
    let s = start({ wolf: 'MOON', hunter: 'TOWER' });
    s = act(s, night('wolf', ['hunter']));
    s = act(s, shoot('hunter', ['wolf']));
    expect(winner(s)).toBe('none');
  });
});

describe('le couple qui traverse les camps', () => {
  it('gagne seul s’il est le dernier debout', () => {
    let s = start({ wolf: 'MOON', cupid: 'LOVERS', a: 'FOOL', b: 'FOOL' });
    s = act(s, night('cupid', ['wolf', 'a']));
    s = act(s, night('wolf', ['b']));
    expect(winner(s)).toBeNull();
    s = lynch(s, 'cupid');
    expect(winner(s)).toBe('lovers');
  });

  it('un couple du même camp ne gagne pas seul', () => {
    let s = start({ wolf: 'MOON', cupid: 'LOVERS', a: 'FOOL', b: 'FOOL' });
    s = act(s, night('cupid', ['a', 'b']));
    s = act(s, night('wolf', ['cupid']));
    expect(winner(s)).toBeNull();
    expect(checkVictory(s)).toBeNull();
  });
});

// ── Jour ──────────────────────────────────────────────────────────────────────

describe('le vote du jour', () => {
  const day = () => endNight(start(FULL));

  it('élimine le plus voté et lance la nuit suivante', () => {
    const s = lynch(day(), 'fool');
    expect(isAlive(s, 'fool')).toBe(false);
    expect(events(s)).toContainEqual({
      kind: 'death',
      player: 'fool',
      role: 'FOOL',
      cause: 'vote',
    });
    expect(s.phase.kind).toBe('night');
    expect(s.round).toBe(2);
  });

  it('n’élimine personne en cas d’égalité', () => {
    let s = day();
    s = act(s, vote('wolf1', 'seer'));
    s = act(s, vote('seer', 'wolf1'));
    s = act(s, timeout);
    expect(s.players.every((p) => p.alive)).toBe(true);
    expect(events(s)).toContainEqual({ kind: 'noElimination' });
  });

  it('compte blancs les votes manquants à la fin du minuteur', () => {
    let s = day();
    s = act(s, vote('wolf1', 'seer'));
    s = act(s, timeout);
    expect(isAlive(s, 'seer')).toBe(false);
  });

  it('permet de changer son vote, rend les votes publics', () => {
    let s = day();
    s = act(s, vote('wolf1', 'seer'));
    s = act(s, vote('wolf1', 'fool'));
    expect(viewFor(s, 'hermit')?.votes).toEqual({ wolf1: 'fool' });
  });

  it('refuse de voter pour soi, un mort ou un inconnu', () => {
    const s = day();
    rejects(s, vote('seer', 'seer'), 'INVALID_TARGET');
    rejects(s, vote('seer', 'ghost'), 'INVALID_TARGET');
    rejects(s, vote('ghost', 'seer'), 'UNKNOWN_PLAYER');
    rejects(s, night('seer', ['wolf1']), 'WRONG_PHASE');
  });
});

describe('fin de partie et immuabilité', () => {
  it('refuse toute action après la fin', () => {
    const s = start({ a: 'FOOL' });
    rejects(s, timeout, 'WRONG_PHASE');
    rejects(s, vote('a', null), 'WRONG_PHASE');
  });

  it('ne modifie jamais l’état reçu', () => {
    const s = skipTo(start(FULL), 'MOON');
    const snapshot = JSON.parse(JSON.stringify(s)) as unknown;
    act(act(s, night('wolf1', ['seer'])), night('wolf2', ['seer']));
    expect(s).toEqual(snapshot);
  });
});

// ── Vue filtrée ───────────────────────────────────────────────────────────────

describe('viewFor — ce que le serveur a le droit d’envoyer', () => {
  it('ne révèle aucun rôle vivant au villageois, sauf le sien', () => {
    const view = viewFor(start(FULL), 'fool');
    expect(view?.you.role).toBe('FOOL');
    expect(view?.players.filter((p) => p.role !== null).map((p) => p.id)).toEqual(['fool']);
  });

  it('les loups se reconnaissent et voient leurs choix', () => {
    let s = skipTo(start(FULL), 'MOON');
    s = act(s, night('wolf1', ['seer']));
    const view = viewFor(s, 'wolf2');
    expect(view?.players.filter((p) => p.role !== null).map((p) => p.id)).toEqual([
      'wolf1',
      'wolf2',
    ]);
    expect(view?.yourTurn).toBe(true);
    expect(view?.allyChoices).toEqual({ wolf1: { targets: ['seer'], options: [] } });
    expect(view?.attacks).toBeNull();
    expect(viewFor(s, 'seer')?.allyChoices).toBeNull();
    expect(viewFor(s, 'seer')?.yourTurn).toBe(false);
  });

  it('les amoureux voient le rôle de l’autre, Cupidon voit qui il a lié', () => {
    const s = act(start(FULL), night('cupid', ['seer', 'fool']));
    const known = (id: PlayerId) =>
      viewFor(s, id)
        ?.players.filter((p) => p.role !== null)
        .map((p) => p.id);
    expect(known('seer')).toEqual(['seer', 'fool']);
    expect(known('cupid')).toEqual(['cupid']);
    expect(viewFor(s, 'cupid')?.events).toContainEqual({
      kind: 'linked',
      players: ['seer', 'fool'],
    });
  });

  it('révèle le rôle des morts, et tout à la fin', () => {
    let s = endNight(wolvesEat(start(FULL), 'seer'));
    expect(viewFor(s, 'fool')?.players.find((p) => p.id === 'seer')?.role).toBe('PRIESTESS');
    s = start({ a: 'FOOL', b: 'FOOL' });
    expect(viewFor(s, 'a')?.players.every((p) => p.role !== null)).toBe(true);
    expect(viewFor(s, 'a')?.winner).toBe('village');
  });

  it('ne montre les événements privés qu’à leur destinataire', () => {
    let s = skipTo(wolvesEat(start(FULL), 'fool'), 'PRIESTESS');
    s = act(s, night('seer', ['wolf1']));
    const kinds = (id: PlayerId) => viewFor(s, id)?.events.map((e) => e.kind);
    expect(kinds('seer')).toContain('inspection');
    expect(kinds('fool')).not.toContain('inspection');
    expect(kinds('fool')).not.toContain('wolvesChoice');
    expect(kinds('wolf1')).toContain('wolvesChoice');
  });

  it('aucun joueur ne voit le rôle d’un vivant qui n’est ni lui, ni un allié, ni son amoureux', () => {
    let s = act(start(FULL), night('cupid', ['seer', 'fool']));
    s = endNight(wolvesEat(s, 'hermit'));
    for (const me of s.players) {
      const view = viewFor(s, me.id);
      for (const p of view?.players ?? []) {
        const other = findPlayer(s, p.id);
        if (p.role === null || other === undefined || !other.alive || p.id === me.id) continue;
        const ally = me.role === 'MOON' && other.role === 'MOON';
        const partner = s.bonds.some((b) => b.players.includes(me.id) && b.players.includes(p.id));
        const revealed = view?.events.some((e) => e.kind === 'roleRevealed' && e.player === p.id);
        expect(ally || partner || revealed, `${me.id} voit le rôle de ${p.id}`).toBe(true);
      }
    }
  });

  it('renvoie null pour un joueur absent de la partie', () => {
    expect(viewFor(start(FULL), 'ghost')).toBeNull();
  });
});

// ── L'Impératrice, Le Chariot, La Force ───────────────────────────────────────

/** Une table dédiée aux protections et résistances : les trois arcanes, La Mort, La Tour, deux loups. */
const GUARDED: Record<PlayerId, RoleId> = {
  wolf1: 'MOON',
  wolf2: 'MOON',
  empress: 'EMPRESS',
  witch: 'DEATH',
  hunter: 'TOWER',
  cupid: 'LOVERS',
  chariot: 'CHARIOT',
  force: 'STRENGTH',
  fool: 'FOOL',
  fool2: 'FOOL',
};

interface NightPlan {
  /** `null` : l'Impératrice agit mais ne protège personne. Absent : elle laisse filer son minuteur. */
  readonly protect?: PlayerId | null;
  readonly eat?: PlayerId;
  readonly poison?: PlayerId;
  readonly save?: boolean;
}

/** Joue une nuit entière selon le plan, et s'arrête au premier état qui n'est plus la nuit. */
function runNight(state: GameState, plan: NightPlan = {}): GameState {
  let s = state;
  if (plan.protect !== undefined) {
    const targets = plan.protect === null ? [] : [plan.protect];
    s = act(skipTo(s, 'EMPRESS'), night('empress', targets));
  }
  if (plan.eat !== undefined) s = wolvesEat(s, plan.eat);
  if (plan.poison !== undefined || plan.save === true) {
    s = act(
      skipTo(s, 'DEATH'),
      night(
        'witch',
        plan.poison === undefined ? [] : [plan.poison],
        plan.save === true ? ['save'] : [],
      ),
    );
  }
  return endNight(s);
}

/** Du jour (sans élimination) à la nuit suivante. */
const nextNight = (state: GameState): GameState => act(state, timeout);

const roleState = (s: GameState, id: PlayerId, key: string) => findPlayer(s, id)?.roleState[key];
const survivals = (s: GameState) => events(s).filter((e) => e.kind === 'attackSurvived');
const deaths = (s: GameState) => events(s).filter((e) => e.kind === 'death');

/** Une nuit calme, puis le village élimine La Tour, qui est en attente de tirer. */
const hunterLynched = (state: GameState): GameState => lynch(endNight(state), 'hunter');

describe("L'Impératrice", () => {
  it('agit entre Les Amoureux et La Lune', () => {
    const s = start(GUARDED);
    expect(s.phase.kind === 'night' && s.phase.order).toEqual([
      'LOVERS',
      'EMPRESS',
      'MOON',
      'DEATH',
    ]);
    const night2 = nextNight(endNight(s));
    expect(night2.phase.kind === 'night' && night2.phase.order).toEqual([
      'EMPRESS',
      'MOON',
      'DEATH',
    ]);
  });

  it('sauve sa cible des loups ET du poison de La Mort la même nuit', () => {
    const s = runNight(start(GUARDED), { protect: 'fool', eat: 'fool', poison: 'fool' });
    expect(isAlive(s, 'fool')).toBe(true);
    expect(deaths(s)).toEqual([]);
    expect(s.phase.kind).toBe('day');
    expect(roleState(s, 'witch', 'poisonUsed')).toBe(true);
  });

  it('ne protège que sa cible : un autre joueur attaqué meurt', () => {
    const s = runNight(start(GUARDED), { protect: 'fool', eat: 'fool2' });
    expect(isAlive(s, 'fool')).toBe(true);
    expect(isAlive(s, 'fool2')).toBe(false);
  });

  it('peut se protéger elle-même', () => {
    const s = runNight(start(GUARDED), { protect: 'empress', eat: 'empress' });
    expect(isAlive(s, 'empress')).toBe(true);
  });

  it('ne reprotège pas le même joueur deux nuits de suite, mais le peut une nuit plus tard', () => {
    let s = runNight(start(GUARDED), { protect: 'fool' });
    expect(roleState(s, 'empress', 'lastProtected')).toBe('fool');
    s = skipTo(nextNight(s), 'EMPRESS');
    rejects(s, night('empress', ['fool']), 'INVALID_TARGET');
    s = nextNight(runNight(s, { protect: 'fool2' }));
    expect(roleState(s, 'empress', 'lastProtected')).toBe('fool2');
    expect(apply(skipTo(s, 'EMPRESS'), night('empress', ['fool']), first).ok).toBe(true);
  });

  it('ne protège personne si son minuteur expire, et remet lastProtected à null', () => {
    let s = runNight(start(GUARDED), { protect: 'fool2' });
    s = runNight(nextNight(s), { eat: 'fool2' });
    expect(isAlive(s, 'fool2')).toBe(false);
    expect(roleState(s, 'empress', 'lastProtected')).toBeNull();
  });

  it('peut reprotéger après une nuit passée sans rien choisir', () => {
    let s = runNight(start(GUARDED), { protect: 'fool' });
    s = runNight(nextNight(s)); // minuteur expiré
    s = skipTo(nextNight(s), 'EMPRESS');
    expect(apply(s, night('empress', ['fool']), first).ok).toBe(true);
  });

  it('accepte de ne viser personne', () => {
    const s = runNight(start(GUARDED), { protect: null, eat: 'fool' });
    expect(roleState(s, 'empress', 'lastProtected')).toBeNull();
    expect(isAlive(s, 'fool')).toBe(false);
  });

  it('refuse un mort, un inconnu, deux cibles ou une option inconnue', () => {
    let s = runNight(start(GUARDED), { eat: 'fool' });
    s = skipTo(nextNight(s), 'EMPRESS');
    rejects(s, night('empress', ['fool']), 'INVALID_TARGET');
    rejects(s, night('empress', ['ghost']), 'INVALID_TARGET');
    rejects(s, night('empress', ['fool2', 'hunter']), 'INVALID_TARGET');
    rejects(s, night('empress', ['fool2'], ['bless']), 'INVALID_CHOICE');
    rejects(s, night('wolf1', ['fool2']), 'NOT_YOUR_TURN');
  });

  it('ne couvre pas le vote du village', () => {
    const s = lynch(runNight(start(GUARDED), { protect: 'fool' }), 'fool');
    expect(isAlive(s, 'fool')).toBe(false);
    expect(deaths(s)).toContainEqual({
      kind: 'death',
      player: 'fool',
      role: 'FOOL',
      cause: 'vote',
    });
  });

  it('ne couvre pas le tir de La Tour', () => {
    let s = runNight(start(GUARDED), { protect: 'fool', eat: 'hunter' });
    expect(s.phase.kind).toBe('deathTriggers');
    s = act(s, shoot('hunter', ['fool']));
    expect(isAlive(s, 'fool')).toBe(false);
    expect(deaths(s)).toContainEqual({
      kind: 'death',
      player: 'fool',
      role: 'FOOL',
      cause: 'ability',
    });
  });

  it("ne couvre pas le chagrin d'amour", () => {
    let s = act(start(GUARDED), night('cupid', ['fool', 'fool2']));
    s = runNight(s, { protect: 'fool2', eat: 'fool' });
    expect(isAlive(s, 'fool')).toBe(false);
    expect(isAlive(s, 'fool2')).toBe(false);
    expect(deaths(s)).toContainEqual({
      kind: 'death',
      player: 'fool2',
      role: 'FOOL',
      cause: 'grief',
    });
  });

  it('laisse La Mort voir la victime des loups, et gaspiller sa potion de vie', () => {
    let s = act(skipTo(start(GUARDED), 'EMPRESS'), night('empress', ['fool']));
    s = skipTo(wolvesEat(s, 'fool'), 'DEATH');
    expect(viewFor(s, 'witch')?.attacks).toEqual(['fool']);
    s = act(s, night('witch', [], ['save']));
    expect(isAlive(s, 'fool')).toBe(true);
    expect(roleState(s, 'witch', 'healUsed')).toBe(true);
    s = skipTo(wolvesEat(nextNight(s), 'fool'), 'DEATH');
    rejects(s, night('witch', [], ['save']), 'ABILITY_SPENT');
  });
});

describe('Le Chariot', () => {
  it('survit une fois aux loups, puis meurt à l’attaque suivante', () => {
    let s = runNight(start(GUARDED), { eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(true);
    expect(survivals(s)).toEqual([{ kind: 'attackSurvived', player: 'chariot' }]);
    expect(deaths(s)).toEqual([]);
    expect(s.phase.kind).toBe('day');
    s = runNight(nextNight(s), { eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(false);
  });

  it('survit une fois au poison, puis meurt à l’attaque suivante', () => {
    let s = runNight(start(GUARDED), { poison: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(true);
    s = runNight(nextNight(s), { eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(false);
  });

  it('survit une fois au tir de La Tour, puis meurt à l’attaque suivante', () => {
    let s = act(hunterLynched(start(GUARDED)), shoot('hunter', ['chariot']));
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(true);
    expect(s.phase.kind).toBe('night');
    s = runNight(s, { eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(false);
    expect(deaths(s)).toContainEqual({
      kind: 'death',
      player: 'chariot',
      role: 'CHARIOT',
      cause: 'night',
    });
  });

  it('encaisse la première attaque (loups) quand loups et poison tombent la même nuit, la seconde le tue', () => {
    const s = runNight(start(GUARDED), { eat: 'chariot', poison: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(false);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(true);
    expect(survivals(s)).toHaveLength(1);
    expect(deaths(s)).toHaveLength(1);
  });

  it('meurt au vote du village sans consommer son bouclier', () => {
    const s = lynch(endNight(start(GUARDED)), 'chariot');
    expect(isAlive(s, 'chariot')).toBe(false);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(survivals(s)).toEqual([]);
  });

  it('meurt de chagrin si son amoureux meurt, sans consommer son bouclier', () => {
    let s = act(start(GUARDED), night('cupid', ['chariot', 'fool']));
    s = runNight(s, { eat: 'fool' });
    expect(isAlive(s, 'chariot')).toBe(false);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(deaths(s)).toContainEqual({
      kind: 'death',
      player: 'chariot',
      role: 'CHARIOT',
      cause: 'grief',
    });
  });

  it('en survivant, ne déclenche rien : son amoureux La Tour vit et ne tire pas', () => {
    let s = act(start(GUARDED), night('cupid', ['chariot', 'hunter']));
    s = runNight(s, { eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(isAlive(s, 'hunter')).toBe(true);
    expect(deaths(s)).toEqual([]);
    expect(s.phase.kind).toBe('day');
  });

  it('en survivant au tir de La Tour, épargne son amoureux', () => {
    let s = act(start(GUARDED), night('cupid', ['chariot', 'fool']));
    s = act(hunterLynched(s), shoot('hunter', ['chariot']));
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(isAlive(s, 'fool')).toBe(true);
    expect(deaths(s)).toEqual([{ kind: 'death', player: 'hunter', role: 'TOWER', cause: 'vote' }]);
    expect(s.phase.kind).toBe('night');
  });

  it('ne consomme pas son bouclier s’il est protégé par L’Impératrice', () => {
    const s = runNight(start(GUARDED), { protect: 'chariot', eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(survivals(s)).toEqual([]);
  });

  it('ne consomme pas son bouclier s’il est sauvé par La Mort', () => {
    const s = runNight(start(GUARDED), { eat: 'chariot', save: true });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(survivals(s)).toEqual([]);
  });
});

describe('La Force', () => {
  it('survit une fois aux loups, puis meurt à leur deuxième attaque', () => {
    let s = runNight(start(GUARDED), { eat: 'force' });
    expect(isAlive(s, 'force')).toBe(true);
    expect(roleState(s, 'force', 'resisted')).toBe(true);
    expect(deaths(s)).toEqual([]);
    s = runNight(nextNight(s), { eat: 'force' });
    expect(isAlive(s, 'force')).toBe(false);
  });

  it('meurt au poison sans consommer sa résistance', () => {
    const s = runNight(start(GUARDED), { poison: 'force' });
    expect(isAlive(s, 'force')).toBe(false);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
    expect(survivals(s)).toEqual([]);
  });

  it('meurt au tir de La Tour sans consommer sa résistance', () => {
    const s = act(hunterLynched(start(GUARDED)), shoot('hunter', ['force']));
    expect(isAlive(s, 'force')).toBe(false);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('meurt au vote sans consommer sa résistance', () => {
    const s = lynch(endNight(start(GUARDED)), 'force');
    expect(isAlive(s, 'force')).toBe(false);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('résiste aux loups mais meurt du poison la même nuit, résistance consommée', () => {
    const s = runNight(start(GUARDED), { eat: 'force', poison: 'force' });
    expect(isAlive(s, 'force')).toBe(false);
    expect(roleState(s, 'force', 'resisted')).toBe(true);
    expect(survivals(s)).toHaveLength(1);
    expect(deaths(s)).toHaveLength(1);
  });

  it('garde sa résistance si La Mort la sauve', () => {
    const s = runNight(start(GUARDED), { eat: 'force', save: true });
    expect(isAlive(s, 'force')).toBe(true);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('garde sa résistance si L’Impératrice la protège', () => {
    const s = runNight(start(GUARDED), { protect: 'force', eat: 'force' });
    expect(isAlive(s, 'force')).toBe(true);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('épargne son amoureux quand elle résiste', () => {
    let s = act(start(GUARDED), night('cupid', ['force', 'fool']));
    s = runNight(s, { eat: 'force' });
    expect(isAlive(s, 'force')).toBe(true);
    expect(isAlive(s, 'fool')).toBe(true);
    expect(deaths(s)).toEqual([]);
  });
});

describe('Interactions des protections et résistances', () => {
  it('protection et sauvetage sur la même victime ne consomment aucun bouclier', () => {
    const s = runNight(start(GUARDED), { protect: 'chariot', eat: 'chariot', save: true });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(roleState(s, 'witch', 'healUsed')).toBe(true);
  });

  it('Le Chariot encaisse les loups tandis que La Force, empoisonnée, meurt', () => {
    const s = runNight(start(GUARDED), { eat: 'chariot', poison: 'force' });
    expect(isAlive(s, 'chariot')).toBe(true);
    expect(isAlive(s, 'force')).toBe(false);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('protégée par L’Impératrice, La Force échappe aux loups ET au poison sans rien perdre', () => {
    const s = runNight(start(GUARDED), { protect: 'force', eat: 'force', poison: 'force' });
    expect(isAlive(s, 'force')).toBe(true);
    expect(roleState(s, 'force', 'resisted')).toBe(false);
  });

  it('un Chariot qui a encaissé est ensuite vulnérable même si la nuit suivante l’Impératrice agit ailleurs', () => {
    let s = runNight(start(GUARDED), { eat: 'chariot' });
    s = runNight(nextNight(s), { protect: 'fool', eat: 'chariot' });
    expect(isAlive(s, 'chariot')).toBe(false);
  });

  it('égalité entre deux loups : un seul coup est porté, tiré au sort', () => {
    let s = skipTo(start(GUARDED), 'MOON');
    s = act(s, night('wolf1', ['chariot']));
    s = act(s, night('wolf2', ['force']), () => 0.99);
    s = endNight(s);
    expect(roleState(s, 'force', 'resisted')).toBe(true);
    expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
    expect(survivals(s)).toHaveLength(1);
  });

  it('aucun vote des loups : personne n’est touché', () => {
    const s = endNight(start(GUARDED));
    expect(s.players.every((p) => p.alive)).toBe(true);
    expect(survivals(s)).toEqual([]);
    expect(events(s)).toContainEqual({ kind: 'wolvesChoice', target: null });
  });

  it('vérifie la victoire après une aube sans mort : la partie continue, puis les loups gagnent', () => {
    let s = start({ wolf: 'MOON', force: 'STRENGTH', a: 'FOOL' });
    s = endNight(act(s, night('wolf', ['force'])));
    expect(winner(s)).toBeNull();
    expect(s.phase.kind).toBe('day');
    s = lynch(s, 'a');
    expect(winner(s)).toBeNull();
    s = act(s, night('wolf', ['force']));
    expect(winner(s)).toBe('wolves');
  });

  it('vérifie la victoire du village après une attaque encaissée', () => {
    let s = start({ wolf: 'MOON', chariot: 'CHARIOT', a: 'FOOL' });
    s = endNight(act(s, night('wolf', ['chariot'])));
    expect(winner(s)).toBeNull();
    s = lynch(s, 'wolf');
    expect(winner(s)).toBe('village');
  });
});

describe('viewFor — protections et résistances', () => {
  it('ne contient aucun champ protections, ni vivant ni mort', () => {
    let s = act(skipTo(start(GUARDED), 'EMPRESS'), night('empress', ['fool']));
    expect(step(s)).toBe('MOON');
    for (const p of s.players) {
      const view = viewFor(s, p.id);
      expect(Object.keys(view ?? {})).not.toContain('protections');
      expect(JSON.stringify(view)).not.toContain('protections');
    }
    s = endNight(s);
    for (const p of s.players)
      expect(JSON.stringify(viewFor(s, p.id))).not.toContain('protections');
  });

  it('ne montre lastProtected que dans le roleState de L’Impératrice', () => {
    const s = act(skipTo(start(GUARDED), 'EMPRESS'), night('empress', ['fool']));
    for (const p of s.players) {
      const json = JSON.stringify(viewFor(s, p.id));
      expect(json.includes('lastProtected'), p.id).toBe(p.id === 'empress');
    }
    expect(viewFor(s, 'empress')?.you.roleState).toEqual({ lastProtected: 'fool' });
  });

  it('montre l’attackSurvived du Chariot à lui seul', () => {
    const s = runNight(start(GUARDED), { eat: 'chariot' });
    for (const p of s.players) {
      const seen = viewFor(s, p.id)?.events.filter((e) => e.kind === 'attackSurvived');
      expect(seen, p.id).toEqual(
        p.id === 'chariot' ? [{ kind: 'attackSurvived', player: 'chariot' }] : [],
      );
    }
  });

  it('montre l’attackSurvived de La Force à elle et aux loups vivants seulement', () => {
    const s = runNight(start(GUARDED), { eat: 'force' });
    const witnesses = s.players
      .filter((p) => viewFor(s, p.id)?.events.some((e) => e.kind === 'attackSurvived'))
      .map((p) => p.id);
    expect(witnesses).toEqual(['wolf1', 'wolf2', 'force']);
  });

  it('ne montre pas l’attackSurvived de La Force à un loup déjà mort', () => {
    let t = start({ ...GUARDED, wolf3: 'MOON' });
    t = lynch(endNight(t), 'wolf3');
    t = runNight(t, { eat: 'force' });
    expect(viewFor(t, 'wolf3')?.events.some((e) => e.kind === 'attackSurvived')).toBe(false);
    expect(viewFor(t, 'wolf1')?.events.some((e) => e.kind === 'attackSurvived')).toBe(true);
  });

  it('rend identique pour un villageois l’aube sans mort, quelle que soit la cause de la survie', () => {
    const scenarios: GameState[] = [
      runNight(start(GUARDED), { eat: 'fool2', save: true }),
      runNight(start(GUARDED), { protect: 'fool2', eat: 'fool2' }),
      runNight(start(GUARDED), { eat: 'chariot' }),
      runNight(start(GUARDED), { eat: 'force' }),
    ];
    const [reference, ...others] = scenarios.map((s) => viewFor(s, 'fool'));
    expect(reference?.phase).toBe('day');
    expect(reference?.events.some((e) => e.kind === 'death' || e.kind === 'attackSurvived')).toBe(
      false,
    );
    for (const view of others) expect(view).toEqual(reference);
  });

  it('ne révèle pas le rôle d’un survivant aux autres', () => {
    for (const survivor of ['fool2', 'chariot', 'force']) {
      const plan: NightPlan =
        survivor === 'fool2' ? { protect: 'fool2', eat: 'fool2' } : { eat: survivor };
      const s = runNight(start(GUARDED), plan);
      expect(isAlive(s, survivor)).toBe(true);
      expect(viewFor(s, 'fool')?.players.find((p) => p.id === survivor)?.role).toBeNull();
      expect(viewFor(s, 'hunter')?.players.find((p) => p.id === survivor)?.role).toBeNull();
    }
  });
});

describe('pureté avec L’Impératrice, Le Chariot et La Force', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      Object.freeze(value);
      for (const inner of Object.values(value)) deepFreeze(inner);
    }
    return value;
  }

  it('apply ne mute jamais l’état reçu sur une nuit utilisant les trois rôles', () => {
    const frozenAct = (state: GameState, action: Action) => deepFreeze(act(state, action));
    let s = deepFreeze(start(GUARDED));
    const history: { before: unknown; state: GameState }[] = [];
    const play = (action: Action) => {
      history.push({ before: JSON.parse(JSON.stringify(s)) as unknown, state: s });
      s = frozenAct(s, action);
    };
    play(night('cupid', ['chariot', 'force']));
    play(night('empress', ['fool']));
    play(night('wolf1', ['chariot']));
    play(night('wolf2', ['chariot']));
    play(night('witch', ['force'], []));
    expect(s.phase.kind).toBe('day');
    for (const p of s.players.filter((pl) => pl.alive)) {
      play(vote(p.id, p.id === 'fool2' ? null : 'fool2'));
    }
    expect(s.phase.kind).toBe('night');
    play(timeout);
    for (const { before, state } of history) expect(state).toEqual(before);
  });
});

// ── Le Monde, La Justice, L'Étoile ────────────────────────────────────────────

/** Une table dédiée : les trois arcanes d'information, deux loups, La Mort, La Tour, deux Mats. */
const INFO: Record<PlayerId, RoleId> = {
  wolf1: 'MOON',
  wolf2: 'MOON',
  world: 'WORLD',
  justice: 'JUSTICE',
  star: 'STAR',
  witch: 'DEATH',
  hunter: 'TOWER',
  cupid: 'LOVERS',
  empress: 'EMPRESS',
  fool: 'FOOL',
  fool2: 'FOOL',
};

const ofKind = (s: GameState, kind: string) => s.log.filter((e) => e.event.kind === kind);
const verdicts = (s: GameState) => ofKind(s, 'verdict');
const revealedLog = (s: GameState) => ofKind(s, 'roleRevealed');
const queueOf = (s: GameState) => (s.phase.kind === 'deathTriggers' ? s.phase.queue : null);
const nightKill = (s: GameState, target: PlayerId) => endNight(wolvesEat(s, target));
const link = (s: GameState, a: PlayerId, b: PlayerId) => act(s, night('cupid', [a, b]));
/** Le premier jour, sans mort : tous les rôles sont encore là. */
const firstDay = () => endNight(start(INFO));

/** Tous les vivants votent contre `target`, sauf les loups qui votent blanc si `wolves` est faux. */
function ballots(state: GameState, target: PlayerId, wolves: boolean): GameState {
  let s = state;
  for (const p of s.players.filter((pl) => pl.alive)) {
    const blank = p.id === target || (!wolves && p.role === 'MOON');
    s = act(s, vote(p.id, blank ? null : target));
  }
  return s;
}

describe('Le Monde', () => {
  const SORTED: RoleId[] = [
    'FOOL',
    'FOOL',
    'EMPRESS',
    'LOVERS',
    'JUSTICE',
    'DEATH',
    'TOWER',
    'STAR',
    'MOON',
    'MOON',
    'WORLD',
  ];

  it('reçoit en privé la liste triée des rôles, avant la première nuit', () => {
    const s = start(INFO);
    const entries = ofKind(s, 'composition');
    expect(entries).toEqual([
      { event: { kind: 'composition', roles: SORTED }, visibleTo: ['world'] },
    ]);
    expect(s.log.findIndex((e) => e.event.kind === 'composition')).toBeLessThan(
      s.log.findIndex((e) => e.event.kind === 'phaseStarted'),
    );
  });

  it('donne le même événement quelle que soit la distribution des rôles', () => {
    const swapped: Record<PlayerId, RoleId> = {
      ...INFO,
      world: 'FOOL',
      fool: 'WORLD',
      wolf1: 'STAR',
      star: 'MOON',
    };
    const composition = (s: GameState) => ofKind(s, 'composition').map((e) => e.event);
    expect(composition(start(swapped))).toEqual(composition(start(INFO)));
    expect(ofKind(start(swapped), 'composition')[0]?.visibleTo).toEqual(['fool']);
  });

  it('reste figée après des morts et ne révèle aucun rôle vivant de plus', () => {
    const s = nightKill(start(INFO), 'hunter');
    const view = viewFor(act(s, shoot('hunter', ['fool2'])), 'world');
    expect(view?.events.filter((e) => e.kind === 'composition')).toEqual([
      { kind: 'composition', roles: SORTED },
    ]);
    const known = view?.players.filter((p) => p.role !== null && p.alive).map((p) => p.id);
    expect(known).toEqual(['world']);
  });

  it('n’a aucun tour de nuit, pas plus que La Justice ni L’Étoile', () => {
    const { phase } = start(INFO);
    const order = phase.kind === 'night' ? phase.order : [];
    expect(order).toContain('MOON');
    expect(order.filter((r) => ['WORLD', 'JUSTICE', 'STAR'].includes(r))).toEqual([]);
  });

  it('n’est pas distribué par les compositions prédéfinies, de 6 à 12 joueurs', () => {
    for (let n = 6; n <= 12; n++) {
      const ids = Array.from({ length: n }, (_, i) => `p${String(i)}`);
      const result = createGame(ids, seeded(n));
      if (!result.ok) throw new Error(result.code);
      const roles = result.state.players.map((p) => p.role);
      expect(roles.filter((r) => ['WORLD', 'JUSTICE', 'STAR'].includes(r))).toEqual([]);
      expect(ofKind(result.state, 'composition')).toEqual([]);
    }
  });
});

describe('La Justice', () => {
  const verdictOf = (s: GameState) => verdicts(s).map((e) => e.event);

  it('un loup lynché est juste, et un loup a voté contre lui', () => {
    const s = ballots(firstDay(), 'wolf1', true);
    expect(verdicts(s)).toEqual([
      {
        event: { kind: 'verdict', player: 'wolf1', just: true, wolfVote: true },
        visibleTo: ['justice'],
      },
    ]);
  });

  it('un villageois lynché est injuste ; wolfVote dépend des voix des loups', () => {
    expect(verdictOf(ballots(firstDay(), 'fool', true))).toEqual([
      { kind: 'verdict', player: 'fool', just: false, wolfVote: true },
    ]);
    expect(verdictOf(ballots(firstDay(), 'fool', false))).toEqual([
      { kind: 'verdict', player: 'fool', just: false, wolfVote: false },
    ]);
  });

  it('un vote résolu par le minuteur est jugé sur les bulletins présents', () => {
    let s = firstDay();
    for (const id of ['justice', 'hunter', 'world']) s = act(s, vote(id, 'wolf1'));
    s = act(s, vote('wolf2', 'fool'));
    expect(verdicts(s)).toEqual([]);
    s = act(s, timeout);
    expect(verdictOf(s)).toEqual([
      { kind: 'verdict', player: 'wolf1', just: true, wolfVote: false },
    ]);
  });

  it('n’a rien à dire sur une égalité, une mort de nuit ou un coup de La Tour', () => {
    let tie = firstDay();
    for (const p of tie.players) {
      const target = p.id === 'wolf1' ? 'fool' : p.id === 'wolf2' ? 'fool2' : null;
      tie = act(tie, vote(p.id, target));
    }
    expect(events(tie)).toContainEqual({ kind: 'noElimination' });
    expect(verdicts(tie)).toEqual([]);
    expect(verdicts(nightKill(start(INFO), 'fool'))).toEqual([]);

    const shot = act(lynch(firstDay(), 'hunter'), shoot('hunter', ['fool']));
    expect(isAlive(shot, 'fool')).toBe(false);
    expect(verdictOf(shot)).toEqual([
      { kind: 'verdict', player: 'hunter', just: false, wolfVote: true },
    ]);
  });

  it('ne juge pas l’amoureux mort de chagrin après un lynchage', () => {
    const s = lynch(endNight(link(start(INFO), 'fool', 'fool2')), 'fool');
    expect(isAlive(s, 'fool2')).toBe(false);
    expect(verdictOf(s)).toEqual([
      { kind: 'verdict', player: 'fool', just: false, wolfVote: true },
    ]);
  });

  it('est muette morte ou lynchée', () => {
    expect(verdicts(lynch(nightKill(start(INFO), 'justice'), 'wolf1'))).toEqual([]);
    expect(verdicts(lynch(firstDay(), 'justice'))).toEqual([]);
  });

  it('amoureuse du condamné : reçoit le verdict, puis meurt de chagrin', () => {
    const s = lynch(endNight(link(start(INFO), 'justice', 'fool')), 'fool');
    expect(isAlive(s, 'justice')).toBe(false);
    expect(verdicts(s)).toHaveLength(1);
    const at = (kind: string, cause?: string) =>
      s.log.findIndex(
        (e) =>
          e.event.kind === kind &&
          (cause === undefined || (e.event.kind === 'death' && e.event.cause === cause)),
      );
    expect(at('verdict')).toBeGreaterThan(at('death', 'vote'));
    expect(at('verdict')).toBeLessThan(at('death', 'grief'));
  });

  it('personne d’autre ne voit le verdict, qui ne contient aucun rôle', () => {
    const s = ballots(firstDay(), 'wolf1', true);
    for (const p of s.players) {
      const seen = viewFor(s, p.id)?.events.filter((e) => e.kind === 'verdict');
      expect(seen?.length, p.id).toBe(p.id === 'justice' ? 1 : 0);
    }
    expect(Object.keys(verdictOf(s)[0] ?? {}).sort()).toEqual([
      'just',
      'kind',
      'player',
      'wolfVote',
    ]);
  });
});

describe('L’Étoile', () => {
  const causes: [string, (s: GameState) => GameState][] = [
    ['les loups', (s) => nightKill(s, 'star')],
    ['le poison de La Mort', (s) => endNight(act(skipTo(s, 'DEATH'), night('witch', ['star'])))],
    ['le vote', (s) => lynch(endNight(s), 'star')],
    ['le tir de La Tour', (s) => act(lynch(endNight(s), 'hunter'), shoot('hunter', ['star']))],
    ['le chagrin', (s) => nightKill(link(s, 'star', 'fool'), 'fool')],
  ];

  it.each(causes)('mourant de %s, révèle en public le rôle de sa cible sans tuer', (_, die) => {
    const s = die(start(INFO));
    expect(queueOf(s)).toEqual(['star']);
    const dead = deaths(s).length;
    const after = act(s, shoot('star', ['cupid']));
    expect(revealedLog(after)).toEqual([
      { event: { kind: 'roleRevealed', player: 'cupid', role: 'LOVERS' }, visibleTo: 'all' },
    ]);
    expect(deaths(after)).toHaveLength(dead);
    expect(after.phase.kind).not.toBe('deathTriggers');
  });

  it('refuse une cible morte, inconnue, elle-même ou double', () => {
    const s = nightKill(link(start(INFO), 'star', 'fool'), 'fool');
    rejects(s, shoot('star', ['fool']), 'INVALID_TARGET');
    rejects(s, shoot('star', ['star']), 'INVALID_TARGET');
    rejects(s, shoot('star', ['ghost']), 'INVALID_TARGET');
    rejects(s, shoot('star', ['cupid', 'fool2']), 'INVALID_TARGET');
    expect(revealedLog(s)).toEqual([]);
  });

  it('ne révèle rien sans cible ou si son minuteur expire', () => {
    const s = nightKill(start(INFO), 'star');
    for (const after of [act(s, shoot('star')), act(s, timeout)]) {
      expect(after.phase.kind).toBe('day');
      expect(revealedLog(after)).toEqual([]);
    }
  });

  it('sauvée par La Mort ou protégée par L’Impératrice, elle ne se déclenche pas', () => {
    const saved = endNight(
      act(skipTo(wolvesEat(start(INFO), 'star'), 'DEATH'), night('witch', [], ['save'])),
    );
    const guarded = endNight(
      wolvesEat(act(skipTo(start(INFO), 'EMPRESS'), night('empress', ['star'])), 'star'),
    );
    for (const s of [saved, guarded]) {
      expect(isAlive(s, 'star')).toBe(true);
      expect(s.phase.kind).toBe('day');
    }
  });

  it('suit l’ordre des morts avec La Tour : Étoile puis Tour', () => {
    let s = wolvesEat(start(INFO), 'star');
    s = endNight(act(skipTo(s, 'DEATH'), night('witch', ['hunter'])));
    expect(queueOf(s)).toEqual(['star', 'hunter']);
    rejects(s, shoot('hunter', ['fool']), 'NOT_YOUR_TURN');
    s = act(s, shoot('star', ['fool']));
    expect(queueOf(s)).toEqual(['hunter']);
    s = act(s, shoot('hunter', ['fool']));
    expect(isAlive(s, 'fool')).toBe(false);
  });

  it('suit l’ordre des morts avec La Tour : Tour puis Étoile dont la cible est abattue', () => {
    let s = wolvesEat(start(INFO), 'hunter');
    s = endNight(act(skipTo(s, 'DEATH'), night('witch', ['star'])));
    expect(queueOf(s)).toEqual(['hunter', 'star']);
    s = act(s, shoot('hunter', ['fool']));
    rejects(s, shoot('star', ['fool']), 'INVALID_TARGET');
    s = act(s, shoot('star', ['cupid']));
    expect(revealedLog(s)).toHaveLength(1);
  });

  it('amoureuse : le chagrin précède la révélation', () => {
    const s = act(nightKill(link(start(INFO), 'star', 'fool'), 'fool'), shoot('star', ['cupid']));
    const index = (kind: string) => s.log.findIndex((e) => e.event.kind === kind);
    const grief = s.log.findIndex((e) => e.event.kind === 'death' && e.event.cause === 'grief');
    expect(grief).toBeGreaterThan(-1);
    expect(grief).toBeLessThan(index('roleRevealed'));
  });

  it('agit même si la partie est déjà gagnée, la victoire n’étant vérifiée qu’après', () => {
    const table: Record<PlayerId, RoleId> = {
      wolf: 'MOON',
      star: 'STAR',
      cupid: 'LOVERS',
      fool: 'FOOL',
      fool2: 'FOOL',
    };
    let s = endNight(link(start(table), 'wolf', 'star'));
    s = lynch(s, 'wolf');
    expect(isAlive(s, 'star')).toBe(false);
    expect(queueOf(s)).toEqual(['star']);
    s = act(s, shoot('star', ['fool']));
    expect(winner(s)).toBe('village');
    expect(revealedLog(s)).toHaveLength(1);
  });

  it('un loup révélé n’empêche ni son lynchage ni la suite de la partie', () => {
    let s = act(nightKill(start(INFO), 'star'), shoot('star', ['wolf1']));
    expect(viewFor(s, 'fool')?.players.find((p) => p.id === 'wolf1')?.role).toBe('MOON');
    s = lynch(s, 'wolf1');
    expect(isAlive(s, 'wolf1')).toBe(false);
    expect(s.phase.kind).toBe('night');
  });
});

describe('viewFor — Le Monde, La Justice, L’Étoile', () => {
  const roleOf = (s: GameState, viewer: PlayerId, id: PlayerId) =>
    viewFor(s, viewer)?.players.find((p) => p.id === id)?.role;

  it('un rôle révélé est visible de tous, et null avant', () => {
    const before = nightKill(start(INFO), 'star');
    for (const p of before.players.filter((pl) => pl.alive && pl.id !== 'cupid')) {
      expect(roleOf(before, p.id, 'cupid'), p.id).toBeNull();
    }
    const after = act(before, shoot('star', ['cupid']));
    for (const p of after.players.filter((pl) => pl.alive)) {
      expect(roleOf(after, p.id, 'cupid'), p.id).toBe('LOVERS');
    }
    expect(roleOf(after, 'fool', 'fool2')).toBeNull();
  });

  it('composition et verdict restent invisibles des autres, et roleState est vide', () => {
    const s = ballots(act(nightKill(start(INFO), 'star'), shoot('star', ['cupid'])), 'wolf1', true);
    for (const p of s.players.filter((pl) => pl.alive)) {
      const view = viewFor(s, p.id);
      const kinds = view?.events.map((e) => e.kind);
      expect(kinds?.includes('composition'), p.id).toBe(p.id === 'world');
      expect(kinds?.includes('verdict'), p.id).toBe(p.id === 'justice');
      if (['world', 'justice'].includes(p.id)) expect(view?.you.roleState).toEqual({});
    }
    expect(viewFor(s, 'fool')?.events).toContainEqual({
      kind: 'roleRevealed',
      player: 'cupid',
      role: 'LOVERS',
    });
  });
});

describe('pureté avec Le Monde, La Justice et L’Étoile', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      Object.freeze(value);
      for (const inner of Object.values(value)) deepFreeze(inner);
    }
    return value;
  }

  it('apply ne mute jamais l’état reçu, de la création au verdict', () => {
    let s = deepFreeze(start(INFO));
    const history: { before: unknown; state: GameState }[] = [];
    const play = (action: Action) => {
      history.push({ before: JSON.parse(JSON.stringify(s)) as unknown, state: s });
      s = deepFreeze(act(s, action));
    };
    play(night('cupid', ['justice', 'fool']));
    play(night('empress', ['fool2']));
    play(night('wolf1', ['star']));
    play(night('wolf2', ['star']));
    play(night('witch', [], []));
    play(shoot('star', ['cupid']));
    for (const p of s.players.filter((pl) => pl.alive)) {
      play(vote(p.id, p.id === 'fool' ? null : 'fool'));
    }
    expect(isAlive(s, 'justice')).toBe(false);
    expect(verdicts(s)).toHaveLength(1);
    for (const { before, state } of history) expect(state).toEqual(before);
  });
});

// ── L'Empereur, Tempérance, Le Soleil ─────────────────────────────────────────

/** Pouvoir de jour (action `day`) : par défaut, la déclaration de Tempérance. */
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

/** Choix de nuit d'un joueur, pour `playNight`. */
interface Pick {
  readonly targets?: PlayerId[];
  readonly options?: string[];
}

/**
 * Joue une nuit entière : chaque étape reçoit les choix de ses acteurs vivants (`picks`),
 * puis expire si elle n'est pas résolue (acteur sans choix, ou loup unique sur deux).
 */
function playNight(state: GameState, picks: Record<PlayerId, Pick> = {}): GameState {
  let s = state;
  while (s.phase.kind === 'night') {
    const index = s.phase.step;
    const role = step(s);
    for (const p of s.players.filter((pl) => pl.alive && pl.role === role && picks[pl.id])) {
      const pick = picks[p.id];
      s = act(s, night(p.id, pick?.targets ?? [], pick?.options ?? []));
    }
    if (s.phase.kind === 'night' && s.phase.step === index) s = act(s, timeout);
  }
  return s;
}

/** Les loups (`MOON`) dévorent `target` : choix de nuit pour `playNight`. */
const eats = (state: GameState, target: PlayerId): Record<PlayerId, Pick> =>
  Object.fromEntries(
    state.players.filter((p) => p.role === 'MOON').map((p) => [p.id, { targets: [target] }]),
  );

/** Les `voters` (vivants) votent contre `target` ; tous les autres vivants votent blanc. */
function voteAgainst(state: GameState, target: PlayerId, voters: readonly PlayerId[]): GameState {
  let s = state;
  for (const p of s.players.filter((pl) => pl.alive)) {
    s = act(s, vote(p.id, voters.includes(p.id) && p.id !== target ? target : null));
  }
  return s;
}

/** Tous les vivants, sauf `target`, votent contre lui. */
const everyoneVotes = (state: GameState, target: PlayerId): GameState =>
  voteAgainst(
    state,
    target,
    state.players.map((p) => p.id),
  );

/** Les bulletins dans l'ordre donné ; le dernier ferme le vote s'il complète la table. */
function castVotes(state: GameState, ballots: readonly (readonly [PlayerId, PlayerId | null])[]) {
  return ballots.reduce((acc, [voter, target]) => act(acc, vote(voter, target)), state);
}

const liftedLog = (s: GameState) => ofKind(s, 'sentenceLifted');
const phaseOf = (s: GameState) => s.phase.kind;

/** Cinq joueurs : un loup, L'Empereur et trois Mats. */
const EMP5: Record<PlayerId, RoleId> = {
  wolf: 'MOON',
  emp: 'EMPEROR',
  a: 'FOOL',
  b: 'FOOL',
  c: 'FOOL',
};

/** Cinq joueurs : un loup, Tempérance et trois Mats. */
const TEM5: Record<PlayerId, RoleId> = {
  wolf: 'MOON',
  tem: 'TEMPERANCE',
  a: 'FOOL',
  b: 'FOOL',
  c: 'FOOL',
};

/** Cinq joueurs : un loup, Le Soleil et trois Mats. */
const SUN5: Record<PlayerId, RoleId> = {
  wolf: 'MOON',
  sun: 'SUN',
  a: 'FOOL',
  b: 'FOOL',
  c: 'FOOL',
};

/** La grande table : tous les rôles qui interagissent avec le vote. */
const VOTE14: Record<PlayerId, RoleId> = {
  wolf1: 'MOON',
  wolf2: 'MOON',
  sun: 'SUN',
  witch: 'DEATH',
  hunter: 'TOWER',
  star: 'STAR',
  justice: 'JUSTICE',
  chariot: 'CHARIOT',
  force: 'STRENGTH',
  cupid: 'LOVERS',
  emp: 'EMPEROR',
  tem: 'TEMPERANCE',
  a: 'FOOL',
  b: 'FOOL',
};

describe("L'Empereur", () => {
  it('ses 2 voix font basculer le vote : 3 voix contre A battent 2 bulletins simples contre B', () => {
    const s = castVotes(endNight(start(EMP5)), [
      ['emp', 'a'],
      ['c', 'a'],
      ['wolf', 'b'],
      ['a', 'b'],
      ['b', null],
    ]);
    // Sans le double poids : 2 contre 2, égalité.
    expect(isAlive(s, 'a')).toBe(false);
    expect(isAlive(s, 'b')).toBe(true);
  });

  it('2 voix ne suffisent pas contre 3 bulletins simples', () => {
    const s = castVotes(endNight(start(EMP5)), [
      ['emp', 'a'],
      ['wolf', 'b'],
      ['c', 'b'],
      ['a', 'b'],
      ['b', null],
    ]);
    expect(isAlive(s, 'b')).toBe(false);
    expect(isAlive(s, 'a')).toBe(true);
  });

  it('une égalité pondérée n’élimine personne', () => {
    const s = castVotes(endNight(start(EMP5)), [
      ['emp', 'a'],
      ['wolf', 'b'],
      ['c', 'b'],
      ['a', null],
      ['b', null],
    ]);
    expect(events(s)).toContainEqual({ kind: 'noElimination' });
    expect(deaths(s)).toEqual([]);
    expect(phaseOf(s)).toBe('night');
  });

  it('mort, il ne pèse plus', () => {
    const table: Record<PlayerId, RoleId> = { ...EMP5, d: 'FOOL' };
    let s = playNight(start(table), eats(start(table), 'emp'));
    expect(isAlive(s, 'emp')).toBe(false);
    s = castVotes(s, [
      ['wolf', 'a'],
      ['b', 'a'],
      ['c', 'b'],
      ['d', 'b'],
      ['a', null],
    ]);
    expect(events(s)).toContainEqual({ kind: 'noElimination' });
  });

  it('son rôle est visible de CHAQUE joueur dès la nuit 1, et lui seul l’est', () => {
    const s = start({ wolf1: 'MOON', wolf2: 'MOON', emp: 'EMPEROR', a: 'FOOL', b: 'FOOL' });
    expect(phaseOf(s)).toBe('night');
    for (const viewer of s.players) {
      const view = viewFor(s, viewer.id);
      expect(view?.players.find((p) => p.id === 'emp')?.role, viewer.id).toBe('EMPEROR');
      for (const other of view?.players ?? []) {
        if (other.id === 'emp' || other.id === viewer.id) continue;
        const wolvesTogether = viewer.role === 'MOON' && other.id.startsWith('wolf');
        expect(other.role === null, `${viewer.id} -> ${other.id}`).toBe(!wolvesTogether);
      }
    }
    expect(revealedLog(s)).toEqual([
      { event: { kind: 'roleRevealed', player: 'emp', role: 'EMPEROR' }, visibleTo: 'all' },
    ]);
  });

  it('l’événement roleRevealed précède le phaseStarted de la nuit 1', () => {
    const kinds = events(start(EMP5)).map((e) => e.kind);
    expect(kinds.indexOf('roleRevealed')).toBeGreaterThan(-1);
    expect(kinds.indexOf('roleRevealed')).toBeLessThan(kinds.indexOf('phaseStarted'));
  });

  it('La Justice compte les bulletins bruts, pas les voix pondérées', () => {
    const table: Record<PlayerId, RoleId> = { ...EMP5, justice: 'JUSTICE' };
    // L'Empereur seul contre a : 1 bulletin brut (2 voix), a meurt ; aucun loup n'a voté contre lui.
    const alone = voteAgainst(endNight(start(table)), 'a', ['emp']);
    expect(verdicts(alone)).toEqual([
      {
        event: { kind: 'verdict', player: 'a', just: false, wolfVote: false },
        visibleTo: ['justice'],
      },
    ]);
    // Le loup vote contre a avec L'Empereur : le bulletin brut du loup est bien compté.
    const together = voteAgainst(endNight(start(table)), 'a', ['emp', 'wolf']);
    expect(verdicts(together).map((e) => e.event)).toEqual([
      { kind: 'verdict', player: 'a', just: false, wolfVote: true },
    ]);
  });

  it('un bulletin d’un inconnu pèse 1 (poids par défaut)', () => {
    const forged: GameState = {
      ...endNight(start(EMP5)),
      phase: { kind: 'day', votes: { ghost: 'a' } },
    };
    expect(isAlive(act(forged, timeout), 'a')).toBe(false);
  });
});

describe('Tempérance', () => {
  const dayOne = () => endNight(start(TEM5));

  it('accepte la déclaration le jour, sans clore le vote ni toucher aux bulletins', () => {
    const s = act(dayOne(), vote('a', 'b'));
    const after = act(s, day('tem'));
    expect(phaseOf(after)).toBe('day');
    expect(after.phase).toEqual(s.phase);
    expect(after.log).toEqual(s.log);
    expect(after.round).toBe(s.round);
    // Idempotente le même jour.
    expect(act(after, day('tem'))).toEqual(after);
  });

  it('à la clôture par le dernier bulletin, le condamné survit et la partie passe à la nuit', () => {
    const s = voteAgainst(act(dayOne(), day('tem')), 'a', ['wolf', 'b', 'c', 'tem']);
    expect(isAlive(s, 'a')).toBe(true);
    expect(deaths(s)).toEqual([]);
    expect(liftedLog(s)).toEqual([
      { event: { kind: 'sentenceLifted', player: 'a' }, visibleTo: 'all' },
    ]);
    expect(phaseOf(s)).toBe('night');
    expect(s.round).toBe(2);
    expect(roleState(s, 'tem', 'annulUsed')).toBe(true);
  });

  it('à la clôture par le minuteur, le condamné survit de la même façon', () => {
    let s = act(dayOne(), day('tem'));
    for (const id of ['wolf', 'b', 'c']) s = act(s, vote(id, 'a'));
    expect(phaseOf(s)).toBe('day');
    s = act(s, timeout);
    expect(isAlive(s, 'a')).toBe(true);
    expect(liftedLog(s)).toHaveLength(1);
    expect(phaseOf(s)).toBe('night');
    expect(roleState(s, 'tem', 'annulUsed')).toBe(true);
  });

  it('un second usage, plus tard, est refusé : ABILITY_SPENT', () => {
    let s = voteAgainst(act(dayOne(), day('tem')), 'a', ['wolf', 'b', 'c']);
    s = endNight(s);
    expect(phaseOf(s)).toBe('day');
    rejects(s, day('tem'), 'ABILITY_SPENT');
    s = voteAgainst(s, 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('une égalité ne consomme pas le pouvoir, réutilisable un autre jour', () => {
    let s = castVotes(act(dayOne(), day('tem')), [
      ['wolf', 'a'],
      ['b', 'c'],
      ['tem', null],
      ['a', null],
      ['c', null],
    ]);
    expect(events(s)).toContainEqual({ kind: 'noElimination' });
    expect(liftedLog(s)).toEqual([]);
    expect(roleState(s, 'tem', 'annulUsed')).toBe(false);
    s = act(endNight(s), day('tem'));
    s = voteAgainst(s, 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(true);
    expect(roleState(s, 'tem', 'annulUsed')).toBe(true);
  });

  it('aucun condamné (minuteur sans bulletin) : pouvoir non consommé', () => {
    const t = act(act(dayOne(), day('tem')), timeout);
    expect(liftedLog(t)).toEqual([]);
    expect(roleState(t, 'tem', 'annulUsed')).toBe(false);
    expect(apply(endNight(t), day('tem'), first).ok).toBe(true);
  });

  it('la déclaration d’un jour reste sans effet le jour suivant', () => {
    let s = act(act(dayOne(), day('tem')), timeout);
    s = voteAgainst(endNight(s), 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(false);
    expect(liftedLog(s)).toEqual([]);
    expect(roleState(s, 'tem', 'annulUsed')).toBe(false);
  });

  it('refuse la nuit : WRONG_PHASE', () => {
    rejects(start(TEM5), day('tem'), 'WRONG_PHASE');
  });

  it('refuse à une Tempérance morte : PLAYER_DEAD', () => {
    const s = playNight(start(TEM5), eats(start(TEM5), 'tem'));
    expect(isAlive(s, 'tem')).toBe(false);
    rejects(s, day('tem'), 'PLAYER_DEAD');
  });

  it('refuse un rôle sans pouvoir de jour et un inconnu', () => {
    const s = dayOne();
    rejects(s, day('a'), 'NOT_YOUR_TURN');
    rejects(s, day('wolf'), 'NOT_YOUR_TURN');
    rejects(s, day('ghost'), 'UNKNOWN_PLAYER');
  });

  it('refuse un choix invalide, des cibles, et une absence d’options', () => {
    const s = dayOne();
    rejects(s, day('tem', []), 'INVALID_CHOICE');
    rejects(s, day('tem', ['x']), 'INVALID_CHOICE');
    rejects(s, day('tem', ['annul', 'annul']), 'INVALID_CHOICE');
    rejects(s, day('tem', ['annul', 'x']), 'INVALID_CHOICE');
    rejects(s, day('tem', ['annul'], ['a']), 'INVALID_TARGET');
    rejects(s, { type: 'day', playerId: 'tem', targets: [] }, 'INVALID_CHOICE');
  });

  it('peut s’épargner elle-même', () => {
    const s = everyoneVotes(act(dayOne(), day('tem')), 'tem');
    expect(isAlive(s, 'tem')).toBe(true);
    expect(liftedLog(s)).toHaveLength(1);
  });

  it('une déclaration faite après des bulletins s’applique quand même', () => {
    let s = dayOne();
    for (const id of ['wolf', 'b']) s = act(s, vote(id, 'a'));
    s = castVotes(act(s, day('tem')), [
      ['c', 'a'],
      ['tem', 'a'],
      ['a', null],
    ]);
    expect(isAlive(s, 'a')).toBe(true);
  });

  it('n’intercepte pas un coup de nuit, ni pour un porteur mort pendant le jour', () => {
    const killed = playNight(start(TEM5), eats(start(TEM5), 'a'));
    expect(isAlive(killed, 'a')).toBe(false);
    expect(liftedLog(killed)).toEqual([]);
    // Porteur mort avec une déclaration du jour (état forgé : le moteur ne le produit pas).
    const declared = act(dayOne(), day('tem'));
    const dead: GameState = {
      ...declared,
      players: declared.players.map((p) => (p.id === 'tem' ? { ...p, alive: false } : p)),
    };
    const s = voteAgainst(dead, 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(false);
    expect(liftedLog(s)).toEqual([]);
  });
});

describe('Le Soleil', () => {
  const night1 = (pick: PlayerId[]) => playNight(start(SUN5), { sun: { targets: pick } });

  it('sa cible survit au vote du jour même en tête : personne n’est éliminé, pas même le second', () => {
    const s = castVotes(night1(['a']), [
      ['wolf', 'a'],
      ['sun', 'a'],
      ['b', 'a'],
      ['c', 'a'],
      ['a', 'b'],
    ]);
    expect(isAlive(s, 'a')).toBe(true);
    expect(isAlive(s, 'b')).toBe(true);
    expect(deaths(s)).toEqual([]);
    expect(liftedLog(s)).toEqual([
      { event: { kind: 'sentenceLifted', player: 'a' }, visibleTo: 'all' },
    ]);
    expect(phaseOf(s)).toBe('night');
  });

  it('elle meurt normalement au jour suivant si elle n’est pas redésignée', () => {
    let s = everyoneVotes(night1(['a']), 'a');
    expect(isAlive(s, 'a')).toBe(true);
    s = playNight(s, { sun: { targets: ['b'] } });
    s = everyoneVotes(s, 'a');
    expect(isAlive(s, 'a')).toBe(false);
    expect(liftedLog(s)).toHaveLength(1);
  });

  it('refuse soi-même, un inconnu, deux cibles et un mort : INVALID_TARGET', () => {
    const atSun = skipTo(start(SUN5), 'SUN');
    rejects(atSun, night('sun', ['sun']), 'INVALID_TARGET');
    rejects(atSun, night('sun', ['ghost']), 'INVALID_TARGET');
    rejects(atSun, night('sun', ['a', 'b']), 'INVALID_TARGET');
    // Un mort : c est tué la nuit 1, personne n'est éliminé le jour 1.
    let s = playNight(start(SUN5), eats(start(SUN5), 'c'));
    s = skipTo(act(s, timeout), 'SUN');
    rejects(s, night('sun', ['c']), 'INVALID_TARGET');
  });

  it('refuse la même cible deux nuits de suite', () => {
    const s = skipTo(everyoneVotes(night1(['a']), 'a'), 'SUN');
    rejects(s, night('sun', ['a']), 'INVALID_TARGET');
    expect(apply(s, night('sun', ['b']), first).ok).toBe(true);
  });

  it('refuse des options : INVALID_CHOICE', () => {
    rejects(skipTo(start(SUN5), 'SUN'), night('sun', ['a'], ['x']), 'INVALID_CHOICE');
  });

  it('une nuit sans choix (minuteur) remet l’interdiction à zéro', () => {
    let s = everyoneVotes(night1(['a']), 'a');
    s = playNight(s); // Le Soleil n'a pas choisi
    expect(roleState(s, 'sun', 'lit')).toBeNull();
    // Plus d'immunité : le vote peut frapper `a` ce jour-là.
    expect(isAlive(everyoneVotes(s, 'a'), 'a')).toBe(false);
    // Et la nuit suivante, `a` est de nouveau désignable.
    const t = skipTo(act(s, timeout), 'SUN');
    expect(phaseOf(t)).toBe('night');
    expect(apply(t, night('sun', ['a']), first).ok).toBe(true);
  });

  it('l’immunité tient si Le Soleil meurt cette nuit-là, mais pas au jour suivant', () => {
    let s = playNight(start(SUN5), { ...eats(start(SUN5), 'sun'), sun: { targets: ['a'] } });
    expect(isAlive(s, 'sun')).toBe(false);
    s = voteAgainst(s, 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(true);
    expect(liftedLog(s)).toHaveLength(1);
    s = voteAgainst(playNight(s), 'a', ['wolf', 'b', 'c']);
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('ne protège pas des loups', () => {
    const s = playNight(start(SUN5), { ...eats(start(SUN5), 'a'), sun: { targets: ['a'] } });
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('n’avertit pas la cible, et voter contre elle est accepté sans erreur', () => {
    const s = night1(['a']);
    expect(apply(s, vote('b', 'a'), first).ok).toBe(true);
    expect(events(s)).toEqual(events(playNight(start(SUN5))));
  });
});

describe('Interactions du vote (Empereur, Tempérance, Soleil)', () => {
  const day1 = () => playNight(start(VOTE14), { cupid: { targets: ['a', 'b'] } });

  /** Lève la sentence contre `target` au jour 1, par Le Soleil ou par Tempérance. */
  function lift(mechanism: 'sun' | 'tem', target: PlayerId): GameState {
    if (mechanism === 'tem') return everyoneVotes(act(day1(), day('tem')), target);
    const s = playNight(start(VOTE14), {
      cupid: { targets: ['a', 'b'] },
      sun: { targets: [target] },
    });
    return everyoneVotes(s, target);
  }

  describe.each(['sun', 'tem'] as const)('sentence levée par %s', (mechanism) => {
    it('pas de verdict de La Justice', () => {
      const s = lift(mechanism, 'a');
      expect(isAlive(s, 'a')).toBe(true);
      expect(liftedLog(s)).toHaveLength(1);
      expect(verdicts(s)).toEqual([]);
    });

    it('pas de tir de La Tour', () => {
      const s = lift(mechanism, 'hunter');
      expect(isAlive(s, 'hunter')).toBe(true);
      expect(phaseOf(s)).toBe('night');
      expect(queueOf(s)).toBeNull();
    });

    it('pas de révélation de L’Étoile', () => {
      const s = lift(mechanism, 'star');
      expect(isAlive(s, 'star')).toBe(true);
      expect(phaseOf(s)).toBe('night');
      // Le seul rôle révélé reste celui de L'Empereur.
      expect(revealedLog(s)).toHaveLength(1);
    });

    it('pas de chagrin d’amour', () => {
      const s = lift(mechanism, 'a');
      expect(isAlive(s, 'b')).toBe(true);
      expect(deaths(s)).toEqual([]);
    });

    it('le bouclier du Chariot n’est pas consommé', () => {
      const s = lift(mechanism, 'chariot');
      expect(isAlive(s, 'chariot')).toBe(true);
      expect(roleState(s, 'chariot', 'shieldUsed')).toBe(false);
      // Il reste disponible : la nuit suivante, les loups échouent encore.
      const n = playNight(s, eats(s, 'chariot'));
      expect(isAlive(n, 'chariot')).toBe(true);
      expect(roleState(n, 'chariot', 'shieldUsed')).toBe(true);
    });

    it('la résistance de La Force n’est pas consommée', () => {
      const s = lift(mechanism, 'force');
      expect(isAlive(s, 'force')).toBe(true);
      expect(roleState(s, 'force', 'resisted')).toBe(false);
      const n = playNight(s, eats(s, 'force'));
      expect(isAlive(n, 'force')).toBe(true);
      expect(roleState(n, 'force', 'resisted')).toBe(true);
    });

    it('un loup ainsi épargné survit au vote', () => {
      const s = lift(mechanism, 'wolf1');
      expect(isAlive(s, 'wolf1')).toBe(true);
      expect(liftedLog(s)).toHaveLength(1);
    });
  });

  it('La Mort peut empoisonner l’immunisé du Soleil', () => {
    const s = playNight(start(VOTE14), { sun: { targets: ['a'] }, witch: { targets: ['a'] } });
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('le chagrin atteint l’immunisé du Soleil', () => {
    const s = playNight(start(VOTE14), {
      cupid: { targets: ['a', 'b'] },
      sun: { targets: ['a'] },
      ...eats(start(VOTE14), 'b'),
    });
    expect(isAlive(s, 'b')).toBe(false);
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('le tir de La Tour atteint l’immunisé du Soleil', () => {
    let s = playNight(start(VOTE14), { sun: { targets: ['a'] } });
    s = everyoneVotes(s, 'hunter');
    expect(queueOf(s)).toEqual(['hunter']);
    s = act(s, shoot('hunter', ['a']));
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('les loups atteignent l’immunisé du Soleil', () => {
    const s = playNight(start(VOTE14), { ...eats(start(VOTE14), 'a'), sun: { targets: ['a'] } });
    expect(isAlive(s, 'a')).toBe(false);
  });

  it('Soleil et Tempérance sur le même condamné : un seul sentenceLifted', () => {
    const s0 = playNight(start(VOTE14), { sun: { targets: ['a'] } });
    const s = everyoneVotes(act(s0, day('tem')), 'a');
    expect(isAlive(s, 'a')).toBe(true);
    expect(liftedLog(s)).toHaveLength(1);
  });

  describe('ordre d’interception : celui de state.players', () => {
    // Le moteur consulte `intercept` joueur par joueur, dans l'ordre de `state.players`, et le
    // premier qui écarte le coup arrête la consultation : celui qui précède l'autre intercepte,
    // l'autre n'est pas consommé.
    const setup = (order: Record<PlayerId, RoleId>) => {
      const s = act(playNight(start(order), { sun: { targets: ['a'] } }), day('tem'));
      return everyoneVotes(s, 'a');
    };

    it('Le Soleil placé avant Tempérance intercepte : Tempérance reste disponible', () => {
      const s = setup({
        wolf: 'MOON',
        sun: 'SUN',
        tem: 'TEMPERANCE',
        a: 'FOOL',
        b: 'FOOL',
        c: 'FOOL',
      });
      expect(liftedLog(s)).toHaveLength(1);
      expect(roleState(s, 'tem', 'annulUsed')).toBe(false);
      expect(apply(endNight(s), day('tem'), first).ok).toBe(true);
    });

    it('Tempérance placée avant Le Soleil intercepte : son pouvoir est consommé', () => {
      const s = setup({
        wolf: 'MOON',
        tem: 'TEMPERANCE',
        sun: 'SUN',
        a: 'FOOL',
        b: 'FOOL',
        c: 'FOOL',
      });
      expect(liftedLog(s)).toHaveLength(1);
      expect(roleState(s, 'tem', 'annulUsed')).toBe(true);
    });
  });

  it('L’Empereur seul condamne par ses 2 voix, et Tempérance lève la sentence', () => {
    const s = voteAgainst(act(day1(), day('tem')), 'a', ['emp']);
    expect(isAlive(s, 'a')).toBe(true);
    expect(liftedLog(s)).toHaveLength(1);
    expect(roleState(s, 'tem', 'annulUsed')).toBe(true);
  });
});

describe('viewFor — Empereur, Tempérance, Soleil', () => {
  const others = (s: GameState, except: PlayerId) =>
    s.players.map((p) => p.id).filter((id) => id !== except);

  it('la déclaration de Tempérance est invisible des autres joueurs', () => {
    const before = endNight(start(TEM5));
    const after = act(before, day('tem'));
    for (const id of others(after, 'tem')) {
      expect(viewFor(after, id), id).toEqual(viewFor(before, id));
      expect(JSON.stringify(viewFor(after, id)), id).not.toMatch(/annul/);
    }
    expect(viewFor(after, 'tem')?.you.roleState).toEqual({ annulUsed: false, annulRound: 1 });
  });

  it('le choix du Soleil est invisible des autres, la cible comprise, avant et après la clôture', () => {
    const without = playNight(start(SUN5));
    const lit = playNight(start(SUN5), { sun: { targets: ['a'] } });
    for (const id of others(lit, 'sun')) {
      expect(viewFor(lit, id), id).toEqual(viewFor(without, id));
      expect(JSON.stringify(viewFor(lit, id)), id).not.toMatch(/litRound|"lit"/);
    }
    const closed = everyoneVotes(lit, 'a');
    expect(isAlive(everyoneVotes(without, 'a'), 'a')).toBe(false);
    for (const id of others(closed, 'sun')) {
      const seen = viewFor(closed, id)?.events.filter((e) => e.kind === 'sentenceLifted');
      expect(seen, id).toEqual([{ kind: 'sentenceLifted', player: 'a' }]);
      expect(JSON.stringify(viewFor(closed, id)?.events), id).not.toMatch(/sun|SUN/);
    }
    // La cible n'est pas prévenue : ses événements sont ceux de n'importe quel témoin.
    expect(viewFor(closed, 'a')?.events).toEqual(viewFor(closed, 'b')?.events);
  });

  it('sentenceLifted ne nomme ni auteur ni pouvoir', () => {
    const s = everyoneVotes(act(endNight(start(TEM5)), day('tem')), 'a');
    for (const p of s.players) {
      const seen = viewFor(s, p.id)?.events.filter((e) => e.kind === 'sentenceLifted');
      expect(seen, p.id).toHaveLength(1);
      expect(Object.keys(seen?.[0] ?? {}).sort(), p.id).toEqual(['kind', 'player']);
    }
  });
});

describe('pureté avec L’Empereur, Tempérance et Le Soleil', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      Object.freeze(value);
      for (const inner of Object.values(value)) deepFreeze(inner);
    }
    return value;
  }

  /** Joue la séquence en gelant chaque état, et vérifie qu'aucun n'a été modifié ensuite. */
  function playSequence(): GameState {
    let s = deepFreeze(start(VOTE14));
    const history: { before: unknown; state: GameState }[] = [];
    const play = (action: Action) => {
      history.push({ before: JSON.parse(JSON.stringify(s)) as unknown, state: s });
      s = deepFreeze(act(s, action));
    };
    const everyoneAgainstA = () => {
      for (const p of s.players.filter((pl) => pl.alive)) {
        play(vote(p.id, p.id === 'a' ? null : 'a'));
      }
    };
    // Nuit 1 : Le Soleil éclaire `a`.
    play(night('cupid', ['b', 'force']));
    play(night('wolf1', ['force']));
    play(night('wolf2', ['force']));
    play(night('sun', ['a']));
    play(timeout); // La Mort ne choisit rien
    // Jour 1 : Tempérance déclare, tout le monde vote contre `a` (L'Empereur pèse 2).
    play(day('tem'));
    everyoneAgainstA();
    expect(isAlive(s, 'a')).toBe(true);
    // Nuit 2 puis jour 2 : Le Soleil ne choisit personne, Tempérance (non consommée) intercepte.
    while (s.phase.kind === 'night') play(timeout);
    play(day('tem'));
    everyoneAgainstA();
    for (const { before, state } of history) expect(state).toEqual(before);
    return s;
  }

  it('day, nuit du Soleil, vote pondéré et interception ne mutent jamais l’état reçu', () => {
    const s = playSequence();
    expect(isAlive(s, 'a')).toBe(true);
    expect(liftedLog(s)).toHaveLength(2);
  });

  it('une même séquence redonne le même état (rejouabilité)', () => {
    expect(playSequence()).toEqual(playSequence());
  });

  it('une action refusée ne modifie pas l’état', () => {
    const s = deepFreeze(endNight(start(TEM5)));
    const before = JSON.parse(JSON.stringify(s)) as unknown;
    expect(apply(s, day('tem', ['x']), first).ok).toBe(false);
    expect(s).toEqual(before);
  });
});
