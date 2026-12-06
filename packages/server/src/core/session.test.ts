import { describe, expect, it } from 'vitest';
import { createHmacSigner } from './session.js';

const SECRET = 's'.repeat(40);
const payload = { c: 'AB2CD', p: 'p_abc', iat: 1_000_000 };
const TTL = 24 * 3600 * 1000;

describe('createHmacSigner', () => {
  const signer = createHmacSigner(SECRET);

  it('accepte un jeton valide et rend la charge utile', async () => {
    const token = await signer.sign(payload);
    expect(token.split('.')).toHaveLength(2);
    expect(await signer.verify(token, payload.iat + 5, 'AB2CD')).toEqual({ ok: true, payload });
  });

  it('refuse un jeton altéré (corps ou signature)', async () => {
    const [body = '', sig = ''] = (await signer.sign(payload)).split('.');
    const forged = Buffer.from(JSON.stringify({ ...payload, p: 'p_autre' })).toString('base64url');
    const flipped = sig.slice(0, -2) + (sig.endsWith('AA') ? 'BB' : 'AA');
    expect(await signer.verify(`${forged}.${sig}`, payload.iat, 'AB2CD')).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(await signer.verify(`${body}.${flipped}`, payload.iat, 'AB2CD')).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
  });

  it('refuse un jeton mal formé', async () => {
    for (const bad of ['', 'abc', 'a.b.c', 'a.', '.b', '@@.@@', 'a.b']) {
      expect(await signer.verify(bad, payload.iat, 'AB2CD')).toEqual({
        ok: false,
        reason: 'MALFORMED',
      });
    }
  });

  it('refuse un jeton expiré, accepte la limite', async () => {
    const token = await signer.sign(payload);
    expect(await signer.verify(token, payload.iat + TTL, 'AB2CD')).toMatchObject({ ok: true });
    expect(await signer.verify(token, payload.iat + TTL + 1, 'AB2CD')).toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
  });

  it('respecte une durée de vie personnalisée', async () => {
    const short = createHmacSigner(SECRET, 10);
    const token = await short.sign(payload);
    expect(await short.verify(token, payload.iat + 11, 'AB2CD')).toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
  });

  it('refuse un jeton émis pour un autre salon', async () => {
    const token = await signer.sign(payload);
    expect(await signer.verify(token, payload.iat, 'ZZ2ZZ')).toEqual({
      ok: false,
      reason: 'WRONG_ROOM',
    });
  });

  it('refuse un jeton signé avec un autre secret', async () => {
    const token = await createHmacSigner('t'.repeat(40)).sign(payload);
    expect(await signer.verify(token, payload.iat, 'AB2CD')).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
  });

  it('refuse un jeton émis dans le futur lointain', async () => {
    const token = await signer.sign({ ...payload, iat: payload.iat + 10 * 60_000 });
    expect(await signer.verify(token, payload.iat, 'AB2CD')).toEqual({
      ok: false,
      reason: 'MALFORMED',
    });
  });

  it('refuse une charge utile signée mais de mauvaise forme', async () => {
    const bad = createHmacSigner(SECRET);
    // Signe un corps arbitraire via le signataire : on passe par une charge de mauvais type.
    const token = await bad.sign({ c: 1, p: 'x', iat: 0 } as unknown as typeof payload);
    expect(await bad.verify(token, 0, 'AB2CD')).toEqual({ ok: false, reason: 'MALFORMED' });
  });

  it('refuse un secret vide', () => {
    expect(() => createHmacSigner('')).toThrow(RangeError);
  });
});
