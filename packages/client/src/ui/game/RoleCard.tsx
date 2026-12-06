import { useState } from 'preact/hooks';
import type { RoleId } from '@wolfsona/shared';
import { roleName } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { ArcanaCard } from '../components/ArcanaCard.js';

/** Sa propre carte, repliable (`<details>` natif : clavier et lecteurs d'écran gratuits). */
/** `defaultOpen` ne sert qu'au premier rendu : ensuite le joueur décide. */
export function RoleCard(props: { readonly role: RoleId; readonly defaultOpen: boolean }) {
  const { locale } = useApp().snapshot.state;
  const t = useT();
  const [open] = useState(props.defaultOpen);
  return (
    <details class="rolecard" open={open}>
      <summary class="rolecard__summary">
        <span>{t('game.yourRole')}</span>
        <strong class="rolecard__role">{roleName(locale, props.role)}</strong>
      </summary>
      <div class="rolecard__body">
        <ArcanaCard role={props.role} variant="large" />
      </div>
    </details>
  );
}
