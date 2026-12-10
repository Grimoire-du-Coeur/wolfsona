import { describe, expect, it } from 'vitest';
import { BOT_LINES, botName, chatLine, type BotLang, type ChatKind } from './phrases.js';

const LANGS: readonly BotLang[] = ['fr', 'en'];
const KINDS: readonly ChatKind[] = ['lobby', 'day', 'wolves', 'dead'];
const MAX_NAME = 20;
const MAX_CHAT = 500;

describe('table de répliques', () => {
  it('a les mêmes clés en FR et EN', () => {
    expect(Object.keys(BOT_LINES.fr).sort()).toEqual(Object.keys(BOT_LINES.en).sort());
    expect(Object.keys(BOT_LINES.fr).sort()).toEqual([...KINDS].sort());
  });

  it.each(KINDS)('a 4 à 6 entrées, autant en FR qu\u2019en EN (%s)', (kind) => {
    expect(BOT_LINES.fr[kind].length).toBe(BOT_LINES.en[kind].length);
    expect(BOT_LINES.fr[kind].length).toBeGreaterThanOrEqual(4);
    expect(BOT_LINES.fr[kind].length).toBeLessThanOrEqual(6);
  });

  it('ne contient que des textes propres et dans la limite du chat', () => {
    for (const lang of LANGS) {
      for (const kind of KINDS) {
        for (const line of BOT_LINES[lang][kind]) {
          expect(line.length).toBeGreaterThan(0);
          expect(line).toBe(line.trim());
          expect(Array.from(line).length).toBeLessThanOrEqual(MAX_CHAT);
        }
      }
    }
  });
});

describe('botName', () => {
  it('commence à « Bot 1 » et est identique en FR et EN', () => {
    expect(botName('fr', 0)).toBe('Bot 1');
    expect(botName('en', 0)).toBe('Bot 1');
    expect(botName('fr', 11)).toBe(botName('en', 11));
  });

  it('respecte la limite de pseudo', () => {
    for (let i = 0; i < 1000; i++) {
      const name = botName('fr', i);
      expect(Array.from(name).length).toBeLessThanOrEqual(MAX_NAME);
      expect(name).toBe(name.trim());
    }
  });
});

describe('chatLine', () => {
  it('est déterministe', () => {
    for (const lang of LANGS) {
      for (const kind of KINDS) {
        expect(chatLine(lang, kind, 3)).toBe(chatLine(lang, kind, 3));
      }
    }
  });

  it('est total : n = 0, n grand, et bouclage modulo', () => {
    for (const lang of LANGS) {
      for (const kind of KINDS) {
        const size = BOT_LINES[lang][kind].length;
        expect(chatLine(lang, kind, 0)).toBe(BOT_LINES[lang][kind][0]);
        expect(chatLine(lang, kind, size)).toBe(chatLine(lang, kind, 0));
        expect(chatLine(lang, kind, Number.MAX_SAFE_INTEGER).length).toBeGreaterThan(0);
      }
    }
  });
});
