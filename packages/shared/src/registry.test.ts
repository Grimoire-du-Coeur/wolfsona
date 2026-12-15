import { describe, expect, it } from 'vitest';
import { COMPOSITIONS, MAX_PLAYERS, MIN_PLAYERS, compositionFor } from './compositions.js';
import { FORTUNE_POWERS, HANDLERS } from './handlers.js';
import { ROLE_TEXTS } from './i18n.js';
import { ROLES, ROLE_IDS } from './registry.js';
import { pick, pickIndex, shuffle } from './rng.js';

describe('ROLES', () => {
  it('contient les 22 rôles', () => {
    expect(ROLE_IDS).toHaveLength(22);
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
      MAGICIAN: 45,
      FORTUNE: 55,
      JUDGEMENT: 90,
      PRIESTESS: 50,
      EMPRESS: 20,
      CHARIOT: undefined,
      STRENGTH: undefined,
      LOVERS: 10,
      HERMIT: 40,
      DEATH: 70,
      TOWER: undefined,
      MOON: 30,
      JUSTICE: undefined,
      STAR: undefined,
      WORLD: undefined,
      EMPEROR: undefined,
      TEMPERANCE: undefined,
      SUN: 60,
      HIEROPHANT: 15,
      HANGED_MAN: undefined,
      DEVIL: 80,
    });
  });

  it('a des priorités nocturnes toutes différentes', () => {
    const priorities = ROLE_IDS.map((id) => ROLES[id].nightPriority).filter((p) => p !== undefined);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  it("ne fait agir Les Amoureux que la première nuit et ne met que les loups et leur suiveur dans l'autre camp", () => {
    expect(ROLES.LOVERS.firstNightOnly).toBe(true);
    expect(ROLE_IDS.filter((id) => ROLES[id].camp === 'wolves').sort()).toEqual([
      'MAGICIAN',
      'MOON',
    ]);
    expect(ROLE_IDS.filter((id) => ROLES[id].knowsAllies)).toEqual(['MOON']);
  });

  it('range Le Pendu et Le Diable seuls dans le camp solo, avec leurs drapeaux et crochets', () => {
    expect(ROLE_IDS.filter((id) => ROLES[id].camp === 'solo')).toEqual(['HANGED_MAN', 'DEVIL']);
    expect(ROLES.HANGED_MAN.appearsAs).toBe('village');
    expect(ROLES.DEVIL.appearsAs).toBe('wolves');
    expect(ROLES.DEVIL.threat).toBe(true);
    expect(ROLE_IDS.filter((id) => ROLES[id].threat === true)).toEqual(['DEVIL']);
    expect(HANDLERS.HANGED_MAN.victory).toBeTypeOf('function');
    expect(HANDLERS.DEVIL.victory).toBeTypeOf('function');
    expect(HANDLERS.HANGED_MAN.night).toBeUndefined();
    expect(ROLES.DEVIL.nightPriority).toBe(80);
  });

  it('range Le Pape dans le village avec son action de nuit', () => {
    expect(ROLES.HIEROPHANT.camp).toBe('village');
    expect(ROLES.HIEROPHANT.maxCount).toBe(1);
    expect(ROLES.HIEROPHANT.nightPriority).toBe(15);
    expect(ROLES.HIEROPHANT.knowsAllies).toBe(false);
    expect(HANDLERS.HIEROPHANT.night).toBeDefined();
    expect(HANDLERS.HIEROPHANT.initialState).toEqual({ conversionUsed: false });
  });

  it('range Le Bateleur, La Roue de Fortune et Le Jugement avec leurs données', () => {
    expect(ROLES.MAGICIAN).toMatchObject({
      camp: 'wolves',
      follower: true,
      nightPriority: 45,
      maxCount: 1,
      knowsAllies: false,
    });
    expect(ROLES.FORTUNE).toMatchObject({ camp: 'village', nightPriority: 55, maxCount: 1 });
    expect(ROLES.JUDGEMENT).toMatchObject({ camp: 'village', nightPriority: 90, maxCount: 1 });
    expect(ROLE_IDS.filter((id) => ROLES[id].follower === true)).toEqual(['MAGICIAN']);
    expect(HANDLERS.FORTUNE.intercept).toBeTypeOf('function');
    expect(FORTUNE_POWERS).toEqual(['PRIESTESS', 'EMPRESS', 'SUN']);
  });

  it('a un texte FR et EN non vide pour Le Bateleur, La Roue de Fortune et Le Jugement', () => {
    for (const key of ['role.magician', 'role.fortune', 'role.judgement']) {
      expect(ROLE_TEXTS.fr[key], `${key} FR`).toBeTruthy();
      expect(ROLE_TEXTS.en[key], `${key} EN`).toBeTruthy();
    }
  });

  it('a un texte FR et EN non vide pour Le Pape, Le Pendu et Le Diable', () => {
    for (const key of ['role.hierophant', 'role.hangedMan', 'role.devil']) {
      expect(ROLE_TEXTS.fr[key], `${key} FR`).toBeTruthy();
      expect(ROLE_TEXTS.en[key], `${key} EN`).toBeTruthy();
    }
  });

  it('donne un gestionnaire de nuit à chaque rôle nocturne, et à eux seuls', () => {
    for (const id of ROLE_IDS) {
      expect(HANDLERS[id].night !== undefined, id).toBe(ROLES[id].nightPriority !== undefined);
    }
    expect(HANDLERS.TOWER.onDeath).toBeDefined();
  });

  it("range L'Impératrice, Le Chariot et La Force dans le village, un exemplaire au plus", () => {
    for (const id of ['EMPRESS', 'CHARIOT', 'STRENGTH'] as const) {
      expect(ROLES[id].camp, id).toBe('village');
      expect(ROLES[id].maxCount, id).toBe(1);
      expect(ROLES[id].knowsAllies, id).toBe(false);
    }
  });

  it("donne à L'Impératrice une action de nuit, et une résistance innée au Chariot et à La Force", () => {
    expect(HANDLERS.EMPRESS.night).toBeDefined();
    expect(HANDLERS.EMPRESS.onAttacked).toBeUndefined();
    for (const id of ['CHARIOT', 'STRENGTH'] as const) {
      expect(HANDLERS[id].onAttacked, id).toBeTypeOf('function');
      expect(HANDLERS[id].night, id).toBeUndefined();
      expect(ROLES[id].nightPriority, id).toBeUndefined();
    }
  });

  it("range La Justice, L'Étoile et Le Monde dans le village, un exemplaire au plus", () => {
    for (const id of ['JUSTICE', 'STAR', 'WORLD'] as const) {
      expect(ROLES[id].camp, id).toBe('village');
      expect(ROLES[id].maxCount, id).toBe(1);
      expect(ROLES[id].nightPriority, id).toBeUndefined();
      expect(ROLES[id].knowsAllies, id).toBe(false);
    }
    expect(HANDLERS.WORLD.onSetup).toBeTypeOf('function');
    expect(HANDLERS.JUSTICE.onWitness).toBeTypeOf('function');
    expect(HANDLERS.STAR.onDeath).toBeDefined();
  });

  it("range L'Empereur, Tempérance et Le Soleil dans le village, avec leurs crochets", () => {
    for (const id of ['EMPEROR', 'TEMPERANCE', 'SUN'] as const) {
      expect(ROLES[id].camp, id).toBe('village');
      expect(ROLES[id].maxCount, id).toBe(1);
      expect(ROLES[id].knowsAllies, id).toBe(false);
    }
    expect(ROLES.EMPEROR.voteWeight).toBe(2);
    expect(HANDLERS.EMPEROR.onSetup).toBeTypeOf('function');
    expect(HANDLERS.TEMPERANCE.day).toBeDefined();
    expect(HANDLERS.TEMPERANCE.intercept).toBeTypeOf('function');
    expect(HANDLERS.SUN.night).toBeDefined();
    expect(HANDLERS.SUN.intercept).toBeTypeOf('function');
  });

  it("a un texte FR et EN non vide pour L'Empereur, Tempérance et Le Soleil", () => {
    for (const key of ['role.emperor', 'role.temperance', 'role.sun']) {
      expect(ROLE_TEXTS.fr[key], `${key} FR`).toBeTruthy();
      expect(ROLE_TEXTS.en[key], `${key} EN`).toBeTruthy();
    }
  });

  it('a un texte FR et EN pour les trois nouveaux rôles', () => {
    for (const key of ['role.empress', 'role.chariot', 'role.strength']) {
      expect(ROLE_TEXTS.fr[key], `${key} FR`).toBeTruthy();
      expect(ROLE_TEXTS.en[key], `${key} EN`).toBeTruthy();
    }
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
