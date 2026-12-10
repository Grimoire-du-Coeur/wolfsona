import { describe, expect, it } from 'vitest';
import { ROLE_IDS, ROLES } from '@wolfsona/shared';
import type { RoleId } from '@wolfsona/shared';
import { makeLobby, stateWith } from './fixtures.js';
import {
  addRole,
  campCounts,
  defaultComposition,
  draftSeed,
  removeRole,
  roleRows,
  sortRoles,
} from './composition.js';
import type { LobbyInfo } from './store.js';

const connectedPlayers = (n: number): LobbyInfo['players'] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${String(i + 1)}`,
    name: `J${String(i + 1)}`,
    connected: true,
    isHost: i === 0,
  }));

describe('sortRoles', () => {
  it('trie dans l’ordre du registre, doublons conservés, sans muter', () => {
    const input = Object.freeze(['MOON', 'FOOL', 'MOON'] as const);
    expect(sortRoles(input)).toEqual(['FOOL', 'MOON', 'MOON']);
    expect(input).toEqual(['MOON', 'FOOL', 'MOON']);
  });
});

describe('addRole / removeRole', () => {
  it('ajoute en gardant l’ordre, sans muter', () => {
    const input = Object.freeze(['MOON'] as RoleId[]);
    expect(addRole(input, 'FOOL')).toEqual(['FOOL', 'MOON']);
    expect(input).toEqual(['MOON']);
  });

  it('retire une seule occurrence, sans muter', () => {
    const input = Object.freeze(['FOOL', 'MOON', 'MOON'] as RoleId[]);
    expect(removeRole(input, 'MOON')).toEqual(['FOOL', 'MOON']);
    expect(input).toEqual(['FOOL', 'MOON', 'MOON']);
  });

  it('retirer un rôle absent laisse la liste inchangée', () => {
    const input = Object.freeze(['FOOL'] as RoleId[]);
    expect(removeRole(input, 'MOON')).toEqual(['FOOL']);
    expect(input).toEqual(['FOOL']);
  });
});

describe('defaultComposition', () => {
  it('renvoie la composition triée, ou null hors 6 à 12', () => {
    const roles = defaultComposition(8) ?? [];
    expect(roles).toHaveLength(8);
    expect(roles).toEqual(sortRoles(roles));
    expect(defaultComposition(5)).toBeNull();
    expect(defaultComposition(13)).toBeNull();
  });
});

describe('draftSeed', () => {
  it('prend le brouillon en priorité', () => {
    const state = stateWith({
      rolesDraft: ['FOOL'],
      lobby: makeLobby({ players: connectedPlayers(6), roles: ['MOON'] }),
    });
    expect(draftSeed(state)).toEqual(['FOOL']);
  });

  it('prend un brouillon vide tel quel', () => {
    expect(draftSeed(stateWith({ rolesDraft: [] }))).toEqual([]);
  });

  it('sinon le choix du serveur', () => {
    const lobby = makeLobby({ players: connectedPlayers(6), roles: ['MOON'] });
    expect(draftSeed(stateWith({ lobby }))).toEqual(['MOON']);
  });

  it('sinon la composition par défaut des connectés', () => {
    const lobby = makeLobby({ players: connectedPlayers(7) });
    expect(draftSeed(stateWith({ lobby }))).toEqual(defaultComposition(7));
  });

  it('sinon vide : effectif hors bornes ou sans salon', () => {
    expect(draftSeed(stateWith({ lobby: makeLobby() }))).toEqual([]);
    expect(draftSeed(stateWith({}))).toEqual([]);
  });
});

describe('roleRows', () => {
  it('une ligne par arcane, dans l’ordre du registre', () => {
    const rows = roleRows([], 12);
    expect(rows.map((r) => r.id)).toEqual(ROLE_IDS);
    expect(rows).toHaveLength(22);
    for (const row of rows) {
      expect(row.camp).toBe(ROLES[row.id].camp);
      expect(row.count).toBe(0);
      expect(row.canAdd).toBe(true);
    }
  });

  it('canAdd est faux au plafond du rôle', () => {
    const rows = roleRows(Object.freeze(['MAGICIAN', 'FOOL', 'FOOL'] as RoleId[]), 12);
    expect(rows.find((r) => r.id === 'MAGICIAN')).toMatchObject({
      count: 1,
      maxCount: 1,
      canAdd: false,
    });
    expect(rows.find((r) => r.id === 'FOOL')).toMatchObject({ count: 2, canAdd: true });
  });

  it('canAdd est faux partout au plafond de joueurs', () => {
    const rows = roleRows(['FOOL', 'MOON', 'MAGICIAN'], 3);
    expect(rows.every((r) => !r.canAdd)).toBe(true);
  });
});

describe('campCounts', () => {
  it('compte par camp', () => {
    expect(campCounts(['FOOL', 'MAGICIAN', 'DEVIL'])).toEqual({ village: 1, wolves: 1, solo: 1 });
    expect(campCounts([])).toEqual({ village: 0, wolves: 0, solo: 0 });
  });
});
