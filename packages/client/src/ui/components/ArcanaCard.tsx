import { useEffect, useState } from 'preact/hooks';
import { ARCANA, ROLES } from '@wolfsona/shared';
import type { Camp, RoleId } from '@wolfsona/shared';
import { roleArcanaUrl } from '../../core/arcanaAsset.js';
import { roleDescription, roleName, type MessageKey } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

const CAMP_LABELS: Readonly<Record<Camp, MessageKey>> = {
  village: 'card.camp.village',
  wolves: 'card.camp.wolves',
  solo: 'card.camp.solo',
};

export interface ArcanaCardProps {
  readonly role: RoleId;
  /** `large` : révélation de son rôle, avec description ; `thumb` : vignette (rôle d'un mort). */
  readonly variant: 'large' | 'thumb';
  /** Camp affiché (allégeance connue, ex. converti) ; par défaut, le camp du rôle. */
  readonly camp?: Camp | null;
}

/**
 * Carte d'arcane. Le repli typographique (chiffre romain, nom, camp en toutes lettres avec sa
 * trame) est toujours rendu et se suffit. L'illustration, si elle existe sur le serveur, est
 * sondée à l'exécution et superposée seulement une fois chargée ; en cas d'erreur, elle disparaît.
 */
export function ArcanaCard(props: ArcanaCardProps) {
  const { locale } = useApp().snapshot.state;
  const t = useT();
  const { role, variant } = props;
  const definition = ROLES[role];
  const camp = props.camp ?? definition.camp;
  const url = roleArcanaUrl(role);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    const probe = new Image();
    probe.onload = () => {
      setLoaded(true);
    };
    probe.onerror = () => {
      setLoaded(false);
    };
    probe.src = url;
    return () => {
      probe.onload = null;
      probe.onerror = null;
    };
  }, [url]);

  return (
    <article class={`card card--${variant} card--${camp}`}>
      <header class="card__top">
        <span class="card__numeral">{ARCANA[definition.arcana].numeral}</span>
        <span class={`camp camp--${camp}`}>{t(CAMP_LABELS[camp])}</span>
      </header>
      <div class="card__art">
        <span class="card__ghost" aria-hidden="true">
          {ARCANA[definition.arcana].numeral}
        </span>
        {loaded ? (
          <img
            class="card__image"
            src={url}
            alt=""
            onError={() => {
              setLoaded(false);
            }}
          />
        ) : null}
      </div>
      <footer class="card__bottom">
        <h3 class="card__name">{roleName(locale, role)}</h3>
        {variant === 'large' ? <p class="card__text">{roleDescription(locale, role)}</p> : null}
      </footer>
    </article>
  );
}
