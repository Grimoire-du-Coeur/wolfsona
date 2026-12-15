import type { PlayerView } from '@wolfsona/shared';
import { phaseTitle } from '../../core/gameView.js';
import { useApp, useT } from '../app-context.js';
import { Countdown } from '../components/Countdown.js';

/** Bandeau de phase, collé en haut : phase, manche, compte à rebours ou message d'attente. */
export function PhaseBar(props: { readonly view: PlayerView }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const { view } = props;
  return (
    <section class="phasebar" aria-label={t('game.statusLabel')}>
      <h1 class="phasebar__name">{phaseTitle(state.locale, view.phase, view.round)}</h1>
      <div class="phasebar__time">
        {state.deadline !== null ? (
          <Countdown />
        ) : view.phase === 'ended' ? null : (
          <p class="phasebar__wait">{t('game.waiting')}</p>
        )}
      </div>
    </section>
  );
}
