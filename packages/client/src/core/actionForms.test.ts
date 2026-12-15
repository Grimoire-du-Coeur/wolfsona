// Garde-fou de test uniquement : le code du client, lui, n'importe jamais HANDLERS.
// eslint-disable-next-line no-restricted-imports
import { HANDLERS, ROLES, ROLE_IDS } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import {
  ROLE_FORMS,
  VOTE_FORM,
  buildAction,
  candidates,
  currentPrompt,
  isSelectionComplete,
  passAction,
} from './actionForms.js';
import { makeView, viewAs } from './fixtures.js';

describe('ROLE_FORMS', () => {
  it('couvre chaque rôle, et seulement ceux qui agissent la nuit ont une action de nuit', () => {
    expect(Object.keys(ROLE_FORMS).sort()).toEqual([...ROLE_IDS].sort());
    for (const role of ROLE_IDS) {
      expect(ROLE_FORMS[role].night !== null).toBe(ROLES[role].nightPriority !== undefined);
    }
  });

  it('reste aligné sur le registre et les gestionnaires de shared (garde-fou)', () => {
    expect(Object.keys(ROLE_FORMS).sort()).toEqual(Object.keys(ROLES).sort());
    expect(Object.keys(HANDLERS).sort()).toEqual(Object.keys(ROLES).sort());
    for (const role of ROLE_IDS) {
      const hasNightStep =
        ROLES[role].nightPriority !== undefined || HANDLERS[role].night !== undefined;
      expect(ROLE_FORMS[role].night !== null, `${role} : nuit`).toBe(hasNightStep);
      expect(ROLE_FORMS[role].death !== null, `${role} : mort`).toBe(
        HANDLERS[role].onDeath !== undefined,
      );
    }
  });

  it('passer n’est permis que si zéro cible est acceptée (C3)', () => {
    for (const role of ROLE_IDS) {
      for (const form of [ROLE_FORMS[role].night, ROLE_FORMS[role].death]) {
        if (form !== null) expect(form.canPass).toBe(form.minTargets === 0);
      }
    }
    expect(ROLE_FORMS.PRIESTESS.night?.canPass).toBe(false);
    expect(ROLE_FORMS.LOVERS.night?.canPass).toBe(false);
    for (const role of ['MOON', 'HERMIT', 'DEATH'] as const) {
      expect(ROLE_FORMS[role].night?.canPass).toBe(true);
    }
    expect(ROLE_FORMS.TOWER.death?.canPass).toBe(true);
  });

  it('reprend les valeurs des gestionnaires', () => {
    expect(ROLE_FORMS.PRIESTESS.night).toMatchObject({
      minTargets: 1,
      maxTargets: 1,
      allowSelf: false,
    });
    expect(ROLE_FORMS.LOVERS.night).toMatchObject({
      minTargets: 2,
      maxTargets: 2,
      allowSelf: true,
    });
    expect(ROLE_FORMS.HERMIT.night).toMatchObject({ maxTargets: 0, options: ['peek'] });
    expect(ROLE_FORMS.DEATH.night).toMatchObject({ maxTargets: 1, options: ['save'] });
    expect(ROLE_FORMS.MOON.night).toMatchObject({ maxTargets: 1, options: [] });
    expect(ROLE_FORMS.TOWER.death).toMatchObject({ maxTargets: 1 });
    expect(ROLE_FORMS.FOOL).toEqual({ night: null, death: null });
  });
});

describe('arcanes ajoutés', () => {
  it('chaque rôle a une entrée', () => {
    for (const role of ROLE_IDS) expect(ROLE_FORMS[role], role).toBeDefined();
  });
  it('rôles sans pouvoir actif : aucun formulaire', () => {
    for (const role of [
      'EMPEROR',
      'CHARIOT',
      'JUSTICE',
      'STRENGTH',
      'HANGED_MAN',
      'WORLD',
      'TEMPERANCE',
    ] as const) {
      expect(ROLE_FORMS[role], role).toEqual({ night: null, death: null });
    }
    expect(currentPrompt(viewAs('EMPEROR', { phase: 'night', yourTurn: true }))).toBeNull();
    expect(currentPrompt(viewAs('TEMPERANCE', { phase: 'night', yourTurn: true }))).toBeNull();
  });
  it('rôles de nuit à 0..1 cible : un formulaire nuit, passer permis', () => {
    for (const role of ['MAGICIAN', 'EMPRESS', 'HIEROPHANT', 'FORTUNE', 'DEVIL', 'SUN'] as const) {
      const prompt = currentPrompt(viewAs(role, { phase: 'night', yourTurn: true }));
      expect(prompt?.kind, role).toBe('night');
      expect(prompt?.form).toMatchObject({ minTargets: 0, maxTargets: 1, canPass: true });
    }
  });
  it('Le Magicien et L’Impératrice peuvent se viser, pas les autres', () => {
    const view = makeView();
    for (const role of ['MAGICIAN', 'EMPRESS'] as const) {
      const form = ROLE_FORMS[role].night;
      expect(form && candidates(view, form), role).toEqual(['p1', 'p2']);
    }
    for (const role of ['HIEROPHANT', 'FORTUNE', 'DEVIL', 'SUN'] as const) {
      const form = ROLE_FORMS[role].night;
      expect(form && candidates(view, form), role).toEqual(['p2']);
    }
  });
  it('L’Étoile agit au dernier souffle', () => {
    expect(ROLE_FORMS.STAR.night).toBeNull();
    const prompt = currentPrompt(viewAs('STAR', { phase: 'deathTriggers', yourTurn: true }));
    expect(prompt?.kind).toBe('deathAction');
    expect(prompt?.form).toMatchObject({ maxTargets: 1, canPass: true });
  });
  it('Le Jugement : valider ou passer, sans cible listée', () => {
    const prompt = currentPrompt(viewAs('JUDGEMENT', { phase: 'night', yourTurn: true }));
    expect(prompt?.kind).toBe('night');
    expect(prompt?.form).toMatchObject({ maxTargets: 0, canPass: true });
  });
});

describe('currentPrompt', () => {
  it('nuit : le formulaire du rôle quand c’est son tour', () => {
    const view = viewAs('PRIESTESS', { phase: 'night', yourTurn: true });
    expect(currentPrompt(view)).toEqual({ kind: 'night', form: ROLE_FORMS.PRIESTESS.night });
    expect(currentPrompt(viewAs('FOOL', { phase: 'night', yourTurn: true }))).toBeNull();
    expect(currentPrompt(viewAs('PRIESTESS', { phase: 'night', yourTurn: false }))).toBeNull();
  });

  it('jour : vote', () => {
    expect(currentPrompt(makeView({ phase: 'day', yourTurn: true }))).toEqual({
      kind: 'vote',
      form: VOTE_FORM,
    });
  });

  it('dernier souffle : seulement La Tour', () => {
    expect(currentPrompt(viewAs('TOWER', { phase: 'deathTriggers', yourTurn: true }))?.kind).toBe(
      'deathAction',
    );
    expect(currentPrompt(viewAs('FOOL', { phase: 'deathTriggers', yourTurn: true }))).toBeNull();
  });

  it('fin de partie : rien', () => {
    expect(currentPrompt(makeView({ phase: 'ended', yourTurn: true }))).toBeNull();
  });
});

describe('candidats (C1)', () => {
  const view = makeView();
  it('vivants, soi exclu', () => {
    expect(candidates(view, VOTE_FORM)).toEqual(['p2']);
  });
  it('soi inclus pour Les Amoureux', () => {
    const lovers = ROLE_FORMS.LOVERS.night;
    expect(lovers && candidates(view, lovers)).toEqual(['p1', 'p2']);
  });
  it('un rôle à cible unique : vivants, soi exclu, alliés du même rôle conservés', () => {
    const priestess = ROLE_FORMS.PRIESTESS.night;
    const v = viewAs('PRIESTESS', {
      players: [
        { id: 'p1', alive: true, role: 'PRIESTESS', camp: null },
        { id: 'p2', alive: true, role: 'PRIESTESS', camp: null },
        { id: 'p3', alive: true, role: null, camp: null },
        { id: 'p4', alive: false, role: null, camp: null },
      ],
    });
    expect(priestess && candidates(v, priestess)).toEqual(['p2', 'p3']);
  });
  it('loups : l’allié du même rôle n’est pas proposé, les autres vivants le sont', () => {
    const moon = ROLE_FORMS.MOON.night;
    const v = viewAs('MOON', {
      players: [
        { id: 'p1', alive: true, role: 'MOON', camp: null },
        { id: 'p2', alive: true, role: 'MOON', camp: null },
        { id: 'p3', alive: true, role: null, camp: null },
        { id: 'p4', alive: true, role: null, camp: null },
        { id: 'p5', alive: false, role: null, camp: null },
      ],
    });
    expect(moon && candidates(v, moon)).toEqual(['p3', 'p4']);
  });
  it('excludeSameRole n’est vrai que pour la nuit des loups', () => {
    for (const role of ROLE_IDS) {
      for (const slot of ['night', 'death'] as const) {
        const form = ROLE_FORMS[role][slot];
        if (form === null) continue;
        expect(form.excludeSameRole, `${role}.${slot}`).toBe(role === 'MOON' && slot === 'night');
      }
    }
    expect(VOTE_FORM.excludeSameRole).toBe(false);
  });
});

describe('actions', () => {
  it('passer = aucune cible, aucune option', () => {
    expect(passAction('night')).toEqual({ kind: 'night', targets: [], options: [] });
    expect(passAction('deathAction')).toEqual({ kind: 'deathAction', targets: [] });
    expect(passAction('vote')).toEqual({ kind: 'vote', target: null });
  });

  it('construit chaque sorte d’action', () => {
    expect(buildAction('night', ['p2'], ['save'])).toEqual({
      kind: 'night',
      targets: ['p2'],
      options: ['save'],
    });
    expect(buildAction('night', [])).toEqual({ kind: 'night', targets: [], options: [] });
    expect(buildAction('deathAction', ['p2'])).toEqual({ kind: 'deathAction', targets: ['p2'] });
    expect(buildAction('vote', ['p2'])).toEqual({ kind: 'vote', target: 'p2' });
    expect(buildAction('vote', [])).toEqual({ kind: 'vote', target: null });
  });

  it('isSelectionComplete', () => {
    const lovers = ROLE_FORMS.LOVERS.night;
    if (lovers === null) throw new Error('Les Amoureux ont une action de nuit');
    expect(isSelectionComplete(lovers, 1)).toBe(false);
    expect(isSelectionComplete(lovers, 2)).toBe(true);
    expect(isSelectionComplete(lovers, 3)).toBe(false);
  });
});
