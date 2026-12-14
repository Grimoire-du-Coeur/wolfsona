// Messages échangés sur la WebSocket. Types seulement : aucune dépendance d'exécution.
// Aucun texte destiné au joueur : uniquement des codes (seuls textes libres : pseudos et chat).
import type { PlayerId, PlayerView, RoleId } from '@wolfsona/shared';
import type { ProtocolErrorCode } from './errors.js';

export type ChatChannel = 'public' | 'wolves' | 'dead';

/** Action d'un joueur : sans `playerId` (injecté par le serveur) et sans `timeout` (serveur seul). */
export type ClientAction =
  | {
      readonly kind: 'night';
      readonly targets: readonly PlayerId[];
      readonly options?: readonly string[];
    }
  | {
      readonly kind: 'day';
      readonly targets: readonly PlayerId[];
      readonly options?: readonly string[];
    }
  | { readonly kind: 'vote'; readonly target: PlayerId | null }
  | { readonly kind: 'deathAction'; readonly targets: readonly PlayerId[] };

/** `ref` : corrélation optionnelle, renvoyée dans `error`. */
export type ClientMessage =
  | { readonly type: 'join'; readonly name: string; readonly ref?: string }
  | { readonly type: 'resume'; readonly token: string; readonly ref?: string }
  | { readonly type: 'start'; readonly ref?: string }
  | { readonly type: 'action'; readonly action: ClientAction; readonly ref?: string }
  | {
      readonly type: 'chat';
      readonly channel: ChatChannel;
      readonly text: string;
      readonly ref?: string;
    }
  | { readonly type: 'leave'; readonly ref?: string }
  | { readonly type: 'kick'; readonly playerId: PlayerId; readonly ref?: string }
  | { readonly type: 'playAgain'; readonly ref?: string }
  // Chaînes libres : le salon rejette tout identifiant de rôle inconnu. null = composition par défaut.
  | {
      readonly type: 'setRoles';
      readonly roles: readonly string[] | null;
      readonly ref?: string;
    };

export type ClientMessageType = ClientMessage['type'];

export type RoomStatus = 'lobby' | 'playing' | 'ended';

export interface LobbyPlayer {
  readonly id: PlayerId;
  readonly name: string;
  readonly connected: boolean;
  readonly isHost: boolean;
}

export interface ChatMessage {
  readonly id: string;
  readonly channel: ChatChannel;
  readonly from: PlayerId;
  readonly name: string;
  readonly text: string;
  readonly at: number;
}

export type ServerMessage =
  | {
      readonly type: 'welcome';
      readonly playerId: PlayerId;
      readonly token: string;
      readonly code: string;
    }
  | {
      readonly type: 'lobby';
      readonly code: string;
      readonly status: RoomStatus;
      readonly hostId: PlayerId;
      readonly players: readonly LobbyPlayer[];
      /** Composition choisie par l'hôte, triée dans l'ordre du registre ; null = composition par défaut. */
      readonly roles: readonly RoleId[] | null;
      readonly minPlayers: number;
      readonly maxPlayers: number;
    }
  | {
      readonly type: 'state';
      readonly view: PlayerView;
      readonly deadline: number | null;
      readonly now: number;
    }
  | { readonly type: 'chat'; readonly message: ChatMessage }
  | { readonly type: 'chatHistory'; readonly messages: readonly ChatMessage[] }
  | { readonly type: 'error'; readonly code: ProtocolErrorCode; readonly ref?: string }
  | { readonly type: 'closed'; readonly code: ProtocolErrorCode };

export type ServerMessageType = ServerMessage['type'];

export function serializeServerMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}
