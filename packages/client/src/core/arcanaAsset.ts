// Adresse de l'illustration d'un arcane : `/arcanes/<slug>.webp`, où le slug est le nom FRANÇAIS
// de l'arcane (docs/ASSETS.md). Les images ne sont jamais dans le dépôt.
import { ARCANA, ROLES } from '@wolfsona/shared';
import type { ArcanaId, RoleId } from '@wolfsona/shared';

/** `L'Ermite` -> `l_ermite`, `La Roue de Fortune` -> `la_roue_de_fortune`. */
export function arcanaSlug(arcana: ArcanaId): string {
  return ARCANA[arcana].fr
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function arcanaUrl(arcana: ArcanaId): string {
  return `/arcanes/${arcanaSlug(arcana)}.webp`;
}

export function roleArcanaUrl(role: RoleId): string {
  return arcanaUrl(ROLES[role].arcana);
}
