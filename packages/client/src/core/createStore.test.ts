import { describe, expect, it, vi } from 'vitest';
import { createStore } from './createStore.js';
import { initialState } from './store.js';

describe('createStore', () => {
  it('applique les événements au réducteur et prévient les abonnés', () => {
    const store = createStore(initialState('fr'));
    const listener = vi.fn();
    store.subscribe(listener);
    store.dispatch({ type: 'setLocale', locale: 'en' });
    expect(store.getState().locale).toBe('en');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ne prévient personne après le désabonnement', () => {
    const store = createStore(initialState('fr'));
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    stop();
    store.dispatch({ type: 'open' });
    expect(listener).not.toHaveBeenCalled();
  });
});
