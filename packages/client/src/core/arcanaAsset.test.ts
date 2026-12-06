import { ARCANA, ROLES } from '@wolfsona/shared';
import type { ArcanaId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { arcanaSlug, arcanaUrl, roleArcanaUrl } from './arcanaAsset.js';

describe('arcanaSlug', () => {
  it.each([
    ['FOOL', 'le_mat'],
    ['LOVERS', 'les_amoureux'],
    ['MOON', 'la_lune'],
    ['HERMIT', 'l_ermite'],
    ['FORTUNE', 'la_roue_de_fortune'],
    ['EMPRESS', 'l_imperatrice'],
    ['TEMPERANCE', 'temperance'],
    ['STAR', 'l_etoile'],
  ] as const)('%s -> %s', (arcana, slug) => {
    expect(arcanaSlug(arcana)).toBe(slug);
  });

  it('chaque arcane donne un slug sûr et unique', () => {
    const slugs = (Object.keys(ARCANA) as ArcanaId[]).map(arcanaSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(_[a-z0-9]+)*$/);
  });
});

describe('URL', () => {
  it('pointe vers /arcanes/<slug>.webp', () => {
    expect(arcanaUrl('MOON')).toBe('/arcanes/la_lune.webp');
    expect(roleArcanaUrl('HERMIT')).toBe(`/arcanes/${arcanaSlug(ROLES.HERMIT.arcana)}.webp`);
  });
});
