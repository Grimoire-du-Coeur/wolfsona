import { ARCANA, ROLES, ROLE_IDS, ROLE_TEXTS } from '@wolfsona/shared';
import type { Camp, DeathCause, GameEvent, Winner } from '@wolfsona/shared';
import { KNOWN_PROTOCOL_CODES, SERVER_ERROR_CODES } from '@wolfsona/protocol';
import { describe, expect, it } from 'vitest';
import { makeLobby } from '../fixtures.js';
import type { StoragePort } from '../ports.js';
import { en } from './en.js';
import { fr } from './fr.js';
import {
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

  it('traduit chaque code du protocole, plus METHOD_NOT_ALLOWED, NOT_FOUND et NETWORK', () => {
    const codes = [...KNOWN_PROTOCOL_CODES, 'METHOD_NOT_ALLOWED', 'NOT_FOUND', 'NETWORK'];
    for (const code of codes) {
      for (const locale of LOCALES) {
        expect(errorMessage(locale, code), `${locale} ${code}`).not.toBe(
          t(locale, 'error.unknown'),
        );
      }
    }
  });

  it('ERROR_KEYS couvre exactement les codes du protocole et les codes locaux', () => {
    const expected = [...KNOWN_PROTOCOL_CODES, 'METHOD_NOT_ALLOWED', 'NOT_FOUND', 'NETWORK'];
    expect(Object.keys(ERROR_KEYS).sort()).toEqual([...expected].sort());
    for (const code of SERVER_ERROR_CODES) {
      expect(fr[ERROR_KEYS[code]], code).toBeTruthy();
      expect(en[ERROR_KEYS[code]], code).toBeTruthy();
    }
  });

  it('textes de révélation, d’aube et de connexion présents en FR et EN', () => {
    const keys: MessageKey[] = [
      'reveal.title',
      'reveal.camp',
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
    const winners: Winner[] = ['village', 'wolves', 'lovers', 'none'];
    const camps: Camp[] = ['village', 'wolves', 'solo'];
    const kinds: GameEvent['kind'][] = [
      'phaseStarted',
      'death',
      'noElimination',
      'inspection',
      'linked',
      'bonded',
      'glimpse',
      'wolvesChoice',
      'gameOver',
    ];
    const keys: MessageKey[] = [
      ...kinds.map((k) => EVENT_KEYS[k]),
      ...causes.map((k) => CAUSE_KEYS[k]),
      ...winners.map((k) => WINNER_KEYS[k]),
      ...camps.map((k) => CAMP_KEYS[k]),
      ...Object.values(PHASE_KEYS),
      ...Object.values(CHANNEL_KEYS),
      ...Object.values(OPTION_KEYS),
      ...Object.values(CONNECTION_KEYS),
      ...Object.values(ERROR_KEYS),
    ];
    expect(Object.keys(PHASE_KEYS).sort()).toEqual(['day', 'deathTriggers', 'ended', 'night']);
    expect(Object.keys(CHANNEL_KEYS).sort()).toEqual(['dead', 'public', 'wolves']);
    expect(Object.keys(OPTION_KEYS).sort()).toEqual(['peek', 'save']);
    expect(Object.keys(CONNECTION_KEYS).sort()).toEqual(['connected', 'offline', 'reconnecting']);
    for (const key of keys) {
      expect(fr[key]).not.toBe('');
      expect(en[key]).not.toBe('');
    }
  });
});

describe('t', () => {
  it('interpole et laisse un paramètre absent tel quel', () => {
    expect(t('fr', 'lobby.title', { code: 'ABCDE' })).toBe('Salle ABCDE');
    expect(t('en', 'game.round', { round: 3 })).toBe('Round 3');
    expect(t('en', 'game.round', {})).toBe('Round {round}');
    expect(t('en', 'game.round')).toBe('Round {round}');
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
      }
    }
  });
});

describe('formatDawnDeath', () => {
  it('nomme le joueur, son arcane et la cause dans les deux langues', () => {
    const lobby = makeLobby();
    const death = { player: 'p2', role: 'MOON', cause: 'night' } as const;
    expect(formatDawnDeath('fr', death, lobby)).toBe(
      `Bob est mort : ${roleName('fr', 'MOON')}, dévoré pendant la nuit.`,
    );
    expect(formatDawnDeath('en', death, lobby)).toContain('Bob died');
    expect(formatDawnDeath('fr', { ...death, player: 'zz' }, lobby)).toContain('un joueur inconnu');
  });
});

describe('formatEvent', () => {
  const lobby = makeLobby();
  const f = (event: GameEvent, locale: 'fr' | 'en' = 'fr') => formatEvent(locale, event, lobby);

  it('phrase chaque événement avec les pseudos du lobby', () => {
    expect(f({ kind: 'phaseStarted', phase: 'night', round: 2 })).toBe('Nuit 2 commence.');
    expect(f({ kind: 'death', player: 'p2', role: 'MOON', cause: 'vote' })).toBe(
      'Bob est mort (éliminé par le vote) : La Lune.',
    );
    expect(f({ kind: 'noElimination' })).toBe('Personne n’est éliminé.');
    expect(f({ kind: 'inspection', target: 'p2', camp: 'wolves' })).toBe(
      'Bob appartient au camp loups.',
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

  it('parle anglais avec les noms anglais des arcanes', () => {
    expect(f({ kind: 'death', player: 'p2', role: 'HERMIT', cause: 'night' }, 'en')).toBe(
      'Bob died (devoured during the night): The Hermit.',
    );
  });

  it('un pseudo introuvable donne un libellé neutre', () => {
    expect(formatEvent('fr', { kind: 'glimpse', player: 'zz' }, null)).toContain(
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
