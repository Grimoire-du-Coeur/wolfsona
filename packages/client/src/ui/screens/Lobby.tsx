import { useRef, useState } from 'preact/hooks';
import { useCanSend, useFocusOnMount, useSendAttempt } from '../hooks.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { ConnectionBanner } from '../components/ConnectionBanner.js';
import { SendNotice } from '../components/SendNotice.js';
import { Chat } from '../components/Chat.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Field } from '../components/Field.js';
import { Header } from '../components/Header.js';
import { List, ListItem } from '../components/List.js';
import { Tabs } from '../components/Tabs.js';
import { errorMessage } from '../../core/i18n/i18n.js';
import { isChatError } from '../../core/gameView.js';
import {
  canStart,
  connectedCount,
  isHost,
  missingPlayers,
  startBlock,
} from '../../core/selectors.js';
import { RolesPanel } from './lobby/RolesPanel.js';

type Tab = 'players' | 'roles' | 'chat';
type CopyResult = 'idle' | 'copied' | 'fallback';

/** Salon d'attente : code à partager, joueurs, lancement par l'hôte, discussion. */
export function Lobby() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const { lobby } = state;
  const [tab, setTab] = useState<Tab>('players');
  const [copy, setCopy] = useState<CopyResult>('idle');
  const linkInput = useRef<HTMLInputElement>(null);
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const title = useFocusOnMount<HTMLHeadingElement>();
  if (lobby === null) return null;

  const host = isHost(state);
  const missing = missingPlayers(state);
  const link = controller.inviteLink(lobby.code);
  const block = startBlock(state);
  const mismatch = t('lobby.startRolesMismatch', {
    roles: lobby.roles?.length ?? 0,
    players: connectedCount(state),
  });
  const notEnough = `${t('lobby.minimum', { min: lobby.minPlayers })} ${t('lobby.needMore', { missing })}`;
  const tooMany = t('lobby.startTooMany', { max: lobby.maxPlayers });
  const startReason =
    block === 'notEnough'
      ? notEnough
      : block === 'tooMany'
        ? tooMany
        : block === 'rolesMismatch'
          ? mismatch
          : block === 'unsentDraft'
            ? t('lobby.startUnsent')
            : t('lobby.ready');
  // Onglet Joueurs : même raison que l'hôte, sauf le brouillon non envoyé (propre à l'hôte).
  const rosterRule = block === 'unsentDraft' || block === null ? t('lobby.ready') : startReason;

  const copyLink = async (): Promise<void> => {
    const ok = await controller.copyInvite(lobby.code);
    if (!ok) {
      linkInput.current?.focus();
      linkInput.current?.select();
    }
    setCopy(ok ? 'copied' : 'fallback');
  };

  const error =
    state.lastError !== null && !isChatError(state.lastError.code) ? state.lastError : null;
  return (
    <div class="room theme-night">
      <Header />
      <ConnectionBanner />
      <main class="room__main">
        <h1 class="sr-only" tabIndex={-1} ref={title}>
          {t('lobby.title', { code: lobby.code })}
        </h1>
        <section class="invite">
          <p class="invite__hint">{t('lobby.shareCode')}</p>
          <p class="invite__code" translate={false}>
            {lobby.code}
          </p>
          <div class="invite__link">
            <Field label={t('lobby.inviteLink')} value={link} readOnly inputRef={linkInput} />
            <Button
              variant="secondary"
              onClick={() => {
                void copyLink();
              }}
            >
              {t('lobby.copyLink')}
            </Button>
          </div>
          <p class="invite__status" role="status">
            {copy === 'copied' ? t('lobby.linkCopied') : null}
            {copy === 'fallback' ? t('lobby.copyFallback') : null}
          </p>
        </section>

        {error === null ? null : (
          <ErrorBanner
            message={errorMessage(state.locale, error.code)}
            onDismiss={() => {
              controller.dismissError();
            }}
          />
        )}

        <Tabs
          label={t('lobby.tablist')}
          selected={tab}
          onSelect={(id) => {
            setTab(id === 'chat' || id === 'roles' ? id : 'players');
          }}
          tabs={[
            { id: 'players', label: t('lobby.tabPlayers') },
            { id: 'roles', label: t('lobby.tabRoles') },
            { id: 'chat', label: t('lobby.tabChat') },
          ]}
        >
          {tab === 'players' ? (
            <section class="roster">
              <h2 class="roster__title">
                {t('lobby.players', { count: lobby.players.length, max: lobby.maxPlayers })}
              </h2>
              <p class="roster__rule">{rosterRule}</p>
              {lobby.players.length === 0 ? (
                <p>{t('lobby.empty')}</p>
              ) : (
                <List label={t('lobby.tabPlayers')}>
                  {lobby.players.map((player) => {
                    const self = player.id === state.session?.playerId;
                    return (
                      <ListItem key={player.id} emphasis={self}>
                        <span class="player__name">{player.name}</span>
                        {player.isHost ? <span class="tag">{t('common.host')}</span> : null}
                        {self ? <span class="tag tag--self">{t('common.you')}</span> : null}
                        <span
                          class={
                            player.connected ? 'presence presence--on' : 'presence presence--off'
                          }
                        >
                          {player.connected ? t('lobby.connected') : t('lobby.disconnected')}
                        </span>
                        {host && !self ? (
                          <Button
                            variant="quiet"
                            ariaLabel={t('lobby.kickAria', { player: player.name })}
                            disabled={!canSend}
                            describedBy={canSend ? undefined : 'lobby-send-notice'}
                            onClick={() => {
                              record(controller.kick(player.id));
                            }}
                          >
                            {t('lobby.kick')}
                          </Button>
                        ) : null}
                      </ListItem>
                    );
                  })}
                </List>
              )}
            </section>
          ) : tab === 'roles' ? (
            <RolesPanel />
          ) : (
            <Chat />
          )}
        </Tabs>

        <div class="room__actions">
          {host ? (
            <p class="roster__rule" id="start-reason">
              {startReason}
            </p>
          ) : null}
          {host ? (
            <Button
              disabled={!canStart(state) || !canSend}
              describedBy={canSend && !failed ? 'start-reason' : 'lobby-send-notice'}
              onClick={() => {
                record(controller.startGame());
              }}
            >
              {t('lobby.start')}
            </Button>
          ) : (
            <p class="room__waiting">{t('lobby.waitingHost')}</p>
          )}
          <Button
            variant="quiet"
            onClick={() => {
              controller.leave();
            }}
          >
            {t('lobby.leave')}
          </Button>
          <SendNotice id="lobby-send-notice" blocked={!canSend} failed={failed} />
        </div>
      </main>
    </div>
  );
}
