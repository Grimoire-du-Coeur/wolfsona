// Lectures de la vue pour l'écran de partie : tout est de la PRÉSENTATION. Aucune règle n'est
// calculée ici : on regroupe, on nomme et on trie ce que `viewFor` a déjà décidé de montrer.
import type { ChatChannel, ClientAction } from '@wolfsona/protocol';
import { ROLES } from '@wolfsona/shared';
import type {
  Camp,
  DeathCause,
  GameEvent,
  NightChoice,
  PlayerId,
  PlayerView,
  RoleId,
  Winner,
} from '@wolfsona/shared';
import { currentPrompt, ROLE_FORMS, type ActionPrompt, type PromptKind } from './actionForms.js';
import { OPTION_KEYS, PHASE_KEYS, t, type Locale } from './i18n/i18n.js';
import { playerName, publicRoles } from './selectors.js';
import type { ClientState, LobbyInfo, PendingChoice } from './store.js';

export type Theme = 'night' | 'day';

/**
 * Ambiance : nuit = fond sombre, jour = fond clair. Le dernier `phaseStarted` public donne le
 * côté ; le « dernier souffle » et la fin ne changent pas d'ambiance par eux-mêmes.
 */
export function themeOf(view: PlayerView): Theme {
  for (let i = view.events.length - 1; i >= 0; i -= 1) {
    const event = view.events[i];
    if (event?.kind === 'phaseStarted') return event.phase === 'day' ? 'day' : 'night';
  }
  return view.phase === 'day' ? 'day' : 'night';
}

/** Identité d'une phase : change à chaque nouvelle nuit, nouveau jour, dernier souffle ou fin. */
export function phaseSignature(view: PlayerView): string {
  return `${view.phase}:${String(view.round)}`;
}

export type Announcement =
  | { readonly kind: 'phase'; readonly phase: PlayerView['phase']; readonly round: number }
  | { readonly kind: 'turn' }
  | { readonly kind: 'death' };

/** Ce qu'il faut annoncer entre deux vues. Rien à la toute première vue (connexion, reprise). */
export function announcementsFor(
  previous: PlayerView | null,
  next: PlayerView,
): readonly Announcement[] {
  if (previous === null) return [];
  const out: Announcement[] = [];
  if (phaseSignature(previous) !== phaseSignature(next)) {
    out.push({ kind: 'phase', phase: next.phase, round: next.round });
  }
  if (previous.you.alive && !next.you.alive) out.push({ kind: 'death' });
  if (!previous.yourTurn && next.yourTurn) out.push({ kind: 'turn' });
  return out;
}

export function phaseTitle(locale: Locale, phase: PlayerView['phase'], round: number): string {
  return phase === 'ended'
    ? t(locale, PHASE_KEYS[phase])
    : t(locale, 'game.phaseTitle', { phase: t(locale, PHASE_KEYS[phase]), round });
}

export function formatAnnouncement(locale: Locale, announcement: Announcement): string {
  switch (announcement.kind) {
    case 'phase':
      return phaseTitle(locale, announcement.phase, announcement.round);
    case 'turn':
      return t(locale, 'game.yourTurn');
    case 'death':
      return t(locale, 'game.spectating');
  }
}

/**
 * Index à partir duquel les événements sont nouveaux. `previous` est la longueur déjà vue
 * (`null` : première vue, rien n'est nouveau).
 */
export function freshEventStart(previous: number | null, length: number): number {
  return previous === null || length <= previous ? length : previous;
}

/** Événements à lire à voix haute : les nouveaux, sauf les débuts de phase (déjà annoncés). */
export function spokenEvents(events: readonly GameEvent[], from: number): readonly GameEvent[] {
  return events.slice(from).filter((e) => e.kind !== 'phaseStarted');
}

/** Seuils d'annonce du compte à rebours : jamais chaque seconde. */
export function countdownThreshold(remainingMs: number): 0 | 10 | 30 | null {
  if (remainingMs <= 0) return 0;
  if (remainingMs <= 10_000) return 10;
  if (remainingMs <= 30_000) return 30;
  return null;
}

export type Relation = 'lover' | 'ally' | null;

export interface PlayerRow {
  readonly id: PlayerId;
  readonly name: string;
  readonly alive: boolean;
  /** Le rôle seulement si la vue le révèle. */
  readonly role: RoleId | null;
  readonly isSelf: boolean;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly relation: Relation;
  /** Le rôle de ce joueur est public (Empereur, cible de L'Étoile, mort, ressuscité). */
  readonly isPublic: boolean;
  /** Camp d'allégeance connu : celui de la vue s'il est donné, sinon celui du rôle visible. */
  readonly camp: Camp | null;
  /** Le camp d'allégeance diffère de celui du rôle (conversion). */
  readonly converted: boolean;
  /** Ressuscité par Le Jugement et vivant. */
  readonly revived: boolean;
}

/** Les amoureux tels que les événements de la vue les désignent (liés par soi ou par un lien). */
function loverIds(view: PlayerView): ReadonlySet<PlayerId> {
  const ids = new Set<PlayerId>();
  for (const event of view.events) {
    if (event.kind === 'bonded') ids.add(event.partner);
    if (event.kind === 'linked') for (const id of event.players) ids.add(id);
  }
  return ids;
}

/** Joueurs ayant reçu un événement public `revived`. */
function revivedIds(view: PlayerView): ReadonlySet<PlayerId> {
  const ids = new Set<PlayerId>();
  for (const event of view.events) if (event.kind === 'revived') ids.add(event.player);
  return ids;
}

/**
 * Une ligne par joueur de la vue. « Allié » = joueur vivant, autre que soi, dont la vue révèle
 * le rôle sans qu'il soit un amoureux ni un rôle public : seule `viewFor` décide de ce qui est
 * révélé.
 */
export function playerRows(state: ClientState, view: PlayerView): readonly PlayerRow[] {
  const lovers = loverIds(view);
  const publics = publicRoles(view);
  const revived = revivedIds(view);
  return view.players.map((p) => {
    const lobbyPlayer = state.lobby?.players.find((l) => l.id === p.id);
    const isSelf = p.id === view.you.id;
    const isPublic = publics.has(p.id);
    let relation: Relation = null;
    if (!isSelf && lovers.has(p.id)) relation = 'lover';
    else if (!isSelf && p.alive && p.role !== null && !isPublic && view.phase !== 'ended') {
      relation = 'ally';
    }
    const roleCamp = p.role === null ? null : ROLES[p.role].camp;
    return {
      id: p.id,
      name: lobbyPlayer?.name ?? t(state.locale, 'player.unknown'),
      alive: p.alive,
      role: p.role,
      isSelf,
      isHost: lobbyPlayer?.isHost ?? false,
      connected: lobbyPlayer?.connected ?? false,
      relation,
      isPublic,
      camp: p.camp ?? roleCamp,
      converted: p.camp !== null && roleCamp !== null && p.camp !== roleCamp,
      revived: p.alive && revived.has(p.id),
    };
  });
}

export interface TallyRow {
  readonly target: PlayerId;
  readonly count: number;
  readonly voters: readonly PlayerId[];
  /** Total pondéré : poids du rôle (si la vue le révèle), sinon 1. */
  readonly weighted: number;
  /** Votants dont le poids est supérieur à 1. */
  readonly doubleVoters: readonly PlayerId[];
}

export interface VoteTally {
  readonly rows: readonly TallyRow[];
  readonly blanks: readonly PlayerId[];
  /** Joueurs vivants qui n'ont pas encore voté. */
  readonly pending: readonly PlayerId[];
}

/**
 * Décompte public d'après `view.votes` ; `null` hors du jour. Plus pondérés d'abord ; le poids
 * n'est connu que pour les rôles que la vue révèle.
 */
export function voteTally(view: PlayerView): VoteTally | null {
  const { votes } = view;
  if (votes === null) return null;
  const byTarget = new Map<PlayerId, PlayerId[]>();
  const blanks: PlayerId[] = [];
  for (const p of view.players) {
    if (!Object.hasOwn(votes, p.id)) continue;
    const target = votes[p.id] ?? null;
    if (target === null) blanks.push(p.id);
    else byTarget.set(target, [...(byTarget.get(target) ?? []), p.id]);
  }
  const weightOf = (id: PlayerId): number => {
    const role = view.players.find((p) => p.id === id)?.role ?? null;
    return role === null ? 1 : (ROLES[role].voteWeight ?? 1);
  };
  const rows = [...byTarget]
    .map(([target, voters]) => ({
      target,
      count: voters.length,
      voters,
      weighted: voters.reduce((sum, id) => sum + weightOf(id), 0),
      doubleVoters: voters.filter((id) => weightOf(id) > 1),
    }))
    .sort((a, b) => b.weighted - a.weighted || b.count - a.count);
  const pending = view.players
    .filter((p) => p.alive && !Object.hasOwn(votes, p.id))
    .map((p) => p.id);
  return { rows, blanks, pending };
}

/** Le vote que le serveur a enregistré pour soi : `undefined` = pas encore voté. */
export function ownVote(view: PlayerView): PlayerId | null | undefined {
  const { votes } = view;
  if (votes === null || !Object.hasOwn(votes, view.you.id)) return undefined;
  return votes[view.you.id] ?? null;
}

export interface PotionState {
  readonly healSpent: boolean;
  readonly poisonSpent: boolean;
  /** Il y a une victime des loups à sauver (information de la vue, le serveur tranche). */
  readonly victimsToSave: boolean;
}

/** Potions grisées d'après `roleState` et `attacks`, rien d'autre. */
export function potionState(view: PlayerView): PotionState {
  return {
    healSpent: view.you.roleState['healUsed'] === true,
    poisonSpent: view.you.roleState['poisonUsed'] === true,
    victimsToSave: (view.attacks?.length ?? 0) > 0,
  };
}

export type PowerStatus = 'ready' | 'spent' | 'declared';

interface PowerKeys {
  /** Clé de roleState qui passe à vrai quand le pouvoir est épuisé. */
  readonly spent: string;
  /** Clé qui porte la manche d'une déclaration (Tempérance). */
  readonly declaredRound?: string;
}

/** Quelle clé de `roleState` porte la ressource de chaque rôle (présentation seulement). */
const POWER_KEYS: Readonly<Partial<Record<RoleId, PowerKeys>>> = {
  HIEROPHANT: { spent: 'conversionUsed' },
  JUDGEMENT: { spent: 'revivalUsed' },
  TEMPERANCE: { spent: 'annulUsed', declaredRound: 'annulRound' },
  CHARIOT: { spent: 'shieldUsed' },
  STRENGTH: { spent: 'resisted' },
};

/** État du pouvoir à usage unique du joueur, `null` pour un rôle sans ressource. */
export function powerStatus(view: PlayerView): PowerStatus | null {
  const keys = POWER_KEYS[view.you.role];
  if (keys === undefined) return null;
  const { roleState } = view.you;
  if (roleState[keys.spent] === true) return 'spent';
  if (keys.declaredRound !== undefined && roleState[keys.declaredRound] === view.round) {
    return 'declared';
  }
  return 'ready';
}

/** Un choix en toutes lettres : cibles puis options, ou « Aucun choix ». */
export function describeChoice(
  locale: Locale,
  lobby: LobbyInfo | null,
  choice: Pick<NightChoice, 'targets' | 'options'>,
): string {
  const names = choice.targets.map((id) => playerName(lobby, id) ?? t(locale, 'player.unknown'));
  const options = choice.options.flatMap((o) =>
    Object.hasOwn(OPTION_KEYS, o) ? [t(locale, OPTION_KEYS[o as keyof typeof OPTION_KEYS])] : [],
  );
  const parts = [...names, ...options];
  return parts.length === 0 ? t(locale, 'game.noChoice') : parts.join(', ');
}

/** Cibles et options d'une action envoyée (le vote n'a qu'une cible, ou aucune : vote blanc). */
export function actionChoice(action: ClientAction): Pick<NightChoice, 'targets' | 'options'> {
  switch (action.kind) {
    case 'vote':
      return { targets: action.target === null ? [] : [action.target], options: [] };
    case 'night':
    case 'day':
      return { targets: action.targets, options: action.options ?? [] };
    case 'deathAction':
      return { targets: action.targets, options: [] };
  }
}

/** Le choix mémorisé après un envoi accepté pour émission (C2). */
export function pendingChoiceOf(
  kind: PromptKind,
  targets: readonly PlayerId[],
  options: readonly string[],
  ref: string,
  view: PlayerView,
): PendingChoice {
  return { kind, targets, options, ref, round: view.round, phase: view.phase };
}

export type ActionState =
  | { readonly kind: 'prompt'; readonly prompt: ActionPrompt }
  | { readonly kind: 'deathWait'; readonly who: PlayerId }
  | { readonly kind: 'spectator' }
  | { readonly kind: 'asleep' }
  | { readonly kind: 'wait' };

/** Que montrer dans la zone d'action ? Piloté par `yourTurn` et la table d'actions. */
export function actionState(view: PlayerView): ActionState {
  const prompt = currentPrompt(view);
  if (prompt !== null) return { kind: 'prompt', prompt };
  if (view.phase === 'deathTriggers' && view.pendingDeathAction !== null) {
    return { kind: 'deathWait', who: view.pendingDeathAction };
  }
  if (!view.you.alive) return { kind: 'spectator' };
  if (view.phase === 'night' && ROLE_FORMS[view.you.role].night === null) return { kind: 'asleep' };
  return { kind: 'wait' };
}

const CHAT_ERRORS: ReadonlySet<string> = new Set([
  'CHAT_CLOSED',
  'CHAT_FORBIDDEN',
  'TEXT_INVALID',
  'MESSAGE_TOO_LARGE',
]);

/** Les refus de discussion s'affichent dans le chat, les autres au-dessus de l'action. */
export function isChatError(code: string): boolean {
  return CHAT_ERRORS.has(code);
}

export type ReadOnlyReasonKey =
  | 'chat.nightClosed'
  | 'chat.deadCannotWrite'
  | 'chat.wolvesNightOnly'
  | 'chat.deadOnly'
  | 'chat.readOnly';

/** Pourquoi la saisie est grisée sur ce canal (mêmes cas que les refus du serveur). */
export function readOnlyReason(view: PlayerView | null, channel: ChatChannel): ReadOnlyReasonKey {
  if (view === null) return 'chat.readOnly';
  const ended = view.phase === 'ended';
  switch (channel) {
    case 'public':
      if (!view.you.alive && !ended) return 'chat.deadCannotWrite';
      return view.phase === 'night' ? 'chat.nightClosed' : 'chat.readOnly';
    case 'wolves':
      return view.phase === 'night' ? 'chat.readOnly' : 'chat.wolvesNightOnly';
    case 'dead':
      return view.you.alive ? 'chat.deadOnly' : 'chat.readOnly';
  }
}

export interface NightDeath {
  readonly player: PlayerId;
  readonly role: RoleId;
  readonly cause: DeathCause;
}

/** Événements entre le dernier début de nuit et le début du jour courant ; `null` hors du jour. */
function dawnEvents(view: PlayerView): readonly GameEvent[] | null {
  if (view.phase !== 'day') return null;
  const { events } = view;
  let start = 0;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.kind === 'phaseStarted' && event.phase === 'night') {
      start = i + 1;
      break;
    }
  }
  let end = events.length;
  for (let i = start; i < events.length; i += 1) {
    const event = events[i];
    if (event?.kind === 'phaseStarted' && event.phase === 'day') {
      end = i;
      break;
    }
  }
  return events.slice(start, end);
}

/**
 * Morts annoncées à l'aube : celles des événements entre le dernier début de nuit et le début du
 * jour courant. `[]` si personne n'est mort, `null` hors du jour. Les pseudos viennent du salon.
 */
export function nightDeaths(view: PlayerView): readonly NightDeath[] | null {
  const events = dawnEvents(view);
  if (events === null) return null;
  return events.flatMap((e) =>
    e.kind === 'death' ? [{ player: e.player, role: e.role, cause: e.cause }] : [],
  );
}

/** Ressuscités de l'aube (même fenêtre que `nightDeaths`) ; `null` hors du jour. */
export function nightRevivals(view: PlayerView): readonly PlayerId[] | null {
  const events = dawnEvents(view);
  if (events === null) return null;
  return events.flatMap((e) => (e.kind === 'revived' ? [e.player] : []));
}

/** Rôle solitaire qui donne chaque victoire (`null` : victoire d'un camp ou de personne). */
export const SOLO_WINNER_ROLES: Readonly<Record<Winner, RoleId | null>> = {
  village: null,
  wolves: null,
  lovers: null,
  hangedMan: 'HANGED_MAN',
  devil: 'DEVIL',
  none: null,
};

/** Le vainqueur solitaire de la vue finale : son rôle et ses porteurs ; `null` sinon. */
export function soloWinner(
  view: PlayerView,
): { role: RoleId; players: readonly PlayerId[] } | null {
  if (view.winner === null) return null;
  const role = SOLO_WINNER_ROLES[view.winner];
  if (role === null) return null;
  return { role, players: view.players.filter((p) => p.role === role).map((p) => p.id) };
}

/** Camp d'allégeance de soi, tel que la vue le donne. */
export function ownCamp(view: PlayerView): Camp | null {
  return view.players.find((p) => p.id === view.you.id)?.camp ?? null;
}
