// Utilitaire de TEST : générateur à graine déterministe (mulberry32).
// Placé dans `testing/` (et non en `*.test.ts`) pour être importé par plusieurs fichiers de test ;
// ce dossier est exclu de la couverture dans vitest.config.ts. Ne jamais l'utiliser en production
// (prévisible) : la production injecte `cryptoRng()`.
import type { Rng } from '@wolfsona/shared';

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
