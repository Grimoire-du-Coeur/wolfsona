import type { PlayerView } from '@wolfsona/shared';
import { dayPower } from '../../core/actionForms.js';
import { powerStatus } from '../../core/gameView.js';
import { useApp, useT } from '../app-context.js';
import { SendNotice } from '../components/SendNotice.js';
import { useCanSend, useSendAttempt } from '../hooks.js';

const HINT_ID = 'day-power-hint';
const STATUS_ID = 'day-power-status';
const SEND_NOTICE_ID = 'day-power-send-notice';

/**
 * Pouvoir du jour (Tempérance), sous le vote. La présence du panneau vient de `dayPower(view)` ;
 * l'état (déclaré aujourd'hui, déjà consommé) se lit dans la vue du joueur. Le refus du serveur
 * (pouvoir épuisé, mauvaise phase...) remonte par la bannière d'erreur de l'écran de jeu.
 */
export function DayPower(props: { readonly view: PlayerView }) {
  const { controller } = useApp();
  const t = useT();
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const { view } = props;
  if (dayPower(view) === null) return null;
  const status = powerStatus(view);
  const used = status === 'declared' || status === 'spent';
  const statusKey = status === 'spent' ? 'game.dayPowerSpent' : 'game.dayPowerDeclared';
  const describedBy = !canSend || failed ? SEND_NOTICE_ID : used ? STATUS_ID : HINT_ID;
  return (
    <section class="daypower" aria-labelledby="day-power-title">
      <h3 class="action__sub" id="day-power-title">
        {t('game.dayPowerTitle')}
      </h3>
      <p class="action__help" id={HINT_ID}>
        {t('game.dayPowerHint')}
      </p>
      <button
        type="button"
        class="btn btn--secondary"
        disabled={!canSend}
        aria-disabled={used ? 'true' : undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (!used) record(controller.useDayPower());
        }}
      >
        {t('game.dayPowerAction')}
      </button>
      <p class="daypower__status" id={STATUS_ID} role="status">
        {used ? t(statusKey) : null}
      </p>
      <SendNotice id={SEND_NOTICE_ID} blocked={!canSend} failed={failed} />
    </section>
  );
}
