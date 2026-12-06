export { ARCANA, type ArcanaId } from './arcana.js';
export type { Camp, NightPriority, RoleDefinition } from './roles.js';
export { ROLES, ROLE_IDS, campOf, type RoleId } from './registry.js';
export {
  COMPOSITIONS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  compositionFor,
  type Composition,
} from './compositions.js';
export { ROLE_TEXTS, type Locale } from './i18n.js';
export { pick, pickIndex, shuffle, type Rng } from './rng.js';
export {
  FORTUNE_POWERS,
  HANDLERS,
  type DayHandler,
  type DeathHandler,
  type NightContext,
  type NightHandler,
  type RoleHandler,
} from './handlers.js';
export {
  apply,
  checkVictory,
  createGame,
  createGameWithRoles,
  type Action,
  type Assignment,
} from './engine.js';
export { allegianceOf, apparentCampOf } from './state.js';
export { viewFor, type PlayerSummary, type PlayerView } from './view.js';
export type {
  Attack,
  Bond,
  DeathCause,
  DeathReport,
  ErrorCode,
  GameEvent,
  GameState,
  Hit,
  LoggedEvent,
  NightChoice,
  Phase,
  Player,
  PlayerId,
  Result,
  Winner,
} from './state.js';
