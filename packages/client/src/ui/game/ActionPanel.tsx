import { useState } from 'preact/hooks';
import type { PlayerView } from '@wolfsona/shared';
import {
  buildAction,
  candidates,
  isSelectionComplete,
  passAction,
  type ActionOption,
  type ActionPrompt,
} from '../../core/actionForms.js';
import {
  actionState,
  describeChoice,
  nightDeaths,
  ownVote,
  phaseSignature,
  playerRows,
  potionState,
  voteTally,
} from '../../core/gameView.js';
import { OPTION_KEYS, formatDawnDeath } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { SendNotice } from '../components/SendNotice.js';
import { useCanSend, useNames, useSendAttempt } from '../hooks.js';

const SEND_NOTICE_ID = 'action-send-notice';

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
      {view.phase === 'day' ? <Tally view={view} /> : null}
    </section>
  );
}

/** « Cette nuit » : les morts de la nuit nommées, ou « Personne n'est mort ». Au jour seulement. */
function Dawn(props: { readonly view: PlayerView }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const deaths = nightDeaths(props.view);
  if (deaths === null) return null;
  return (
    <div class="dawn">
      <h3 class="action__sub" id="dawn-title">
        {t('dawn.title')}
      </h3>
      {deaths.length === 0 ? (
        <p class="dawn__none">{t('dawn.nobody')}</p>
      ) : (
        <ul class="dawn__list" aria-labelledby="dawn-title">
          {deaths.map((death) => (
            <li key={death.player}>{formatDawnDeath(state.locale, death, state.lobby)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Prompt(props: { readonly view: PlayerView; readonly prompt: ActionPrompt }) {
  return props.prompt.kind === 'vote' ? (
    <VoteForm view={props.view} />
  ) : (
    <TargetForm view={props.view} prompt={props.prompt} />
  );
}

function SentLine(props: { readonly kind: ActionPrompt['kind'] }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const { pendingChoice } = state;
  if (pendingChoice?.kind !== props.kind) return null;
  return (
    <p class="action__sent" role="status">
      {t('game.sentEditable', {
        choice: describeChoice(state.locale, state.lobby, pendingChoice),
      })}
    </p>
  );
}

function Hints(props: { readonly view: PlayerView }) {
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

function TargetForm(props: { readonly view: PlayerView; readonly prompt: ActionPrompt }) {
  const { controller, snapshot } = useApp();
  const t = useT();
  const names = useNames();
  const { view, prompt } = props;
  const { form, kind } = prompt;
  const pending = snapshot.state.pendingChoice?.kind === kind ? snapshot.state.pendingChoice : null;
  const [targets, setTargets] = useState<readonly string[]>(pending?.targets ?? []);
  const [options, setOptions] = useState<readonly ActionOption[]>(
    (pending?.options ?? []).filter((o): o is ActionOption => o === 'peek' || o === 'save'),
  );
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const potions = potionState(view);
  const poisonOff = potions.poisonSpent;
  const choices = candidates(view, form);

  const toggleTarget = (id: string): void => {
    setTargets((current) => {
      if (form.maxTargets === 1) return [id];
      if (current.includes(id)) return current.filter((x) => x !== id);
      return current.length >= form.maxTargets ? current : [...current, id];
    });
  };
  const toggleOption = (option: ActionOption): void => {
    setOptions((current) =>
      current.includes(option) ? current.filter((x) => x !== option) : [...current, option],
    );
  };
  const optionReason = (option: ActionOption): 'game.healSpent' | 'game.noVictim' | null => {
    if (option !== 'save') return null;
    if (potions.healSpent) return 'game.healSpent';
    return potions.victimsToSave ? null : 'game.noVictim';
  };
  const legend =
    kind === 'deathAction'
      ? 'game.deathHelp'
      : form.maxTargets > 1
        ? 'game.pickTargets'
        : form.minTargets === 0
          ? 'game.pickOptional'
          : 'game.pickOne';
  const complete = isSelectionComplete(form, targets.length);

  return (
    <form
      class="action__form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || !canSend) return;
        const picked = options.filter((o) => optionReason(o) === null);
        record(controller.submitAction(kind, buildAction(kind, targets, picked)));
      }}
    >
      <Hints view={view} />
      {form.options.map((option) => {
        const reason = optionReason(option);
        return (
          <div class="action__option" key={option}>
            <label class="choice">
              <input
                class="choice__input"
                type="checkbox"
                checked={reason === null && options.includes(option)}
                disabled={reason !== null}
                onChange={() => {
                  toggleOption(option);
                }}
              />
              <span class="choice__label">{t(OPTION_KEYS[option])}</span>
            </label>
            {reason === null ? null : <p class="action__reason">{t(reason)}</p>}
          </div>
        );
      })}
      {form.maxTargets > 0 ? (
        <fieldset class="action__targets" disabled={poisonOff && form.options.includes('save')}>
          <legend class="action__legend">{t(legend, { count: form.maxTargets })}</legend>
          <div class="action__grid">
            {choices.map((id) => (
              <label class="choice" key={id}>
                <input
                  class="choice__input"
                  type={form.maxTargets === 1 ? 'radio' : 'checkbox'}
                  name="target"
                  checked={targets.includes(id)}
                  onChange={() => {
                    toggleTarget(id);
                  }}
                />
                <span class="choice__label">{names(id)}</span>
              </label>
            ))}
          </div>
          {form.maxTargets > 1 ? (
            <p class="action__count" aria-live="polite">
              {t('game.selectedCount', { count: targets.length, max: form.maxTargets })}
            </p>
          ) : null}
          {poisonOff && form.options.includes('save') ? (
            <p class="action__reason">{t('game.poisonSpent')}</p>
          ) : null}
        </fieldset>
      ) : null}
      <div class="action__buttons">
        <Button
          type="submit"
          disabled={!complete || !canSend}
          describedBy={canSend && !failed ? undefined : SEND_NOTICE_ID}
        >
          {t('game.submit')}
        </Button>
        {form.canPass ? (
          <Button
            variant="secondary"
            disabled={!canSend}
            describedBy={canSend && !failed ? undefined : SEND_NOTICE_ID}
            onClick={() => {
              setTargets([]);
              setOptions([]);
              record(controller.submitAction(kind, passAction(kind)));
            }}
          >
            {t('game.pass')}
          </Button>
        ) : null}
      </div>
      <SendNotice id={SEND_NOTICE_ID} blocked={!canSend} failed={failed} />
      <SentLine kind={kind} />
    </form>
  );
}

function VoteForm(props: { readonly view: PlayerView }) {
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

function Tally(props: { readonly view: PlayerView }) {
  const t = useT();
  const names = useNames();
  const tally = voteTally(props.view);
  if (tally === null) return null;
  const empty = tally.rows.length === 0 && tally.blanks.length === 0;
  return (
    <div class="tally">
      <h3 class="action__sub">{t('game.votes')}</h3>
      {empty ? <p>{t('game.noVotesYet')}</p> : null}
      <ul class="tally__list">
        {tally.rows.map((row) => (
          <li key={row.target} class="tally__row">
            <strong>{names(row.target)}</strong>{' '}
            <span>{t('game.voteCount', { count: row.count })}</span>
            <span class="tally__voters">{row.voters.map((id) => names(id)).join(', ')}</span>
          </li>
        ))}
      </ul>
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
