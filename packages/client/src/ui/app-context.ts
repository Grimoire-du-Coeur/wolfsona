import { createContext } from 'preact';
import { useCallback, useContext } from 'preact/hooks';
import { t, type MessageKey, type MessageParams } from '../core/i18n/i18n.js';
import type { Controller, Snapshot } from './controller.js';

export interface AppContextValue {
  readonly controller: Controller;
  readonly snapshot: Snapshot;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (value === null) throw new Error('AppContext manquant');
  return value;
}

export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** `t` lié à la langue courante du store. */
export function useT(): Translate {
  const { locale } = useApp().snapshot.state;
  return useCallback((key, params) => t(locale, key, params), [locale]);
}
