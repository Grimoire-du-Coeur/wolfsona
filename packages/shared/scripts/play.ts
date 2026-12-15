import {
  HANDLERS,
  apply,
  createGameWithRoles,
  shuffle,
  viewFor,
  type Action,
  type DeathCause,
  type GameEvent,
  type GameState,
  type PlayerId,
  type PlayerView,
  type Result,
  type RoleId,
} from '@wolfsona/shared';
import { botFor } from './bots.js';
import { seededRng } from './rng.js';
import type {
  Anomaly,
  Bot,
  BotMemory,
  DecisionKind,
  GameRecord,
  PlayOptions,
  PowerUsage,
} from './types.js';

export const DEFAULT_MAX_ROUNDS = 50;
export const DEFAULT_MAX_ACTIONS = 5000;

/** Issue d'un `apply` du pilote : accepté, refusé par le moteur, ou partie à arrêter. */
type Outcome = 'ok' | 'rejected' | 'stop';

/** Lit `ok` : sur un résultat absent (type d'action inconnu), la lecture lève. */
function readOk(result: Result): boolean {
  return result.ok;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Le rôle auquel attribuer un événement du journal, ou `undefined` s'il ne mesure aucun pouvoir.
 * `prev` / `next` : l'état avant et après l'action qui l'a produit ; `fortuneBorrowsPriestess` :
 * la même action a tiré La Papesse pour La Roue (l'inspection est alors la sienne).
 */
function causeOf(
  event: GameEvent,
  prev: GameState,
  next: GameState,
  roleOf: ReadonlyMap<PlayerId, RoleId>,
  fortuneBorrowsPriestess: boolean,
): RoleId | undefined {
  switch (event.kind) {
    case 'attackSurvived':
      return roleOf.get(event.player);
    case 'sentenceLifted': {
      const wasSpent = (s: GameState): boolean =>
        s.players.some((p) => p.role === 'TEMPERANCE' && p.roleState['annulUsed'] === true);
      if (!wasSpent(prev) && wasSpent(next)) return 'TEMPERANCE';
      const sun = next.players.some(
        (p) =>
          p.role === 'SUN' &&
          p.roleState['lit'] === event.player &&
          p.roleState['litRound'] === next.round,
      );
      return sun ? 'SUN' : 'FORTUNE';
    }
    case 'revived':
      return 'JUDGEMENT';
    case 'converted':
      return 'HIEROPHANT';
    case 'roleRevealed':
      return 'STAR';
    case 'inspection':
      return fortuneBorrowsPriestess ? 'FORTUNE' : 'PRIESTESS';
    case 'fortune':
      return 'FORTUNE';
    case 'verdict':
      return 'JUSTICE';
    case 'glimpse':
      return 'HERMIT';
    case 'linked':
    case 'bonded':
      return 'LOVERS';
    case 'wolvesChoice':
      return 'MOON';
    case 'phaseStarted':
    case 'death':
    case 'noElimination':
    case 'composition':
    case 'gameOver':
      return undefined;
  }
}

/**
 * Joue une partie complète avec des robots, sur les rôles donnés (ordre des sièges avant mélange).
 *
 * Le pilote lit `GameState` pour savoir qui doit agir ; les robots ne reçoivent que
 * `viewFor(state, id)`. Une seule suite aléatoire, issue de `seed`, sert au mélange des rôles,
 * à l'ordre des bulletins, aux robots et au moteur : même graine, même partie.
 * Ne lève jamais : toute anomalie est consignée dans `GameRecord.anomalies`.
 */
export function playGame(
  roles: readonly RoleId[],
  seed: number,
  options: PlayOptions = {},
): GameRecord {
  const maxRounds = options.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const maxActions = options.maxActions ?? DEFAULT_MAX_ACTIONS;
  const rng = seededRng(seed);
  const seats = shuffle(rng, roles);
  const roleOf = new Map<PlayerId, RoleId>(seats.map((role, i) => [`p${String(i + 1)}`, role]));

  const anomalies: Anomaly[] = [];
  const powers: Partial<Record<RoleId, PowerUsage>> = {};
  const deaths: Partial<Record<DeathCause, number>> = {};
  const memories = new Map<PlayerId, BotMemory>();
  let actions = 0;
  const halt = { stopped: false };
  const isStopped = (): boolean => halt.stopped;

  const record = (state: GameState | null): GameRecord => ({
    index: options.index ?? 0,
    seed,
    roles: seats,
    winner: state?.phase.kind === 'ended' ? state.phase.winner : null,
    rounds: state?.round ?? 0,
    actions,
    powers,
    deaths,
    anomalies,
  });

  const usage = (role: RoleId): PowerUsage =>
    (powers[role] ??= { submitted: 0, abstained: 0, rejected: 0, effects: {} });

  let created;
  try {
    created = createGameWithRoles(seats.map((role, i) => ({ id: `p${String(i + 1)}`, role })));
  } catch (error) {
    anomalies.push({ kind: 'exception', message: messageOf(error), round: 0 });
    return record(null);
  }
  if (!created.ok) {
    anomalies.push({ kind: 'rejected', message: 'création refusée', code: created.code, round: 0 });
    return record(null);
  }
  let state = created.state;

  const stall = (message: string): void => {
    anomalies.push({ kind: 'stalled', message, round: state.round });
    halt.stopped = true;
  };

  /** Compte les événements ajoutés au journal par une action : morts et effets de pouvoir. */
  const absorb = (prev: GameState, next: GameState): void => {
    const fresh = next.log.slice(prev.log.length).map((l) => l.event);
    const fortuneBorrowsPriestess = fresh.some(
      (e) => e.kind === 'fortune' && e.power === 'PRIESTESS',
    );
    for (const event of fresh) {
      if (event.kind === 'death') {
        deaths[event.cause] = (deaths[event.cause] ?? 0) + 1;
        continue;
      }
      const role = causeOf(event, prev, next, roleOf, fortuneBorrowsPriestess);
      if (role === undefined) continue;
      const effects = usage(role).effects;
      effects[event.kind] = (effects[event.kind] ?? 0) + 1;
    }
  };

  /**
   * Un `apply` : compte l'action, appelle la trace, consigne refus et exceptions.
   * `role` : le rôle du robot qui agit (absent pour les `timeout` du pilote).
   */
  const run = (action: Action, role: RoleId | undefined): Outcome => {
    if (actions >= maxActions) {
      stall(`plus de ${String(maxActions)} actions`);
      return 'stop';
    }
    actions++;
    const phase = state.phase.kind;
    const round = state.round;
    let result;
    try {
      result = apply(state, action, rng);
      // Un type d'action inconnu renvoie `undefined` : on lit `ok` ici pour que l'erreur soit attrapée.
      readOk(result);
    } catch (error) {
      options.trace?.({ step: actions, round, phase, action, result: 'exception' });
      anomalies.push({ kind: 'exception', message: messageOf(error), action, round });
      halt.stopped = true;
      return 'stop';
    }
    if (result.ok) {
      options.trace?.({ step: actions, round, phase, action, result: 'ok' });
      absorb(state, result.state);
      state = result.state;
      return 'ok';
    }
    options.trace?.({ step: actions, round, phase, action, result: result.code });
    if (role === undefined) {
      anomalies.push({
        kind: 'stalled',
        message: `timeout refusé (${result.code})`,
        code: result.code,
        round,
      });
      halt.stopped = true;
      return 'stop';
    }
    usage(role).rejected++;
    anomalies.push({
      kind: 'rejected',
      message: `action refusée (${result.code})`,
      code: result.code,
      role,
      action,
      round,
    });
    return 'rejected';
  };

  /** Interroge le robot de `id`. `undefined` : le robot ou sa vue a échoué (partie arrêtée). */
  const ask = (id: PlayerId, kind: DecisionKind): Action | null | undefined => {
    const role = roleOf.get(id);
    let view: PlayerView | null;
    try {
      view = viewFor(state, id);
    } catch (error) {
      anomalies.push({ kind: 'exception', message: messageOf(error), round: state.round });
      halt.stopped = true;
      return undefined;
    }
    if (role === undefined || view === null) {
      anomalies.push({
        kind: 'exception',
        message: `vue introuvable pour ${id}`,
        round: state.round,
      });
      halt.stopped = true;
      return undefined;
    }
    let memory = memories.get(id);
    if (memory === undefined) {
      memory = new Map();
      memories.set(id, memory);
    }
    try {
      const bot: Bot = options.bots?.[role] ?? botFor(role);
      return bot(view, kind, rng, memory);
    } catch (error) {
      anomalies.push({
        kind: 'exception',
        message: `robot : ${messageOf(error)}`,
        role,
        round: state.round,
      });
      halt.stopped = true;
      return undefined;
    }
  };

  /**
   * Demande une décision et la soumet. `powerOf` : le rôle dont on compte l'usage du pouvoir
   * (absent pour un bulletin : un vote n'est pas un pouvoir, seul son refus est compté).
   */
  const decide = (id: PlayerId, kind: DecisionKind, counted: boolean): Outcome | 'abstain' => {
    const action = ask(id, kind);
    if (action === undefined) return 'stop';
    const role = roleOf.get(id);
    if (action === null) {
      if (counted && role !== undefined) usage(role).abstained++;
      return 'abstain';
    }
    const outcome = run(action, role);
    if (outcome === 'ok' && counted && role !== undefined) usage(role).submitted++;
    return outcome;
  };

  const timeout = (): void => {
    run({ type: 'timeout' }, undefined);
  };

  while (!isStopped()) {
    const phase = state.phase;
    if (phase.kind === 'ended') break;
    if (state.round > maxRounds) {
      stall(`plus de ${String(maxRounds)} manches`);
      break;
    }
    switch (phase.kind) {
      case 'night': {
        const { step } = phase;
        const role = phase.order[step];
        if (role === undefined) {
          stall('étape de nuit introuvable');
          break;
        }
        const round = state.round;
        const actors = state.players.filter((p) => p.alive && p.role === role).map((p) => p.id);
        for (const id of actors) {
          if (decide(id, 'night', true) === 'stop') break;
        }
        const after = state.phase;
        if (
          !halt.stopped &&
          after.kind === 'night' &&
          after.step === step &&
          state.round === round
        ) {
          timeout();
        }
        break;
      }
      case 'day': {
        const voters = shuffle(
          rng,
          state.players.filter((p) => p.alive).map((p) => p.id),
        );
        for (const id of voters) {
          if (state.phase.kind !== 'day') break;
          const role = roleOf.get(id);
          // Un pouvoir de jour (Tempérance) s'exerce avant le bulletin de son porteur : après lui,
          // le vote peut être clos.
          if (role !== undefined && HANDLERS[role].day !== undefined) {
            if (decide(id, 'day', true) === 'stop') break;
          }
          if (decide(id, 'vote', false) === 'stop') break;
        }
        if (!isStopped() && state.phase.kind === 'day') timeout();
        break;
      }
      case 'deathTriggers': {
        const id = phase.queue[0];
        if (id === undefined) {
          timeout();
          break;
        }
        const outcome = decide(id, 'deathAction', true);
        // Abstention ou refus : l'état n'a pas bougé, `timeout` dépile sans tir.
        if (outcome === 'abstain' || outcome === 'rejected') timeout();
        break;
      }
    }
  }

  return record(state);
}
