import { LOCALES, type Locale } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

/** Bascule FR/EN : deux boutons à bascule (`aria-pressed`) dans un groupe. */
export function LocaleSwitch() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const label = (locale: Locale): string =>
    locale === 'fr' ? t('common.french') : t('common.english');
  return (
    <div class="locale" role="group" aria-label={t('common.language')}>
      {LOCALES.map((locale) => (
        <button
          key={locale}
          class="locale__btn"
          type="button"
          lang={locale}
          aria-pressed={snapshot.state.locale === locale}
          onClick={() => {
            controller.setLocale(locale);
          }}
        >
          {label(locale)}
        </button>
      ))}
    </div>
  );
}
