import { compositionFor } from './compositions.js';
import { HANDLERS, type NightContext } from './handlers.js';
import { ROLES, ROLE_IDS, campOf, type RoleId } from './registry.js';
import { shuffle, type Rng } from './rng.js';
import {
  addEvent,
  alivePlayers,
  allegianceOf,
  at,
  fail,
  findPlayer,
  ok,
  type DayPhase,
  type DeathCause,
  type DeathTriggersPhase,
  type GameState,
  type Hit,
  type NightPhase,
  type Player,
  type PlayerId,
  type Result,
  type Winner,
} from './state.js';

/**
 * Ce que le serveur transmet au moteur.
 *
 * `timeout` est envoyé par le serveur quand le minuteur de la phase expire : le moteur n'a
 * pas d'horloge. Une étape de nuit se résout avec les choix reçus, un vote manquant compte
 * blanc, une Tour qui n'a pas tiré ne tire pas.
 */
export type Action =
  | {
      readonly type: 'night';
      readonly playerId: PlayerId;
      readonly targets: readonly PlayerId[];
      readonly options?: readonly string[];
    }
  /**
   * Pouvoir de jour (`RoleHandler.day`), exercé pendant le vote : ni la phase ni les bulletins
   * ne changent, le vote n'est pas clos.
   */
  | {
      readonly type: 'day';
      readonly playerId: PlayerId;
      readonly targets: readonly PlayerId[];
      readonly options?: readonly string[];
    }
  | { readonly type: 'vote'; readonly playerId: PlayerId; readonly target: PlayerId | null }
  | {
      readonly type: 'deathAction';
      readonly playerId: PlayerId;
      readonly targets: readonly PlayerId[];
    }
  | { readonly type: 'timeout' };

export interface Assignment {
  readonly id: PlayerId;
  readonly role: RoleId;
}

/** Crée une partie avec la composition prédéfinie pour cet effectif, rôles tirés au sort. */
export function createGame(playerIds: readonly PlayerId[], rng: Rng): Result {
  if (new Set(playerIds).size !== playerIds.length) return fail('DUPLICATE_PLAYER');
  const roles = compositionFor(playerIds.length);
  if (roles === null) return fail('BAD_PLAYER_COUNT');
  const dealt = shuffle(rng, roles);
  return createGameWithRoles(playerIds.map((id, i) => ({ id, role: at(dealt, i) })));
}

/** Crée une partie avec des rôles imposés (tests, parties personnalisées futures). */
export function createGameWithRoles(assignments: readonly Assignment[]): Result {
  if (new Set(assignments.map((a) => a.id)).size !== assignments.length) {
    return fail('DUPLICATE_PLAYER');
  }
  for (const role of ROLE_IDS) {
    const max = ROLES[role].maxCount;
    if (max !== null && assignments.filter((a) => a.role === role).length > max) {
      return fail('INVALID_COMPOSITION');
    }
  }
  // Phase provisoire : `startNight` la remplace aussitôt ; elle ne sert qu'à typer l'état que
  // reçoivent les crochets `onSetup`.
  const initial: GameState = {
    phase: { kind: 'night', order: [], step: 0, submissions: {}, attacks: [], protections: [] },
    players: assignments.map(({ id, role }) => ({
      id,
      role,
      alive: true,
      roleState: HANDLERS[role].initialState ?? {},
    })),
    bonds: [],
    round: 0,
    log: [],
  };
  // Savoir initial (`onSetup`), dans l'ordre des joueurs, avant l'événement de la première nuit.
  const informed = initial.players.reduce(
    (acc, p) => HANDLERS[p.role].onSetup?.(acc, p) ?? acc,
    initial,
  );
  return ok(startNight(informed));
}

/** Applique une action. Ne modifie jamais l'état reçu. */
export function apply(state: GameState, action: Action, rng: Rng): Result {
  switch (action.type) {
    case 'night':
      return submitNight(state, action, rng);
    case 'day':
      return submitDay(state, action);
    case 'vote':
      return submitVote(state, action);
    case 'deathAction':
      return submitDeathAction(state, action);
    case 'timeout':
      return timeout(state, rng);
  }
}

// ── Nuit ──────────────────────────────────────────────────────────────────────

/** Les rôles vivants qui agissent cette nuit, triés par priorité. */
function nightOrder(state: Omit<GameState, 'phase'>): RoleId[] {
  const present = new Set(state.players.filter((p) => p.alive).map((p) => p.role));
  return ROLE_IDS.filter((role) => {
    const def = ROLES[role];
    return (
      present.has(role) &&
      def.nightPriority !== undefined &&
      HANDLERS[role].night !== undefined &&
      (def.firstNightOnly !== true || state.round === 1)
    );
  }).sort((a, b) => (ROLES[a].nightPriority ?? 0) - (ROLES[b].nightPriority ?? 0));
}

function startNight(previous: Omit<GameState, 'phase'>): GameState {
  const base = { ...previous, round: previous.round + 1 };
  const night: NightPhase = {
    kind: 'night',
    order: nightOrder(base),
    step: 0,
    submissions: {},
    attacks: [],
    protections: [],
  };
  const state = addEvent(
    { ...base, phase: night },
    { kind: 'phaseStarted', phase: 'night', round: base.round },
  );
  // Nuit sans aucun acteur : impossible avec les compositions prévues (il y a toujours un loup),
  // mais le moteur ne doit pas rester bloqué.
  return night.order.length === 0 ? dawn({ state, attacks: [], protections: [] }) : state;
}

function submitNight(state: GameState, action: Extract<Action, { type: 'night' }>, rng: Rng) {
  const phase = state.phase;
  if (phase.kind !== 'night') return fail('WRONG_PHASE');
  const actor = findPlayer(state, action.playerId);
  if (actor === undefined) return fail('UNKNOWN_PLAYER');
  if (!actor.alive) return fail('PLAYER_DEAD');
  const role = at(phase.order, phase.step);
  const handler = HANDLERS[role].night;
  if (actor.role !== role || handler === undefined) return fail('NOT_YOUR_TURN');

  const choice = { targets: action.targets, options: action.options ?? [] };
  const error = handler.validate(
    { state, attacks: phase.attacks, protections: protectionsOf(phase) },
    actor,
    choice,
  );
  if (error !== null) return fail(error);

  // Un acteur peut changer d'avis tant que l'étape n'est pas résolue.
  const submissions = { ...phase.submissions, [actor.id]: choice };
  const next: NightPhase = { ...phase, submissions };
  const everyoneActed = alivePlayers(state)
    .filter((p) => p.role === role)
    .every((p) => Object.hasOwn(submissions, p.id));
  return ok(everyoneActed ? resolveStep(state, next, rng) : { ...state, phase: next });
}

/**
 * Les protections de la phase. Un instantané enregistré avant leur introduction n'a pas le
 * champ : on le lit de façon tolérante.
 */
function protectionsOf(phase: NightPhase): readonly PlayerId[] {
  return (phase as { readonly protections?: readonly PlayerId[] }).protections ?? [];
}

function resolveStep(state: GameState, phase: NightPhase, rng: Rng): GameState {
  const handler = HANDLERS[at(phase.order, phase.step)].night;
  let ctx: NightContext = { state, attacks: phase.attacks, protections: protectionsOf(phase) };
  if (handler !== undefined) {
    ctx = handler.resolve(ctx, new Map(Object.entries(phase.submissions)), rng);
  }
  const step = phase.step + 1;
  if (step < phase.order.length) {
    return {
      ...ctx.state,
      phase: {
        ...phase,
        step,
        submissions: {},
        attacks: ctx.attacks,
        protections: ctx.protections,
      },
    };
  }
  return dawn(ctx);
}

/** Les morts de la nuit ne tombent qu'à l'aube, toutes ensemble. */
function dawn(ctx: NightContext): GameState {
  // Ordre des défenses : sauvetage de La Mort (déjà appliqué pendant la nuit), protection,
  // puis résistance innée (dans `strike`). Deux attaques sur un même joueur sont deux coups.
  const hits = ctx.attacks.filter((a) => !ctx.protections.includes(a.target));
  const { state, triggers } = strike(ctx.state, hits, 'night');
  return afterDeaths(state, triggers, 'day');
}

// ── Jour ──────────────────────────────────────────────────────────────────────

function startDay(state: GameState): GameState {
  const day: DayPhase = { kind: 'day', votes: {} };
  return addEvent(
    { ...state, phase: day },
    { kind: 'phaseStarted', phase: 'day', round: state.round },
  );
}

function submitVote(state: GameState, action: Extract<Action, { type: 'vote' }>): Result {
  const phase = state.phase;
  if (phase.kind !== 'day') return fail('WRONG_PHASE');
  const voter = findPlayer(state, action.playerId);
  if (voter === undefined) return fail('UNKNOWN_PLAYER');
  if (!voter.alive) return fail('PLAYER_DEAD');
  if (action.target !== null) {
    const target = findPlayer(state, action.target);
    if (target === undefined || !target.alive || target.id === voter.id) {
      return fail('INVALID_TARGET');
    }
  }
  const votes = { ...phase.votes, [voter.id]: action.target };
  const everyoneVoted = alivePlayers(state).every((p) => Object.hasOwn(votes, p.id));
  return ok(everyoneVoted ? resolveDay(state, votes) : { ...state, phase: { ...phase, votes } });
}

function submitDay(state: GameState, action: Extract<Action, { type: 'day' }>): Result {
  if (state.phase.kind !== 'day') return fail('WRONG_PHASE');
  const actor = findPlayer(state, action.playerId);
  if (actor === undefined) return fail('UNKNOWN_PLAYER');
  if (!actor.alive) return fail('PLAYER_DEAD');
  const handler = HANDLERS[actor.role].day;
  if (handler === undefined) return fail('NOT_YOUR_TURN');
  const choice = { targets: action.targets, options: action.options ?? [] };
  const error = handler.validate(state, actor, choice);
  if (error !== null) return fail(error);
  return ok(handler.resolve(state, actor, choice));
}

/**
 * Le plus voté est éliminé. Égalité ou aucun vote : personne. Un bulletin pèse
 * `voteWeight` (1 par défaut) ; les bulletins bruts restent ceux transmis aux témoins.
 */
function resolveDay(state: GameState, votes: DayPhase['votes']): GameState {
  const tally = new Map<PlayerId, number>();
  for (const [voter, target] of Object.entries(votes)) {
    if (target === null) continue;
    const voterRole = findPlayer(state, voter)?.role;
    const weight = voterRole === undefined ? 1 : (ROLES[voterRole].voteWeight ?? 1);
    tally.set(target, (tally.get(target) ?? 0) + weight);
  }
  const max = Math.max(0, ...tally.values());
  const leaders = [...tally].filter(([, n]) => n === max).map(([id]) => id);
  const [eliminated] = leaders;
  if (leaders.length !== 1 || eliminated === undefined) {
    return finish(addEvent(state, { kind: 'noElimination' }), 'night');
  }
  const result = strike(state, [{ target: eliminated, source: null }], 'vote', votes);
  return afterDeaths(result.state, result.triggers, 'night');
}

// ── Morts ─────────────────────────────────────────────────────────────────────

/**
 * Porte des coups, dans l'ordre. Une cible vivante dont le gestionnaire encaisse le coup
 * (`onAttacked`) survit et le coup est écarté ; les autres sont tuées ensemble par `kill`.
 * Le chagrin d'amour ne passe jamais par ici : ce n'est pas une attaque.
 */
function strike(
  state: GameState,
  hits: readonly { readonly target: PlayerId; readonly source: Hit['source'] }[],
  cause: DeathCause,
  votes: DayPhase['votes'] | null = null,
): { state: GameState; triggers: PlayerId[] } {
  let next = state;
  const victims: PlayerId[] = [];
  for (const { target, source } of hits) {
    const player = findPlayer(next, target);
    if (player === undefined || !player.alive) continue;
    const hit: Hit = { cause, source };
    const intercepted = interceptHit(next, player, hit);
    if (intercepted !== null) {
      next = intercepted;
      continue;
    }
    const absorbed = HANDLERS[player.role].onAttacked?.(next, player, hit) ?? null;
    if (absorbed === null) victims.push(target);
    else next = absorbed;
  }
  return kill(next, victims, cause, votes);
}

/**
 * Consulte `intercept` de chaque joueur (mort ou vif), dans l'ordre de `state.players`, en
 * relisant le porteur à jour ; le premier qui renvoie un état écarte le coup.
 */
function interceptHit(state: GameState, target: Player, hit: Hit): GameState | null {
  for (const { id } of state.players) {
    const holder = findPlayer(state, id);
    const result = holder && HANDLERS[holder.role].intercept?.(state, holder, target, hit);
    if (result) return result;
  }
  return null;
}

/**
 * Tue des joueurs et propage : un amoureux entraîne l'autre, et ainsi de suite.
 * Renvoie les morts dont le pouvoir se déclenche, dans l'ordre de leur mort.
 */
function kill(
  state: GameState,
  ids: readonly PlayerId[],
  cause: DeathCause,
  votes: DayPhase['votes'] | null = null,
): { state: GameState; triggers: PlayerId[] } {
  const queue = ids.map((id) => ({ id, cause }));
  const triggers: PlayerId[] = [];
  let next = state;
  for (let i = 0; i < queue.length; i++) {
    const item = at(queue, i);
    const player = findPlayer(next, item.id);
    if (player === undefined || !player.alive) continue;
    next = {
      ...next,
      players: next.players.map((p) => (p.id === player.id ? { ...p, alive: false } : p)),
    };
    next = addEvent(next, {
      kind: 'death',
      player: player.id,
      role: player.role,
      cause: item.cause,
    });
    // Témoins : chaque joueur encore vivant (le mort n'en est plus un) peut apprendre quelque
    // chose de cette mort, avant que le chagrin n'en entraîne d'autres.
    const report = {
      player: player.id,
      role: player.role,
      cause: item.cause,
      votes: item.cause === 'vote' ? votes : null,
    };
    for (const witness of next.players) {
      const current = findPlayer(next, witness.id);
      if (current?.alive !== true) continue;
      const onWitness = HANDLERS[current.role].onWitness;
      if (onWitness !== undefined) next = onWitness(next, current, report);
    }
    for (const bond of next.bonds) {
      if (!bond.players.includes(player.id)) continue;
      for (const partner of bond.players) {
        if (partner !== player.id) queue.push({ id: partner, cause: 'grief' });
      }
    }
    if (HANDLERS[player.role].onDeath !== undefined) triggers.push(player.id);
  }
  return { state: next, triggers };
}

function afterDeaths(
  state: GameState,
  triggers: readonly PlayerId[],
  next: DeathTriggersPhase['next'],
): GameState {
  if (triggers.length === 0) return finish(state, next);
  return { ...state, phase: { kind: 'deathTriggers', queue: triggers, next } };
}

function submitDeathAction(
  state: GameState,
  action: Extract<Action, { type: 'deathAction' }>,
): Result {
  const phase = state.phase;
  if (phase.kind !== 'deathTriggers') return fail('WRONG_PHASE');
  const actor = findPlayer(state, action.playerId);
  if (actor === undefined) return fail('UNKNOWN_PLAYER');
  const handler = HANDLERS[actor.role].onDeath;
  if (phase.queue[0] !== actor.id || handler === undefined) return fail('NOT_YOUR_TURN');
  const error = handler.validate(state, actor, action.targets);
  if (error !== null) return fail(error);
  const resolved = handler.resolve(state, actor, action.targets);
  const { state: after, triggers } = strike(
    resolved.state,
    resolved.kills.map((target) => ({ target, source: actor.role })),
    'ability',
  );
  return ok(continueTriggers(after, phase, triggers));
}

function continueTriggers(
  state: GameState,
  phase: DeathTriggersPhase,
  newTriggers: readonly PlayerId[],
): GameState {
  const queue = [...phase.queue.slice(1), ...newTriggers];
  if (queue.length === 0) return finish(state, phase.next);
  return { ...state, phase: { ...phase, queue } };
}

// ── Fin de phase ──────────────────────────────────────────────────────────────

function timeout(state: GameState, rng: Rng): Result {
  const phase = state.phase;
  switch (phase.kind) {
    case 'night':
      return ok(resolveStep(state, phase, rng));
    case 'day':
      return ok(resolveDay(state, phase.votes));
    case 'deathTriggers':
      return ok(continueTriggers(state, phase, []));
    case 'ended':
      return fail('WRONG_PHASE');
  }
}

/** Vérifie la victoire — seulement une fois toutes les morts en cascade résolues. */
function finish(state: GameState, next: 'day' | 'night'): GameState {
  const winner = checkVictory(state);
  if (winner !== null) {
    return addEvent({ ...state, phase: { kind: 'ended', winner } }, { kind: 'gameOver', winner });
  }
  return next === 'day' ? startDay(state) : startNight(state);
}

/**
 * La victoire, dans cet ordre : 1) le crochet `victory` de chaque joueur, mort ou vif (premier
 * non nul) ; 2) plus aucun vivant ; 3) le couple mixte, seul debout (mixte selon l'allégeance) ;
 * 4) le village, s'il ne reste aucun hostile (vivant d'allégeance loups dont le rôle n'est pas
 * `follower` : un suiveur ne suffit pas à empêcher la victoire du village) ni rôle `threat`
 * vivant ; les loups, s'il reste un hostile et que tous les vivants ont un rôle de loup.
 */
export function checkVictory(state: GameState): Winner | null {
  for (const p of state.players) {
    const winner = HANDLERS[p.role].victory?.(state, p) ?? null;
    if (winner !== null) return winner;
  }
  const alive = alivePlayers(state);
  if (alive.length === 0) return 'none';
  // Un couple qui traverse les camps gagne seul, s'il est le dernier debout.
  // (Les liens d'amour sont aujourd'hui les seuls liens : le premier est le couple.)
  const [couple] = state.bonds;
  if (couple !== undefined && alive.length === 2) {
    const [a, b] = couple.players.map((id) => findPlayer(state, id));
    if (a?.alive === true && b?.alive === true && allegianceOf(a) !== allegianceOf(b)) {
      return 'lovers';
    }
  }
  const hostile = alive.filter(
    (p) => allegianceOf(p) === 'wolves' && ROLES[p.role].follower !== true,
  ).length;
  if (hostile === 0 && !alive.some((p) => ROLES[p.role].threat === true)) return 'village';
  if (hostile > 0 && alive.every((p) => campOf(p.role) === 'wolves')) return 'wolves';
  return null;
}
