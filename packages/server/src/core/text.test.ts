import { describe, expect, it } from 'vitest';
import { cleanName, cleanText, nameKey, stableStringify, textLength } from './text.js';

describe('texte', () => {
  it('nettoie espaces et caractères de contrôle', () => {
    expect(cleanText('  a \t\n  b\u0000c  ')).toBe('a bc');
    expect(cleanText('   ')).toBe('');
  });
  it('compte en points de code', () => {
    expect(textLength('a😀')).toBe(2);
  });
  it('ignore la casse pour les pseudos', () => {
    expect(nameKey('ÉLISE')).toBe(nameKey('élise'));
  });
  it('cleanText : retire les caractères de format sauf ZWJ/ZWNJ', () => {
    expect(cleanText('a\u202Eb\u200Bc\u2066d\u{E0041}e')).toBe('abcde');
    expect(cleanText('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')).toBe(
      '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
    );
    expect(cleanText('a\u200Cb')).toBe('a\u200Cb');
  });
  it('cleanText : blancs trompeurs = espaces ; texte réduit à ZWJ/ZWNJ = vide', () => {
    expect(cleanText('a\u2800\u3164\u115F\u1160\uFFA0b')).toBe('a b');
    expect(cleanText('\u2800')).toBe('');
    expect(cleanText('\u200D')).toBe('');
    expect(cleanText(' \u200C \u200D ')).toBe('');
  });
  it('cleanName : retire aussi ZWJ/ZWNJ', () => {
    expect(cleanName('Ali\u200Dce\u200C')).toBe('Alice');
    expect(cleanName('\u{1F468}\u200D\u{1F469}')).toBe('\u{1F468}\u{1F469}');
    expect(cleanName('a\u202Eb \u2800 c')).toBe('ab c');
    for (const raw of ['\u200B', '\u2800', '\u3164', '\u200D', '\u200C \u200D']) {
      expect(cleanName(raw)).toBe('');
    }
  });
  it('nameKey : unicité en NFKC et casse repliée approchée', () => {
    expect(nameKey('Ａlice')).toBe(nameKey('alice'));
    expect(nameKey('ALICE')).toBe(nameKey('alice'));
    expect(nameKey('Straße')).toBe(nameKey('STRASSE'));
    expect(nameKey('ſ')).toBe(nameKey('s'));
    expect(nameKey('ΟΔΟΣ')).toBe(nameKey('οδοσ'));
    expect(nameKey('ﬁn')).toBe(nameKey('FIN'));
    expect(nameKey('а')).not.toBe(nameKey('a'));
    expect(nameKey('Alice\uFE0F')).toBe(nameKey('alice'));
    expect(nameKey('\u034F')).toBe('');
  });
  it('sérialise de façon stable', () => {
    expect(stableStringify({ b: 1, a: [2, undefined], c: undefined })).toBe(
      stableStringify({ a: [2, null], b: 1 }),
    );
    expect(stableStringify(undefined)).toBe('null');
    expect(stableStringify('x')).toBe('"x"');
  });
});
