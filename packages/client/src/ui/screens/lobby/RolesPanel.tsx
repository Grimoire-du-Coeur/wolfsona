import { ARCANA, ROLES } from '@wolfsona/shared';
import type { RoleId } from '@wolfsona/shared';
import { useApp, useT } from '../../app-context.js';
import { campCounts } from '../../../core/composition.js';
import { roleName } from '../../../core/i18n/i18n.js';
import { announcedComposition, isHost } from '../../../core/selectors.js';
import { CAMPS, RolesEditor } from './RolesEditor.js';

/** Composition annoncée, lisible par tous, groupée par camp ; l'hôte y trouve aussi l'éditeur. */
export function RolesPanel() {
  const { snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const { source, roles } = announcedComposition(state);
  const counts = campCounts(roles);
  const host = isHost(state);
  const sourceKey =
    source === 'chosen'
      ? 'lobby.rolesChosen'
      : source === 'default'
        ? 'lobby.rolesDefault'
        : 'lobby.rolesNone';

  const quantities = new Map<RoleId, number>();
  for (const id of roles) quantities.set(id, (quantities.get(id) ?? 0) + 1);

  return (
    <section class="roles" aria-labelledby="roles-title">
      <h2 class="roles__title" id="roles-title">
        {t('lobby.rolesTitle')}
      </h2>
      <p class="roles__source">{t(sourceKey)}</p>
      {CAMPS.filter((camp) => counts[camp] > 0).map((camp) => (
        <div class="roles__group" key={camp}>
          <h3 class="roles__camp">
            {t('lobby.campCount', { camp: t(`card.camp.${camp}`), count: counts[camp] })}
          </h3>
          <ul class="roles__list">
            {[...quantities]
              .filter(([id]) => ROLES[id].camp === camp)
              .map(([id, count]) => (
                <li class="roles__item" key={id}>
                  <span class="roles__numeral">{ARCANA[ROLES[id].arcana].numeral}</span>
                  <span class="roles__name">{roleName(state.locale, id)}</span>
                  <span class="roles__qty">×{count}</span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {host ? <RolesEditor /> : <p class="roles__note">{t('lobby.rolesHostOnly')}</p>}
    </section>
  );
}
