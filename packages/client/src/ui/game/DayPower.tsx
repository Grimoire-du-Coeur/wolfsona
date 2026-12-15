import type { PlayerView } from '@wolfsona/shared';
import { dayAction, dayPower } from '../../core/actionForms.js';
import { powerStatus } from '../../core/gameView.js';
import { ACTION_HELP_KEYS, POWER_STATUS_KEYS } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { SendNotice } from '../components/SendNotice.js';
import { useCanSend, useSendAttempt } from '../hooks.js';

const STATUS_ID = 'day-power-status';
const DECLARED_ID = 'day-power-declared';
const SEND_NOTICE_ID = 'day-power-send-notice';

/**
 * Pouvoir du jour (Tempérance), sous le vote. Le bouton envoie l'action `day` ; l'état affiché
 * (disponible, déclaré, épuisé) vient de `roleState`, donc du serveur, jamais d'une mémoire locale.
 */
export function DayPower(props: { readonly view: PlayerView }) {
  const { controller } = useApp();
  const t = useT();
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const { view } = props;
  const form = dayPower(view);
  if (form === null) return null;
  const status = powerStatus(view);
  const helpKey = ACTION_HELP_KEYS[view.you.role];
  const usable = status === null || status === 'ready';
  const describedBy = !usable
    ? status === 'declared'
      ? DECLARED_ID
      : STATUS_ID
    : canSend && !failed
      ? undefined
      : SEND_NOTICE_ID;
  return (
    <section class="daypower" aria-labelledby="day-power-title">
      <h3 class="action__sub" id="day-power-title">
        {t('game.dayPowerTitle')}
      </h3>
      {helpKey === null ? null : <p class="action__help">{t(helpKey)}</p>}
      {status === null ? null : (
        <p class="daypower__status" id={STATUS_ID} role="status">
          {t('game.powerLine', { status: t(POWER_STATUS_KEYS[status]) })}
        </p>
      )}
      <Button
        variant="secondary"
        disabled={!usable || !canSend}
        describedBy={describedBy}
        onClick={() => {
          record(controller.submitDayPower(dayAction(form)));
        }}
      >
        {t('game.dayPowerAction')}
      </Button>
      {status === 'declared' ? (
        <p class="action__reason" id={DECLARED_ID}>
          {t('game.dayPowerDeclaredNote')}
        </p>
      ) : null}
      {usable ? <SendNotice id={SEND_NOTICE_ID} blocked={!canSend} failed={failed} /> : null}
    </section>
  );
}
