import { useState } from 'preact/hooks';
import type { RoleId } from '@wolfsona/shared';
import { ownCamp, powerStatus, type PowerStatus } from '../../core/gameView.js';
import { CAMP_KEYS, roleName, type MessageKey } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { ArcanaCard } from '../components/ArcanaCard.js';

const POWER_KEYS: Readonly<Record<PowerStatus, MessageKey>> = {
  ready: 'game.powerReady',
  spent: 'game.powerSpent',
  declared: 'game.powerDeclared',
};

/**
 * Lignes d'état de sa propre carte : camp d'allégeance (celui de la vue, sinon celui du rôle) et
 * état du pouvoir (rien pour un rôle sans ressource). Lues dans la vue : aucune règle ici.
 */
export function OwnStatus() {
  const t = useT();
  const { view } = useApp().snapshot.state;
  if (view === null) return null;
  const camp = ownCamp(view);
  const power = powerStatus(view);
  if (camp === null && power === null) return null;
  return (
    <div class="ownstatus">
      {camp === null ? null : (
        <p class="ownstatus__camp">
          <span class={`camp camp--${camp}`}>{t(`card.camp.${camp}`)}</span>
          <span>{t('game.yourCamp', { camp: t(CAMP_KEYS[camp]) })}</span>
        </p>
      )}
      {power === null ? null : (
        <dl class={`ownstatus__power ownstatus__power--${power}`}>
          <dt>{t('game.powerLabel')}</dt>
          <dd>{t(POWER_KEYS[power])}</dd>
        </dl>
      )}
    </div>
  );
}

/** Sa propre carte, repliable (`<details>` natif : clavier et lecteurs d'écran gratuits). */
/** `defaultOpen` ne sert qu'au premier rendu : ensuite le joueur décide. */
export function RoleCard(props: { readonly role: RoleId; readonly defaultOpen: boolean }) {
  const { locale, view } = useApp().snapshot.state;
  const t = useT();
  const [open] = useState(props.defaultOpen);
  const camp = view === null ? null : ownCamp(view);
  return (
    <details class="rolecard" open={open}>
      <summary class="rolecard__summary">
        <span>{t('game.yourRole')}</span>
        <strong class="rolecard__role">{roleName(locale, props.role)}</strong>
      </summary>
      <div class="rolecard__body">
        <ArcanaCard role={props.role} variant="large" camp={camp} />
        <OwnStatus />
      </div>
    </details>
  );
}
