import type { PlayerView } from '@wolfsona/shared';
import { dayPower } from '../../core/actionForms.js';
import { powerStatus, type PowerStatus } from '../../core/gameView.js';
import type { MessageKey } from '../../core/i18n/i18n.js';
import { useT } from '../app-context.js';
import { Button } from '../components/Button.js';

const STATUS_KEYS: Readonly<Record<PowerStatus, MessageKey>> = {
  ready: 'game.powerReady',
  spent: 'game.powerSpent',
  declared: 'game.powerDeclared',
};

const REASON_ID = 'day-power-why';

/**
 * Pouvoir du jour (Tempérance), sous le vote. Présentation seule : le serveur ne relaie pas
 * encore l'action de jour, le bouton reste donc désactivé, raison écrite à l'appui.
 */
export function DayPower(props: { readonly view: PlayerView }) {
  const t = useT();
  const { view } = props;
  if (dayPower(view) === null) return null;
  const status = powerStatus(view);
  return (
    <section class="daypower" aria-labelledby="day-power-title">
      <h3 class="action__sub" id="day-power-title">
        {t('game.dayPowerTitle')}
      </h3>
      {status === null ? null : (
        <p class="daypower__status" role="status">
          {t('game.powerLine', { status: t(STATUS_KEYS[status]) })}
        </p>
      )}
      <Button variant="secondary" disabled describedBy={REASON_ID}>
        {t('game.dayPowerAction')}
      </Button>
      <p class="action__reason" id={REASON_ID}>
        {t('game.dayPowerUnavailable')}
      </p>
    </section>
  );
}
