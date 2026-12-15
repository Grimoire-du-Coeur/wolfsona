import { CONNECTION_NOTICE_KEYS } from '../../core/i18n/i18n.js';
import { connectionNotice } from '../../core/selectors.js';
import { useApp, useT } from '../app-context.js';
import { Button } from './Button.js';

/**
 * Bandeau de connexion (salon, partie, fin) : « reconnexion… » ou hors ligne, avec un bouton pour
 * réessayer quand on est hors ligne. La région `status` est toujours montée pour être annoncée.
 */
export function ConnectionBanner() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const notice = connectionNotice(snapshot.state);
  return (
    <div class="connbar" role="status">
      {notice === null ? null : (
        <div class={`connbar__box connbar__box--${notice}`}>
          <p class="connbar__text">{t(CONNECTION_NOTICE_KEYS[notice])}</p>
          {notice === 'offline' ? (
            <Button
              variant="secondary"
              onClick={() => {
                controller.reconnect();
              }}
            >
              {t('connection.retry')}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
