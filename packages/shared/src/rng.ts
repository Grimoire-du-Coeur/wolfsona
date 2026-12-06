/**
 * Générateur aléatoire injecté : renvoie un nombre dans [0, 1).
 *
 * `shared` n'appelle jamais `Math.random()` : le serveur fournit le générateur, les tests en
 * fournissent un déterministe. Une partie est ainsi rejouable à l'identique.
 */
export type Rng = () => number;

/** Un indice dans [0, length), robuste à un générateur qui renverrait 1. */
export function pickIndex(rng: Rng, length: number): number {
  return Math.min(Math.max(Math.floor(rng() * length), 0), length - 1);
}

export function pick<T>(rng: Rng, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[pickIndex(rng, items.length)];
}

/** Mélange de Fisher-Yates. Ne modifie pas le tableau reçu. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = pickIndex(rng, i + 1);
    const tmp = result[i] as T;
    result[i] = result[j] as T;
    result[j] = tmp;
  }
  return result;
}
