import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlayerView } from '@wolfsona/shared';
import { phaseSignature, phaseTitle, themeOf, type Theme } from '../../core/gameView.js';
import { useApp } from '../app-context.js';
import { useMediaQuery } from '../hooks.js';

/** Durée avant de retirer la coupe du DOM (l'animation dure 420 ms, voir game.css). */
const REMOVE_AFTER_MS = 500;

interface Shown {
  readonly signature: string;
  readonly label: string;
  readonly theme: Theme;
}

/**
 * Coupe en biais à chaque changement de phase. Décorative : `aria-hidden`, `pointer-events:
 * none` (voir CSS), absente à la première vue et sous `prefers-reduced-motion`.
 */
export function PhaseTransition(props: { readonly view: PlayerView }) {
  const { controller, snapshot } = useApp();
  const { view } = props;
  const signature = phaseSignature(view);
  const previous = useRef<string | null>(null);
  const timer = useRef<unknown>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const { locale } = snapshot.state;
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    if (previous.current !== null && previous.current !== signature) {
      setShown({
        signature,
        label: phaseTitle(locale, view.phase, view.round),
        theme: themeOf(view),
      });
      if (timer.current !== null) controller.scheduler.cancel(timer.current);
      timer.current = controller.scheduler.schedule(() => {
        timer.current = null;
        setShown(null);
      }, REMOVE_AFTER_MS);
    }
    previous.current = signature;
  }, [signature, controller, locale, view]);

  useEffect(
    () => () => {
      if (timer.current !== null) controller.scheduler.cancel(timer.current);
    },
    [controller],
  );

  // Sous `prefers-reduced-motion: reduce` le fond change sec : la coupe n'est même pas montée.
  if (shown === null || reduced) return null;
  return (
    <div class={`cut cut--${shown.theme}`} key={shown.signature} aria-hidden="true">
      <span class="cut__label">{shown.label}</span>
    </div>
  );
}
