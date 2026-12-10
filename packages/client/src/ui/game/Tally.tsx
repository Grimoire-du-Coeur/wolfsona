import type { PlayerView } from '@wolfsona/shared';
import { voteTally } from '../../core/gameView.js';
import { useT } from '../app-context.js';
import { useNames } from '../hooks.js';

export function Tally(props: { readonly view: PlayerView }) {
  const t = useT();
  const names = useNames();
  const tally = voteTally(props.view);
  if (tally === null) return null;
  const weighted = tally.rows.some((row) => row.doubleVoters.length > 0);
  const empty = tally.rows.length === 0 && tally.blanks.length === 0;
  return (
    <div class="tally">
      <h3 class="action__sub">{t('game.votes')}</h3>
      {empty ? <p>{t('game.noVotesYet')}</p> : null}
      <ul class="tally__list">
        {tally.rows.map((row) => (
          <li key={row.target} class="tally__row">
            <strong>{names(row.target)}</strong>{' '}
            <span>{t('game.weightedCount', { count: row.weighted })}</span>
            <span class="tally__voters">
              {row.voters
                .map((id) =>
                  row.doubleVoters.includes(id)
                    ? `${names(id)} (${t('game.doubleVote')})`
                    : names(id),
                )
                .join(', ')}
            </span>
          </li>
        ))}
      </ul>
      {weighted ? <p class="tally__note">{t('game.voteWeightNote')}</p> : null}
      {tally.blanks.length > 0 ? (
        <p>{t('game.blankVotes', { voters: tally.blanks.map((id) => names(id)).join(', ') })}</p>
      ) : null}
      {tally.pending.length > 0 ? (
        <p class="tally__pending">
          {t('game.notVoted', { players: tally.pending.map((id) => names(id)).join(', ') })}
        </p>
      ) : null}
    </div>
  );
}
