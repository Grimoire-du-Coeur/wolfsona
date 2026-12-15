import { useState } from 'preact/hooks';
import { isChatError, themeOf } from '../../core/gameView.js';
import { shouldRevealRole } from '../../core/reveal.js';
import { errorMessage } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { Button } from '../components/Button.js';
import { Chat } from '../components/Chat.js';
import { ConnectionBanner } from '../components/ConnectionBanner.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Header } from '../components/Header.js';
import { Tabs } from '../components/Tabs.js';
import { ActionPanel } from '../game/ActionPanel.js';
import { Announcer } from '../game/Announcer.js';
import { EventLog } from '../game/EventLog.js';
import { PhaseBar } from '../game/PhaseBar.js';
import { PhaseTransition } from '../game/PhaseTransition.js';
import { PlayerList } from '../game/PlayerList.js';
import { RoleCard } from '../game/RoleCard.js';
import { RoleReveal } from '../game/RoleReveal.js';
import { useFreshStart, useMediaQuery } from '../hooks.js';

type PanelTab = 'players' | 'log' | 'chat';

/** Écran de partie : un seul exemplaire de chaque panneau, la disposition change avec la largeur. */
export function Game() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const { view } = state;
  const compact = useMediaQuery('(max-width: 47.99rem)');
  const wide = useMediaQuery('(min-width: 64rem)');
  const [tab, setTab] = useState<PanelTab>('log');
  const freshFrom = useFreshStart(view?.events.length ?? 0);
  // L'accusé est lu dans le stockage une seule fois : il survit à une reprise de session.
  const [acknowledged, setAcknowledged] = useState(() => controller.isRoleAcknowledged());

  if (view === null) {
    return (
      <div class="room theme-night">
        <Header />
        <ConnectionBanner />
        <main class="room__main">
          <h1 class="placeholder__title">{t('game.loading')}</h1>
        </main>
      </div>
    );
  }

  const error =
    state.lastError !== null && !isChatError(state.lastError.code) ? state.lastError : null;
  const leave = (
    <div class="game__leave">
      <Button
        variant="quiet"
        onClick={() => {
          controller.leave();
        }}
      >
        {t('game.leave')}
      </Button>
    </div>
  );
  const action = <ActionPanel view={view} />;
  const revealing = shouldRevealRole(view, acknowledged);
  // Sur mobile la carte est repliée (l'action passe d'abord) ; la révélation l'a déjà montrée.
  const role = (
    <RoleCard
      key={revealing ? 'reveal' : 'card'}
      role={view.you.role}
      defaultOpen={!compact && !revealing}
    />
  );
  const players = <PlayerList view={view} />;
  const log = <EventLog view={view} freshFrom={freshFrom} />;

  let layout;
  if (compact) {
    layout = (
      <div class="game__stack">
        {action}
        {role}
        <Tabs
          label={t('game.tabsLabel')}
          selected={tab}
          onSelect={(id) => {
            setTab(id === 'players' || id === 'chat' ? id : 'log');
          }}
          tabs={[
            { id: 'players', label: t('game.players') },
            { id: 'log', label: t('log.title') },
            { id: 'chat', label: t('chat.title') },
          ]}
        >
          {tab === 'players' ? (
            <>
              {players}
              {leave}
            </>
          ) : null}
          {tab === 'log' ? log : null}
          {tab === 'chat' ? <Chat /> : null}
        </Tabs>
      </div>
    );
  } else if (wide) {
    layout = (
      <div class="game__cols game__cols--three">
        <div class="game__col">
          {role}
          {players}
          {leave}
        </div>
        <div class="game__col">{action}</div>
        <div class="game__col">
          {log}
          <Chat />
        </div>
      </div>
    );
  } else {
    layout = (
      <div class="game__cols game__cols--two">
        <div class="game__col">
          {action}
          {role}
          {players}
          {leave}
        </div>
        <div class="game__col">
          {log}
          <Chat />
        </div>
      </div>
    );
  }

  return (
    <div class={`room game theme-${themeOf(view)}`}>
      <Header />
      <PhaseBar view={view} />
      <ConnectionBanner />
      <main class="game__main">
        {revealing ? (
          <RoleReveal
            role={view.you.role}
            onAcknowledge={() => {
              controller.acknowledgeRole();
              setAcknowledged(true);
              document.getElementById('action-zone')?.focus();
            }}
          />
        ) : null}
        {error === null ? null : (
          <ErrorBanner
            message={errorMessage(state.locale, error.code)}
            onDismiss={() => {
              controller.dismissError();
            }}
          />
        )}
        {layout}
      </main>
      <Announcer view={view} />
      <PhaseTransition view={view} />
    </div>
  );
}
