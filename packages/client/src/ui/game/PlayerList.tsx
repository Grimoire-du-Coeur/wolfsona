import type { PlayerView } from '@wolfsona/shared';
import { playerRows } from '../../core/gameView.js';
import { useApp, useT } from '../app-context.js';
import { RoleChip } from './RoleChip.js';

/** Liste des joueurs : vivant ou mort en toutes lettres, rôle révélé en vignette d'arcane. */
export function PlayerList(props: { readonly view: PlayerView }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const rows = playerRows(state, props.view);
  return (
    <section class="players" aria-labelledby="players-title">
      <h2 class="players__title" id="players-title">
        {t('game.players')}
      </h2>
      <ul class="players__list">
        {rows.map((row) => (
          <li key={row.id} class={row.alive ? 'prow' : 'prow prow--dead'}>
            <span class="prow__name">{row.name}</span>
            {row.isSelf ? <span class="tag tag--self">{t('common.you')}</span> : null}
            {row.isHost ? <span class="tag">{t('common.host')}</span> : null}
            {row.relation === 'lover' ? <span class="tag">{t('player.lover')}</span> : null}
            {row.relation === 'ally' ? <span class="tag">{t('player.ally')}</span> : null}
            <span class="prow__state">{row.alive ? t('player.alive') : t('player.dead')}</span>
            {row.alive && !row.connected ? (
              <span class="presence presence--off">{t('lobby.disconnected')}</span>
            ) : null}
            {row.role !== null ? (
              <RoleChip role={row.role} />
            ) : row.alive ? (
              <span class="prow__hidden">{t('game.hiddenRole')}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
