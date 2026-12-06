import { describe, expect, it } from 'vitest';
import {
  ROOM_CODE_ALPHABET,
  cryptoRng,
  generateMessageId,
  generatePlayerId,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from './ids.js';
import { seededRng } from './testing/seeded-rng.js';

describe('codes de salon', () => {
  it('ont 5 caractères sans I, L, O, 0, 1', () => {
    const rng = seededRng(1);
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode(rng);
      expect(code).toHaveLength(5);
      expect(code).toMatch(/^[A-Z2-9]{5}$/);
      expect(code).not.toMatch(/[ILO01]/);
      expect(isValidRoomCode(code)).toBe(true);
    }
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[ILO01]/);
  });

  it('sont déterministes pour une graine donnée', () => {
    expect(generateRoomCode(seededRng(7))).toBe(generateRoomCode(seededRng(7)));
  });

  it('se normalisent et se valident', () => {
    expect(normalizeRoomCode('  ab2cd ')).toBe('AB2CD');
    expect(isValidRoomCode('ab2cd')).toBe(true);
    expect(isValidRoomCode('AB2C')).toBe(false);
    expect(isValidRoomCode('AB2CDE')).toBe(false);
    expect(isValidRoomCode('AB2C0')).toBe(false);
    expect(isValidRoomCode('ABIC2')).toBe(false);
  });
});

describe('identifiants', () => {
  it('sont opaques et distincts', () => {
    const rng = seededRng(3);
    const a = generatePlayerId(rng);
    const b = generatePlayerId(rng);
    expect(a).toMatch(/^p_[a-z0-9]{16}$/);
    expect(a).not.toBe(b);
    expect(generateMessageId(rng)).toMatch(/^m_[a-z0-9]{12}$/);
  });
});

describe('cryptoRng', () => {
  it('renvoie des nombres dans [0, 1) qui varient', () => {
    const rng = cryptoRng();
    const values = Array.from({ length: 100 }, () => rng());
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(95);
  });
});

describe('seededRng', () => {
  it('est reproductible et dans [0, 1)', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    for (let i = 0; i < 50; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v >= 0 && v < 1).toBe(true);
    }
  });
});
