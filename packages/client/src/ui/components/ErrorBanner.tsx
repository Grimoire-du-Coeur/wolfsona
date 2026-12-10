import { useT } from '../app-context.js';
import { Button } from './Button.js';

/** Bannière d'erreur : `role=alert`, message traduit, masquable. */
export function ErrorBanner(props: { readonly message: string; readonly onDismiss: () => void }) {
  const t = useT();
  return (
    <div class="banner" role="alert">
      <p class="banner__text">
        <strong>{t('error.title')}</strong> {props.message}
      </p>
      <Button variant="quiet" onClick={props.onDismiss}>
        {t('error.dismiss')}
      </Button>
    </div>
  );
}
