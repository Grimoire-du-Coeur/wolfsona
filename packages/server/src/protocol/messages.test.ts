import { describe, expect, it } from 'vitest';
import {
  SERVER_ERROR_CODES,
  SERVER_ERROR_DOCS,
  serializeServerMessage,
  type ServerMessage,
} from './index.js';

describe('serializeServerMessage', () => {
  it('produit du JSON relisible', () => {
    const messages: ServerMessage[] = [
      { type: 'welcome', playerId: 'p1', token: 't', code: 'ABCD' },
      {
        type: 'lobby',
        code: 'ABCD',
        status: 'lobby',
        hostId: 'p1',
        players: [{ id: 'p1', name: 'A', connected: true, isHost: true }],
        roles: null,
        minPlayers: 6,
        maxPlayers: 12,
      },
      {
        type: 'chat',
        message: { id: 'm1', channel: 'public', from: 'p1', name: 'A', text: 'é', at: 5 },
      },
      { type: 'chatHistory', messages: [] },
      { type: 'error', code: 'BAD_MESSAGE', ref: 'r' },
      { type: 'error', code: 'WRONG_PHASE' },
      { type: 'closed', code: 'ROOM_EXPIRED' },
    ];
    for (const m of messages) {
      expect(JSON.parse(serializeServerMessage(m))).toEqual(m);
    }
  });
});

describe('codes d’erreur', () => {
  it('sans doublon, tous documentés', () => {
    expect(new Set(SERVER_ERROR_CODES).size).toBe(SERVER_ERROR_CODES.length);
    expect(Object.keys(SERVER_ERROR_DOCS).sort()).toEqual([...SERVER_ERROR_CODES].sort());
    for (const code of SERVER_ERROR_CODES)
      expect(SERVER_ERROR_DOCS[code].length).toBeGreaterThan(0);
  });
});
