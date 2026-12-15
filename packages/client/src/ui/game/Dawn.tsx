import type { PlayerView } from '@wolfsona/shared';
import { nightDeaths, nightRevivals } from '../../core/gameView.js';
import { formatDawnDeath } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { useNames } from '../hooks.js';

/** « Cette nuit » : les morts de la nuit nommées, ou « Personne n'est mort ». Au jour seulement. */
export function Dawn(props: { readonly view: PlayerView }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const names = useNames();
  const deaths = nightDeaths(props.view);
  const revivals = nightRevivals(props.view) ?? [];
  if (deaths === null) return null;
  return (
    <div class="dawn">
      <h3 class="action__sub" id="dawn-title">
        {t('dawn.title')}
      </h3>
      {deaths.length === 0 && revivals.length === 0 ? (
        <p class="dawn__none">{t('dawn.nobody')}</p>
      ) : (
        <ul class="dawn__list" aria-labelledby="dawn-title">
          {deaths.map((death) => (
            <li key={`d-${death.player}`}>{formatDawnDeath(state.locale, death, state.lobby)}</li>
          ))}
          {revivals.map((id) => (
            <li key={`r-${id}`}>{t('dawn.revived', { player: names(id) })}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
