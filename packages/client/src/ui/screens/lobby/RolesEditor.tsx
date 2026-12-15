import { ARCANA, ROLES } from '@wolfsona/shared';
import type { Camp, RoleId } from '@wolfsona/shared';
import { useCanSend, useSendAttempt } from '../../hooks.js';
import { useApp, useT } from '../../app-context.js';
import { SendNotice } from '../../components/SendNotice.js';
import { addRole, campCounts, draftSeed, removeRole, roleRows } from '../../../core/composition.js';
import { errorMessage, roleName } from '../../../core/i18n/i18n.js';
import { isChatError } from '../../../core/gameView.js';
import { connectedCount, hasUnsentDraft } from '../../../core/selectors.js';

export const CAMPS: readonly Camp[] = ['village', 'wolves', 'solo'];

/** Éditeur de l'hôte : une ligne par arcane, brouillon local, annonce explicite. Le serveur valide. */
export function RolesEditor() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const { state } = snapshot;
  const { lobby } = state;
  if (lobby === null) return null;

  const draft = draftSeed(state);
  const rows = roleRows(draft, lobby.maxPlayers);
  const counts = campCounts(draft);
  const gap = connectedCount(state) - draft.length;
  const unsent = hasUnsentDraft(state);
  const announceBlocked = !unsent || !canSend;
  // Refus serveur de setRoles : montré près des boutons (l'ErrorBanner du salon reste l'alerte).
  const refusal =
    state.lastError !== null && !isChatError(state.lastError.code)
      ? errorMessage(state.locale, state.lastError.code)
      : null;
  const errorId = 'roles-editor-error';
  const noticeId = canSend && !failed ? undefined : 'roles-send-notice';
  const announceDescribedBy =
    [noticeId, refusal === null ? undefined : errorId].filter(Boolean).join(' ') || undefined;

  const change = (next: readonly RoleId[]): void => {
    controller.editDraft(next);
  };

  return (
    <div class="roles-editor">
      <div class="roles-editor__total" role="status" aria-live="polite">
        <p>{t('lobby.rolesTotal', { roles: draft.length, players: connectedCount(state) })}</p>
        <p>
          {gap > 0
            ? t('lobby.rolesGapMissing', { count: gap })
            : gap < 0
              ? t('lobby.rolesGapExtra', { count: -gap })
              : t('lobby.rolesMatch')}
        </p>
        {unsent ? <p>{t('lobby.rolesUnsent')}</p> : null}
      </div>
      {CAMPS.map((camp) => (
        <fieldset class="roles-editor__group" key={camp}>
          <legend class="roles__camp">
            {t('lobby.campCount', { camp: t(`card.camp.${camp}`), count: counts[camp] })}
          </legend>
          <ul class="roles-editor__list">
            {rows
              .filter((row) => row.camp === camp)
              .map((row) => {
                const name = roleName(state.locale, row.id);
                const reasonId = `roles-reason-${row.id}`;
                const reason = row.canAdd
                  ? null
                  : row.count >= row.maxCount
                    ? t('lobby.rolesMax', { role: name, max: row.maxCount })
                    : t('lobby.rolesFull', { max: lobby.maxPlayers });
                const canRemove = row.count > 0;
                return (
                  <li class="roles-editor__row" key={row.id}>
                    <span class="roles__numeral">{ARCANA[ROLES[row.id].arcana].numeral}</span>
                    <span class="roles__name">{name}</span>
                    <span class="roles-editor__stepper">
                      <button
                        type="button"
                        class="btn btn--secondary roles-editor__step"
                        aria-label={t('lobby.rolesRemove', { role: name })}
                        aria-disabled={canRemove ? undefined : 'true'}
                        onClick={() => {
                          if (canRemove) change(removeRole(draft, row.id));
                        }}
                      >
                        −
                      </button>
                      <span
                        class="roles-editor__count"
                        aria-label={t('lobby.rolesCount', { role: name, count: row.count })}
                        role="img"
                      >
                        {row.count}
                      </span>
                      <button
                        type="button"
                        class="btn btn--secondary roles-editor__step"
                        aria-label={t('lobby.rolesAdd', { role: name })}
                        aria-disabled={row.canAdd ? undefined : 'true'}
                        aria-describedby={row.canAdd ? undefined : reasonId}
                        onClick={() => {
                          if (row.canAdd) change(addRole(draft, row.id));
                        }}
                      >
                        +
                      </button>
                    </span>
                    {reason === null ? null : (
                      <span class="roles-editor__reason" id={reasonId}>
                        {reason}
                      </span>
                    )}
                  </li>
                );
              })}
          </ul>
        </fieldset>
      ))}
      <div class="roles-editor__actions">
        <button
          type="button"
          class="btn btn--primary"
          aria-disabled={announceBlocked ? 'true' : undefined}
          aria-describedby={announceDescribedBy}
          onClick={() => {
            if (!announceBlocked) record(controller.setRoles(draft));
          }}
        >
          {t('lobby.rolesAnnounce')}
        </button>
        <button
          type="button"
          class="btn btn--quiet"
          aria-disabled={canSend ? undefined : 'true'}
          aria-describedby={canSend && !failed ? undefined : 'roles-send-notice'}
          onClick={() => {
            if (canSend) record(controller.setRoles(null));
          }}
        >
          {t('lobby.rolesReset')}
        </button>
        <SendNotice id="roles-send-notice" blocked={!canSend} failed={failed} />
        {refusal === null ? null : (
          <p id={errorId} class="roles-editor__error">
            {refusal}
          </p>
        )}
      </div>
    </div>
  );
}
