import type { Rng } from '@wolfsona/shared';

/**
 * Générateur à graine (mulberry32), recopié de packages/server/src/core/testing/seeded-rng.ts.
 * Outil, jamais en production : la suite est prévisible.
 */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Graine de la partie `index` d'une campagne de graine `seed`.
 *
 * Mélange entier 32 bits déterministe (finaliseur de murmur3) de la graine et de l'indice :
 * deux parties voisines n'ont ainsi pas de graines voisines, et la partie `index` se rejoue
 * seule, sans rejouer les précédentes. Renvoie un entier non signé de 32 bits.
 */
export function gameSeed(seed: number, index: number): number {
  let h = (seed >>> 0) ^ Math.imul((index >>> 0) + 1, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
