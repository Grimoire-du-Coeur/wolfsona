// Codes d'erreur du protocole. Aucun texte affiché : le client traduit chaque code (FR/EN).
// Ce dossier ne dépend d'aucun runtime : il sera partagé avec le client.
import type { ErrorCode } from '@wolfsona/shared';

/** Tous les codes produits par le serveur lui-même (hors règles du jeu). */
export const SERVER_ERROR_CODES = [
  'BAD_MESSAGE',
  'MESSAGE_TOO_LARGE',
  'NOT_AUTHENTICATED',
  'ALREADY_AUTHENTICATED',
  'BAD_TOKEN',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'NAME_INVALID',
  'NAME_TAKEN',
  'NOT_HOST',
  'GAME_ALREADY_STARTED',
  'GAME_NOT_STARTED',
  'GAME_NOT_ENDED',
  'NOT_ENOUGH_PLAYERS',
  'TOO_MANY_PLAYERS',
  'NOT_A_PLAYER',
  'CHAT_CLOSED',
  'CHAT_FORBIDDEN',
  'TEXT_INVALID',
  'SESSION_REPLACED',
  'KICKED',
  'ROOM_EXPIRED',
  'INTERNAL',
] as const;

export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];

/** Le code d'une erreur : propre au serveur, ou celui du moteur relayé tel quel. */
export type ProtocolErrorCode = ServerErrorCode | ErrorCode;

/**
 * Documentation de chaque code serveur (pour la doc et la traduction future).
 * `Record` force l'exhaustivité : ajouter un code sans le documenter ne compile pas.
 */
export const SERVER_ERROR_DOCS: Readonly<Record<ServerErrorCode, string>> = {
  BAD_MESSAGE: 'Message illisible : JSON invalide, type inconnu, champ manquant ou mal typé.',
  MESSAGE_TOO_LARGE: 'Message brut plus grand que MAX_MESSAGE_BYTES.',
  NOT_AUTHENTICATED:
    'Message envoyé avant `join` ou `resume`. Aussi envoyé dans `closed` à une connexion non identifiée évincée quand le salon est plein.',
  ALREADY_AUTHENTICATED: '`join` ou `resume` envoyé sur une connexion déjà identifiée.',
  BAD_TOKEN: 'Jeton de reprise inconnu, expiré ou appartenant à une autre salle.',
  ROOM_NOT_FOUND: 'Aucune salle avec ce code.',
  ROOM_FULL: 'La salle a atteint son nombre maximal de joueurs.',
  NAME_INVALID: 'Pseudo vide, trop long ou contenant des caractères refusés.',
  NAME_TAKEN: 'Un autre joueur de la salle porte déjà ce pseudo.',
  NOT_HOST: "Action réservée à l'hôte de la salle.",
  GAME_ALREADY_STARTED: 'La partie a déjà commencé.',
  GAME_NOT_STARTED: "La partie n'a pas encore commencé.",
  GAME_NOT_ENDED: "La partie n'est pas terminée.",
  NOT_ENOUGH_PLAYERS: 'Pas assez de joueurs pour lancer la partie.',
  TOO_MANY_PLAYERS: 'Trop de joueurs pour lancer la partie.',
  NOT_A_PLAYER: "Le joueur n'est pas (ou plus) dans la partie.",
  CHAT_CLOSED: 'Le canal de discussion est fermé à ce moment de la partie.',
  CHAT_FORBIDDEN: "Le joueur n'a pas le droit d'écrire sur ce canal.",
  TEXT_INVALID: 'Texte de chat vide ou trop long après nettoyage.',
  SESSION_REPLACED: 'Une autre connexion a repris cette session (envoyé avant la fermeture).',
  KICKED: "Le joueur a été exclu par l'hôte (envoyé avant la fermeture).",
  ROOM_EXPIRED: 'La salle a expiré ou a été supprimée (envoyé dans `closed`).',
  INTERNAL: 'Erreur interne du serveur.',
};

/**
 * Codes d'erreur du moteur de règles, relayés tels quels. `ErrorCode` n'existe qu'en type dans
 * `shared` : cette liste d'exécution est typée exhaustivement contre lui (un code ajouté au
 * moteur sans l'être ici ne compile plus).
 */
const ENGINE_ERROR_CODE_SET: Readonly<Record<ErrorCode, true>> = {
  BAD_PLAYER_COUNT: true,
  DUPLICATE_PLAYER: true,
  INVALID_COMPOSITION: true,
  UNKNOWN_PLAYER: true,
  PLAYER_DEAD: true,
  WRONG_PHASE: true,
  NOT_YOUR_TURN: true,
  INVALID_TARGET: true,
  INVALID_CHOICE: true,
  ABILITY_SPENT: true,
};
export const ENGINE_ERROR_CODES = Object.keys(ENGINE_ERROR_CODE_SET) as readonly ErrorCode[];

/** Tous les codes que le serveur peut écrire dans `error` ou `closed`. */
export const KNOWN_PROTOCOL_CODES: readonly ProtocolErrorCode[] = [
  ...SERVER_ERROR_CODES,
  ...ENGINE_ERROR_CODES,
];

/** Code de fermeture WebSocket : 1000 = normale (départ volontaire). */
export const CLOSE_NORMAL = 1000;
export const CLOSE_INTERNAL = 1011;
/** Plage 4000-4999 : codes applicatifs. */
export const CLOSE_GENERIC = 4000;

const CLOSE_CODES: Readonly<Partial<Record<ProtocolErrorCode, number>>> = {
  SESSION_REPLACED: 4001,
  KICKED: 4002,
  ROOM_EXPIRED: 4003,
  ROOM_FULL: 4004,
  BAD_TOKEN: 4005,
  INTERNAL: CLOSE_INTERNAL,
};

/** Le code de fermeture WebSocket correspondant à un code de protocole (`null` = normale). */
export function closeCodeFor(code: ProtocolErrorCode | null): number {
  if (code === null) return CLOSE_NORMAL;
  return CLOSE_CODES[code] ?? CLOSE_GENERIC;
}
