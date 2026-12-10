import { isChatError, playerRows, soloWinner } from '../../core/gameView.js';
import { CAMP_KEYS, errorMessage, roleName, WINNER_KEYS } from '../../core/i18n/i18n.js';
import { isHost } from '../../core/selectors.js';
import { useApp, useT } from '../app-context.js';
import { ArcanaCard } from '../components/ArcanaCard.js';
import { Button } from '../components/Button.js';
import { ConnectionBanner } from '../components/ConnectionBanner.js';
import { SendNotice } from '../components/SendNotice.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Header } from '../components/Header.js';
import { useCanSend, useFocusOnMount, useSendAttempt } from '../hooks.js';

/** Fin de partie : camp gagnant, tous les arcanes révélés, rejouer (hôte) ou attendre. */
export function End() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const { view } = state;
  const title = useFocusOnMount<HTMLHeadingElement>();
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const winner = view?.winner ?? null;
  const rows = view === null ? [] : playerRows(state, view);
  const solo = view === null ? null : soloWinner(view);
  const soloNames =
    solo === null
      ? ''
      : solo.players
          .map((id) => rows.find((r) => r.id === id)?.name ?? t('player.unknown'))
          .join(', ');
  const error =
    state.lastError !== null && !isChatError(state.lastError.code) ? state.lastError : null;
  return (
    <div class="room theme-night">
      <Header />
      <ConnectionBanner />
      <main class="end">
        <h1 class="end__title" tabIndex={-1} ref={title}>
          {t('end.title')}
        </h1>
        {winner === null ? null : (
          <section class="end__winner" aria-label={t('end.winnerLabel')}>
            <p class="end__name">{t(WINNER_KEYS[winner])}</p>
            <p class="end__label">{t('end.winnerLabel')}</p>
            {solo === null ? null : (
              <p class="end__solo">
                {t('end.soloWinner', {
                  player: soloNames,
                  role: roleName(state.locale, solo.role),
                })}
              </p>
            )}
          </section>
        )}
        {error === null ? null : (
          <ErrorBanner
            message={errorMessage(state.locale, error.code)}
            onDismiss={() => {
              controller.dismissError();
            }}
          />
        )}
        <section class="end__roster" aria-labelledby="reveal-title">
          <h2 class="end__sub" id="reveal-title">
            {t('end.reveal')}
          </h2>
          <ul class="end__grid">
            {rows.map((row) => (
              <li key={row.id} class="end__cell">
                <p class="end__player">
                  <strong>{row.name}</strong>
                  {row.isSelf ? <span class="tag tag--self">{t('common.you')}</span> : null}
                  {row.isHost ? <span class="tag">{t('common.host')}</span> : null}
                </p>
                {row.role === null ? null : <ArcanaCard role={row.role} variant="thumb" />}
                <div class="end__meta">
                  {row.camp === null ? null : (
                    <p class="end__camp">
                      <span class={`camp camp--${row.camp}`}>
                        {t('end.camp', { camp: t(CAMP_KEYS[row.camp]) })}
                      </span>
                      {row.converted ? <span class="tag">{t('player.converted')}</span> : null}
                      {row.revived ? <span class="tag">{t('player.revived')}</span> : null}
                    </p>
                  )}
                  <p class="end__state">{row.alive ? t('player.alive') : t('player.dead')}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <div class="room__actions">
          {isHost(state) ? (
            <Button
              disabled={!canSend}
              describedBy={canSend && !failed ? undefined : 'end-send-notice'}
              onClick={() => {
                record(controller.playAgain());
              }}
            >
              {t('end.playAgain')}
            </Button>
          ) : (
            <p class="room__waiting" role="status">
              {t('end.waitingHost')}
            </p>
          )}
          <Button
            variant="quiet"
            onClick={() => {
              controller.leave();
            }}
          >
            {t('end.backHome')}
          </Button>
          <SendNotice id="end-send-notice" blocked={!canSend} failed={failed} />
        </div>
      </main>
    </div>
  );
}
