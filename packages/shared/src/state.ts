import { ROLES, campOf, type RoleId } from './registry.js';
import type { Camp } from './roles.js';

export type PlayerId = string;

export interface Player {
  readonly id: PlayerId;
  readonly role: RoleId;
  readonly alive: boolean;
  /**
   * État propre au rôle (ex. les potions de La Mort). Seul le gestionnaire du rôle le lit :
   * le moteur ne connaît aucun champ particulier.
   */
  readonly roleState: Readonly<Record<string, unknown>>;
  /**
   * Allégeance imposée par une conversion ; absente par défaut (le camp du rôle s'applique).
   * Lire avec `allegianceOf`, jamais directement.
   */
  readonly camp?: Camp;
  /**
   * Masque posé par un pouvoir d'illusion : camp montré aux enquêtes, valable pour le seul tour
   * `round`. Aucun nettoyage nécessaire (un masque périmé est ignoré). Absent par défaut ;
   * jamais projeté dans la vue d'un joueur. Lire avec `apparentCampOf`.
   */
  readonly disguise?: { readonly camp: Camp; readonly round: number };
}

/**
 * Le camp que sert réellement un joueur : celui imposé par une conversion, sinon celui de son
 * rôle. Lecture tolérante : un instantané enregistré avant les conversions n'a pas le champ.
 */
export function allegianceOf(player: Player): Camp {
  return player.camp ?? campOf(player.role);
}

/**
 * Le camp qu'un joueur montre aux pouvoirs d'enquête : son masque du tour en cours s'il en a un,
 * sinon `appearsAs` de son rôle (le Pendu paraît du village, le Diable des loups), sinon son
 * allégeance (une conversion se voit). Lecture tolérante d'un instantané sans `disguise`.
 */
export function apparentCampOf(state: GameState, player: Player): Camp {
  if (player.disguise?.round === state.round) return player.disguise.camp;
  return ROLES[player.role].appearsAs ?? allegianceOf(player);
}

/** Un lien entre deux joueurs : si l'un meurt, l'autre le suit. */
export interface Bond {
  readonly kind: 'love';
  readonly players: readonly [PlayerId, PlayerId];
}

/** Une mort décidée pendant la nuit, appliquée seulement à l'aube. */
export interface Attack {
  readonly target: PlayerId;
  readonly source: RoleId;
}

/**
 * Un coup porté à un joueur (attaque nocturne, tir de La Tour, vote du village), tel que le
 * voit une résistance innée. `source` : le rôle de l'agresseur, `null` pour le vote du village.
 */
export interface Hit {
  readonly cause: DeathCause;
  readonly source: RoleId | null;
}

/** Ce qu'un joueur choisit pour son action de nuit. Chaque gestionnaire l'interprète. */
export interface NightChoice {
  readonly targets: readonly PlayerId[];
  readonly options: readonly string[];
}

/**
 * Une mort réelle, telle que la voient les témoins (`onWitness`). `votes` : les bulletins du
 * village si la mort est une condamnation directe (`cause === 'vote'`), `null` sinon.
 */
export interface DeathReport {
  readonly player: PlayerId;
  readonly role: RoleId;
  readonly cause: DeathCause;
  readonly votes: Readonly<Record<PlayerId, PlayerId | null>> | null;
}

export type Winner = 'village' | 'wolves' | 'lovers' | 'hangedMan' | 'devil' | 'none';

export type DeathCause = 'night' | 'vote' | 'grief' | 'ability';

export interface NightPhase {
  readonly kind: 'night';
  /** Les rôles qui agissent cette nuit, dans l'ordre de résolution. */
  readonly order: readonly RoleId[];
  readonly step: number;
  /** Choix déjà soumis pour l'étape en cours. */
  readonly submissions: Readonly<Record<PlayerId, NightChoice>>;
  readonly attacks: readonly Attack[];
  /** Les joueurs à l'abri des attaques de la nuit (posés par un gestionnaire, levés à l'aube). */
  readonly protections: readonly PlayerId[];
}

export interface DayPhase {
  readonly kind: 'day';
  /** `null` = vote blanc. */
  readonly votes: Readonly<Record<PlayerId, PlayerId | null>>;
}

/** Des morts ont un pouvoir qui se déclenche (La Tour) : ils agissent un par un. */
export interface DeathTriggersPhase {
  readonly kind: 'deathTriggers';
  readonly queue: readonly PlayerId[];
  readonly next: 'day' | 'night';
}

export interface EndedPhase {
  readonly kind: 'ended';
  readonly winner: Winner;
}

export type Phase = NightPhase | DayPhase | DeathTriggersPhase | EndedPhase;

/**
 * Ce qui s'est passé, sous forme de codes : le client les traduit. Aucune chaîne affichée ici.
 */
export type GameEvent =
  | { readonly kind: 'phaseStarted'; readonly phase: 'night' | 'day'; readonly round: number }
  | {
      readonly kind: 'death';
      readonly player: PlayerId;
      readonly role: RoleId;
      readonly cause: DeathCause;
    }
  | { readonly kind: 'noElimination' }
  | { readonly kind: 'inspection'; readonly target: PlayerId; readonly camp: Camp }
  | { readonly kind: 'revived'; readonly player: PlayerId }
  | { readonly kind: 'fortune'; readonly power: RoleId }
  | { readonly kind: 'linked'; readonly players: readonly [PlayerId, PlayerId] }
  | { readonly kind: 'bonded'; readonly partner: PlayerId; readonly partnerRole: RoleId }
  | { readonly kind: 'attackSurvived'; readonly player: PlayerId }
  | { readonly kind: 'glimpse'; readonly player: PlayerId }
  | { readonly kind: 'wolvesChoice'; readonly target: PlayerId | null }
  | { readonly kind: 'composition'; readonly roles: readonly RoleId[] }
  | {
      readonly kind: 'verdict';
      readonly player: PlayerId;
      readonly just: boolean;
      readonly wolfVote: boolean;
    }
  | { readonly kind: 'roleRevealed'; readonly player: PlayerId; readonly role: RoleId }
  | { readonly kind: 'converted'; readonly camp: Camp }
  | { readonly kind: 'sentenceLifted'; readonly player: PlayerId }
  | { readonly kind: 'gameOver'; readonly winner: Winner };

export interface LoggedEvent {
  readonly event: GameEvent;
  /** `'all'` = public. Sinon, les seuls joueurs autorisés à le voir. */
  readonly visibleTo: 'all' | readonly PlayerId[];
}

export interface GameState {
  readonly players: readonly Player[];
  readonly bonds: readonly Bond[];
  /** Numéro de la nuit en cours, ou du jour qui la suit. */
  readonly round: number;
  readonly phase: Phase;
  readonly log: readonly LoggedEvent[];
}

export type ErrorCode =
  | 'BAD_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_COMPOSITION'
  | 'UNKNOWN_PLAYER'
  | 'PLAYER_DEAD'
  | 'WRONG_PHASE'
  | 'NOT_YOUR_TURN'
  | 'INVALID_TARGET'
  | 'INVALID_CHOICE'
  | 'ABILITY_SPENT';

export type Result =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly code: ErrorCode };

export const ok = (state: GameState): Result => ({ ok: true, state });
export const fail = (code: ErrorCode): Result => ({ ok: false, code });

/** Accès indexé qui échoue bruyamment plutôt que de propager un `undefined`. */
export function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new RangeError(`indice ${String(index)} hors limites`);
  return item;
}

export function findPlayer(state: GameState, id: PlayerId): Player | undefined {
  return state.players.find((p) => p.id === id);
}

export function alivePlayers(state: GameState): readonly Player[] {
  return state.players.filter((p) => p.alive);
}

export function updatePlayer(
  state: GameState,
  id: PlayerId,
  update: (player: Player) => Player,
): GameState {
  return { ...state, players: state.players.map((p) => (p.id === id ? update(p) : p)) };
}

export function addEvent(
  state: GameState,
  event: GameEvent,
  visibleTo: LoggedEvent['visibleTo'] = 'all',
): GameState {
  return { ...state, log: [...state.log, { event, visibleTo }] };
}
