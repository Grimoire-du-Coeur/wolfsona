// Le test compare l'aide d'action aux gestionnaires du moteur (jamais appelés).
// eslint-disable-next-line no-restricted-imports
import { ARCANA, HANDLERS, ROLES, ROLE_IDS, ROLE_TEXTS } from '@wolfsona/shared';
import type { DeathCause, GameEvent } from '@wolfsona/shared';
import type { ActionOption } from '../actionForms.js';
import { KNOWN_PROTOCOL_CODES, SERVER_ERROR_CODES } from '@wolfsona/protocol';
import { describe, expect, it } from 'vitest';
import { makeLobby } from '../fixtures.js';
import type { StoragePort } from '../ports.js';
import { en } from './en.js';
import { fr } from './fr.js';
import {
  ACTION_HELP_KEYS,
  CAMP_KEYS,
  CAUSE_KEYS,
  CHANNEL_KEYS,
  CONNECTION_KEYS,
  CONNECTION_NOTICE_KEYS,
  ERROR_KEYS,
  EVENT_KEYS,
  LOCALES,
  LOCALE_STORAGE_KEY,
  OPTION_KEYS,
  PHASE_KEYS,
  POWER_STATUS_KEYS,
  WINNER_KEYS,
  detectLocale,
  errorMessage,
  formatDawnDeath,
  formatDuration,
  formatEvent,
  loadLocale,
  roleDescription,
  roleName,
  saveLocale,
  t,
  type MessageKey,
} from './i18n.js';

const memory = (
  initial: Record<string, string> = {},
): StoragePort & { data: Map<string, string> } => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};

const SAMPLES: Record<GameEvent['kind'], GameEvent> = {
  phaseStarted: { kind: 'phaseStarted', phase: 'night', round: 1 },
  death: { kind: 'death', player: 'p2', role: 'MOON', cause: 'night' },
  noElimination: { kind: 'noElimination' },
  inspection: { kind: 'inspection', target: 'p2', camp: 'wolves' },
  revived: { kind: 'revived', player: 'p2' },
  fortune: { kind: 'fortune', power: 'SUN' },
  linked: { kind: 'linked', players: ['p1', 'p2'] },
  bonded: { kind: 'bonded', partner: 'p2', partnerRole: 'LOVERS' },
  attackSurvived: { kind: 'attackSurvived', player: 'p1' },
  glimpse: { kind: 'glimpse', player: 'p3' },
  wolvesChoice: { kind: 'wolvesChoice', target: 'p2' },
  composition: { kind: 'composition', roles: ['MOON', 'FOOL', 'MOON'] },
  verdict: { kind: 'verdict', player: 'p2', just: true, wolfVote: false },
  roleRevealed: { kind: 'roleRevealed', player: 'p2', role: 'EMPEROR' },
  converted: { kind: 'converted', camp: 'village' },
  sentenceLifted: { kind: 'sentenceLifted', player: 'p2' },
  gameOver: { kind: 'gameOver', winner: 'hangedMan' },
};

describe('tables', () => {
  it('FR et EN ont exactement les mêmes clés, sans valeur vide', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const locale of LOCALES) {
      const table: Record<string, string> = locale === 'fr' ? fr : en;
      for (const [key, value] of Object.entries(table)) {
        expect(value.trim(), `${locale} ${key}`).not.toBe('');
      }
    }
  });

  it('les paramètres {…} sont les mêmes en FR et en EN', () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(fr) as MessageKey[]) {
      expect(params(en[key]), key).toEqual(params(fr[key]));
    }
  });

  it('traduit chaque code du protocole, plus les codes locaux (HTTP et réseau)', () => {
    const codes = [
      ...KNOWN_PROTOCOL_CODES,
      'METHOD_NOT_ALLOWED',
      'NOT_FOUND',
      'FORBIDDEN',
      'RATE_LIMITED',
      'NETWORK',
    ];
    for (const code of codes) {
      for (const locale of LOCALES) {
        expect(errorMessage(locale, code), `${locale} ${code}`).not.toBe(
          t(locale, 'error.unknown'),
        );
      }
    }
  });

  it('ERROR_KEYS couvre exactement les codes du protocole et les codes locaux', () => {
    const expected = [
      ...KNOWN_PROTOCOL_CODES,
      'METHOD_NOT_ALLOWED',
      'NOT_FOUND',
      'FORBIDDEN',
      'RATE_LIMITED',
      'NETWORK',
    ];
    expect(Object.keys(ERROR_KEYS).sort()).toEqual([...expected].sort());
    for (const code of SERVER_ERROR_CODES) {
      expect(fr[ERROR_KEYS[code]], code).toBeTruthy();
      expect(en[ERROR_KEYS[code]], code).toBeTruthy();
    }
  });

  it('textes de révélation, d’aube et de connexion présents en FR et EN', () => {
    const keys: MessageKey[] = [
      'reveal.title',
      'reveal.ack',
      'dawn.title',
      'dawn.nobody',
      'dawn.death',
      'connection.sendImpossible',
      ...Object.values(CONNECTION_NOTICE_KEYS),
    ];
    for (const key of keys) {
      expect(fr[key], key).toBeTruthy();
      expect(en[key], key).toBeTruthy();
    }
    expect(t('en', 'reveal.ack')).toBe('Got it');
    expect(t('fr', 'reveal.ack')).toBe('J’ai compris');
  });

  it('chaque membre de chaque union est traduit', () => {
    const causes: DeathCause[] = ['night', 'vote', 'grief', 'ability'];
    const keys: MessageKey[] = [
      ...Object.keys(SAMPLES).map((k) => EVENT_KEYS[k as GameEvent['kind']]),
      ...causes.map((k) => CAUSE_KEYS[k]),
      ...Object.values(WINNER_KEYS),
      ...Object.values(CAMP_KEYS),
      ...Object.values(PHASE_KEYS),
      ...Object.values(CHANNEL_KEYS),
      ...Object.values(OPTION_KEYS),
      ...Object.values(CONNECTION_KEYS),
      ...Object.values(POWER_STATUS_KEYS),
      ...Object.values(ERROR_KEYS),
    ];
    expect(Object.keys(PHASE_KEYS).sort()).toEqual(['day', 'deathTriggers', 'ended', 'night']);
    expect(Object.keys(CHANNEL_KEYS).sort()).toEqual(['dead', 'public', 'wolves']);
    expect(Object.keys(OPTION_KEYS).sort()).toEqual(['annul', 'peek', 'save']);
    expect(Object.keys(CONNECTION_KEYS).sort()).toEqual(['connected', 'offline', 'reconnecting']);
    for (const key of keys) {
      expect(fr[key]).not.toBe('');
      expect(en[key]).not.toBe('');
    }
  });

  it('chaque événement, rôle, camp, vainqueur et option donne un texte complet', () => {
    const lobby = makeLobby();
    const texts: string[] = [];
    for (const locale of LOCALES) {
      for (const event of Object.values(SAMPLES)) {
        texts.push(formatEvent(locale, event, lobby, 'p1'));
        texts.push(formatEvent(locale, event, lobby, null));
      }
      for (const role of ROLE_IDS) {
        texts.push(roleName(locale, role), roleDescription(locale, role));
        const help = ACTION_HELP_KEYS[role];
        const handler = HANDLERS[role];
        const acts =
          handler.night !== undefined || handler.onDeath !== undefined || handler.day !== undefined;
        expect(help !== null, `${locale} ${role}`).toBe(acts);
        if (help !== null) texts.push(t(locale, help));
      }
      for (const key of Object.values(CAMP_KEYS)) texts.push(t(locale, key));
      for (const key of Object.values(WINNER_KEYS)) texts.push(t(locale, key));
      const options: ActionOption[] = ['peek', 'save', 'annul'];
      for (const option of options) texts.push(t(locale, OPTION_KEYS[option]));
    }
    for (const text of texts) {
      expect(text.trim()).not.toBe('');
      expect(text).not.toMatch(/\{\w+\}/);
    }
  });

  it('les clés d’interface du socle existent en FR et en EN avec les mêmes paramètres', () => {
    const keys: MessageKey[] = [
      'player.public',
      'player.converted',
      'player.revived',
      'game.yourCamp',
      'game.doubleVote',
      'game.voteWeightNote',
      'game.weightedCount',
      'game.pickDead',
      'game.noDead',
      'game.targetRepeat',
      'game.powerLabel',
      'game.powerLine',
      'game.powerReady',
      'game.powerSpent',
      'game.powerDeclared',
      'game.dayPowerTitle',
      'game.dayPowerAction',
      'game.dayPowerDeclaredNote',
      'dawn.revived',
      'end.soloWinner',
      'end.camp',
    ];
    for (const key of keys) {
      expect(fr[key], key).toBeTruthy();
      expect(en[key], key).toBeTruthy();
    }
    expect(t('fr', 'end.soloWinner', { player: 'Alice', role: 'Le Pendu' })).toBe(
      'Alice gagne seul : Le Pendu.',
    );
  });
});

describe('t', () => {
  it('interpole et laisse un paramètre absent tel quel', () => {
    expect(t('fr', 'lobby.title', { code: 'ABCDE' })).toBe('Salle ABCDE');
    expect(t('en', 'game.round', { round: 3 })).toBe('Round 3');
    expect(t('en', 'game.round', {})).toBe('Round {round}');
    expect(t('en', 'game.round')).toBe('Round {round}');
    expect(t('fr', 'game.powerLine', { status: 'x' })).toBe('Pouvoir\u00a0: x');
    expect(t('en', 'game.powerLine', { status: 'x' })).toBe('Power: x');
  });

  it('libellé générique pour un code inconnu', () => {
    expect(errorMessage('fr', 'CODE_DU_FUTUR')).toBe(fr['error.unknown']);
    expect(errorMessage('en', 'constructor')).toBe(en['error.unknown']);
  });
});

describe('rôles', () => {
  it('noms depuis ARCANA et descriptions depuis ROLE_TEXTS', () => {
    for (const role of ROLE_IDS) {
      for (const locale of LOCALES) {
        expect(roleName(locale, role)).toBe(ARCANA[ROLES[role].arcana][locale]);
        expect(roleDescription(locale, role)).toBe(ROLE_TEXTS[locale][ROLES[role].i18nKey]);
        expect(roleDescription(locale, role)).not.toBe('');
        expect(roleName(locale, role)).not.toBe('');
      }
    }
  });
});

describe('formatDawnDeath', () => {
  it('nomme le joueur, son arcane et la cause dans les deux langues', () => {
    const lobby = makeLobby();
    const death = { player: 'p2', role: 'MOON', cause: 'night' } as const;
    expect(formatDawnDeath('fr', death, lobby)).toBe(
      `Bob est mort : ${roleName('fr', 'MOON')}, mort pendant la nuit.`,
    );
    expect(formatDawnDeath('en', death, lobby)).toContain('Bob died');
    expect(formatDawnDeath('fr', { ...death, player: 'zz' }, lobby)).toContain('un joueur inconnu');
  });
});

describe('formatEvent', () => {
  const lobby = makeLobby();
  const f = (event: GameEvent, locale: 'fr' | 'en' = 'fr', self: string | null = 'p1') =>
    formatEvent(locale, event, lobby, self);

  it('phrase chaque événement avec les pseudos du lobby', () => {
    expect(f({ kind: 'phaseStarted', phase: 'night', round: 2 })).toBe('Nuit 2 commence.');
    expect(f({ kind: 'death', player: 'p2', role: 'MOON', cause: 'vote' })).toBe(
      'Bob est mort (éliminé par le vote) : La Lune.',
    );
    expect(f({ kind: 'noElimination' })).toBe('Personne n’est éliminé.');
    expect(f({ kind: 'inspection', target: 'p2', camp: 'wolves' })).toBe(
      'Bob paraît du camp loups.',
    );
    expect(f({ kind: 'linked', players: ['p1', 'p2'] })).toBe('Tu as lié Alice et Bob.');
    expect(f({ kind: 'bonded', partner: 'p2', partnerRole: 'LOVERS' })).toBe(
      'Tu es lié à Bob, qui est Les Amoureux.',
    );
    expect(f({ kind: 'glimpse', player: 'p3' })).toBe('Tu aperçois Chloé parmi les loups.');
    expect(f({ kind: 'wolvesChoice', target: 'p2' })).toBe('Les loups ont désigné Bob.');
    expect(f({ kind: 'wolvesChoice', target: null })).toBe('Les loups n’ont désigné personne.');
    expect(f({ kind: 'gameOver', winner: 'wolves' })).toBe('Fin de la partie : les loups.');
  });

  it('phrase les événements des arcanes en français', () => {
    expect(f({ kind: 'revived', player: 'p2' })).toBe('Bob revient à la vie.');
    expect(f({ kind: 'fortune', power: 'MOON' })).toBe(
      `Le sort a activé un pouvoir : ${roleName('fr', 'MOON')}.`,
    );
    expect(f({ kind: 'attackSurvived', player: 'p2' })).toBe('Bob a résisté à l’attaque.');
    expect(f({ kind: 'attackSurvived', player: 'p1' })).toBe('Tu as survécu à une attaque.');
    expect(f({ kind: 'composition', roles: ['MOON', 'HERMIT'] })).toBe(
      `Arcanes en jeu : ${roleName('fr', 'MOON')}, ${roleName('fr', 'HERMIT')}.`,
    );
    expect(f({ kind: 'roleRevealed', player: 'p2', role: 'HERMIT' })).toBe(
      `Arcane révélé pour Bob : ${roleName('fr', 'HERMIT')}.`,
    );
    expect(f({ kind: 'converted', camp: 'village' })).toBe('Ton camp est désormais : village.');
    expect(f({ kind: 'sentenceLifted', player: 'p2' })).toBe('La sentence contre Bob est levée.');
  });

  it('phrase les événements des arcanes en anglais', () => {
    expect(f({ kind: 'revived', player: 'p2' }, 'en')).toBe('Bob comes back to life.');
    expect(f({ kind: 'fortune', power: 'MOON' }, 'en')).toBe(
      `Chance triggered the power of ${roleName('en', 'MOON')}.`,
    );
    expect(f({ kind: 'attackSurvived', player: 'p2' }, 'en')).toBe('Bob withstood the attack.');
    expect(f({ kind: 'attackSurvived', player: 'p1' }, 'en')).toBe('You survived an attack.');
    expect(f({ kind: 'composition', roles: ['MOON'] }, 'en')).toBe(
      `Arcana in play: ${roleName('en', 'MOON')}.`,
    );
    expect(f({ kind: 'roleRevealed', player: 'p2', role: 'HERMIT' }, 'en')).toBe(
      `Bob’s arcanum is revealed: ${roleName('en', 'HERMIT')}.`,
    );
    expect(f({ kind: 'converted', camp: 'village' }, 'en')).toContain('Your side is now');
    expect(f({ kind: 'sentenceLifted', player: 'p2' }, 'en')).toBe(
      'The sentence against Bob is lifted.',
    );
  });

  it('verdict : juste ou injuste, avec ou sans vote de loup', () => {
    for (const locale of ['fr', 'en'] as const) {
      const just = t(locale, 'event.verdictJust', { player: 'Bob' });
      const unjust = t(locale, 'event.verdictUnjust', { player: 'Bob' });
      const yes = t(locale, 'event.verdictWolfYes');
      const no = t(locale, 'event.verdictWolfNo');
      const v = (isJust: boolean, wolfVote: boolean) =>
        f({ kind: 'verdict', player: 'p2', just: isJust, wolfVote }, locale);
      expect(v(true, true)).toBe(`${just} ${yes}`);
      expect(v(true, false)).toBe(`${just} ${no}`);
      expect(v(false, true)).toBe(`${unjust} ${yes}`);
      expect(v(false, false)).toBe(`${unjust} ${no}`);
    }
  });

  it('la composition regroupe les doublons (×2)', () => {
    expect(f({ kind: 'composition', roles: ['MOON', 'MOON', 'HERMIT'] })).toBe(
      `Arcanes en jeu : ${roleName('fr', 'MOON')} ×2, ${roleName('fr', 'HERMIT')}.`,
    );
    expect(f({ kind: 'composition', roles: ['MOON', 'MOON'] }, 'en')).toContain(
      `${roleName('en', 'MOON')} ×2`,
    );
  });

  it('la composition garde l’ordre reçu', () => {
    expect(f({ kind: 'composition', roles: ['FOOL', 'MOON'] })).toBe(
      `Arcanes en jeu : ${roleName('fr', 'FOOL')}, ${roleName('fr', 'MOON')}.`,
    );
  });

  it('attackSurvived sans identité propre reste neutre, et la fortune nomme le pouvoir', () => {
    expect(f({ kind: 'attackSurvived', player: 'p1' }, 'fr', null)).toBe(
      'Alice a résisté à l’attaque.',
    );
    expect(f({ kind: 'fortune', power: 'SUN' })).toContain(roleName('fr', 'SUN'));
  });

  it('les gagnants solitaires sont nommés', () => {
    expect(f({ kind: 'gameOver', winner: 'hangedMan' })).toBe('Fin de la partie : le Pendu.');
    expect(f({ kind: 'gameOver', winner: 'devil' }, 'en')).toBe('Game over: the Devil.');
  });

  it('un joueur inconnu retombe sur player.unknown, sans identité propre', () => {
    expect(f({ kind: 'revived', player: 'zz' })).toContain(t('fr', 'player.unknown'));
    expect(f({ kind: 'attackSurvived', player: 'zz' }, 'en')).toContain(t('en', 'player.unknown'));
    expect(formatEvent('fr', { kind: 'attackSurvived', player: 'p1' }, lobby, null)).toBe(
      'Alice a résisté à l’attaque.',
    );
  });

  it('parle anglais avec les noms anglais des arcanes', () => {
    expect(f({ kind: 'death', player: 'p2', role: 'HERMIT', cause: 'night' }, 'en')).toBe(
      'Bob died (in the night): The Hermit.',
    );
  });

  it('un pseudo introuvable donne un libellé neutre', () => {
    expect(formatEvent('fr', { kind: 'glimpse', player: 'zz' }, null, null)).toContain(
      'un joueur inconnu',
    );
  });
});

describe('formatDuration', () => {
  it('m:ss, arrondi supérieur, jamais négatif', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(-5)).toBe('0:00');
    expect(formatDuration(1)).toBe('0:01');
    expect(formatDuration(61_000)).toBe('1:01');
    expect(formatDuration(240_000)).toBe('4:00');
  });
});

describe('langue (C9)', () => {
  it('fr* -> fr, sinon en', () => {
    expect(detectLocale('fr')).toBe('fr');
    expect(detectLocale('fr-CA')).toBe('fr');
    expect(detectLocale('FR-be')).toBe('fr');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('de')).toBe('en');
    expect(detectLocale('')).toBe('en');
    expect(detectLocale(undefined)).toBe('en');
    expect(detectLocale(null)).toBe('en');
  });

  it('la langue mémorisée l’emporte, une valeur inconnue est ignorée', () => {
    expect(loadLocale(memory({ [LOCALE_STORAGE_KEY]: 'en' }), 'fr-FR')).toBe('en');
    expect(loadLocale(memory({ [LOCALE_STORAGE_KEY]: 'fr' }), 'en-US')).toBe('fr');
    expect(loadLocale(memory({ [LOCALE_STORAGE_KEY]: 'klingon' }), 'fr-FR')).toBe('fr');
    expect(loadLocale(memory(), 'en-GB')).toBe('en');
  });

  it('saveLocale mémorise via le port', () => {
    const storage = memory();
    saveLocale(storage, 'en');
    expect(storage.data.get(LOCALE_STORAGE_KEY)).toBe('en');
  });
});

describe('textes du choix des arcanes', () => {
  const cases: [string, Record<string, string | number>][] = [
    ['lobby.rolesTotal', { roles: 8, players: 7 }],
    ['lobby.rolesGapMissing', { count: 2 }],
    ['lobby.rolesGapExtra', { count: 3 }],
    ['lobby.rolesCount', { role: 'La Lune', count: 2 }],
    ['lobby.rolesAdd', { role: 'La Lune' }],
    ['lobby.rolesRemove', { role: 'La Lune' }],
    ['lobby.rolesMax', { role: 'La Lune', max: 1 }],
    ['lobby.rolesFull', { max: 12 }],
    ['lobby.campCount', { camp: 'Loups', count: 2 }],
    ['lobby.startTooMany', { max: 12 }],
    ['lobby.startRolesMismatch', { roles: 8, players: 7 }],
  ];

  it('interpole chaque clé à paramètres en FR et en EN', () => {
    for (const [key, params] of cases) {
      for (const locale of ['fr', 'en'] as const) {
        const out = t(locale, key as keyof typeof fr, params);
        expect(out, `${locale} ${key}`).not.toMatch(/\{\w+\}/);
        for (const value of Object.values(params))
          expect(out, `${locale} ${key}`).toContain(String(value));
      }
    }
    expect(t('fr', 'lobby.startRolesMismatch', { roles: 8, players: 7 })).toBe(
      'La composition compte 8 arcanes pour 7 joueurs connectés.',
    );
  });

  it('reformule les erreurs de composition et de taille de liste', () => {
    expect(errorMessage('fr', 'BAD_PLAYER_COUNT')).toContain('6 et 12');
    expect(errorMessage('fr', 'INVALID_COMPOSITION')).toContain('inconnu');
    expect(errorMessage('en', 'BAD_PLAYER_COUNT')).toBeTruthy();
    expect(errorMessage('en', 'INVALID_COMPOSITION')).toBeTruthy();
    for (const locale of ['fr', 'en'] as const) {
      for (const code of [
        'NOT_HOST',
        'GAME_ALREADY_STARTED',
        'ABILITY_SPENT',
        'NOT_YOUR_TURN',
        'PLAYER_DEAD',
        'WRONG_PHASE',
      ]) {
        expect(errorMessage(locale, code), code).not.toBe(errorMessage(locale, 'CODE_DU_FUTUR'));
      }
    }
  });

  it('ne propose aucun joueur automatique', () => {
    for (const table of [fr, en]) {
      for (const [key, value] of Object.entries(table))
        expect(value, key).not.toMatch(new RegExp('\\b' + 'bo' + 't' + 's?\\b', 'i'));
    }
  });
});
