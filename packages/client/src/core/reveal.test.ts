import { describe, expect, it } from 'vitest';
import { makeView } from './fixtures.js';
import type { StoragePort } from './ports.js';
import {
  clearRevealAck,
  readRevealAck,
  revealKey,
  shouldRevealRole,
  writeRevealAck,
} from './reveal.js';

function memory(): StoragePort & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('shouldRevealRole', () => {
  it('manche 1 non accusée : on révèle', () => {
    expect(shouldRevealRole(makeView({ round: 1, phase: 'night' }), false)).toBe(true);
  });
  it('manche 1 accusée : non', () => {
    expect(shouldRevealRole(makeView({ round: 1, phase: 'night' }), true)).toBe(false);
  });
  it('manche 2 et plus : non', () => {
    expect(shouldRevealRole(makeView({ round: 2, phase: 'night' }), false)).toBe(false);
  });
  it('partie terminée : non', () => {
    expect(shouldRevealRole(makeView({ round: 1, phase: 'ended' }), false)).toBe(false);
  });
});

describe('accusé mémorisé', () => {
  it('clé normalisée par code', () => {
    expect(revealKey('abcde')).toBe('wolfsona.reveal.ABCDE');
  });
  it('écrit puis relu (reprise de session : pas de rejeu)', () => {
    const storage = memory();
    expect(readRevealAck(storage, 'ABCDE', 'p1')).toBe(false);
    writeRevealAck(storage, 'ABCDE', 'p1');
    expect(readRevealAck(storage, 'ABCDE', 'p1')).toBe(true);
    expect(readRevealAck(storage, 'abcde', 'p1')).toBe(true);
  });
  it('un autre joueur sur le même code n’est pas accusé', () => {
    const storage = memory();
    writeRevealAck(storage, 'ABCDE', 'p1');
    expect(readRevealAck(storage, 'ABCDE', 'p2')).toBe(false);
  });
  it('effacé : la partie suivante révèle à nouveau', () => {
    const storage = memory();
    writeRevealAck(storage, 'ABCDE', 'p1');
    clearRevealAck(storage, 'ABCDE');
    expect(storage.data.size).toBe(0);
    expect(readRevealAck(storage, 'ABCDE', 'p1')).toBe(false);
  });
});
