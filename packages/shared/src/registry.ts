import type { Camp, RoleDefinition } from './roles.js';

/**
 * Identifiant d'un rôle. Un rôle porte un arcane, et un seul : l'identifiant du rôle est
 * donc celui de son arcane.
 */
export type RoleId =
  | 'FOOL'
  | 'MAGICIAN'
  | 'PRIESTESS'
  | 'EMPRESS'
  | 'EMPEROR'
  | 'HIEROPHANT'
  | 'LOVERS'
  | 'CHARIOT'
  | 'JUSTICE'
  | 'HERMIT'
  | 'FORTUNE'
  | 'STRENGTH'
  | 'HANGED_MAN'
  | 'DEATH'
  | 'TEMPERANCE'
  | 'DEVIL'
  | 'TOWER'
  | 'STAR'
  | 'MOON'
  | 'SUN'
  | 'JUDGEMENT'
  | 'WORLD';

/**
 * Le registre des rôles jouables. Source de vérité : docs/ARCANES.md.
 *
 * Ajouter un arcane = une entrée ici + son gestionnaire dans handlers.ts. Le moteur ne bouge pas :
 * protections de nuit (`NightContext.protections`), résistances innées (`onAttacked`, via
 * `strike`), savoir initial (`onSetup`, à la création de la partie) et témoin des morts
 * (`onWitness`, appelé par `kill` pour chaque vivant), poids du bulletin (`voteWeight`),
 * interception d'un coup (`intercept`, consulté par `strike` avant `onAttacked`) et pouvoir de
 * jour (`day`, action `day` pendant le vote) sont des mécanismes génériques du moteur, que
 * n'importe quel gestionnaire peut utiliser sans que le moteur nomme un rôle.
 *
 * Camps et victoire : `camp` est le camp du rôle (qui agit, qui attaque). L'allégeance d'un
 * joueur (`allegianceOf`) vaut ce camp, sauf conversion (`Player.camp`) ; c'est elle que lisent
 * les décomptes de victoire et les jugements de camp. `threat` empêche la victoire du village
 * tant que le porteur vit ; `appearsAs` fausse ce que voient les pouvoirs d'enquête ; le
 * crochet `victory` d'un gestionnaire peut proclamer une victoire propre (voir `checkVictory`).
 * `follower` marque un suiveur : il sert son camp sans compter parmi ceux qui empêchent la
 * victoire du village. `Player.disguise` (posé par un pouvoir d'illusion, valable un seul tour,
 * lu par `apparentCampOf`) fausse ce que voient les enquêtes, sans toucher au camp réel.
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
  MAGICIAN: {
    id: 'MAGICIAN',
    arcana: 'MAGICIAN',
    camp: 'wolves',
    maxCount: 1,
    nightPriority: 45,
    knowsAllies: false,
    follower: true,
    i18nKey: 'role.magician',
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
  EMPEROR: {
    id: 'EMPEROR',
    arcana: 'EMPEROR',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    voteWeight: 2,
    i18nKey: 'role.emperor',
  },
  HIEROPHANT: {
    id: 'HIEROPHANT',
    arcana: 'HIEROPHANT',
    camp: 'village',
    maxCount: 1,
    nightPriority: 15,
    knowsAllies: false,
    i18nKey: 'role.hierophant',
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
  FORTUNE: {
    id: 'FORTUNE',
    arcana: 'FORTUNE',
    camp: 'village',
    maxCount: 1,
    nightPriority: 55,
    knowsAllies: false,
    i18nKey: 'role.fortune',
  },
  STRENGTH: {
    id: 'STRENGTH',
    arcana: 'STRENGTH',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.strength',
  },
  HANGED_MAN: {
    id: 'HANGED_MAN',
    arcana: 'HANGED_MAN',
    camp: 'solo',
    maxCount: 1,
    knowsAllies: false,
    appearsAs: 'village',
    i18nKey: 'role.hangedMan',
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
  TEMPERANCE: {
    id: 'TEMPERANCE',
    arcana: 'TEMPERANCE',
    camp: 'village',
    maxCount: 1,
    knowsAllies: false,
    i18nKey: 'role.temperance',
  },
  DEVIL: {
    id: 'DEVIL',
    arcana: 'DEVIL',
    camp: 'solo',
    maxCount: 1,
    nightPriority: 80,
    knowsAllies: false,
    threat: true,
    appearsAs: 'wolves',
    i18nKey: 'role.devil',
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
  SUN: {
    id: 'SUN',
    arcana: 'SUN',
    camp: 'village',
    maxCount: 1,
    nightPriority: 60,
    knowsAllies: false,
    i18nKey: 'role.sun',
  },
  JUDGEMENT: {
    id: 'JUDGEMENT',
    arcana: 'JUDGEMENT',
    camp: 'village',
    maxCount: 1,
    nightPriority: 90,
    knowsAllies: false,
    i18nKey: 'role.judgement',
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
