// Garde-fou de test uniquement : le code du client, lui, n'importe jamais HANDLERS.
// eslint-disable-next-line no-restricted-imports
import { HANDLERS, ROLE_IDS, type PlayerView, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import {
  ROLE_FORMS,
  type ActionForm,
  type ActionOption,
  VOTE_FORM,
  blockedTarget,
  buildAction,
  candidates,
  currentPrompt,
  dayAction,
  dayPower,
  isOptionSpent,
  isSelectionComplete,
  isSpent,
  passAction,
} from './actionForms.js';
import { makeView, viewAs } from './fixtures.js';

type Expected = {
  slot: 'night' | 'death' | 'day';
  min: number;
  max: number;
  self?: boolean;
  pool?: 'alive' | 'dead';
  options?: readonly ActionOption[];
  repeatKey?: string;
  spentKey?: string;
  optionSpentKeys?: Partial<Record<ActionOption, string>>;
  sameRole?: boolean;
};

const EXPECTED: Readonly<Partial<Record<RoleId, Expected>>> = {
  MAGICIAN: { slot: 'night', min: 0, max: 1, self: true, repeatKey: 'lastVeiled' },
  PRIESTESS: { slot: 'night', min: 1, max: 1 },
  EMPRESS: { slot: 'night', min: 0, max: 1, self: true, repeatKey: 'lastProtected' },
  HIEROPHANT: { slot: 'night', min: 0, max: 1, spentKey: 'conversionUsed' },
  LOVERS: { slot: 'night', min: 2, max: 2, self: true },
  HERMIT: { slot: 'night', min: 0, max: 0, options: ['peek'] },
  FORTUNE: { slot: 'night', min: 0, max: 1 },
  DEATH: {
    slot: 'night',
    min: 0,
    max: 1,
    options: ['save'],
    spentKey: 'poisonUsed',
    optionSpentKeys: { save: 'healUsed' },
  },
  TEMPERANCE: {
    slot: 'day',
    min: 0,
    max: 0,
    options: ['annul'],
    optionSpentKeys: { annul: 'annulUsed' },
  },
  DEVIL: { slot: 'night', min: 0, max: 1 },
  TOWER: { slot: 'death', min: 0, max: 1 },
  STAR: { slot: 'death', min: 0, max: 1 },
  MOON: { slot: 'night', min: 0, max: 1, sameRole: true },
  SUN: { slot: 'night', min: 0, max: 1, repeatKey: 'lit' },
  JUDGEMENT: { slot: 'night', min: 0, max: 1, pool: 'dead', spentKey: 'revivalUsed' },
};

describe('ROLE_FORMS', () => {
  it('couvre les 22 rôles', () => {
    expect(ROLE_IDS).toHaveLength(22);
    expect(Object.keys(ROLE_FORMS).sort()).toEqual([...ROLE_IDS].sort());
  });

  it('garde-fou : chaque formulaire existe si et seulement si le gestionnaire existe', () => {
    for (const role of ROLE_IDS) {
      const forms = ROLE_FORMS[role];
      expect(forms.night !== null, `${role} : nuit`).toBe(HANDLERS[role].night !== undefined);
      expect(forms.death !== null, `${role} : mort`).toBe(HANDLERS[role].onDeath !== undefined);
      expect(forms.day !== null, `${role} : jour`).toBe(HANDLERS[role].day !== undefined);
      for (const f of [forms.night, forms.death, forms.day]) {
        if (f !== null) expect(f.canPass, role).toBe(f.minTargets === 0);
      }
    }
  });

  it('reprend rôle par rôle les valeurs de handlers.ts', () => {
    for (const role of ROLE_IDS) {
      const exp = EXPECTED[role];
      const forms = ROLE_FORMS[role];
      if (exp === undefined) {
        expect(forms, role).toEqual({ night: null, death: null, day: null });
        continue;
      }
      const others = (['night', 'death', 'day'] as const).filter((k) => k !== exp.slot);
      for (const k of others) expect(forms[k], `${role}.${k}`).toBeNull();
      const f = forms[exp.slot];
      expect(f, role).toEqual({
        minTargets: exp.min,
        maxTargets: exp.max,
        options: exp.options ?? [],
        allowSelf: exp.self ?? false,
        canPass: exp.min === 0,
        excludeSameRole: exp.sameRole ?? false,
        pool: exp.pool ?? 'alive',
        ...(exp.repeatKey === undefined ? {} : { repeatKey: exp.repeatKey }),
        ...(exp.spentKey === undefined ? {} : { spentKey: exp.spentKey }),
        ...(exp.optionSpentKeys === undefined ? {} : { optionSpentKeys: exp.optionSpentKeys }),
      });
    }
  });

  it('les sept rôles passifs n’ont aucun formulaire', () => {
    for (const role of [
      'FOOL',
      'EMPEROR',
      'CHARIOT',
      'JUSTICE',
      'STRENGTH',
      'HANGED_MAN',
      'WORLD',
    ] as const) {
      expect(ROLE_FORMS[role]).toEqual({ night: null, death: null, day: null });
    }
  });
});

describe('arcanes ajoutés', () => {
  it('chaque rôle a une entrée', () => {
    for (const role of ROLE_IDS) expect(ROLE_FORMS[role], role).toBeDefined();
  });
  it('rôles sans pouvoir actif : aucune invite la nuit', () => {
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
  it('Le Jugement : un mort au plus, passer permis', () => {
    const prompt = currentPrompt(viewAs('JUDGEMENT', { phase: 'night', yourTurn: true }));
    expect(prompt?.kind).toBe('night');
    expect(prompt?.form).toMatchObject({ maxTargets: 1, canPass: true, pool: 'dead' });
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

describe('candidats, réserve et gardes', () => {
  const rs = (roleState: Record<string, unknown>): PlayerView =>
    viewAs('JUDGEMENT', {
      you: { id: 'p1', role: 'JUDGEMENT', alive: true, roleState },
      players: [
        { id: 'p1', alive: true, role: 'JUDGEMENT', camp: null },
        { id: 'p2', alive: true, role: null, camp: null },
        { id: 'p3', alive: false, role: null, camp: null },
        { id: 'p4', alive: false, role: null, camp: null },
      ],
    });
  const judgement = ROLE_FORMS.JUDGEMENT.night as ActionForm;
  const death = ROLE_FORMS.DEATH.night as ActionForm;

  it('pool dead : les morts seulement', () => {
    expect(candidates(rs({}), judgement)).toEqual(['p3', 'p4']);
  });
  it('pool dead : soi mort est exclu', () => {
    const v = viewAs('JUDGEMENT', {
      you: { id: 'p3', role: 'JUDGEMENT', alive: false, roleState: {} },
      players: [
        { id: 'p2', alive: true, role: null, camp: null },
        { id: 'p3', alive: false, role: 'JUDGEMENT', camp: null },
        { id: 'p4', alive: false, role: null, camp: null },
      ],
    });
    expect(candidates(v, judgement)).toEqual(['p4']);
  });
  it('blockedTarget', () => {
    const empress = ROLE_FORMS.EMPRESS.night as ActionForm;
    expect(blockedTarget(rs({ lastProtected: 'p2' }), empress)).toBe('p2');
    expect(blockedTarget(rs({ lastProtected: null }), empress)).toBeNull();
    expect(blockedTarget(rs({}), empress)).toBeNull();
    expect(blockedTarget(rs({ lastProtected: 'p2' }), judgement)).toBeNull();
  });
  it('isSpent', () => {
    expect(isSpent(rs({ revivalUsed: true }), judgement)).toBe(true);
    expect(isSpent(rs({ revivalUsed: false }), judgement)).toBe(false);
    expect(isSpent(rs({}), judgement)).toBe(false);
    expect(isSpent(rs({ revivalUsed: true }), ROLE_FORMS.PRIESTESS.night as ActionForm)).toBe(
      false,
    );
  });
  it('isOptionSpent', () => {
    expect(isOptionSpent(rs({ healUsed: true }), death, 'save')).toBe(true);
    expect(isOptionSpent(rs({ poisonUsed: true }), death, 'save')).toBe(false);
    expect(isOptionSpent(rs({ healUsed: true }), death, 'peek')).toBe(false);
    expect(isSpent(rs({ poisonUsed: true }), death)).toBe(true);
  });
});

describe('dayPower', () => {
  const temperance = (o: Partial<PlayerView> & { alive?: boolean } = {}): PlayerView =>
    viewAs('TEMPERANCE', {
      phase: 'day',
      you: { id: 'p1', role: 'TEMPERANCE', alive: o.alive ?? true, roleState: {} },
      ...(o.phase === undefined ? {} : { phase: o.phase }),
    });
  it('vivant, de jour : le formulaire du rôle', () => {
    expect(dayPower(temperance())).toBe(ROLE_FORMS.TEMPERANCE.day);
  });
  it('mort, de nuit ou sans pouvoir de jour : rien', () => {
    expect(dayPower(temperance({ alive: false }))).toBeNull();
    expect(dayPower(temperance({ phase: 'night' }))).toBeNull();
    expect(dayPower(viewAs('PRIESTESS', { phase: 'day' }))).toBeNull();
  });
  it('le jour rend toujours le vote', () => {
    expect(currentPrompt(temperance())?.kind).toBe('vote');
  });
  it('dayAction : les options seules, sans cible', () => {
    expect(dayAction(ROLE_FORMS.TEMPERANCE.day as ActionForm)).toEqual({
      kind: 'day',
      targets: [],
      options: ['annul'],
    });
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
