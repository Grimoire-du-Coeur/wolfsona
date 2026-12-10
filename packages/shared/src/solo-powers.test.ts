import { describe, expect, it } from 'vitest';
import { apply, checkVictory, createGameWithRoles, type Action } from './engine.js';
import type { RoleId } from './registry.js';
import type { Rng } from './rng.js';
import {
  allegianceOf,
  at,
  findPlayer,
  type ErrorCode,
  type GameEvent,
  type GameState,
  type Player,
  type PlayerId,
} from './state.js';
import { viewFor } from './view.js';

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
const day = (playerId: PlayerId, options: string[] = ['annul']): Action => ({
  type: 'day',
  playerId,
  targets: [],
  options,
});
const timeout: Action = { type: 'timeout' };

/**
 * Joue la nuit jusqu'à son terme : chaque étape reçoit les actions des acteurs de son rôle,
 * puis expire (minuteur) si personne n'a plus rien à soumettre.
 */
function runNight(state: GameState, ...actions: Action[]): GameState {
  let s = state;
  const pending = [...actions];
  while (s.phase.kind === 'night') {
    const role = at(s.phase.order, s.phase.step);
    const current = s;
    const i = pending.findIndex(
      (a) => a.type === 'night' && findPlayer(current, a.playerId)?.role === role,
    );
    if (i === -1) {
      s = act(s, timeout);
    } else {
      const next = at(pending, i);
      pending.splice(i, 1);
      s = act(s, next);
    }
  }
  return s;
}

/** Fait expirer les étapes de nuit jusqu'à ce que ce soit au tour de `role`. */
function toStep(state: GameState, role: RoleId): GameState {
  let s = state;
  while (s.phase.kind === 'night' && at(s.phase.order, s.phase.step) !== role) {
    s = act(s, timeout);
  }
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

const everyone = (s: GameState): PlayerId[] => s.players.map((p) => p.id);
const unanimous = (s: GameState, target: PlayerId): GameState => ballot(s, target, everyone(s));
const abstain = (s: GameState): GameState => ballot(s, '', []);

const alive = (s: GameState, id: PlayerId): boolean | undefined => findPlayer(s, id)?.alive;
const player = (s: GameState, id: PlayerId): Player => {
  const p = findPlayer(s, id);
  if (p === undefined) throw new Error(id);
  return p;
};
const eventsOf = (s: GameState, kind: GameEvent['kind']) =>
  s.log.filter((e) => e.event.kind === kind);
const viewOf = (s: GameState, id: PlayerId) => {
  const v = viewFor(s, id);
  if (v === null) throw new Error(id);
  return v;
};
const summary = (s: GameState, viewer: PlayerId, id: PlayerId) => {
  const p = viewOf(s, viewer).players.find((x) => x.id === id);
  if (p === undefined) throw new Error(id);
  return p;
};
const ended = (s: GameState, winner: string): void => {
  expect(s.phase).toEqual({ kind: 'ended', winner });
};
const notEnded = (s: GameState): void => {
  expect(s.phase.kind).not.toBe('ended');
  expect(eventsOf(s, 'gameOver')).toHaveLength(0);
};

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('Le Pendu', () => {
  const BASE: Record<PlayerId, RoleId> = {
    wolf: 'MOON',
    hang: 'HANGED_MAN',
    a: 'FOOL',
    b: 'FOOL',
    c: 'FOOL',
  };

  it('gagne seul quand le village le condamne par son vote', () => {
    const s = unanimous(runNight(start(BASE)), 'hang');
    ended(s, 'hangedMan');
    expect(eventsOf(s, 'gameOver')).toEqual([
      { event: { kind: 'gameOver', winner: 'hangedMan' }, visibleTo: 'all' },
    ]);
    expect(checkVictory(s)).toBe('hangedMan');
  });

  it('joue le pouvoir de mort de La Tour amoureuse du Pendu avant de proclamer sa victoire', () => {
    let s = start({ lov: 'LOVERS', hang: 'HANGED_MAN', tow: 'TOWER', wolf: 'MOON', a: 'FOOL' });
    s = runNight(s, night('lov', ['hang', 'tow']));
    s = unanimous(s, 'hang');
    expect(s.phase).toMatchObject({ kind: 'deathTriggers', queue: ['tow'] });
    expect(alive(s, 'tow')).toBe(false);
    s = act(s, { type: 'deathAction', playerId: 'tow', targets: ['a'] });
    expect(alive(s, 'a')).toBe(false);
    ended(s, 'hangedMan');
  });

  it("joue le pouvoir de mort de L'Étoile amoureuse du Pendu avant de proclamer sa victoire", () => {
    let s = start({ lov: 'LOVERS', hang: 'HANGED_MAN', star: 'STAR', wolf: 'MOON', a: 'FOOL' });
    s = runNight(s, night('lov', ['hang', 'star']));
    s = unanimous(s, 'hang');
    expect(s.phase.kind).toBe('deathTriggers');
    s = act(s, { type: 'deathAction', playerId: 'star', targets: ['wolf'] });
    expect(eventsOf(s, 'roleRevealed')).toContainEqual({
      event: { kind: 'roleRevealed', player: 'wolf', role: 'MOON' },
      visibleTo: 'all',
    });
    ended(s, 'hangedMan');
  });

  it('reste vainqueur quand le chagrin tue le dernier loup', () => {
    let s = start({ lov: 'LOVERS', hang: 'HANGED_MAN', wolf: 'MOON', a: 'FOOL' });
    s = runNight(s, night('lov', ['hang', 'wolf']));
    s = unanimous(s, 'hang');
    expect(alive(s, 'wolf')).toBe(false);
    ended(s, 'hangedMan');
  });

  it('reste vainqueur quand le chagrin tue tout le monde', () => {
    // Un couple Pendu/Amoureux seul à deux serait déjà un couple mixte dès l'aube : on réaménage
    // un état de jour (loup tombé, couple posé) pour que le vote emporte les deux derniers vivants.
    const day1 = runNight(start({ lov: 'LOVERS', hang: 'HANGED_MAN', wolf: 'MOON' }));
    const s = ballot(
      {
        ...day1,
        bonds: [{ kind: 'love', players: ['lov', 'hang'] }],
        players: day1.players.map((p) => (p.id === 'wolf' ? { ...p, alive: false } : p)),
      },
      'hang',
      ['lov'],
    );
    expect(s.players.every((p) => !p.alive)).toBe(true);
    ended(s, 'hangedMan');
  });

  describe('ne gagne pas quand il meurt autrement', () => {
    it('dévoré par les loups', () => {
      const s = runNight(start(BASE), night('wolf', ['hang']));
      expect(alive(s, 'hang')).toBe(false);
      notEnded(s);
    });

    it('empoisonné par La Mort', () => {
      const s = runNight(
        start({ wolf: 'MOON', hang: 'HANGED_MAN', dth: 'DEATH', a: 'FOOL', b: 'FOOL' }),
        night('dth', ['hang']),
      );
      expect(alive(s, 'hang')).toBe(false);
      notEnded(s);
    });

    it('empoisonné par la Sorcière (La Mort)', () => {
      // Même potion, vue côté poison seul : la mort est de cause nocturne, jamais un vote.
      const s = runNight(
        start({ wolf: 'MOON', hang: 'HANGED_MAN', dth: 'DEATH', a: 'FOOL', b: 'FOOL' }),
        night('wolf', ['a']),
        night('dth', ['hang'], ['save']),
      );
      expect(alive(s, 'hang')).toBe(false);
      expect(alive(s, 'a')).toBe(true);
      notEnded(s);
    });

    it('abattu par La Tour', () => {
      let s = start({ wolf: 'MOON', tow: 'TOWER', hang: 'HANGED_MAN', a: 'FOOL', b: 'FOOL' });
      s = runNight(s, night('wolf', ['tow']));
      expect(s.phase.kind).toBe('deathTriggers');
      s = act(s, { type: 'deathAction', playerId: 'tow', targets: ['hang'] });
      expect(alive(s, 'hang')).toBe(false);
      notEnded(s);
      expect(s.phase.kind).toBe('day');
    });

    it('mort de chagrin', () => {
      let s = start({
        lov: 'LOVERS',
        wolf: 'MOON',
        hang: 'HANGED_MAN',
        a: 'FOOL',
        b: 'FOOL',
        c: 'FOOL',
      });
      s = runNight(s, night('lov', ['hang', 'a']), night('wolf', ['a']));
      expect(alive(s, 'hang')).toBe(false);
      expect(eventsOf(s, 'death').map((e) => e.event)).toContainEqual({
        kind: 'death',
        player: 'hang',
        role: 'HANGED_MAN',
        cause: 'grief',
      });
      notEnded(s);
    });
  });

  describe('sentence levée', () => {
    it('par Le Soleil puis par Tempérance : pas de victoire', () => {
      let s = start({
        sun: 'SUN',
        tem: 'TEMPERANCE',
        wolf: 'MOON',
        hang: 'HANGED_MAN',
        a: 'FOOL',
        b: 'FOOL',
        c: 'FOOL',
      });
      s = runNight(s, night('sun', ['hang']));
      s = unanimous(s, 'hang');
      expect(alive(s, 'hang')).toBe(true);
      notEnded(s);
      expect(s.phase.kind).toBe('night');

      s = runNight(s);
      s = act(s, day('tem'));
      s = unanimous(s, 'hang');
      expect(alive(s, 'hang')).toBe(true);
      expect(eventsOf(s, 'sentenceLifted')).toHaveLength(2);
      notEnded(s);
    });
  });

  describe('victoire des camps classiques', () => {
    it('le village gagne quand le Pendu vit et que les loups sont morts', () => {
      const s = unanimous(runNight(start(BASE)), 'wolf');
      expect(alive(s, 'hang')).toBe(true);
      ended(s, 'village');
    });

    it('les loups gagnent quand le Pendu est mort autrement et qu’ils sont les derniers', () => {
      let s = start({ wolf: 'MOON', hang: 'HANGED_MAN', a: 'FOOL', b: 'FOOL' });
      s = runNight(s, night('wolf', ['hang']));
      s = ballot(s, 'a', ['wolf', 'b']);
      notEnded(s);
      s = runNight(s, night('wolf', ['b']));
      ended(s, 'wolves');
    });
  });

  it('apparaît du village à La Papesse', () => {
    const s = runNight(
      start({ pri: 'PRIESTESS', wolf: 'MOON', hang: 'HANGED_MAN', a: 'FOOL' }),
      night('pri', ['hang']),
    );
    expect(eventsOf(s, 'inspection')).toEqual([
      { event: { kind: 'inspection', target: 'hang', camp: 'village' }, visibleTo: ['pri'] },
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('Le Diable', () => {
  const BASE: Record<PlayerId, RoleId> = {
    dev: 'DEVIL',
    wolf: 'MOON',
    a: 'FOOL',
    b: 'FOOL',
    c: 'FOOL',
  };

  describe('validation', () => {
    it('refuse une cible morte, soi-même, deux cibles et une option', () => {
      let s = runNight(start(BASE), night('wolf', ['a']));
      expect(alive(s, 'a')).toBe(false);
      s = abstain(s);
      s = toStep(s, 'DEVIL');
      rejects(s, night('dev', ['a']), 'INVALID_TARGET');
      rejects(s, night('dev', ['dev']), 'INVALID_TARGET');
      rejects(s, night('dev', ['b', 'c']), 'INVALID_TARGET');
      rejects(s, night('dev', ['ghost']), 'INVALID_TARGET');
      rejects(s, night('dev', ['b'], ['x']), 'INVALID_CHOICE');
      rejects(s, night('wolf', ['b']), 'NOT_YOUR_TURN');
    });

    it("accepte l'abstention", () => {
      const s = runNight(start(BASE), night('dev'));
      expect(s.log.some((e) => e.event.kind === 'death')).toBe(false);
      expect(s.phase.kind).toBe('day');
    });
  });

  describe("l'attaque nocturne", () => {
    it("tue sa cible à l'aube, en plus de celle des loups", () => {
      const s = runNight(start(BASE), night('wolf', ['a']), night('dev', ['b']));
      expect(alive(s, 'a')).toBe(false);
      expect(alive(s, 'b')).toBe(false);
      expect(eventsOf(s, 'death')).toHaveLength(2);
      notEnded(s);
    });

    it('est bloquée par L’Impératrice', () => {
      const s = runNight(
        start({ emp: 'EMPRESS', ...BASE }),
        night('emp', ['b']),
        night('wolf', ['a']),
        night('dev', ['b']),
      );
      expect(alive(s, 'b')).toBe(true);
      expect(alive(s, 'a')).toBe(false);
    });

    it('est encaissée par Le Chariot', () => {
      const s = runNight(start({ char: 'CHARIOT', ...BASE }), night('dev', ['char']));
      expect(alive(s, 'char')).toBe(true);
      expect(player(s, 'char').roleState['shieldUsed']).toBe(true);
      expect(eventsOf(s, 'attackSurvived')).toEqual([
        { event: { kind: 'attackSurvived', player: 'char' }, visibleTo: ['char'] },
      ]);
    });

    it('terrasse La Force, et les loups ne savent rien', () => {
      const s = runNight(start({ str: 'STRENGTH', ...BASE }), night('dev', ['str']));
      expect(alive(s, 'str')).toBe(false);
      expect(player(s, 'str').roleState['resisted']).toBe(false);
      expect(eventsOf(s, 'attackSurvived')).toHaveLength(0);
      expect(viewOf(s, 'wolf').events.some((e) => e.kind === 'attackSurvived')).toBe(false);
    });

    it('contraste : face aux loups, La Force résiste et eux le savent', () => {
      const s = runNight(start({ str: 'STRENGTH', ...BASE }), night('wolf', ['str']));
      expect(alive(s, 'str')).toBe(true);
      expect(eventsOf(s, 'attackSurvived')[0]?.visibleTo).toContain('wolf');
    });

    it("n'est pas visible de La Mort, qui ne peut pas non plus en sauver la victime", () => {
      const base = { dth: 'DEATH', ...BASE } as const;
      let s = start(base);
      s = act(s, night('wolf', ['a']));
      expect(viewOf(s, 'dth').attacks).toEqual(['a']);
      s = act(s, night('dth', [], ['save']));
      s = act(s, night('dev', ['b']));
      expect(alive(s, 'a')).toBe(true);
      expect(alive(s, 'b')).toBe(false);

      // Même victime pour les deux : le soin annule les loups, pas le Diable.
      const t = runNight(
        start(base),
        night('wolf', ['a']),
        night('dth', [], ['save']),
        night('dev', ['a']),
      );
      expect(alive(t, 'a')).toBe(false);
      expect(player(t, 'dth').roleState['healUsed']).toBe(true);
    });

    it('peut être tué par le poison de La Mort', () => {
      const s = runNight(start({ dth: 'DEATH', ...BASE }), night('dth', ['dev']));
      expect(alive(s, 'dev')).toBe(false);
      notEnded(s);
    });

    it('peut être dévoré par les loups', () => {
      const s = runNight(start(BASE), night('wolf', ['dev']));
      expect(alive(s, 'dev')).toBe(false);
      notEnded(s);
    });

    it('peut tuer un loup', () => {
      const s = runNight(start(BASE), night('dev', ['wolf']));
      expect(alive(s, 'wolf')).toBe(false);
      notEnded(s);
    });
  });

  describe('victoire', () => {
    it('ni le village ni les loups ne gagnent tant que le Diable vit', () => {
      // Plus de loup : le village ne gagne pas.
      const a = runNight(start({ dev: 'DEVIL', wolf: 'MOON', a: 'FOOL' }), night('dev', ['wolf']));
      expect(alive(a, 'wolf')).toBe(false);
      notEnded(a);
      // Que des loups et le Diable : les loups ne gagnent pas.
      const b = runNight(start({ dev: 'DEVIL', wolf: 'MOON', a: 'FOOL' }), night('wolf', ['a']));
      expect(alive(b, 'a')).toBe(false);
      notEnded(b);
    });

    it('gagne seul quand il est le dernier vivant', () => {
      const s = runNight(start({ dev: 'DEVIL', a: 'FOOL' }), night('dev', ['a']));
      ended(s, 'devil');
      expect(eventsOf(s, 'gameOver')[0]?.event).toEqual({ kind: 'gameOver', winner: 'devil' });
    });

    it('personne ne gagne quand il tue le dernier loup qui le tue aussi', () => {
      const s = runNight(
        start({ dev: 'DEVIL', wolf: 'MOON' }),
        night('wolf', ['dev']),
        night('dev', ['wolf']),
      );
      ended(s, 'none');
    });

    it('le couple mixte formé avec le Diable gagne quand ils sont les derniers', () => {
      let s = start({ lov: 'LOVERS', dev: 'DEVIL', wolf: 'MOON', a: 'FOOL' });
      s = runNight(s, night('lov', ['dev', 'a']), night('wolf', ['lov']), night('dev', ['wolf']));
      expect(s.players.filter((p) => p.alive).map((p) => p.id)).toEqual(['dev', 'a']);
      ended(s, 'lovers');
    });
  });

  describe('information', () => {
    it('paraît du camp des loups à La Papesse, jamais solitaire', () => {
      const s = runNight(start({ pri: 'PRIESTESS', ...BASE }), night('pri', ['dev']));
      expect(eventsOf(s, 'inspection')).toEqual([
        { event: { kind: 'inspection', target: 'dev', camp: 'wolves' }, visibleTo: ['pri'] },
      ]);
    });

    it("n'est pas aperçu par L'Ermite", () => {
      // Le Diable passe avant le loup dans l'ordre des joueurs : le tirage `() => 0` le prendrait.
      const s = runNight(
        start({ her: 'HERMIT', dev: 'DEVIL', wolf: 'MOON', a: 'FOOL' }),
        night('her', [], ['peek']),
      );
      expect(eventsOf(s, 'glimpse')).toEqual([
        { event: { kind: 'glimpse', player: 'wolf' }, visibleTo: ['her'] },
      ]);
      const alone = runNight(
        start({ her: 'HERMIT', dev: 'DEVIL', a: 'FOOL' }),
        night('her', [], ['peek']),
      );
      expect(eventsOf(alone, 'glimpse')).toHaveLength(0);
    });

    it('reste inconnu des loups, et ne connaît aucun loup', () => {
      const s = start(BASE);
      expect(summary(s, 'wolf', 'dev').role).toBeNull();
      expect(summary(s, 'dev', 'wolf').role).toBeNull();
      expect(viewOf(s, 'dev').allyChoices).toBeNull();
      const atDevil = toStep(s, 'DEVIL');
      expect(viewOf(atDevil, 'dev').yourTurn).toBe(true);
      expect(viewOf(atDevil, 'dev').allyChoices).toBeNull();
      expect(viewOf(atDevil, 'wolf').yourTurn).toBe(false);
    });

    it('ne laisse aucun événement visible des autres joueurs', () => {
      const s = runNight(
        start({ emp: 'EMPRESS', ...BASE }),
        night('emp', ['a']),
        night('dev', ['a']),
      );
      expect(alive(s, 'a')).toBe(true);
      const kinds = (id: PlayerId) => viewOf(s, id).events.map((e) => e.kind);
      expect(kinds('a')).toEqual(['phaseStarted', 'phaseStarted']);
      expect(kinds('b')).toEqual(['phaseStarted', 'phaseStarted']);
      expect(kinds('dev')).toEqual(['phaseStarted', 'phaseStarted']);
    });
  });

  describe('La Justice', () => {
    const JUSTICE_TABLE: Record<PlayerId, RoleId> = {
      jus: 'JUSTICE',
      dev: 'DEVIL',
      wolf: 'MOON',
      a: 'FOOL',
      b: 'FOOL',
    };

    it('juge juste l’exécution du Diable', () => {
      const s = ballot(runNight(start(JUSTICE_TABLE)), 'dev', ['jus', 'a', 'b']);
      expect(alive(s, 'dev')).toBe(false);
      expect(eventsOf(s, 'verdict')).toEqual([
        {
          event: { kind: 'verdict', player: 'dev', just: true, wolfVote: false },
          visibleTo: ['jus'],
        },
      ]);
    });

    it('ne compte pas le vote du Diable comme un vote de loup', () => {
      const s = ballot(runNight(start(JUSTICE_TABLE)), 'a', ['dev', 'jus', 'b']);
      expect(alive(s, 'a')).toBe(false);
      expect(eventsOf(s, 'verdict')[0]?.event).toEqual({
        kind: 'verdict',
        player: 'a',
        just: false,
        wolfVote: false,
      });
    });

    it('compte en revanche le vote d’un vrai loup', () => {
      const s = ballot(runNight(start(JUSTICE_TABLE)), 'a', ['wolf', 'jus', 'b']);
      expect(eventsOf(s, 'verdict')[0]?.event).toMatchObject({ wolfVote: true });
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('Le Pape', () => {
  const BASE: Record<PlayerId, RoleId> = {
    pope: 'HIEROPHANT',
    w1: 'MOON',
    w2: 'MOON',
    a: 'FOOL',
    b: 'FOOL',
    c: 'FOOL',
  };
  const converted = (s: GameState) => eventsOf(s, 'converted');

  describe('validation', () => {
    it('refuse une cible morte, soi-même, deux cibles et une option', () => {
      let s = runNight(start(BASE), night('w1', ['a']), night('w2', ['a']));
      expect(alive(s, 'a')).toBe(false);
      s = toStep(abstain(s), 'HIEROPHANT');
      rejects(s, night('pope', ['a']), 'INVALID_TARGET');
      rejects(s, night('pope', ['pope']), 'INVALID_TARGET');
      rejects(s, night('pope', ['b', 'c']), 'INVALID_TARGET');
      rejects(s, night('pope', ['ghost']), 'INVALID_TARGET');
      rejects(s, night('pope', ['b'], ['x']), 'INVALID_CHOICE');
    });

    it('refuse un second usage, mais accepte alors encore de ne rien faire', () => {
      let s = runNight(start(BASE), night('pope', ['a']));
      s = toStep(abstain(s), 'HIEROPHANT');
      rejects(s, night('pope', ['b']), 'ABILITY_SPENT');
      expect(apply(s, night('pope'), first).ok).toBe(true);
    });

    it('ne consomme rien sur une abstention ni sur un délai dépassé', () => {
      const abstained = runNight(start(BASE), night('pope'));
      expect(player(abstained, 'pope').roleState).toEqual({ conversionUsed: false });
      const timedOut = runNight(start(BASE));
      expect(player(timedOut, 'pope').roleState).toEqual({ conversionUsed: false });
      expect(converted(abstained)).toHaveLength(0);
      expect(converted(timedOut)).toHaveLength(0);
    });
  });

  describe('conversion', () => {
    it('un villageois ciblé apprend sa conversion et rien d’autre ne change', () => {
      const before = runNight(start(BASE));
      const s = runNight(start(BASE), night('pope', ['a']));
      expect(converted(s)).toEqual([
        { event: { kind: 'converted', camp: 'village' }, visibleTo: ['a'] },
      ]);
      expect(player(s, 'a')).toEqual({ ...player(before, 'a'), camp: 'village' });
      expect(player(s, 'pope').roleState).toEqual({ conversionUsed: true });
      for (const id of ['w1', 'w2', 'b', 'c']) expect(player(s, id)).toEqual(player(before, id));
      expect(s.bonds).toEqual(before.bonds);
    });

    it('un loup converti : événement privé, étape des loups toujours active, meute toujours visible', () => {
      let s = runNight(start(BASE), night('pope', ['w1']));
      expect(converted(s)).toEqual([
        { event: { kind: 'converted', camp: 'village' }, visibleTo: ['w1'] },
      ]);
      expect(viewOf(s, 'w2').events.some((e) => e.kind === 'converted')).toBe(false);
      expect(allegianceOf(player(s, 'w1'))).toBe('village');
      // La meute se voit encore, dans les deux sens.
      expect(summary(s, 'w2', 'w1').role).toBe('MOON');
      expect(summary(s, 'w1', 'w2').role).toBe('MOON');
      // Il agit toujours avec les loups.
      s = abstain(s);
      s = toStep(s, 'MOON');
      expect(viewOf(s, 'w1').yourTurn).toBe(true);
      s = act(s, night('w1', ['a']));
      expect(viewOf(s, 'w2').allyChoices).toEqual({ w1: { targets: ['a'], options: [] } });
      s = act(s, night('w2', ['a']));
      s = runNight(s);
      expect(alive(s, 'a')).toBe(false);
    });

    it('un loup converti paraît du village à La Papesse', () => {
      const s = runNight(
        start({ ...BASE, pri: 'PRIESTESS' }),
        night('pope', ['w1']),
        night('pri', ['w1']),
      );
      expect(eventsOf(s, 'inspection')).toEqual([
        { event: { kind: 'inspection', target: 'w1', camp: 'village' }, visibleTo: ['pri'] },
      ]);
    });

    it('un loup converti exécuté est une sentence injuste pour La Justice', () => {
      let s = runNight(start({ ...BASE, jus: 'JUSTICE' }), night('pope', ['w1']));
      s = ballot(s, 'w1', ['a', 'b']);
      expect(alive(s, 'w1')).toBe(false);
      expect(eventsOf(s, 'verdict')[0]?.event).toEqual({
        kind: 'verdict',
        player: 'w1',
        just: false,
        wolfVote: false,
      });
    });

    it('convertir le dernier loup donne la victoire au village', () => {
      const s = runNight(
        start({ pope: 'HIEROPHANT', wolf: 'MOON', a: 'FOOL', b: 'FOOL' }),
        night('pope', ['wolf']),
      );
      ended(s, 'village');
    });

    it('un converti seul face à de vrais loups : les loups gagnent', () => {
      let s = start({ pope: 'HIEROPHANT', w1: 'MOON', w2: 'MOON', a: 'FOOL' });
      s = runNight(s, night('pope', ['w1']), night('w2', ['pope']));
      expect(alive(s, 'pope')).toBe(false);
      notEnded(s);
      s = ballot(s, 'a', ['w1', 'w2']);
      ended(s, 'wolves');
    });

    it('un loup converti amoureux d’un villageois : plus de couple, victoire du village', () => {
      let s = start({ lov: 'LOVERS', pope: 'HIEROPHANT', wolf: 'MOON', vil: 'FOOL' });
      s = runNight(s, night('lov', ['wolf', 'vil']), night('pope', ['wolf']));
      ended(s, 'village');

      // Contre-épreuve sans conversion : le couple mixte, derniers debout, gagne seul.
      let t = start({ wolf: 'MOON', vil: 'FOOL' });
      t = { ...t, bonds: [{ kind: 'love', players: ['wolf', 'vil'] }] };
      expect(checkVictory(t)).toBe('lovers');
      const patched = {
        ...t,
        players: t.players.map((p) => (p.id === 'wolf' ? { ...p, camp: 'village' as const } : p)),
      };
      expect(checkVictory(patched)).toBe('village');
    });

    it('tient après la mort du Pape', () => {
      let s = runNight(start(BASE), night('pope', ['w1']));
      s = unanimous(s, 'pope');
      expect(alive(s, 'pope')).toBe(false);
      expect(allegianceOf(player(s, 'w1'))).toBe('village');
      notEnded(s);
    });

    it('viser le Pendu ou le Diable consomme le pouvoir sans effet ni événement', () => {
      for (const solo of ['HANGED_MAN', 'DEVIL'] as const) {
        const roles = { pope: 'HIEROPHANT', wolf: 'MOON', solo, a: 'FOOL', b: 'FOOL' } as const;
        const before = runNight(start(roles));
        const s = runNight(start(roles), night('pope', ['solo']));
        expect(player(s, 'pope').roleState).toEqual({ conversionUsed: true });
        expect(player(s, 'solo')).toEqual(player(before, 'solo'));
        expect(player(s, 'solo').camp).toBeUndefined();
        expect(converted(s)).toHaveLength(0);
        expect(s.log).toEqual(before.log);
      }
    });
  });

  describe('secret', () => {
    it('le converti est invisible des autres, sans identité du Pape', () => {
      const s = runNight(start(BASE), night('pope', ['a']));
      expect(JSON.stringify(converted(s))).not.toContain('pope');
      for (const id of ['pope', 'w1', 'w2', 'b', 'c']) {
        expect(viewOf(s, id).events.some((e) => e.kind === 'converted')).toBe(false);
      }
      expect(viewOf(s, 'a').events.filter((e) => e.kind === 'converted')).toEqual([
        { kind: 'converted', camp: 'village' },
      ]);
      // Le Pape lui-même n'a aucun événement de sa conversion.
      expect(s.log.every((e) => e.visibleTo === 'all' || !e.visibleTo.includes('pope'))).toBe(true);
      expect(viewOf(s, 'pope').you.roleState).toEqual({ conversionUsed: true });
    });

    it('le camp d’un joueur est caché des autres, alliés et amoureux compris', () => {
      let s = start({ ...BASE, lov: 'LOVERS' });
      s = runNight(s, night('lov', ['w1', 'a']), night('pope', ['w1']));
      // Soi-même : connu.
      expect(summary(s, 'w1', 'w1').camp).toBe('village');
      expect(summary(s, 'a', 'a').camp).toBe('village');
      // Allié loup et partenaire amoureux : le rôle se voit, pas le camp.
      expect(summary(s, 'w2', 'w1')).toMatchObject({ role: 'MOON', camp: null });
      expect(summary(s, 'a', 'w1')).toMatchObject({ role: 'MOON', camp: null });
      expect(summary(s, 'pope', 'w1').camp).toBeNull();
      expect(summary(s, 'b', 'w1').camp).toBeNull();
      // Une fois la partie finie, tout est public.
      const done = { ...s, phase: { kind: 'ended', winner: 'village' } } as const;
      expect(summary(done, 'b', 'w1').camp).toBe('village');
      expect(summary(done, 'b', 'w2').camp).toBe('wolves');
    });

    it('lit correctement un instantané ancien, sans champ camp', () => {
      const old = { id: 'x', role: 'MOON', alive: true, roleState: {} } as const;
      expect(Object.hasOwn(old, 'camp')).toBe(false);
      expect(allegianceOf(old)).toBe('wolves');
      expect(allegianceOf({ ...old, role: 'FOOL' })).toBe('village');
      expect(allegianceOf({ ...old, role: 'DEVIL' })).toBe('solo');
      expect(allegianceOf({ ...old, camp: 'village' })).toBe('village');
    });
  });
});
