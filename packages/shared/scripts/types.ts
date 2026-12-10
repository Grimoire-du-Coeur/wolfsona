/**
 * Contrat partagé du simulateur d'équilibrage (outil de développement, jamais livré).
 * Les modules bots, play, stats, simulate, bases, args, format, cli et campaign
 * s'écrivent chacun contre ces types : ne pas les modifier sans prévenir les autres.
 */
import type {
  Action,
  DeathCause,
  ErrorCode,
  PlayerView,
  Rng,
  RoleId,
  Winner,
} from '@wolfsona/shared';

/** Moment où un robot est sollicité. */
export type DecisionKind = 'night' | 'day' | 'vote' | 'deathAction';

/** Mémoire propre à un robot (côté outil) : le moteur ne la voit jamais. */
export type BotMemory = Map<string, unknown>;

/**
 * Un robot décide à partir de ce que voit un joueur, jamais de l'état complet (`GameState`).
 * Renvoie `null` pour s'abstenir (le pilote enverra alors `timeout` si l'étape l'exige).
 */
export type Bot = (
  view: PlayerView,
  kind: DecisionKind,
  rng: Rng,
  memory: BotMemory,
) => Action | null;

/** Usage du pouvoir d'un rôle sur une partie ou une série. */
export interface PowerUsage {
  /** Actions du pouvoir soumises et acceptées. */
  submitted: number;
  /** Fois où le robot s'est abstenu. */
  abstained: number;
  /** Actions refusées par le moteur. */
  rejected: number;
  /** Événements de journal attribués au pouvoir ; clé = type d'événement. */
  effects: Record<string, number>;
}

/** Nature d'une anomalie relevée pendant une partie. */
export type AnomalyKind = 'exception' | 'rejected' | 'stalled';

export interface Anomaly {
  kind: AnomalyKind;
  message: string;
  code?: ErrorCode;
  role?: RoleId;
  action?: Action;
  round: number;
}

/** Résultat d'une partie jouée. */
export interface GameRecord {
  index: number;
  seed: number;
  /** Dans l'ordre des sièges, après mélange. */
  roles: readonly RoleId[];
  /** `null` si la partie n'a pas fini (limites atteintes). */
  winner: Winner | null;
  rounds: number;
  actions: number;
  powers: Partial<Record<RoleId, PowerUsage>>;
  deaths: Partial<Record<DeathCause, number>>;
  anomalies: readonly Anomaly[];
}

/** Une ligne de la trace d'une partie rejouée. */
export interface TraceEntry {
  step: number;
  round: number;
  phase: string;
  action: Action;
  /** `'ok'` ou le code d'erreur renvoyé par le moteur. */
  result: string;
}

export interface PlayOptions {
  /** Défaut 50. */
  maxRounds?: number;
  /** Défaut 5000. */
  maxActions?: number;
  /** Robots de remplacement, par rôle. */
  bots?: Partial<Record<RoleId, Bot>>;
  /** Indice de la partie dans la série (reporté dans le `GameRecord`). */
  index?: number;
  trace?: (e: TraceEntry) => void;
}

export interface SimulationOptions {
  players: number;
  games: number;
  seed: number;
  roles: readonly RoleId[];
  label?: string;
  maxRounds?: number;
  maxActions?: number;
}

/** Proportion avec son intervalle de confiance (Wilson). */
export interface Rate {
  count: number;
  rate: number;
  low: number;
  high: number;
}

export interface SimulationReport {
  options: SimulationOptions;
  wins: Record<Winner | 'unfinished', Rate>;
  meanRounds: number;
  maxRounds: number;
  powers: Partial<
    Record<
      RoleId,
      {
        games: number;
        submittedPerGame: number;
        abstainedPerGame: number;
        effectsPerGame: Record<string, number>;
      }
    >
  >;
  deaths: Partial<Record<DeathCause, number>>;
  anomalyCount: number;
  /** Au plus 20. */
  anomalies: readonly { index: number; seed: number; anomaly: Anomaly }[];
}

/** Comparaison appariée : même graines, un rôle remplacé par un autre. */
export interface ComparisonReport {
  role: RoleId;
  replacement: RoleId;
  base: SimulationReport;
  variant: SimulationReport;
  villageDelta: { diff: number; low: number; high: number };
}

/** Joue une partie ; injectable pour tester `simulate` sans moteur. */
export type PlayGame = (
  roles: readonly RoleId[],
  seed: number,
  options?: PlayOptions,
) => GameRecord;

/** D'où vient la composition d'une commande. */
export type CompositionSource = 'engine' | 'extrapolated' | 'explicit';

export type CliCommand =
  | { kind: 'help' }
  | { kind: 'simulate'; options: SimulationOptions; json: boolean; source: CompositionSource }
  | {
      kind: 'compare';
      options: SimulationOptions;
      role: RoleId;
      json: boolean;
      source: CompositionSource;
    }
  | { kind: 'replay'; options: SimulationOptions; index: number };
