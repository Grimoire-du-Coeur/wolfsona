// Traduction : `t(locale, key, params)`, tables exhaustives (une union étendue sans traduction
// ne compile pas), formatage des événements de jeu et détection de la langue.
import type { ChatChannel, ProtocolErrorCode } from '@wolfsona/protocol';
import { ARCANA, ROLES, ROLE_TEXTS } from '@wolfsona/shared';
import type {
  Camp,
  DeathCause,
  GameEvent,
  Locale,
  PlayerId,
  PlayerView,
  RoleId,
  Winner,
} from '@wolfsona/shared';
import type { ActionOption } from '../actionForms.js';
import type { PowerStatus } from '../gameView.js';
import type { StoragePort } from '../ports.js';
import { playerName, type ConnectionNotice } from '../selectors.js';
import type { ConnectionState, LobbyInfo } from '../store.js';
import { en } from './en.js';
import { fr, type MessageKey } from './fr.js';

export type { MessageKey } from './fr.js';
export type { Locale } from '@wolfsona/shared';

export const LOCALES: readonly Locale[] = ['fr', 'en'];
export const LOCALE_STORAGE_KEY = 'wolfsona.locale';

const TABLES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { fr, en };

export type MessageParams = Readonly<Record<string, string | number>>;

/** Traduit une clé et remplace les `{nom}` par les paramètres (un paramètre absent reste tel quel). */
export function t(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const template = TABLES[locale][key];
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Codes d'erreur affichables : protocole, plus les codes propres à HTTP et au réseau. */
export type ErrorCodeKey =
  ProtocolErrorCode | 'METHOD_NOT_ALLOWED' | 'NOT_FOUND' | 'FORBIDDEN' | 'RATE_LIMITED' | 'NETWORK';

export const ERROR_KEYS: Readonly<Record<ErrorCodeKey, MessageKey>> = {
  BAD_MESSAGE: 'error.BAD_MESSAGE',
  MESSAGE_TOO_LARGE: 'error.MESSAGE_TOO_LARGE',
  NOT_AUTHENTICATED: 'error.NOT_AUTHENTICATED',
  ALREADY_AUTHENTICATED: 'error.ALREADY_AUTHENTICATED',
  BAD_TOKEN: 'error.BAD_TOKEN',
  ROOM_NOT_FOUND: 'error.ROOM_NOT_FOUND',
  ROOM_FULL: 'error.ROOM_FULL',
  NAME_INVALID: 'error.NAME_INVALID',
  NAME_TAKEN: 'error.NAME_TAKEN',
  NOT_HOST: 'error.NOT_HOST',
  GAME_ALREADY_STARTED: 'error.GAME_ALREADY_STARTED',
  GAME_NOT_STARTED: 'error.GAME_NOT_STARTED',
  GAME_NOT_ENDED: 'error.GAME_NOT_ENDED',
  NOT_ENOUGH_PLAYERS: 'error.NOT_ENOUGH_PLAYERS',
  TOO_MANY_PLAYERS: 'error.TOO_MANY_PLAYERS',
  NOT_A_PLAYER: 'error.NOT_A_PLAYER',
  CHAT_CLOSED: 'error.CHAT_CLOSED',
  CHAT_FORBIDDEN: 'error.CHAT_FORBIDDEN',
  TEXT_INVALID: 'error.TEXT_INVALID',
  SESSION_REPLACED: 'error.SESSION_REPLACED',
  KICKED: 'error.KICKED',
  ROOM_EXPIRED: 'error.ROOM_EXPIRED',
  INTERNAL: 'error.INTERNAL',
  BAD_PLAYER_COUNT: 'error.BAD_PLAYER_COUNT',
  DUPLICATE_PLAYER: 'error.DUPLICATE_PLAYER',
  INVALID_COMPOSITION: 'error.INVALID_COMPOSITION',
  UNKNOWN_PLAYER: 'error.UNKNOWN_PLAYER',
  PLAYER_DEAD: 'error.PLAYER_DEAD',
  WRONG_PHASE: 'error.WRONG_PHASE',
  NOT_YOUR_TURN: 'error.NOT_YOUR_TURN',
  INVALID_TARGET: 'error.INVALID_TARGET',
  INVALID_CHOICE: 'error.INVALID_CHOICE',
  ABILITY_SPENT: 'error.ABILITY_SPENT',
  METHOD_NOT_ALLOWED: 'error.METHOD_NOT_ALLOWED',
  NOT_FOUND: 'error.NOT_FOUND',
  FORBIDDEN: 'error.FORBIDDEN',
  RATE_LIMITED: 'error.RATE_LIMITED',
  NETWORK: 'error.NETWORK',
};

export const EVENT_KEYS: Readonly<Record<GameEvent['kind'], MessageKey>> = {
  phaseStarted: 'event.phaseStarted',
  death: 'event.death',
  revived: 'event.revived',
  fortune: 'event.fortune',
  noElimination: 'event.noElimination',
  attackSurvived: 'event.attackSurvived',
  inspection: 'event.inspection',
  linked: 'event.linked',
  bonded: 'event.bonded',
  glimpse: 'event.glimpse',
  wolvesChoice: 'event.wolvesChoice',
  composition: 'event.composition',
  verdict: 'event.verdictJust',
  roleRevealed: 'event.roleRevealed',
  converted: 'event.converted',
  sentenceLifted: 'event.sentenceLifted',
  gameOver: 'event.gameOver',
};

export const CAUSE_KEYS: Readonly<Record<DeathCause, MessageKey>> = {
  night: 'cause.night',
  vote: 'cause.vote',
  grief: 'cause.grief',
  ability: 'cause.ability',
};

export const WINNER_KEYS: Readonly<Record<Winner, MessageKey>> = {
  village: 'winner.village',
  wolves: 'winner.wolves',
  lovers: 'winner.lovers',
  hangedMan: 'winner.hangedMan',
  devil: 'winner.devil',
  none: 'winner.none',
};

export const CAMP_KEYS: Readonly<Record<Camp, MessageKey>> = {
  village: 'camp.village',
  wolves: 'camp.wolves',
  solo: 'camp.solo',
};

export const PHASE_KEYS: Readonly<Record<PlayerView['phase'], MessageKey>> = {
  night: 'phase.night',
  day: 'phase.day',
  deathTriggers: 'phase.deathTriggers',
  ended: 'phase.ended',
};

export const CHANNEL_KEYS: Readonly<Record<ChatChannel, MessageKey>> = {
  public: 'chat.channel.public',
  wolves: 'chat.channel.wolves',
  dead: 'chat.channel.dead',
};

export const OPTION_KEYS: Readonly<Record<ActionOption, MessageKey>> = {
  peek: 'option.peek',
  save: 'option.save',
  annul: 'option.annul',
};

/** Aide d'action de chaque rôle qui agit (nuit, dernier souffle ou jour), `null` pour les autres. */
export const ACTION_HELP_KEYS: Readonly<Record<RoleId, MessageKey | null>> = {
  FOOL: null,
  MAGICIAN: 'help.magician',
  PRIESTESS: 'help.priestess',
  EMPRESS: 'help.empress',
  EMPEROR: null,
  HIEROPHANT: 'help.hierophant',
  LOVERS: 'help.lovers',
  CHARIOT: null,
  JUSTICE: null,
  HERMIT: 'help.hermit',
  FORTUNE: 'help.fortune',
  STRENGTH: null,
  HANGED_MAN: null,
  DEATH: 'help.death',
  TEMPERANCE: 'help.temperance',
  DEVIL: 'help.devil',
  TOWER: 'game.deathHelp',
  STAR: 'help.star',
  MOON: 'help.moon',
  SUN: 'help.sun',
  JUDGEMENT: 'help.judgement',
  WORLD: null,
};

export const POWER_STATUS_KEYS: Readonly<Record<PowerStatus, MessageKey>> = {
  ready: 'game.powerReady',
  spent: 'game.powerSpent',
  declared: 'game.powerDeclared',
};

export const CONNECTION_KEYS: Readonly<Record<ConnectionState, MessageKey>> = {
  connected: 'connection.connected',
  reconnecting: 'connection.reconnecting',
  offline: 'connection.offline',
};

/** Bandeau de connexion et message d'envoi impossible. */
export const CONNECTION_NOTICE_KEYS: Readonly<Record<ConnectionNotice, MessageKey>> = {
  reconnecting: 'connection.notice.reconnecting',
  offline: 'connection.notice.offline',
};

/** Message d'un code d'erreur ; un code inconnu (serveur plus récent) donne le libellé générique. */
export function errorMessage(locale: Locale, code: string): string {
  const key = Object.hasOwn(ERROR_KEYS, code) ? ERROR_KEYS[code as ErrorCodeKey] : 'error.unknown';
  return t(locale, key);
}

/** Nom de l'arcane d'un rôle, dans la langue demandée (noms de `shared`). */
export function roleName(locale: Locale, role: RoleId): string {
  return ARCANA[ROLES[role].arcana][locale];
}

/** Description du rôle (textes de `shared`, jamais recopiés ici). */
export function roleDescription(locale: Locale, role: RoleId): string {
  return ROLE_TEXTS[locale][ROLES[role].i18nKey] ?? '';
}

/** Noms d'arcanes dans l'ordre reçu ; les doublons sont regroupés (« nom ×2 »). */
function composition(locale: Locale, roles: readonly RoleId[]): string {
  const counts = new Map<RoleId, number>();
  for (const role of roles) counts.set(role, (counts.get(role) ?? 0) + 1);
  return [...counts]
    .map(([role, count]) =>
      count > 1 ? `${roleName(locale, role)} ×${String(count)}` : roleName(locale, role),
    )
    .join(', ');
}

/** Une phrase pour un événement du journal. Les pseudos viennent du salon. */
export function formatEvent(
  locale: Locale,
  event: GameEvent,
  lobby: LobbyInfo | null,
  selfId: PlayerId | null,
): string {
  const name = (id: string): string => playerName(lobby, id) ?? t(locale, 'player.unknown');
  const key = EVENT_KEYS[event.kind];
  switch (event.kind) {
    case 'phaseStarted':
      return t(locale, key, {
        phase: t(locale, PHASE_KEYS[event.phase]),
        round: event.round,
      });
    case 'death':
      return t(locale, key, {
        player: name(event.player),
        role: roleName(locale, event.role),
        cause: t(locale, CAUSE_KEYS[event.cause]),
      });
    case 'noElimination':
      return t(locale, key);
    case 'inspection':
      return t(locale, key, {
        target: name(event.target),
        camp: t(locale, CAMP_KEYS[event.camp]),
      });
    case 'revived':
      return t(locale, key, { player: name(event.player) });
    case 'fortune':
      return t(locale, key, { power: roleName(locale, event.power) });
    case 'attackSurvived':
      return t(locale, event.player === selfId ? 'event.attackSurvivedSelf' : key, {
        player: name(event.player),
      });
    case 'composition':
      return t(locale, key, { roles: composition(locale, event.roles) });
    case 'verdict':
      return [
        t(locale, event.just ? 'event.verdictJust' : 'event.verdictUnjust', {
          player: name(event.player),
        }),
        t(locale, event.wolfVote ? 'event.verdictWolfYes' : 'event.verdictWolfNo'),
      ].join(' ');
    case 'roleRevealed':
      return t(locale, key, { player: name(event.player), role: roleName(locale, event.role) });
    case 'converted':
      return t(locale, key, { camp: t(locale, CAMP_KEYS[event.camp]) });
    case 'sentenceLifted':
      return t(locale, key, { player: name(event.player) });
    case 'linked':
      return t(locale, key, { a: name(event.players[0]), b: name(event.players[1]) });
    case 'bonded':
      return t(locale, key, {
        partner: name(event.partner),
        role: roleName(locale, event.partnerRole),
      });
    case 'glimpse':
      return t(locale, key, { player: name(event.player) });
    case 'wolvesChoice':
      return event.target === null
        ? t(locale, 'event.wolvesChoiceNone')
        : t(locale, key, { target: name(event.target) });
    case 'gameOver':
      return t(locale, key, { winner: t(locale, WINNER_KEYS[event.winner]) });
  }
}

/** Une mort de l'aube en une phrase (bloc « Cette nuit »). Le pseudo vient du salon. */
export function formatDawnDeath(
  locale: Locale,
  death: { readonly player: string; readonly role: RoleId; readonly cause: DeathCause },
  lobby: LobbyInfo | null,
): string {
  return t(locale, 'dawn.death', {
    player: playerName(lobby, death.player) ?? t(locale, 'player.unknown'),
    role: roleName(locale, death.role),
    cause: t(locale, CAUSE_KEYS[death.cause]),
  });
}

/** Compte à rebours `m:ss` (arrondi à la seconde supérieure). */
export function formatDuration(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const seconds = total % 60;
  return `${String(Math.floor(total / 60))}:${seconds < 10 ? '0' : ''}${String(seconds)}`;
}

/** C9 : `fr*` -> français, tout le reste (ou rien) -> anglais. */
export function detectLocale(navigatorLanguage: string | null | undefined): Locale {
  return /^fr/i.test(navigatorLanguage ?? '') ? 'fr' : 'en';
}

/** Langue mémorisée, sinon langue détectée. */
export function loadLocale(
  storage: StoragePort,
  navigatorLanguage: string | null | undefined,
): Locale {
  const stored = storage.getItem(LOCALE_STORAGE_KEY);
  return stored === 'fr' || stored === 'en' ? stored : detectLocale(navigatorLanguage);
}

export function saveLocale(storage: StoragePort, locale: Locale): void {
  storage.setItem(LOCALE_STORAGE_KEY, locale);
}
