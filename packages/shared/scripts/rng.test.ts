import { describe, expect, it } from 'vitest';
import { gameSeed, seededRng } from './rng.js';

describe('seededRng', () => {
  it('rejoue la même suite pour la même graine', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const suiteA = Array.from({ length: 20 }, () => a());
    const suiteB = Array.from({ length: 20 }, () => b());
    expect(suiteA).toEqual(suiteB);
  });

  it('diffère selon la graine', () => {
    expect(seededRng(1)()).not.toBe(seededRng(2)());
  });

  it('reste dans [0, 1)', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('gameSeed', () => {
  it('est déterministe', () => {
    expect(gameSeed(5, 3)).toBe(gameSeed(5, 3));
  });

  it('donne des graines distinctes pour les indices 0 à 999', () => {
    const seeds = new Set(Array.from({ length: 1000 }, (_, i) => gameSeed(123, i)));
    expect(seeds.size).toBe(1000);
  });

  it('dépend de la graine de campagne', () => {
    expect(gameSeed(1, 0)).not.toBe(gameSeed(2, 0));
  });
});
