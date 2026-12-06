import type { Camp, RoleDefinition } from './roles.js';

/**
 * Identifiant d'un rôle. Un rôle porte un arcane, et un seul : l'identifiant du rôle est
 * donc celui de son arcane.
 */
export type RoleId =
  | 'FOOL'
  | 'PRIESTESS'
  | 'EMPRESS'
  | 'LOVERS'
  | 'CHARIOT'
  | 'JUSTICE'
  | 'HERMIT'
  | 'STRENGTH'
  | 'DEATH'
  | 'TOWER'
  | 'STAR'
  | 'MOON'
  | 'WORLD';

/**
 * Le registre des rôles jouables. Source de vérité : docs/ARCANES.md.
 *
 * Ajouter un arcane = une entrée ici + son gestionnaire dans handlers.ts. Le moteur ne bouge pas :
 * protections de nuit (`NightContext.protections`), résistances innées (`onAttacked`, via
 * `strike`), savoir initial (`onSetup`, à la création de la partie) et témoin des morts
 * (`onWitness`, appelé par `kill` pour chaque vivant) sont des mécanismes génériques du moteur,
 * que n'importe quel gestionnaire peut utiliser sans que le moteur nomme un rôle.
 */
export const ROLES: Readonly<Record<RoleId, RoleDefinition>> = {
  FOOL: {
    id: 'FOOL',
    arcana: 'FOOL',
    camp: 'village',
    maxCount: null,
    knowsAllies: false,
    i18nKey: 'role.fool',
  },
  PRIESTESS: {
    id: 'PRIESTESS',
    arcana: 'PRIESTESS',
    camp: 'village',
    maxCount: 1,
    nightPriority: 50,
    knowsAllies: false,
    i18nKey: 'role.priestess',
  },
  EMPRESS: {
    id: 'EMPRESS',
    arcana: 'EMPRESS',
    camp: 'village',
    maxCount: 1,
    nightPriority: 20,
    knowsAllies: false,
    i18nKey: 'role.empress',
  },
  LOVERS: {
    id: 'LOVERS',
    arcana: 'LOVERS',
    camp: 'village',
    maxCount: 1,
    nightPriority: 10,
    firstNightOnly: true,
    knowsAllies: false,
    i18nKey: 'role.lovers',
  },
  CHARIOT: {
    id: 'CHARIOT',
    arcana: 'CHARIOT',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.chariot',
  },
  JUSTICE: {
    id: 'JUSTICE',
    arcana: 'JUSTICE',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.justice',
  },
  HERMIT: {
    id: 'HERMIT',
    arcana: 'HERMIT',
    camp: 'village',
    maxCount: 1,
    nightPriority: 40,
    knowsAllies: false,
    i18nKey: 'role.hermit',
  },
  STRENGTH: {
    id: 'STRENGTH',
    arcana: 'STRENGTH',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.strength',
  },
  DEATH: {
    id: 'DEATH',
    arcana: 'DEATH',
    camp: 'village',
    maxCount: 1,
    nightPriority: 70,
    knowsAllies: false,
    i18nKey: 'role.death',
  },
  TOWER: {
    id: 'TOWER',
    arcana: 'TOWER',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.tower',
  },
  STAR: {
    id: 'STAR',
    arcana: 'STAR',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.star',
  },
  MOON: {
    id: 'MOON',
    arcana: 'MOON',
    camp: 'wolves',
    maxCount: null,
    nightPriority: 30,
    knowsAllies: true,
    i18nKey: 'role.moon',
  },
  WORLD: {
    id: 'WORLD',
    arcana: 'WORLD',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.world',
  },
};

export const ROLE_IDS: readonly RoleId[] = Object.keys(ROLES) as RoleId[];

export function campOf(role: RoleId): Camp {
  return ROLES[role].camp;
}
