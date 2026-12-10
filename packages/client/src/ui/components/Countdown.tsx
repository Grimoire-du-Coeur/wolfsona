import { useEffect, useRef, useState } from 'preact/hooks';
import { formatDuration } from '../../core/i18n/i18n.js';
import { remainingMs } from '../../core/selectors.js';
import { countdownThreshold } from '../../core/gameView.js';
import { countdownFraction } from '../../core/screen.js';
import { useApp, useT } from '../app-context.js';

const TICK_MS = 250;

/**
 * Compte à rebours : texte + barre. L'horloge est celle du contrôleur (injectée) ; sans échéance,
 * rien n'est affiché. Le total de la barre est le plus grand reste vu pour cette échéance.
 */
export function Countdown() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const [now, setNow] = useState(() => controller.clock());
  const total = useRef({ deadline: state.deadline, ms: 0 });

  useEffect(() => {
    if (state.deadline === null) return undefined;
    setNow(controller.clock());
    let handle: unknown = null;
    const tick = (): void => {
      setNow(controller.clock());
      handle = controller.scheduler.schedule(tick, TICK_MS);
    };
    handle = controller.scheduler.schedule(tick, TICK_MS);
    return () => {
      controller.scheduler.cancel(handle);
    };
  }, [controller, state.deadline]);

  const remaining = remainingMs(state, now);
  if (remaining === null) return null;
  if (total.current.deadline !== state.deadline) {
    total.current = { deadline: state.deadline, ms: remaining };
  }
  total.current.ms = Math.max(total.current.ms, remaining);
  const threshold = countdownThreshold(remaining);
  const fraction = countdownFraction(remaining, total.current.ms);
  return (
    <div class="countdown" role="timer">
      <p class="countdown__text">
        {remaining === 0
          ? t('countdown.over')
          : t('countdown.remaining', { time: formatDuration(remaining) })}
      </p>
      <p class="sr-only" role="status" aria-live="polite">
        {threshold === null
          ? ''
          : threshold === 0
            ? t('countdown.over')
            : t('countdown.alert', { seconds: threshold })}
      </p>
      <div class="countdown__bar" aria-hidden="true">
        <div class="countdown__fill" style={{ transform: `scaleX(${String(fraction)})` }} />
      </div>
    </div>
  );
}
