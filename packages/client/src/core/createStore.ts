// Magasin minimal autour du réducteur pur : l'état courant, un abonnement, rien d'autre.
import { reduce, type ClientEvent, type ClientState } from './store.js';

export interface Store {
  getState(): ClientState;
  dispatch(event: ClientEvent): void;
  /** Appelle `listener` après chaque changement d'état ; renvoie la fonction de désabonnement. */
  subscribe(listener: () => void): () => void;
}

export function createStore(initial: ClientState): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch(event) {
      const next = reduce(state, event);
      if (next === state) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
