import { ARCANA, ROLES } from '@wolfsona/shared';
import type { RoleId } from '@wolfsona/shared';
import { roleName } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

/** Vignette d'arcane : chiffre romain, nom, camp en toutes lettres avec sa trame. */
export function RoleChip(props: { readonly role: RoleId }) {
  const { locale } = useApp().snapshot.state;
  const t = useT();
  const definition = ROLES[props.role];
  return (
    <span class={`chip chip--${definition.camp}`}>
      <span class="chip__numeral">{ARCANA[definition.arcana].numeral}</span>
      <span class="chip__name">{roleName(locale, props.role)}</span>
      <span class={`camp camp--${definition.camp}`}>{t(`card.camp.${definition.camp}`)}</span>
    </span>
  );
}
