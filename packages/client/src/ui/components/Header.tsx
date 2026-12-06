import { useT } from '../app-context.js';
import { ConnectionIndicator } from './ConnectionIndicator.js';
import { LocaleSwitch } from './LocaleSwitch.js';

/** En-tête commun : nom du jeu, état de la connexion, bascule de langue. */
export function Header() {
  const t = useT();
  return (
    <header class="topbar">
      <p class="topbar__brand">{t('app.title')}</p>
      <ConnectionIndicator />
      <LocaleSwitch />
    </header>
  );
}
