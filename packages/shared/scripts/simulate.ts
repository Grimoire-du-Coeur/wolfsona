import type { RoleId } from '@wolfsona/shared';
import { playGame } from './play.js';
import { gameSeed } from './rng.js';
import { aggregate, pairedDiff } from './stats.js';
import type {
  ComparisonReport,
  GameRecord,
  PlayGame,
  PlayOptions,
  SimulationOptions,
  SimulationReport,
} from './types.js';

/** Joue toutes les parties d'une série (graine de la partie i : `gameSeed(seed, i)`). */
export function runGames(options: SimulationOptions, play: PlayGame = playGame): GameRecord[] {
  const records: GameRecord[] = [];
  for (let i = 0; i < options.games; i += 1) {
    const playOptions: PlayOptions = { index: i };
    if (options.maxRounds !== undefined) playOptions.maxRounds = options.maxRounds;
    if (options.maxActions !== undefined) playOptions.maxActions = options.maxActions;
    records.push(play(options.roles, gameSeed(options.seed, i), playOptions));
  }
  return records;
}

/** Joue une série et l'agrège. */
export function simulate(options: SimulationOptions, play: PlayGame = playGame): SimulationReport {
  return aggregate(options, runGames(options, play));
}

/** Remplace une occurrence de `from` par `to` (première), en conservant l'ordre. */
function swapOne(roles: readonly RoleId[], from: RoleId, to: RoleId): RoleId[] {
  const at = roles.indexOf(from);
  if (at < 0) throw new Error(`rôle absent de la composition : ${from}`);
  return roles.map((r, i) => (i === at ? to : r));
}

/**
 * Compare deux compositions jouées avec les MÊMES graines de partie.
 *
 * Convention : base = composition SANS `role`, variante = composition AVEC `role`.
 * - `role` présent dans `options.roles` : variante = `options.roles`, base = une occurrence
 *   de `role` remplacée par `replacement` (défaut `FOOL`).
 * - `role` absent : base = `options.roles` (qui doit contenir `replacement`), variante = une
 *   occurrence de `replacement` remplacée par `role`.
 * `villageDelta` = (victoires du village variante) - (victoires du village base), apparié.
 */
export function compare(
  options: SimulationOptions,
  role: RoleId,
  replacement: RoleId = 'FOOL',
  play: PlayGame = playGame,
): ComparisonReport {
  const present = options.roles.includes(role);
  const baseRoles = present ? swapOne(options.roles, role, replacement) : options.roles;
  const variantRoles = present ? options.roles : swapOne(options.roles, replacement, role);
  const baseOptions: SimulationOptions = { ...options, roles: baseRoles };
  const variantOptions: SimulationOptions = { ...options, roles: variantRoles };
  const baseRecords = runGames(baseOptions, play);
  const variantRecords = runGames(variantOptions, play);
  const villageWins = (records: readonly GameRecord[]): boolean[] =>
    records.map((r) => r.winner === 'village');
  return {
    role,
    replacement,
    base: aggregate(baseOptions, baseRecords),
    variant: aggregate(variantOptions, variantRecords),
    villageDelta: pairedDiff(villageWins(baseRecords), villageWins(variantRecords)),
  };
}
