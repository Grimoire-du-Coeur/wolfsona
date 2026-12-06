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
        expect(ally || partner, `${me.id} voit le rôle de ${p.id}`).toBe(true);
      }
    }
  });

  it('renvoie null pour un joueur absent de la partie', () => {
    expect(viewFor(start(FULL), 'ghost')).toBeNull();
  });
});
