import { CONNECTION_KEYS } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

/** État de la connexion en toutes lettres. L'annonce vocale est celle du bandeau de connexion. */
export function ConnectionIndicator() {
  const { state } = useApp().snapshot;
  const t = useT();
  // Hors ligne et sans salle : rien à dire.
  const visible = state.session !== null || state.connection !== 'offline';
  if (!visible) return null;
  return (
    <p class={`conn conn--${state.connection}`}>
      <span class="conn__dot" aria-hidden="true" />
      {t(CONNECTION_KEYS[state.connection])}
    </p>
  );
}
