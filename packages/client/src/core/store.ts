// État du client et réducteur pur. Aucune règle de jeu : on retient ce que le serveur envoie.
// Le réducteur ne mute jamais l'état reçu et ne lit ni horloge ni stockage (l'heure locale
// arrive dans l'événement).
import type {
  ChatMessage,
  LobbyPlayer,
  ProtocolErrorCode,
  ServerMessage,
} from '@wolfsona/protocol';
import type { Locale, PlayerId, PlayerView, RoleId } from '@wolfsona/shared';

export type ConnectionState = 'connected' | 'reconnecting' | 'offline';

export interface SessionInfo {
  readonly code: string;
  readonly playerId: PlayerId;
  readonly token: string;
}

export interface LobbyInfo {
  readonly code: string;
  readonly status: 'lobby' | 'playing' | 'ended';
  readonly hostId: PlayerId;
  readonly players: readonly LobbyPlayer[];
  /** Composition choisie par l'hôte (triée par le serveur), `null` = composition par défaut. */
  readonly roles: readonly RoleId[] | null;
  readonly minPlayers: number;
  readonly maxPlayers: number;
}

export interface ClientError {
  readonly code: ProtocolErrorCode;
  readonly ref?: string;
}

/** Dernier choix envoyé et non refusé (C2) : sert à réafficher « ton choix » pendant la phase. */
export interface PendingChoice {
  readonly kind: 'night' | 'vote' | 'deathAction';
  readonly targets: readonly PlayerId[];
  readonly options: readonly string[];
  readonly ref?: string;
  /** Manche et phase au moment de l'envoi : un changement efface le choix. */
  readonly round: number;
  readonly phase: PlayerView['phase'];
}

export interface ClientState {
  readonly connection: ConnectionState;
  readonly session: SessionInfo | null;
  readonly lobby: LobbyInfo | null;
  readonly view: PlayerView | null;
  /** Échéance en temps SERVEUR (ms), `null` = pas de minuteur. */
  readonly deadline: number | null;
  /** `now` serveur - horloge locale, au dernier `state` : sert à corriger l'horloge locale. */
  readonly clockOffset: number;
  readonly chat: readonly ChatMessage[];
  readonly lastError: ClientError | null;
  readonly closedCode: ProtocolErrorCode | null;
  readonly pendingChoice: PendingChoice | null;
  readonly locale: Locale;
  /** Brouillon de composition de l'hôte, pas encore envoyé ; `null` = pas de brouillon. */
  readonly rolesDraft: readonly RoleId[] | null;
  /** Code à préremplir dans le formulaire d'accueil (jeton refusé, session terminée). */
  readonly prefillCode: string | null;
}

export type ClientEvent =
  | { readonly type: 'message'; readonly message: ServerMessage; readonly at: number }
  | { readonly type: 'open' }
  | { readonly type: 'close' }
  | { readonly type: 'reconnecting' }
  /** Retour au formulaire d'accueil (départ, jeton refusé) : efface tout sauf la langue. */
  | { readonly type: 'toForm'; readonly code: string | null }
  | { readonly type: 'choiceSent'; readonly choice: PendingChoice }
  | { readonly type: 'clearError' }
  | { readonly type: 'draftSet'; readonly roles: readonly RoleId[] | null }
  | { readonly type: 'setLocale'; readonly locale: Locale };

export function initialState(locale: Locale = 'fr'): ClientState {
  return {
    connection: 'offline',
    session: null,
    lobby: null,
    view: null,
    deadline: null,
    clockOffset: 0,
    chat: [],
    lastError: null,
    closedCode: null,
    pendingChoice: null,
    locale,
    rolesDraft: null,
    prefillCode: null,
  };
}

/** Ajoute les messages inconnus (par `id`), en gardant l'ordre d'arrivée. */
function appendChat(chat: readonly ChatMessage[], message: ChatMessage): readonly ChatMessage[] {
  return chat.some((m) => m.id === message.id) ? chat : [...chat, message];
}

function sameRoles(a: readonly RoleId[] | null, b: readonly RoleId[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Le brouillon ne survit ni à un nouveau choix serveur, ni à la fin du salon, ni à la perte du rôle d'hôte. */
function keepDraft(state: ClientState, lobby: LobbyInfo): readonly RoleId[] | null {
  const host = state.session !== null && lobby.hostId === state.session.playerId;
  const changed = state.lobby !== null && !sameRoles(state.lobby.roles, lobby.roles);
  return lobby.status !== 'lobby' || !host || changed ? null : state.rolesDraft;
}

/** Le choix mémorisé ne survit ni à la fin du tour, ni à un changement de manche ou de phase. */
function keepChoice(choice: PendingChoice | null, view: PlayerView): PendingChoice | null {
  if (choice === null) return null;
  const stale = !view.yourTurn || choice.round !== view.round || choice.phase !== view.phase;
  return stale ? null : choice;
}

function reduceMessage(state: ClientState, message: ServerMessage, at: number): ClientState {
  switch (message.type) {
    case 'welcome':
      return {
        ...state,
        connection: 'connected',
        session: { code: message.code, playerId: message.playerId, token: message.token },
        lastError: null,
        closedCode: null,
        prefillCode: null,
      };
    case 'lobby': {
      const lobby: LobbyInfo = {
        code: message.code,
        status: message.status,
        hostId: message.hostId,
        players: message.players,
        roles: message.roles,
        minPlayers: message.minPlayers,
        maxPlayers: message.maxPlayers,
      };
      const rolesDraft = keepDraft(state, lobby);
      // Nouvelle partie (playAgain) : la vue de la précédente ne doit pas rester affichée.
      if (message.status === 'lobby' && state.view !== null) {
        return { ...state, lobby, rolesDraft, view: null, deadline: null, pendingChoice: null };
      }
      return { ...state, lobby, rolesDraft };
    }
    case 'state':
      return {
        ...state,
        view: message.view,
        deadline: message.deadline,
        clockOffset: message.now - at,
        pendingChoice: keepChoice(state.pendingChoice, message.view),
      };
    case 'chat':
      return { ...state, chat: appendChat(state.chat, message.message) };
    case 'chatHistory':
      return { ...state, chat: [...message.messages] };
    case 'error': {
      const rejected =
        state.pendingChoice?.ref !== undefined && state.pendingChoice.ref === message.ref;
      const error: ClientError =
        message.ref === undefined
          ? { code: message.code }
          : { code: message.code, ref: message.ref };
      const base = {
        ...state,
        lastError: error,
        pendingChoice: rejected ? null : state.pendingChoice,
      };
      return message.code === 'BAD_TOKEN' ? { ...base, session: null } : base;
    }
    case 'closed':
      return { ...state, connection: 'offline', closedCode: message.code };
  }
}

export function reduce(state: ClientState, event: ClientEvent): ClientState {
  switch (event.type) {
    case 'message':
      return reduceMessage(state, event.message, event.at);
    case 'open':
      return { ...state, connection: 'connected' };
    case 'close':
      return { ...state, connection: 'offline' };
    case 'reconnecting':
      return { ...state, connection: 'reconnecting' };
    case 'toForm':
      return {
        ...initialState(state.locale),
        prefillCode: event.code,
        // Seul « session expirée » mérite d'être expliqué sur le formulaire.
        lastError: state.lastError?.code === 'BAD_TOKEN' ? state.lastError : null,
      };
    case 'choiceSent':
      return { ...state, pendingChoice: event.choice };
    case 'clearError':
      return { ...state, lastError: null };
    case 'draftSet':
      return { ...state, rolesDraft: event.roles };
    case 'setLocale':
      return { ...state, locale: event.locale };
  }
}
