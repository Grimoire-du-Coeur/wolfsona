import type { PlayerView } from '@wolfsona/shared';
import { buildAction, candidates, passAction } from '../../core/actionForms.js';
import { actionState, ownVote } from '../../core/gameView.js';
import { useApp, useT } from '../app-context.js';
import { SendNotice } from '../components/SendNotice.js';
import { useCanSend, useNames, useSendAttempt } from '../hooks.js';

const SEND_NOTICE_ID = 'action-send-notice';

export function VoteForm(props: { readonly view: PlayerView }) {
  const { controller, snapshot } = useApp();
  const t = useT();
  const names = useNames();
  const { view } = props;
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const describedBy = canSend && !failed ? undefined : SEND_NOTICE_ID;
  const { pendingChoice } = snapshot.state;
  const prompt = actionState(view);
  const ids = prompt.kind === 'prompt' ? candidates(view, prompt.prompt.form) : [];
  const recorded = ownVote(view);
  const current =
    recorded !== undefined
      ? recorded
      : pendingChoice?.kind === 'vote'
        ? (pendingChoice.targets[0] ?? null)
        : undefined;
  return (
    <div class="action__form">
      <p class="action__help">{t('game.voteHelp')}</p>
      <div class="action__grid" role="group" aria-label={t('game.voteTitle')}>
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            class="btn btn--secondary vote__btn"
            aria-pressed={current === id}
            aria-label={t('game.voteAria', { player: names(id) })}
            aria-describedby={describedBy}
            disabled={!canSend}
            onClick={() => {
              record(controller.submitAction('vote', buildAction('vote', [id])));
            }}
          >
            {names(id)}
          </button>
        ))}
        <button
          type="button"
          class="btn btn--quiet vote__btn"
          aria-pressed={current === null}
          aria-describedby={describedBy}
          disabled={!canSend}
          onClick={() => {
            record(controller.submitAction('vote', passAction('vote')));
          }}
        >
          {t('game.voteBlank')}
        </button>
      </div>
      <SendNotice id={SEND_NOTICE_ID} blocked={!canSend} failed={failed} />
      <p class="action__sent" role="status">
        {current === undefined
          ? t('game.yourVoteNone')
          : t('game.yourVote', {
              choice: current === null ? t('game.voteBlank') : names(current),
            })}
      </p>
    </div>
  );
}
