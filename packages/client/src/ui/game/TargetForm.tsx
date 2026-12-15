import { useState } from 'preact/hooks';
import type { PlayerView } from '@wolfsona/shared';
import {
  blockedTarget,
  buildAction,
  candidates,
  isOptionSpent,
  isSelectionComplete,
  isSpent,
  passAction,
  type ActionOption,
  type ActionPrompt,
} from '../../core/actionForms.js';
import { describeChoice, potionState } from '../../core/gameView.js';
import { ACTION_HELP_KEYS, OPTION_KEYS } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { SendNotice } from '../components/SendNotice.js';
import { useCanSend, useNames, useSendAttempt } from '../hooks.js';
import { Hints } from './Hints.js';

const SEND_NOTICE_ID = 'action-send-notice';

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

export function TargetForm(props: { readonly view: PlayerView; readonly prompt: ActionPrompt }) {
  const { controller, snapshot } = useApp();
  const t = useT();
  const names = useNames();
  const { view, prompt } = props;
  const { form, kind } = prompt;
  const pending = snapshot.state.pendingChoice?.kind === kind ? snapshot.state.pendingChoice : null;
  const blocked = blockedTarget(view, form);
  const spent = isSpent(view, form);
  const [targets, setTargets] = useState<readonly string[]>(
    spent ? [] : (pending?.targets ?? []).filter((id) => id !== blocked),
  );
  const [options, setOptions] = useState<readonly ActionOption[]>(
    form.options.filter((o) => pending?.options.includes(o) === true),
  );
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const victimsToSave = potionState(view).victimsToSave;
  const helpKey = ACTION_HELP_KEYS[view.you.role];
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
  const optionReason = (option: ActionOption): 'game.powerSpent' | 'game.noVictim' | null => {
    if (isOptionSpent(view, form, option)) return 'game.powerSpent';
    return option === 'save' && !victimsToSave ? 'game.noVictim' : null;
  };
  const legend =
    form.pool === 'dead'
      ? 'game.pickDead'
      : form.maxTargets > 1
        ? 'game.pickTargets'
        : form.minTargets === 0
          ? 'game.pickOptional'
          : 'game.pickOne';
  const usableOptions = form.options.filter((o) => optionReason(o) === null);
  const hideSubmit = spent && usableOptions.length === 0 && form.canPass;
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
      {helpKey === null ? null : <p class="action__help">{t(helpKey)}</p>}
      <Hints view={view} />
      {form.options.map((option) => {
        const reason = optionReason(option);
        const reasonId = `action-option-${option}-why`;
        return (
          <div class="action__option" key={option}>
            <label class="choice">
              <input
                class="choice__input"
                type="checkbox"
                checked={reason === null && options.includes(option)}
                disabled={reason !== null}
                aria-describedby={reason === null ? undefined : reasonId}
                onChange={() => {
                  toggleOption(option);
                }}
              />
              <span class="choice__label">{t(OPTION_KEYS[option])}</span>
            </label>
            {reason === null ? null : (
              <p class="action__reason" id={reasonId}>
                {t(reason)}
              </p>
            )}
          </div>
        );
      })}
      {form.maxTargets > 0 ? (
        <fieldset class="action__targets" disabled={spent}>
          <legend class="action__legend">{t(legend, { count: form.maxTargets })}</legend>
          {spent ? (
            <p class="action__reason action__reason--state" role="status">
              {t('game.powerLine', { status: t('game.powerSpent') })}
            </p>
          ) : null}
          {choices.length === 0 && !spent && form.pool === 'dead' ? (
            <p class="action__reason action__reason--state">{t('game.noDead')}</p>
          ) : null}
          <div class="action__grid">
            {choices.map((id) => {
              const isBlocked = id === blocked;
              const whyId = `action-target-${id}-why`;
              return (
                <div class="action__target" key={id}>
                  <label class="choice">
                    <input
                      class="choice__input"
                      type={form.maxTargets === 1 ? 'radio' : 'checkbox'}
                      name="target"
                      checked={!isBlocked && targets.includes(id)}
                      disabled={isBlocked}
                      aria-describedby={isBlocked ? whyId : undefined}
                      onChange={() => {
                        toggleTarget(id);
                      }}
                    />
                    <span class="choice__label">{names(id)}</span>
                  </label>
                  {isBlocked ? (
                    <p class="action__reason" id={whyId}>
                      {t('game.targetRepeat')}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {form.maxTargets > 1 ? (
            <p class="action__count" aria-live="polite">
              {t('game.selectedCount', { count: targets.length, max: form.maxTargets })}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <div class="action__buttons">
        {hideSubmit ? null : (
          <Button
            type="submit"
            disabled={!complete || !canSend}
            describedBy={canSend && !failed ? undefined : SEND_NOTICE_ID}
          >
            {t('game.submit')}
          </Button>
        )}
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
