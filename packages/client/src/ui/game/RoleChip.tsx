import { ARCANA, ROLES } from '@wolfsona/shared';
import type { Camp, RoleId } from '@wolfsona/shared';
import { roleName } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

/** Vignette d'arcane : chiffre romain, nom, camp en toutes lettres avec sa trame. */
export function RoleChip(props: { readonly role: RoleId; readonly camp?: Camp | null }) {
  const { locale } = useApp().snapshot.state;
  const t = useT();
  const definition = ROLES[props.role];
  const camp = props.camp ?? definition.camp;
  return (
    <span class={`chip chip--${camp}`}>
      <span class="chip__numeral">{ARCANA[definition.arcana].numeral}</span>
      <span class="chip__name">{roleName(locale, props.role)}</span>
      <span class={`camp camp--${camp}`}>{t(`card.camp.${camp}`)}</span>
    </span>
  );
}
