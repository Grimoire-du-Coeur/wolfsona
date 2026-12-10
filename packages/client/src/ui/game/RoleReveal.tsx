import { ROLES } from '@wolfsona/shared';
import type { RoleId } from '@wolfsona/shared';
import { useT } from '../app-context.js';
import { ArcanaCard } from '../components/ArcanaCard.js';
import { useFocusOnMount } from '../hooks.js';

/**
 * Révélation de son arcane : panneau en ligne, pleine largeur, au-dessus de l'écran de partie
 * (jamais une modale : le compte à rebours et le reste de la page restent accessibles). Le
 * bouton prend le focus à l'apparition ; c'est à l'appelant de rendre le focus à la zone d'action.
 */
export function RoleReveal(props: { readonly role: RoleId; readonly onAcknowledge: () => void }) {
  const t = useT();
  const button = useFocusOnMount<HTMLButtonElement>();
  const { camp } = ROLES[props.role];
  return (
    <section class="reveal" aria-labelledby="reveal-title">
      <h2 class="reveal__title" id="reveal-title">
        {t('reveal.title')}
      </h2>
      <div class="reveal__card">
        <ArcanaCard role={props.role} variant="large" />
      </div>
      <p class="reveal__camp">
        <span class={`camp camp--${camp}`}>{t(`card.camp.${camp}`)}</span>
        <span>{t('reveal.camp', { camp: t(`card.camp.${camp}`) })}</span>
      </p>
      <button
        class="btn btn--primary reveal__ack"
        type="button"
        ref={button}
        onClick={props.onAcknowledge}
      >
        {t('reveal.ack')}
      </button>
    </section>
  );
}
