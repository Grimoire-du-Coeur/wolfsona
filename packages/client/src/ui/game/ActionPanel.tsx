import type { PlayerView } from '@wolfsona/shared';
import type { ActionPrompt } from '../../core/actionForms.js';
import { actionState, phaseSignature } from '../../core/gameView.js';
import { useT } from '../app-context.js';
import { useNames } from '../hooks.js';
import { Dawn } from './Dawn.js';
import { DayPower } from './DayPower.js';
import { Tally } from './Tally.js';
import { TargetForm } from './TargetForm.js';
import { VoteForm } from './VoteForm.js';

/** Zone d'action : pilotée par `view.yourTurn` et la table de formulaires. Le serveur valide. */
export function ActionPanel(props: { readonly view: PlayerView }) {
  const t = useT();
  const names = useNames();
  const { view } = props;
  const state = actionState(view);
  const promptKind = state.kind === 'prompt' ? state.prompt.kind : null;
  const titleKey =
    promptKind === 'vote'
      ? 'game.voteTitle'
      : promptKind === 'deathAction'
        ? 'game.deathTitle'
        : 'game.actionTitle';
  return (
    <section class="action" id="action-zone" tabIndex={-1} aria-labelledby="action-title">
      <h2 class="action__title" id="action-title">
        {t(titleKey)}
      </h2>
      <Dawn view={view} />
      {state.kind === 'prompt' ? (
        <Prompt
          key={`${phaseSignature(view)}:${state.prompt.kind}`}
          view={view}
          prompt={state.prompt}
        />
      ) : null}
      {state.kind === 'deathWait' ? (
        <p class="action__note" role="status">
          {t('game.pendingDeath', { player: names(state.who) })}
        </p>
      ) : null}
      {state.kind === 'spectator' ? <p class="action__note">{t('game.spectating')}</p> : null}
      {state.kind === 'asleep' ? <p class="action__note">{t('game.asleep')}</p> : null}
      {state.kind === 'wait' ? <p class="action__note">{t('game.waiting')}</p> : null}
      {view.phase === 'day' ? <DayPower view={view} /> : null}
      {view.phase === 'day' ? <Tally view={view} /> : null}
    </section>
  );
}

function Prompt(props: { readonly view: PlayerView; readonly prompt: ActionPrompt }) {
  return props.prompt.kind === 'vote' ? (
    <VoteForm view={props.view} />
  ) : (
    <TargetForm view={props.view} prompt={props.prompt} />
  );
}
