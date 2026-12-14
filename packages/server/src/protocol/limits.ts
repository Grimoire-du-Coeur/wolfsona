// Bornes du protocole, appliquées avant tout traitement métier.

/** Taille maximale d'un message brut, en octets UTF-8. */
export const MAX_MESSAGE_BYTES = 4096;
/** Longueur maximale de `ref`. */
export const MAX_REF_LENGTH = 64;
/** Nombre maximal d'éléments dans `targets`. */
export const MAX_TARGETS = 12;
/** Nombre maximal d'éléments dans `options`. */
export const MAX_OPTIONS = 12;
/** Longueur maximale d'une option d'action. */
export const MAX_OPTION_LENGTH = 64;
/** Longueur maximale d'un identifiant de joueur. */
export const MAX_ID_LENGTH = 64;
/** Longueur brute maximale d'un texte de chat (avant nettoyage ; la limite métier de 500 est dans Room). */
export const MAX_CHAT_RAW_LENGTH = 2000;
/** Longueur brute maximale d'un pseudo (avant nettoyage). */
export const MAX_NAME_RAW_LENGTH = 64;
/** Longueur maximale d'un jeton de reprise. */
export const MAX_TOKEN_LENGTH = 1024;
/** Nombre maximal de rôles dans une composition choisie par l'hôte (`setRoles`). */
export const MAX_ROLES = 12;
/** Longueur maximale d'un identifiant de rôle dans `setRoles`. */
export const MAX_ROLE_ID_LENGTH = 32;
