import type { PlayerView } from '@wolfsona/shared';
import { describeChoice, playerRows } from '../../core/gameView.js';
import { useApp, useT } from '../app-context.js';
import { useNames } from '../hooks.js';

export function Hints(props: { readonly view: PlayerView }) {
  const t = useT();
  const names = useNames();
  const { state } = useApp().snapshot;
  const { view } = props;
  const { allyChoices } = view;
  // Alliés : joueurs que la vue révèle (hors amoureux) ; leur choix en cours vient de la vue.
  const allies = playerRows(state, view).filter((row) => row.relation === 'ally');
  return (
    <>
      {view.attacks !== null ? (
        <div class="action__info">
          <h3 class="action__sub">{t('game.attacks')}</h3>
          <p>
            {view.attacks.length === 0
              ? t('game.noVictim')
              : view.attacks.map((id) => names(id)).join(', ')}
          </p>
        </div>
      ) : null}
      {allyChoices !== null && allies.length > 0 ? (
        <div class="action__info">
          <h3 class="action__sub">{t('game.allies')}</h3>
          <ul class="action__allies">
            {allies.map((ally) => {
              const choice = Object.hasOwn(allyChoices, ally.id) ? allyChoices[ally.id] : undefined;
              return (
                <li key={ally.id}>
                  {choice === undefined
                    ? t('game.allyWaiting', { player: ally.name })
                    : t('game.allyChoice', {
                        player: ally.name,
                        choice: describeChoice(state.locale, state.lobby, choice),
                      })}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </>
  );
}
