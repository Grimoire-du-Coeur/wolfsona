// Fabriques de données pour les tests du coeur du client (aucune logique de jeu).
import type { ChatMessage, ServerMessage } from '@wolfsona/protocol';
import type { PlayerView, RoleId } from '@wolfsona/shared';
import { initialState, type ClientState, type LobbyInfo } from './store.js';

export function makeView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    you: { id: 'p1', role: 'FOOL', alive: true, roleState: {} },
    round: 1,
    phase: 'day',
    yourTurn: true,
    players: [
      { id: 'p1', alive: true, role: 'FOOL', camp: null },
      { id: 'p2', alive: true, role: null, camp: null },
      { id: 'p3', alive: false, role: 'MOON', camp: null },
    ],
    votes: null,
    attacks: null,
    allyChoices: null,
    pendingDeathAction: null,
    winner: null,
    events: [],
    ...overrides,
  };
}

export function viewAs(role: RoleId, overrides: Partial<PlayerView> = {}): PlayerView {
  const base = makeView(overrides);
  return { ...base, you: { ...base.you, role, ...overrides.you } };
}

export function makeLobby(overrides: Partial<LobbyInfo> = {}): LobbyInfo {
  return {
    code: 'ABCDE',
    status: 'lobby',
    hostId: 'p1',
    players: [
      { id: 'p1', name: 'Alice', connected: true, isHost: true },
      { id: 'p2', name: 'Bob', connected: true, isHost: false },
      { id: 'p3', name: 'Chloé', connected: false, isHost: false },
    ],
    roles: null,
    minPlayers: 6,
    maxPlayers: 12,
    ...overrides,
  };
}

export function lobbyMessage(overrides: Partial<LobbyInfo> = {}): ServerMessage {
  return { type: 'lobby', ...makeLobby(overrides), minPlayers: 6, maxPlayers: 12 };
}

export function makeChat(id: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    channel: 'public',
    from: 'p1',
    name: 'Alice',
    text: `texte ${id}`,
    at: 1,
    ...overrides,
  };
}

export function stateWith(overrides: Partial<ClientState>): ClientState {
  return { ...initialState('fr'), ...overrides };
}
