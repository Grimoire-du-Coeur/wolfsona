import { describe, expect, it } from 'vitest';
import { apply, checkVictory, createGameWithRoles, type Action } from './engine.js';
import type { RoleId } from './registry.js';
import type { Rng } from './rng.js';
import type { Camp } from './roles.js';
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
const rngOf =
  (n: number): Rng =>
  () =>
    n;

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
const day = (playerId: PlayerId): Action => ({
  type: 'day',
  playerId,
  targets: [],
  options: ['annul'],
});
const timeout: Action = { type: 'timeout' };

/** Joue la nuit jusqu'à son terme : chaque étape reçoit l'action de son rôle, sinon elle expire. */
function runNightWith(rng: Rng, state: GameState, ...actions: Action[]): GameState {
  let s = state;
  const pending = [...actions];
  while (s.phase.kind === 'night') {
    const role = at(s.phase.order, s.phase.step);
    const current = s;
    const i = pending.findIndex(
      (a) => a.type === 'night' && findPlayer(current, a.playerId)?.role === role,
    );
    if (i === -1) {
      s = act(s, timeout, rng);
    } else {
      const next = at(pending, i);
      pending.splice(i, 1);
      s = act(s, next, rng);
    }
  }
  return s;
}
const runNight = (state: GameState, ...actions: Action[]): GameState =>
  runNightWith(first, state, ...actions);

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
const unanimous = (s: GameState, target: PlayerId): GameState =>
  ballot(
    s,
    target,
    s.players.map((p) => p.id),
  );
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
const kindsFor = (s: GameState, id: PlayerId) => viewOf(s, id).events.map((e) => e.kind);
const roleSeen = (s: GameState, viewer: PlayerId, id: PlayerId) =>
  viewOf(s, viewer).players.find((x) => x.id === id)?.role;
const ended = (s: GameState, winner: string): void => {
  expect(s.phase).toEqual({ kind: 'ended', winner });
};
const notEnded = (s: GameState): void => {
  expect(s.phase.kind).not.toBe('ended');
  expect(eventsOf(s, 'gameOver')).toHaveLength(0);
};
const withDead = (s: GameState, ...ids: PlayerId[]): GameState => ({
  ...s,
  players: s.players.map((p) => (ids.includes(p.id) ? { ...p, alive: false } : p)),
});
const withCamp = (s: GameState, id: PlayerId, camp: Camp): GameState => ({
  ...s,
  players: s.players.map((p) => (p.id === id ? { ...p, camp } : p)),
});
/** Le camp du dernier événement `inspection` du journal. */
const lastInspection = (s: GameState): Camp | null => {
  const found = s.log.flatMap((e) => (e.event.kind === 'inspection' ? [e.event.camp] : []));
  return found.at(-1) ?? null;
};
const deathsOf = (s: GameState): PlayerId[] =>
  s.log.flatMap((e) => (e.event.kind === 'death' ? [e.event.player] : []));

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('Le Bateleur', () => {
  const BASE: Record<PlayerId, RoleId> = {
    wolf: 'MOON',
    mag: 'MAGICIAN',
    pri: 'PRIESTESS',
    a: 'FOOL',
    b: 'FOOL',
  };
  const veilThenProbe = (roles: Record<PlayerId, RoleId>, veil: boolean, target: PlayerId) =>
    lastInspection(
      runNight(start(roles), ...(veil ? [night('mag', [target])] : []), night('pri', [target])),
    );

  describe("l'illusion et La Papesse", () => {
    it.each([
      ['un villageois', 'FOOL', 'village', 'wolves'],
      ['un loup', 'MOON', 'wolves', 'village'],
      ['Le Pendu', 'HANGED_MAN', 'village', 'wolves'],
      ['Le Diable', 'DEVIL', 'wolves', 'village'],
    ] as const)('inverse le camp apparent de %s', (_label, role, plain, veiled) => {
      const roles = { ...BASE, x: role };
      expect(veilThenProbe(roles, false, 'x')).toBe(plain);
      expect(veilThenProbe(roles, true, 'x')).toBe(veiled);
    });

    it('inverse aussi un loup converti par Le Pape (qui paraissait du village)', () => {
      let s = start({ ...BASE, pope: 'HIEROPHANT', w2: 'MOON' });
      s = abstain(runNight(s, night('pope', ['w2'])));
      expect(allegianceOf(player(s, 'w2'))).toBe('village');
      expect(lastInspection(runNight(s, night('pri', ['w2'])))).toBe('village');
      expect(lastInspection(runNight(s, night('mag', ['w2']), night('pri', ['w2'])))).toBe(
        'wolves',
      );
    });

    it("ne dure qu'une nuit : sans illusion, le camp apparent normal revient", () => {
      const s1 = runNight(start(BASE), night('mag', ['a']), night('pri', ['a']));
      expect(eventsOf(s1, 'inspection')).toEqual([
        { event: { kind: 'inspection', target: 'a', camp: 'wolves' }, visibleTo: ['pri'] },
      ]);
      const s2 = runNight(abstain(s1), night('pri', ['a']));
      expect(lastInspection(s2)).toBe('village');
      expect(eventsOf(s2, 'inspection')).toHaveLength(2);
    });

    it('permet au Bateleur de se masquer lui-même', () => {
      const s = runNight(start(BASE), night('mag', ['mag']), night('pri', ['mag']));
      expect(lastInspection(s)).toBe('village');
    });
  });

  describe('discrétion', () => {
    const s1 = runNight(start(BASE), night('mag', ['a']), night('pri', ['a']));

    it("ne laisse aucune trace de l'illusion dans les vues de la cible, de La Papesse et des loups", () => {
      for (const id of ['a', 'pri', 'wolf']) {
        expect(JSON.stringify(viewOf(s1, id))).not.toContain('disguise');
      }
      expect(new Set(kindsFor(s1, 'a'))).toEqual(new Set(['phaseStarted']));
      expect(viewOf(s1, 'a').you.roleState).toEqual({});
      expect(new Set(kindsFor(s1, 'pri'))).toEqual(new Set(['phaseStarted', 'inspection']));
      expect(new Set(kindsFor(s1, 'wolf'))).toEqual(new Set(['phaseStarted', 'wolvesChoice']));
    });

    it("n'apparaît pas aux loups et ne voit aucun loup", () => {
      const roles = { w1: 'MOON', w2: 'MOON', mag: 'MAGICIAN', a: 'FOOL', b: 'FOOL' } as const;
      const s = act(start(roles), night('w1', ['a']));
      expect(viewOf(s, 'w2').allyChoices).toEqual({ w1: { targets: ['a'], options: [] } });
      expect(roleSeen(s, 'w1', 'mag')).toBeNull();
      expect(roleSeen(s, 'w1', 'w2')).toBe('MOON');
      expect(roleSeen(s, 'mag', 'w1')).toBeNull();
    });

    it("n'est jamais aperçu par L'Ermite, qui voit toujours les loups sans lui", () => {
      const roles = { wolf: 'MOON', mag: 'MAGICIAN', her: 'HERMIT', a: 'FOOL', b: 'FOOL' } as const;
      for (const r of [0, 0.5, 0.99]) {
        const s = runNightWith(rngOf(r), start(roles), night('her', [], ['peek']));
        expect(eventsOf(s, 'glimpse')).toEqual([
          { event: { kind: 'glimpse', player: 'wolf' }, visibleTo: ['her'] },
        ]);
      }
    });

    it('ne reçoit pas l’avertissement de La Force, que les loups reçoivent', () => {
      const roles = { wolf: 'MOON', mag: 'MAGICIAN', str: 'STRENGTH', a: 'FOOL' } as const;
      const s = runNight(start(roles), night('wolf', ['str']));
      expect(eventsOf(s, 'attackSurvived')).toEqual([
        { event: { kind: 'attackSurvived', player: 'str' }, visibleTo: ['str', 'wolf'] },
      ]);
      expect(kindsFor(s, 'mag')).not.toContain('attackSurvived');
      expect(kindsFor(s, 'wolf')).toContain('attackSurvived');
    });

    it("non-régression : sans Bateleur, L'Ermite aperçoit les loups et La Force les prévient", () => {
      const roles = { w1: 'MOON', w2: 'MOON', her: 'HERMIT', str: 'STRENGTH', a: 'FOOL' } as const;
      const peek = (r: number) =>
        eventsOf(runNightWith(rngOf(r), start(roles), night('her', [], ['peek'])), 'glimpse');
      expect(peek(0)).toEqual([{ event: { kind: 'glimpse', player: 'w1' }, visibleTo: ['her'] }]);
      expect(peek(0.99)).toEqual([
        { event: { kind: 'glimpse', player: 'w2' }, visibleTo: ['her'] },
      ]);
      const s = runNight(start(roles), night('w1', ['str']), night('w2', ['str']));
      expect(eventsOf(s, 'attackSurvived')).toEqual([
        { event: { kind: 'attackSurvived', player: 'str' }, visibleTo: ['str', 'w1', 'w2'] },
      ]);
    });
  });

  describe('refus', () => {
    const night2 = (): GameState =>
      toStep(abstain(runNight(start(BASE), night('mag', ['a']))), 'MAGICIAN');

    it('interdit la même cible deux nuits de suite', () => {
      rejects(night2(), night('mag', ['a']), 'INVALID_TARGET');
      expect(apply(night2(), night('mag', ['b']), first).ok).toBe(true);
    });

    it('remet l’interdiction à zéro après une nuit sans cible', () => {
      const s = abstain(runNight(abstain(runNight(start(BASE), night('mag', ['a'])))));
      expect(player(s, 'mag').roleState).toEqual({ lastVeiled: null });
      expect(apply(toStep(s, 'MAGICIAN'), night('mag', ['a']), first).ok).toBe(true);
    });

    it('refuse un mort, un inconnu, deux cibles et toute option', () => {
      const s = toStep(start(BASE), 'MAGICIAN');
      rejects(withDead(s, 'a'), night('mag', ['a']), 'INVALID_TARGET');
      rejects(s, night('mag', ['ghost']), 'INVALID_TARGET');
      rejects(s, night('mag', ['a', 'b']), 'INVALID_TARGET');
      rejects(s, night('mag', [], ['x']), 'INVALID_CHOICE');
    });
  });

  describe('victoire', () => {
    it('les loups gagnent avec lui quand ils sont seuls vivants', () => {
      ended(
        runNight(start({ wolf: 'MOON', mag: 'MAGICIAN', a: 'FOOL' }), night('wolf', ['a'])),
        'wolves',
      );
    });

    it('le village gagne quand il ne reste aucun loup, même seul face au Bateleur', () => {
      const roles = { wolf: 'MOON', mag: 'MAGICIAN', a: 'FOOL', b: 'FOOL', c: 'FOOL' } as const;
      const withVillagers = unanimous(runNight(start(roles)), 'wolf');
      ended(withVillagers, 'village');
      const duel = unanimous(runNight(start({ wolf: 'MOON', mag: 'MAGICIAN', a: 'FOOL' })), 'wolf');
      expect(duel.players.filter((p) => p.alive).map((p) => p.id)).toEqual(['mag', 'a']);
      ended(duel, 'village');
    });

    it('la partie continue face au Diable', () => {
      const s = runNight(start({ dev: 'DEVIL', mag: 'MAGICIAN', a: 'FOOL' }), night('dev', ['a']));
      expect(alive(s, 'a')).toBe(false);
      expect(checkVictory(s)).toBeNull();
      notEnded(s);
    });

    it('un couple Bateleur + villageois seuls debout gagne ensemble', () => {
      const roles = { lov: 'LOVERS', wolf: 'MOON', mag: 'MAGICIAN', a: 'FOOL' } as const;
      let s = runNight(start(roles), night('lov', ['mag', 'a']), night('wolf', ['lov']));
      notEnded(s);
      s = unanimous(s, 'wolf');
      ended(s, 'lovers');
    });

    it('converti par Le Pape, il sert le village', () => {
      const roles = { pope: 'HIEROPHANT', wolf: 'MOON', mag: 'MAGICIAN', a: 'FOOL' } as const;
      let s = runNight(start(roles), night('pope', ['mag']));
      expect(allegianceOf(player(s, 'mag'))).toBe('village');
      s = unanimous(s, 'wolf');
      ended(s, 'village');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('La Roue de Fortune', () => {
  const BASE: Record<PlayerId, RoleId> = {
    wolf: 'MOON',
    fort: 'FORTUNE',
    a: 'FOOL',
    b: 'FOOL',
    c: 'FOOL',
  };
  const SONDE = rngOf(0);
  const PROTECTION = rngOf(0.34);
  const IMMUNITE = rngOf(0.67);

  describe('tirage', () => {
    it.each([
      [0, 'PRIESTESS'],
      [0.34, 'EMPRESS'],
      [0.67, 'SUN'],
    ] as const)('le tirage %s donne %s, toujours le même', (r, power) => {
      const play = () => runNightWith(rngOf(r), start(BASE), night('fort', ['a']));
      expect(eventsOf(play(), 'fortune')).toEqual([
        { event: { kind: 'fortune', power }, visibleTo: ['fort'] },
      ]);
      expect(play().log).toEqual(play().log);
    });

    it('ne tire rien sans cible', () => {
      let calls = 0;
      const spy: Rng = () => {
        calls++;
        return 0;
      };
      const idle = runNightWith(spy, start(BASE));
      expect(calls).toBe(0);
      expect(eventsOf(idle, 'fortune')).toHaveLength(0);
      runNightWith(spy, start(BASE), night('fort', ['a']));
      expect(calls).toBe(1);
    });

    it("n'est visible que d'elle", () => {
      const s = runNightWith(SONDE, start(BASE), night('fort', ['a']));
      expect(kindsFor(s, 'fort')).toEqual(expect.arrayContaining(['fortune', 'inspection']));
      for (const id of ['wolf', 'a', 'b']) {
        expect(kindsFor(s, id)).not.toContain('fortune');
        expect(kindsFor(s, id)).not.toContain('inspection');
      }
    });
  });

  describe('sonde', () => {
    it.each([
      ['a', 'village'],
      ['wolf', 'wolves'],
    ] as const)('apprend le camp de %s', (target, camp) => {
      const s = runNightWith(SONDE, start(BASE), night('fort', [target]));
      expect(eventsOf(s, 'inspection')).toEqual([
        { event: { kind: 'inspection', target, camp }, visibleTo: ['fort'] },
      ]);
    });

    it("est trompée par l'illusion du Bateleur de la même nuit", () => {
      const roles = { ...BASE, mag: 'MAGICIAN' } as const;
      const fooled = runNightWith(SONDE, start(roles), night('mag', ['a']), night('fort', ['a']));
      expect(lastInspection(fooled)).toBe('wolves');
      expect(lastInspection(runNightWith(SONDE, start(roles), night('fort', ['a'])))).toBe(
        'village',
      );
    });
  });

  describe('protection', () => {
    it.each([
      ['des loups', {}, night('wolf', ['a'])],
      ['du poison de La Mort', { dth: 'DEATH' }, night('dth', ['a'])],
      ['du Diable', { dev: 'DEVIL' }, night('dev', ['a'])],
    ] as const)('écarte l’attaque %s à l’aube', (_label, extra, attack) => {
      const roles = { ...BASE, ...extra };
      const saved = runNightWith(PROTECTION, start(roles), attack, night('fort', ['a']));
      expect(alive(saved, 'a')).toBe(true);
      expect(deathsOf(saved)).toEqual([]);
      const exposed = runNightWith(SONDE, start(roles), attack, night('fort', ['a']));
      expect(alive(exposed, 'a')).toBe(false);
    });

    it('tient si elle meurt cette nuit-là', () => {
      const roles = { ...BASE, dth: 'DEATH' } as const;
      const s = runNightWith(
        PROTECTION,
        start(roles),
        night('wolf', ['fort']),
        night('fort', ['a']),
        night('dth', ['a']),
      );
      expect(deathsOf(s)).toEqual(['fort']);
      expect(alive(s, 'a')).toBe(true);
    });
  });

  describe('immunité', () => {
    it('le vote du lendemain ne condamne personne : sentence levée', () => {
      const s = unanimous(runNightWith(IMMUNITE, start(BASE), night('fort', ['a'])), 'a');
      expect(alive(s, 'a')).toBe(true);
      expect(eventsOf(s, 'sentenceLifted')).toEqual([
        { event: { kind: 'sentenceLifted', player: 'a' }, visibleTo: 'all' },
      ]);
      expect(deathsOf(s)).toEqual([]);
      expect(s.phase.kind).toBe('night');
    });

    it('ne vaut que pour le jour du même tour : la nuit suivante, la cible change', () => {
      let s = unanimous(runNightWith(IMMUNITE, start(BASE), night('fort', ['a'])), 'a');
      s = runNightWith(IMMUNITE, s, night('fort', ['b']));
      s = unanimous(s, 'a');
      expect(alive(s, 'a')).toBe(false);
    });

    it('tient si elle meurt cette nuit-là, puis expire avec le tour', () => {
      let s = runNightWith(IMMUNITE, start(BASE), night('wolf', ['fort']), night('fort', ['a']));
      expect(alive(s, 'fort')).toBe(false);
      s = unanimous(s, 'a');
      expect(alive(s, 'a')).toBe(true);
      s = unanimous(runNight(s), 'a');
      expect(alive(s, 'a')).toBe(false);
    });

    it("Tempérance placée avant elle dans l'ordre des joueurs écarte le coup et dépense son annulation", () => {
      const roles = { tem: 'TEMPERANCE', ...BASE } as const;
      let s = runNightWith(IMMUNITE, start(roles), night('fort', ['a']));
      s = unanimous(act(s, day('tem')), 'a');
      expect(alive(s, 'a')).toBe(true);
      expect(eventsOf(s, 'sentenceLifted')).toHaveLength(1);
      expect(player(s, 'tem').roleState['annulUsed']).toBe(true);
    });

    it("placée avant Tempérance, elle écarte le coup et laisse l'annulation intacte", () => {
      const roles = {
        fort: 'FORTUNE',
        tem: 'TEMPERANCE',
        wolf: 'MOON',
        a: 'FOOL',
        b: 'FOOL',
      } as const;
      let s = runNightWith(IMMUNITE, start(roles), night('fort', ['a']));
      s = unanimous(act(s, day('tem')), 'a');
      expect(alive(s, 'a')).toBe(true);
      expect(eventsOf(s, 'sentenceLifted')).toHaveLength(1);
      expect(player(s, 'tem').roleState['annulUsed']).toBe(false);
    });

    it('avec Le Soleil sur la même cible, une seule sentence est levée', () => {
      const roles = { sun: 'SUN', ...BASE } as const;
      let s = runNightWith(IMMUNITE, start(roles), night('sun', ['a']), night('fort', ['a']));
      s = unanimous(s, 'a');
      expect(alive(s, 'a')).toBe(true);
      expect(eventsOf(s, 'sentenceLifted')).toHaveLength(1);
    });
  });

  describe('refus', () => {
    const s = toStep(start(BASE), 'FORTUNE');

    it('refuse de se viser, de viser un mort, deux cibles ou une option', () => {
      rejects(s, night('fort', ['fort']), 'INVALID_TARGET');
      rejects(withDead(s, 'a'), night('fort', ['a']), 'INVALID_TARGET');
      rejects(s, night('fort', ['ghost']), 'INVALID_TARGET');
      rejects(s, night('fort', ['a', 'b']), 'INVALID_TARGET');
      rejects(s, night('fort', [], ['x']), 'INVALID_CHOICE');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('Le Jugement', () => {
  const BASE: Record<PlayerId, RoleId> = {
    wolf: 'MOON',
    jug: 'JUDGEMENT',
    a: 'FOOL',
    b: 'FOOL',
    c: 'FOOL',
    d: 'FOOL',
  };

  /**
   * Nuit 1 (`night1`), jour 1 (`day1`, blanc par défaut), puis nuit 2 où Le Jugement ramène
   * `victim` (plus `night2`). Rend l'état au jour 2.
   */
  function revived(
    roles: Record<PlayerId, RoleId>,
    victim: PlayerId,
    night1: Action[],
    night2: Action[] = [],
    day1: (s: GameState) => GameState = abstain,
  ): GameState {
    let s = runNight(start(roles), ...night1);
    while (s.phase.kind === 'deathTriggers') s = act(s, timeout);
    return runNight(day1(s), night('jug', [victim]), ...night2);
  }

  describe('la résurrection', () => {
    it('rend le même rôle, état et allégeance, avec un événement public sans auteur', () => {
      const roles = { ...BASE, x: 'TEMPERANCE' } as const;
      const before = player(withCamp(start(roles), 'x', 'wolves'), 'x');
      const s0 = withCamp(start(roles), 'x', 'wolves');
      let s = runNight(s0, night('wolf', ['x']));
      expect(alive(s, 'x')).toBe(false);
      s = runNight(abstain(s), night('jug', ['x']));
      expect(player(s, 'x')).toEqual(before);
      expect(allegianceOf(player(s, 'x'))).toBe('wolves');
      expect(s.phase.kind).toBe('day');
      expect(eventsOf(s, 'revived')).toEqual([
        { event: { kind: 'revived', player: 'x' }, visibleTo: 'all' },
      ]);
      for (const id of ['wolf', 'a', 'x']) {
        expect(viewOf(s, id).events).toContainEqual({ kind: 'revived', player: 'x' });
      }
    });

    it('ne sert qu’une fois', () => {
      const s = revived(BASE, 'a', [night('wolf', ['a'])], [night('wolf', ['b'])]);
      expect(alive(s, 'a')).toBe(true);
      expect(alive(s, 'b')).toBe(false);
      rejects(toStep(abstain(s), 'JUDGEMENT'), night('jug', ['b']), 'ABILITY_SPENT');
    });

    it("s'abstenir ne consomme rien", () => {
      let s = abstain(runNight(start(BASE), night('wolf', ['a'])));
      s = runNight(s, night('jug', []));
      expect(player(s, 'jug').roleState).toEqual({ revivalUsed: false });
      expect(alive(s, 'a')).toBe(false);
      s = runNight(abstain(s), night('jug', ['a']));
      expect(alive(s, 'a')).toBe(true);
    });

    it('refuse un vivant, lui-même, un inconnu, deux cibles ou une option', () => {
      const s = toStep(abstain(runNight(start(BASE), night('wolf', ['a']))), 'JUDGEMENT');
      rejects(s, night('jug', ['b']), 'INVALID_TARGET');
      rejects(s, night('jug', ['jug']), 'INVALID_TARGET');
      rejects(s, night('jug', ['ghost']), 'INVALID_TARGET');
      rejects(s, night('jug', ['a', 'b']), 'INVALID_TARGET');
      rejects(s, night('jug', [], ['x']), 'INVALID_CHOICE');
    });

    it('tient même si Le Jugement meurt cette nuit-là', () => {
      const s = revived(BASE, 'a', [night('wolf', ['a'])], [night('wolf', ['jug'])]);
      expect(alive(s, 'jug')).toBe(false);
      expect(alive(s, 'a')).toBe(true);
    });

    it("recalcule la victoire à l'aube avec le ressuscité", () => {
      const roles = { wolf: 'MOON', jug: 'JUDGEMENT', a: 'FOOL' } as const;
      const day1 = abstain(runNight(start(roles), night('wolf', ['a'])));
      ended(runNight(day1, night('wolf', ['jug'])), 'wolves');
      const s = revived(roles, 'a', [night('wolf', ['a'])], [night('wolf', ['jug'])]);
      expect(alive(s, 'a')).toBe(true);
      notEnded(s);
      expect(s.phase.kind).toBe('day');
    });
  });

  describe('interactions', () => {
    it('La Mort ressuscitée garde ses potions dépensées', () => {
      const roles = { ...BASE, dth: 'DEATH' } as const;
      const s = revived(roles, 'dth', [night('wolf', ['dth']), night('dth', ['a'])]);
      expect(player(s, 'dth').roleState).toEqual({ healUsed: false, poisonUsed: true });
      rejects(toStep(abstain(s), 'DEATH'), night('dth', ['b']), 'ABILITY_SPENT');
    });

    it('La Tour ressuscitée tire de nouveau à sa seconde mort', () => {
      const roles = { ...BASE, tow: 'TOWER' } as const;
      let s = runNight(start(roles), night('wolf', ['tow']));
      expect(s.phase).toMatchObject({ kind: 'deathTriggers', queue: ['tow'] });
      s = act(s, { type: 'deathAction', playerId: 'tow', targets: ['a'] });
      s = runNight(abstain(s), night('jug', ['tow']));
      expect(alive(s, 'tow')).toBe(true);
      s = runNight(abstain(s), night('wolf', ['tow']));
      expect(s.phase).toMatchObject({ kind: 'deathTriggers', queue: ['tow'] });
    });

    it('un amoureux ressuscité dont le partenaire est mort ne meurt pas de chagrin', () => {
      const roles = { ...BASE, lov: 'LOVERS' } as const;
      const s = revived(roles, 'a', [night('lov', ['a', 'b']), night('wolf', ['a'])]);
      expect(deathsOf(s)).toEqual(['a', 'b']);
      expect(alive(s, 'a')).toBe(true);
      expect(alive(s, 'b')).toBe(false);
      expect(checkVictory(s)).toBeNull();
      notEnded(s);
    });

    it('un loup ressuscité agit avec la meute la nuit suivante', () => {
      const roles = { ...BASE, w2: 'MOON' } as const;
      let s = runNight(start(roles));
      s = runNight(unanimous(s, 'w2'), night('jug', ['w2']));
      expect(alive(s, 'w2')).toBe(true);
      expect(roleSeen(s, 'wolf', 'w2')).toBe('MOON');
      s = act(abstain(s), night('wolf', ['a']));
      expect(s.phase).toMatchObject({ kind: 'night', step: 0 });
      s = act(s, night('w2', ['a']));
      expect(s.phase).toMatchObject({ kind: 'night', step: 1 });
      expect(alive(runNight(s), 'a')).toBe(false);
    });

    it('le ressuscité vote et peut être condamné', () => {
      const s = revived(BASE, 'a', [night('wolf', ['a'])]);
      const voted = act(s, vote('a', 'b'));
      expect(voted.phase).toMatchObject({ kind: 'day', votes: { a: 'b' } });
      const condemned = unanimous(s, 'a');
      expect(alive(condemned, 'a')).toBe(false);
      expect(eventsOf(condemned, 'death').at(-1)?.event).toMatchObject({
        player: 'a',
        cause: 'vote',
      });
    });

    it('Le Pendu mort de nuit puis ressuscité gagne s’il est ensuite condamné', () => {
      const roles = { ...BASE, hang: 'HANGED_MAN' } as const;
      const s = revived(roles, 'hang', [night('wolf', ['hang'])]);
      notEnded(s);
      ended(unanimous(s, 'hang'), 'hangedMan');
    });
  });

  describe('vue des joueurs', () => {
    it('le rôle du ressuscité reste visible de tous, et aucun autre rôle caché ne fuit', () => {
      const roles = { ...BASE, dth: 'DEATH' } as const;
      const s = revived(roles, 'dth', [night('wolf', ['dth'])]);
      const ghosts = new Set(deathsOf(s));
      expect(ghosts).toEqual(new Set(['dth']));
      for (const viewer of ['a', 'wolf', 'jug']) {
        for (const p of s.players) {
          const visible = p.id === viewer || ghosts.has(p.id);
          expect(roleSeen(s, viewer, p.id) !== null).toBe(visible);
        }
      }
      expect(roleSeen(s, 'a', 'dth')).toBe('DEATH');
      expect(roleSeen(s, 'a', 'jug')).toBeNull();
    });
  });
});
