// Lectures dérivées de l'état. Aucune règle de jeu : on ne fait que présenter ce que le serveur
// a envoyé (les pseudos ne viennent QUE du message `lobby`).
import type { ChatChannel } from '@wolfsona/protocol';
import { ROLES } from '@wolfsona/shared';
import type { PlayerId, PlayerSummary, PlayerView, RoleId } from '@wolfsona/shared';
import { defaultComposition, sortRoles } from './composition.js';
import type { ClientState, LobbyInfo } from './store.js';

/** Le pseudo d'un joueur, `null` s'il est absent du salon (à la charge de l'appelant). */
export function playerName(lobby: LobbyInfo | null, id: PlayerId): string | null {
  return lobby?.players.find((p) => p.id === id)?.name ?? null;
}

export function alivePlayers(view: PlayerView): readonly PlayerSummary[] {
  return view.players.filter((p) => p.alive);
}

export function deadPlayers(view: PlayerView): readonly PlayerSummary[] {
  return view.players.filter((p) => !p.alive);
}

/** Le rôle d'un joueur s'il est révélé par la vue, sinon `null`. */
export function revealedRole(view: PlayerView, id: PlayerId): RoleId | null {
  return view.players.find((p) => p.id === id)?.role ?? null;
}

export function isHost(state: ClientState): boolean {
  return (
    state.session !== null && state.lobby !== null && state.lobby.hostId === state.session.playerId
  );
}

/**
 * Temps restant en ms avant l'échéance (jamais négatif), `null` s'il n'y a pas de minuteur.
 * `now` est l'horloge LOCALE : on y ajoute le décalage mesuré avec le serveur.
 */
export function remainingMs(state: ClientState, now: number): number | null {
  if (state.deadline === null) return null;
  return Math.max(0, state.deadline - (now + state.clockOffset));
}

export interface ChatChannelOption {
  readonly channel: ChatChannel;
  /** `false` : canal lisible mais saisie grisée (public la nuit, mort sur le public...). */
  readonly canWrite: boolean;
}

const CHANNEL_ORDER: readonly ChatChannel[] = ['public', 'wolves', 'dead'];

/**
 * Membre du chat des loups : reflet de `isWolfChannelMember` du serveur (camp loups ET connaît ses
 * alliés : Le Bateleur et Le Diable en sont exclus). Le serveur reste juge de l'accès.
 */
function isWolf(view: PlayerView): boolean {
  const role = ROLES[view.you.role];
  return role.camp === 'wolves' && role.knowsAllies;
}

/** Joueurs dont le rôle est public : révélé par un événement `roleRevealed` ou par leur mort. */
export function publicRoles(view: PlayerView): ReadonlySet<PlayerId> {
  const ids = new Set<PlayerId>();
  for (const event of view.events) {
    if (event.kind === 'roleRevealed') ids.add(event.player);
    if (event.kind === 'death') ids.add(event.player);
  }
  return ids;
}

/** Canal sélectionné par défaut (C5). */
export function defaultChannel(view: PlayerView | null): ChatChannel {
  if (view === null) return 'public';
  if (!view.you.alive && view.phase !== 'ended') return 'dead';
  if (view.phase === 'night' && isWolf(view)) return 'wolves';
  return 'public';
}

function canWriteOn(channel: ChatChannel, view: PlayerView | null): boolean {
  if (view === null) return channel === 'public';
  const ended = view.phase === 'ended';
  switch (channel) {
    case 'public':
      return ended || (view.phase !== 'night' && view.you.alive);
    case 'wolves':
      return view.phase === 'night' && view.you.alive && isWolf(view);
    case 'dead':
      return !view.you.alive;
  }
}

/**
 * Canaux à afficher : les canaux proposés au joueur, plus tout canal où un message a été reçu
 * (lecture seule si la saisie n'y est plus permise). Un canal vide et non proposé est masqué.
 */
export function chatChannels(state: ClientState): readonly ChatChannelOption[] {
  const { view } = state;
  const proposed = new Set<ChatChannel>(['public']);
  if (view !== null) {
    if (!view.you.alive) proposed.add('dead');
    if (view.phase === 'night' && view.you.alive && isWolf(view)) proposed.add('wolves');
  }
  for (const message of state.chat) proposed.add(message.channel);
  return CHANNEL_ORDER.filter((c) => proposed.has(c)).map((channel) => ({
    channel,
    canWrite: canWriteOn(channel, view),
  }));
}

/** Messages d'un canal, dans l'ordre d'arrivée. */
export function chatOf(state: ClientState, channel: ChatChannel) {
  return state.chat.filter((m) => m.channel === channel);
}

/** Joueurs connectés qui manquent pour atteindre le minimum (0 si atteint, hors salon ou sans salle). */
export function missingPlayers(state: ClientState): number {
  const { lobby } = state;
  if (lobby === null) return 0;
  const connected = lobby.players.filter((p) => p.connected).length;
  return Math.max(0, lobby.minPlayers - connected);
}

export type ConnectionNotice = 'reconnecting' | 'offline';

/** Bandeau de connexion : `null` sans session ou si la connexion est établie. */
export function connectionNotice(state: ClientState): ConnectionNotice | null {
  if (state.session === null || state.connection === 'connected') return null;
  return state.connection;
}

/** Envoi possible (action, vote, chat, lancement) : session identifiée et connexion établie. */
export function canSend(state: ClientState): boolean {
  return state.session !== null && state.connection === 'connected';
}

/** Joueurs connectés du salon (0 sans salon). */
export function connectedCount(state: ClientState): number {
  return state.lobby?.players.filter((p) => p.connected).length ?? 0;
}

/** D'où vient la composition annoncée : choix de l'hôte, composition par défaut, ou rien. */
export type CompositionSource = 'chosen' | 'default' | 'none';

/** Composition affichée : choix de l'hôte, sinon défaut pour l'effectif connecté (6 à 12). */
export function announcedComposition(state: ClientState): {
  readonly source: CompositionSource;
  readonly roles: readonly RoleId[];
} {
  const { lobby } = state;
  if (lobby === null) return { source: 'none', roles: [] };
  if (lobby.roles !== null) return { source: 'chosen', roles: lobby.roles };
  const roles = defaultComposition(connectedCount(state));
  return roles === null ? { source: 'none', roles: [] } : { source: 'default', roles };
}

/** Brouillon non nul et différent (une fois trié) de la composition affichée. */
export function hasUnsentDraft(state: ClientState): boolean {
  const { rolesDraft } = state;
  if (rolesDraft === null) return false;
  const shown = announcedComposition(state).roles;
  const draft = sortRoles(rolesDraft);
  return draft.length !== shown.length || draft.some((r, i) => r !== shown[i]);
}

/** Taille de la liste CHOISIE moins joueurs connectés ; `null` sans liste choisie. */
export function compositionGap(state: ClientState): number | null {
  const roles = state.lobby?.roles ?? null;
  return roles === null ? null : roles.length - connectedCount(state);
}

export type StartBlock = 'notEnough' | 'tooMany' | 'rolesMismatch' | 'unsentDraft';

/** Raison du blocage de « Lancer », dans l'ordre des refus du serveur ; `null` si aucune. */
export function startBlock(state: ClientState): StartBlock | null {
  const { lobby } = state;
  if (lobby === null) return null;
  const connected = connectedCount(state);
  if (connected < lobby.minPlayers) return 'notEnough';
  if (connected > lobby.maxPlayers) return 'tooMany';
  const gap = compositionGap(state);
  if (gap !== null && gap !== 0) return 'rolesMismatch';
  return hasUnsentDraft(state) ? 'unsentDraft' : null;
}

/** Bouton « Lancer » (C6) : hôte, salon d'attente, aucun blocage de présentation. */
export function canStart(state: ClientState): boolean {
  return state.lobby?.status === 'lobby' && isHost(state) && startBlock(state) === null;
}
