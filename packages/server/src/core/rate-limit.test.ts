import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit.js';

const make = (maxKeys: number, limit = 3) => createRateLimiter({ limit, windowMs: 1000, maxKeys });

// Les cas simples (limite, clés séparées, réouverture) sont prouvés par les tests d'adaptateur.
describe('createRateLimiter', () => {
  it('purge les fenêtres échues quand la table est pleine', () => {
    const rl = make(2);
    expect(rl.allow('a', 0)).toBe(true);
    expect(rl.allow('b', 0)).toBe(true);
    expect(rl.allow('c', 1000)).toBe(true); // a et b échues : purgées
    expect(rl.allow('d', 1000)).toBe(true);
  });

  it('refuse une nouvelle clé quand la table reste pleine, pas les clés connues', () => {
    const rl = make(2);
    rl.allow('a', 0);
    rl.allow('b', 0);
    expect(rl.allow('c', 10)).toBe(false);
    expect(rl.allow('a', 10)).toBe(true);
  });

  it('change de fenêtre à l’échéance, même table pleine ; refuse toujours si limite < 1', () => {
    const rl = make(1, 1);
    expect(rl.allow('a', 0)).toBe(true);
    expect(rl.allow('a', 999)).toBe(false);
    expect(rl.allow('a', 1000)).toBe(true);
    const none = make(10, 0);
    expect(none.allow('a', 0)).toBe(false);
    expect(none.allow('a', 5000)).toBe(false);
  });
});
