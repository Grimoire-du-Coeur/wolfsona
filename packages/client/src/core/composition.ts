// Aides de PRÉSENTATION pour l'éditeur de composition. Aucune règle : le serveur valide tout
// (effectif, au moins un loup, etc.) ; ici on trie, on compte et on borne l'affichage.
// Affichage de la composition par défaut annoncée : donnée publique, pas une règle calculée ici.
// eslint-disable-next-line no-restricted-imports
import { ROLES, ROLE_IDS, compositionFor } from '@wolfsona/shared';
import type { Camp, RoleId } from '@wolfsona/shared';
import type { ClientState } from './store.js';

/** Trie dans l'ordre du registre (celui que le serveur renvoie), doublons conservés. */
export function sortRoles(roles: readonly RoleId[]): readonly RoleId[] {
  return ROLE_IDS.flatMap((id) => roles.filter((r) => r === id));
}

export function addRole(roles: readonly RoleId[], id: RoleId): readonly RoleId[] {
  return sortRoles([...roles, id]);
}

/** Retire UNE occurrence de `id` (sans effet si absent). */
export function removeRole(roles: readonly RoleId[], id: RoleId): readonly RoleId[] {
  const at = roles.indexOf(id);
  return sortRoles(at < 0 ? roles : roles.filter((_, i) => i !== at));
}

/** Composition par défaut annoncée pour `connected` joueurs (triée), `null` hors bornes. */
export function defaultComposition(connected: number): readonly RoleId[] | null {
  const roles = compositionFor(connected);
  return roles === null ? null : sortRoles(roles);
}

/** Point de départ de l'édition : brouillon, sinon choix du serveur, sinon défaut, sinon vide. */
export function draftSeed(state: ClientState): readonly RoleId[] {
  if (state.rolesDraft !== null) return state.rolesDraft;
  if (state.lobby === null) return [];
  if (state.lobby.roles !== null) return state.lobby.roles;
  const connected = state.lobby.players.filter((p) => p.connected).length;
  return defaultComposition(connected) ?? [];
}

export interface RoleRow {
  readonly id: RoleId;
  readonly camp: Camp;
  readonly count: number;
  readonly maxCount: number;
  readonly canAdd: boolean;
}

/** Une ligne par arcane : nombre choisi, plafond du registre et possibilité d'en ajouter. */
export function roleRows(roles: readonly RoleId[], maxTotal: number): readonly RoleRow[] {
  return ROLE_IDS.map((id) => {
    const count = roles.filter((r) => r === id).length;
    const maxCount = ROLES[id].maxCount ?? maxTotal;
    return {
      id,
      camp: ROLES[id].camp,
      count,
      maxCount,
      canAdd: count < maxCount && roles.length < maxTotal,
    };
  });
}

export function campCounts(roles: readonly RoleId[]): Readonly<Record<Camp, number>> {
  const counts: Record<Camp, number> = { village: 0, wolves: 0, solo: 0 };
  for (const id of roles) counts[ROLES[id].camp] += 1;
  return counts;
}
