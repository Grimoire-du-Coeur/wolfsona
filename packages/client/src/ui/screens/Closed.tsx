import { errorMessage } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { Header } from '../components/Header.js';
import { useFocusOnMount } from '../hooks.js';

/** Connexion fermée pour de bon (exclu, salle expirée ou introuvable, session remplacée). */
export function Closed() {
  const { snapshot, controller } = useApp();
  const t = useT();
  const { closedCode, locale } = snapshot.state;
  const title = useFocusOnMount<HTMLHeadingElement>();
  return (
    <div class="room theme-night">
      <Header />
      <main class="closed">
        <h1 class="closed__title" tabIndex={-1} ref={title}>
          {t('closed.title')}
        </h1>
        {closedCode === null ? null : (
          <p class="closed__reason" role="alert">
            {errorMessage(locale, closedCode)}
          </p>
        )}
        <p>{t(closedCode === 'SESSION_REPLACED' ? 'closed.hintReplaced' : 'closed.hint')}</p>
        <div class="room__actions">
          {closedCode === 'SESSION_REPLACED' ? (
            <Button
              onClick={() => {
                controller.reconnect();
              }}
            >
              {t('closed.retry')}
            </Button>
          ) : null}
          <Button
            variant={closedCode === 'SESSION_REPLACED' ? 'quiet' : 'primary'}
            onClick={() => {
              controller.backHome();
            }}
          >
            {t('closed.backHome')}
          </Button>
        </div>
      </main>
    </div>
  );
}
