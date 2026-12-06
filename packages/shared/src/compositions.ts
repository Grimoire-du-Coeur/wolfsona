import type { RoleId } from './registry.js';

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 12;

export type Composition = Readonly<Partial<Record<RoleId, number>>>;

/**
 * Compositions prédéfinies par effectif (docs/DESIGN.md §5 : pas de choix libre en v1).
 *
 * PROPOSITION : ces chiffres ne sont fixés par aucun document. Ils suivent les usages du
 * Loup-Garou classique (environ un loup pour quatre joueurs) et sont à valider en jouant.
 */
export const COMPOSITIONS: Readonly<Record<number, Composition>> = {
  6: { MOON: 2, PRIESTESS: 1, DEATH: 1, FOOL: 2 },
  7: { MOON: 2, PRIESTESS: 1, DEATH: 1, TOWER: 1, FOOL: 2 },
  8: { MOON: 2, PRIESTESS: 1, DEATH: 1, TOWER: 1, LOVERS: 1, FOOL: 2 },
  9: { MOON: 2, PRIESTESS: 1, DEATH: 1, TOWER: 1, LOVERS: 1, HERMIT: 1, FOOL: 2 },
  10: { MOON: 3, PRIESTESS: 1, DEATH: 1, TOWER: 1, LOVERS: 1, HERMIT: 1, FOOL: 2 },
  11: { MOON: 3, PRIESTESS: 1, DEATH: 1, TOWER: 1, LOVERS: 1, HERMIT: 1, FOOL: 3 },
  12: { MOON: 3, PRIESTESS: 1, DEATH: 1, TOWER: 1, LOVERS: 1, HERMIT: 1, FOOL: 4 },
};

/** La liste des rôles à distribuer pour cet effectif, ou `null` s'il n'est pas jouable. */
export function compositionFor(playerCount: number): RoleId[] | null {
  const composition = COMPOSITIONS[playerCount];
  if (composition === undefined) return null;
  return (Object.entries(composition) as [RoleId, number][]).flatMap(([role, count]) =>
    Array.from({ length: count }, () => role),
  );
}
