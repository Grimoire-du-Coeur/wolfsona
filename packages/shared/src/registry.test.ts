import { describe, expect, it } from 'vitest';
import { COMPOSITIONS, MAX_PLAYERS, MIN_PLAYERS, compositionFor } from './compositions.js';
import { HANDLERS } from './handlers.js';
import { ROLE_TEXTS } from './i18n.js';
import { ROLES, ROLE_IDS } from './registry.js';
import { pick, pickIndex, shuffle } from './rng.js';

describe('ROLES', () => {
  it('contient les 7 rôles de base', () => {
    expect(ROLE_IDS).toHaveLength(7);
  });

  it("porte l'identifiant de sa clé et un arcane unique", () => {
    for (const id of ROLE_IDS) expect(ROLES[id].id).toBe(id);
    const arcana = ROLE_IDS.map((id) => ROLES[id].arcana);
    expect(new Set(arcana).size).toBe(arcana.length);
  });

  it("suit l'ordre de résolution de docs/ARCANES.md", () => {
    const priorities = Object.fromEntries(ROLE_IDS.map((id) => [id, ROLES[id].nightPriority]));
    expect(priorities).toEqual({
      FOOL: undefined,
      PRIESTESS: 50,
      LOVERS: 10,
      HERMIT: 40,
      DEATH: 70,
      TOWER: undefined,
      MOON: 30,
    });
  });

  it('a des priorités nocturnes toutes différentes', () => {
    const priorities = ROLE_IDS.map((id) => ROLES[id].nightPriority).filter((p) => p !== undefined);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  it("ne fait agir Les Amoureux que la première nuit et ne met que les loups dans l'autre camp", () => {
    expect(ROLES.LOVERS.firstNightOnly).toBe(true);
    expect(ROLE_IDS.filter((id) => ROLES[id].camp === 'wolves')).toEqual(['MOON']);
    expect(ROLE_IDS.filter((id) => ROLES[id].knowsAllies)).toEqual(['MOON']);
  });

  it('donne un gestionnaire de nuit à chaque rôle nocturne, et à eux seuls', () => {
    for (const id of ROLE_IDS) {
      expect(HANDLERS[id].night !== undefined, id).toBe(ROLES[id].nightPriority !== undefined);
    }
    expect(HANDLERS.TOWER.onDeath).toBeDefined();
  });

  it('a une description en français et en anglais pour chaque rôle', () => {
    for (const id of ROLE_IDS) {
      const key = ROLES[id].i18nKey;
      expect(ROLE_TEXTS.fr[key], `${key} FR`).toBeTruthy();
      expect(ROLE_TEXTS.en[key], `${key} EN`).toBeTruthy();
    }
  });
});

describe('COMPOSITIONS', () => {
  it('couvre exactement les effectifs de 6 à 12', () => {
    expect(Object.keys(COMPOSITIONS).map(Number)).toEqual([6, 7, 8, 9, 10, 11, 12]);
    expect(compositionFor(MIN_PLAYERS - 1)).toBeNull();
    expect(compositionFor(MAX_PLAYERS + 1)).toBeNull();
  });

  it('distribue autant de rôles que de joueurs, avec des loups, sans dépasser les maximums', () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      const roles = compositionFor(n) ?? [];
      expect(roles, `${String(n)} joueurs`).toHaveLength(n);
      expect(roles.filter((r) => r === 'MOON').length).toBeGreaterThan(0);
      for (const id of ROLE_IDS) {
        const max = ROLES[id].maxCount;
        if (max !== null) expect(roles.filter((r) => r === id).length).toBeLessThanOrEqual(max);
      }
    }
  });
});

describe('rng', () => {
  it('mélange sans perdre ni modifier', () => {
    const items = [1, 2, 3, 4, 5];
    const shuffled = shuffle(() => 0, items);
    expect(items).toEqual([1, 2, 3, 4, 5]);
    expect([...shuffled].sort()).toEqual(items);
    expect(shuffled).not.toEqual(items);
  });

  it('reste dans les bornes même si le générateur renvoie 1', () => {
    expect(pickIndex(() => 1, 3)).toBe(2);
    expect(pickIndex(() => -0.5, 3)).toBe(0);
    expect(pick<string>(() => 0, [])).toBeUndefined();
    expect(pick(() => 0.99, ['a', 'b'])).toBe('b');
  });
});
