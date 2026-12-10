import { ROLES, ROLE_IDS, compositionFor, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import {
  ALL_ARCANA_ROLES,
  ALL_ARCANA_SPLIT,
  MAX_SIM_PLAYERS,
  MIN_SIM_PLAYERS,
  defaultCompositionFor,
  formatRoles,
  parseRoles,
  validateComposition,
} from './bases.js';

const count = (roles: readonly RoleId[], id: RoleId): number =>
  roles.filter((r) => r === id).length;

describe('defaultCompositionFor', () => {
  for (let n = MIN_SIM_PLAYERS; n <= MAX_SIM_PLAYERS; n++) {
    it(`${String(n)} joueurs : taille, loup, maxCount valides`, () => {
      const { roles, source } = defaultCompositionFor(n);
      expect(roles).toHaveLength(n);
      expect(validateComposition(roles, n)).toBeNull();
      expect(source).toBe(n >= 6 && n <= 12 ? 'engine' : 'extrapolated');
      for (const id of ROLE_IDS) {
        const max = ROLES[id].maxCount;
        if (max !== null) expect(count(roles, id)).toBeLessThanOrEqual(max);
      }
    });
  }

  it('reprend le moteur de 6 à 12', () => {
    for (let n = 6; n <= 12; n++) {
      expect(defaultCompositionFor(n).roles).toEqual(compositionFor(n));
    }
  });

  it("extrapole : un loup pour quatre joueurs, mêmes spéciaux qu'à 12", () => {
    const wolves = (n: number): number => count(defaultCompositionFor(n).roles, 'MOON');
    expect([5, 13, 14, 15, 16, 17, 18].map(wolves)).toEqual([1, 3, 4, 4, 4, 4, 5]);
    expect(formatRoles(defaultCompositionFor(5).roles)).toBe('FOOL:2, PRIESTESS, DEATH, MOON');
    expect(formatRoles(defaultCompositionFor(13).roles)).toBe(
      'FOOL:5, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:3',
    );
    expect(count(defaultCompositionFor(18).roles, 'FOOL')).toBe(8);
  });

  it('refuse un effectif hors plage', () => {
    expect(() => defaultCompositionFor(4)).toThrow(RangeError);
    expect(() => defaultCompositionFor(19)).toThrow(RangeError);
    expect(() => defaultCompositionFor(7.5)).toThrow(RangeError);
  });
});

describe('arcanes complets', () => {
  it('ALL_ARCANA_ROLES : chaque rôle une fois', () => {
    expect(ALL_ARCANA_ROLES).toHaveLength(22);
    expect(new Set(ALL_ARCANA_ROLES)).toEqual(new Set(ROLE_IDS));
  });

  it('ALL_ARCANA_SPLIT : deux compositions jouables couvrant les 22 rôles', () => {
    const covered = new Set<RoleId>();
    for (const roles of ALL_ARCANA_SPLIT) {
      expect(validateComposition(roles, roles.length)).toBeNull();
      roles.forEach((r) => covered.add(r));
    }
    expect(covered).toEqual(new Set(ROLE_IDS));
  });
});

describe('parseRoles', () => {
  it('lit les nombres, la casse et les espaces', () => {
    expect(parseRoles('MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2')).toEqual({
      ok: true,
      roles: ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'TOWER', 'FOOL', 'FOOL'],
    });
    expect(parseRoles(' moon : 2 , Death ')).toEqual({
      ok: true,
      roles: ['MOON', 'MOON', 'DEATH'],
    });
  });

  it('refuse un rôle inconnu en listant les rôles connus', () => {
    const r = parseRoles('MOON,WIZARD');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('Rôle inconnu « WIZARD »');
      expect(r.error).toContain('HANGED_MAN');
    }
  });

  it.each([
    'MOON:0',
    'MOON:x',
    'MOON:-1',
    'MOON:1.5',
    'MOON:',
    'MOON:2:3',
    'MOON:100',
    '',
    'MOON,,FOOL',
  ])('refuse %j', (spec) => {
    const r = parseRoles(spec);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
  });
});

describe('validateComposition', () => {
  it('accepte une composition correcte', () => {
    expect(validateComposition(['MOON', 'MOON', 'DEATH', 'FOOL', 'FOOL'], 5)).toBeNull();
  });

  it("refuse une taille différente de l'effectif", () => {
    expect(validateComposition(['MOON', 'FOOL', 'FOOL', 'FOOL', 'FOOL'], 6)).toContain(
      '5 rôles pour 6',
    );
  });

  it('refuse un effectif hors de 5 à 18', () => {
    expect(validateComposition(['MOON', 'FOOL', 'FOOL', 'FOOL'], 4)).toContain('entre 5 et 18');
    const roles: RoleId[] = ['MOON', ...Array.from({ length: 18 }, (): RoleId => 'FOOL')];
    expect(validateComposition(roles, 19)).toContain('entre 5 et 18');
  });

  it('refuse un rôle au-delà de son maxCount', () => {
    expect(validateComposition(['MOON', 'DEATH', 'DEATH', 'FOOL', 'FOOL'], 5)).toContain(
      'DEATH apparaît 2 fois, maximum 1',
    );
  });

  it('exige un loup (un suiveur ne compte pas)', () => {
    expect(validateComposition(['FOOL', 'DEATH', 'FOOL', 'FOOL', 'FOOL'], 5)).toContain(
      'au moins un loup',
    );
    expect(validateComposition(['MAGICIAN', 'DEATH', 'FOOL', 'FOOL', 'FOOL'], 5)).toContain(
      'au moins un loup',
    );
  });
});

describe('formatRoles', () => {
  it("suit l'ordre du registre et inverse parseRoles", () => {
    expect(formatRoles(['FOOL', 'MOON', 'DEATH', 'MOON', 'FOOL', 'FOOL'])).toBe(
      'FOOL:3, DEATH, MOON:2',
    );
    const roles = defaultCompositionFor(9).roles;
    const parsed = parseRoles(formatRoles(roles).replaceAll(' ', ''));
    expect(parsed.ok && formatRoles(parsed.roles)).toBe(formatRoles(roles));
  });
});
