import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { freshEventStart } from '../core/gameView.js';
import { canSend, playerName } from '../core/selectors.js';
import { useApp, useT } from './app-context.js';

/** Suit une requête média (`matchMedia`) ; `false` si l'API est absente. */
export function useMediaQuery(query: string): boolean {
  const read = (): boolean =>
    typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const onChange = (): void => {
      setMatches(list.matches);
    };
    onChange();
    list.addEventListener('change', onChange);
    return () => {
      list.removeEventListener('change', onChange);
    };
  }, [query]);
  return matches;
}

/** Pseudo d'un joueur d'après le salon (« un joueur inconnu » s'il n'y est plus). */
export function useNames(): (id: string) => string {
  const { lobby } = useApp().snapshot.state;
  const t = useT();
  return useCallback((id) => playerName(lobby, id) ?? t('player.unknown'), [lobby, t]);
}

/** Index à partir duquel les événements du journal sont nouveaux (rien à la première vue). */
export function useFreshStart(length: number): number {
  const previous = useRef<number | null>(null);
  const [start, setStart] = useState(length);
  useEffect(() => {
    setStart(freshEventStart(previous.current, length));
    previous.current = length;
  }, [length]);
  return start;
}

/** Donne le focus à un titre quand un écran apparaît (lecteurs d'écran, clavier). */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

/**
 * Envoi possible ? (session identifiée et connexion établie.) Les boutons d'envoi se grisent
 * avec une raison écrite quand ce n'est pas le cas.
 */
export function useCanSend(): boolean {
  return canSend(useApp().snapshot.state);
}

/**
 * Mémorise l'échec d'un envoi (`false` renvoyé par le contrôleur : la connexion est tombée entre
 * le clic et l'envoi). Le prochain envoi réussi efface l'avertissement.
 */
export function useSendAttempt(): readonly [boolean, (sent: boolean) => boolean] {
  const [failed, setFailed] = useState(false);
  const record = useCallback((sent: boolean): boolean => {
    setFailed(!sent);
    return sent;
  }, []);
  return [failed, record];
}
