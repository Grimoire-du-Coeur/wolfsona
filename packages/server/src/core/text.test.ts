import { describe, expect, it } from 'vitest';
import { cleanText, nameKey, stableStringify, textLength } from './text.js';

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
  it('sérialise de façon stable', () => {
    expect(stableStringify({ b: 1, a: [2, undefined], c: undefined })).toBe(
      stableStringify({ a: [2, null], b: 1 }),
    );
    expect(stableStringify(undefined)).toBe('null');
    expect(stableStringify('x')).toBe('"x"');
  });
});
