import { describe, expect, it } from 'vitest';
import {
  MAX_CHAT_RAW_LENGTH,
  MAX_ID_LENGTH,
  MAX_MESSAGE_BYTES,
  MAX_NAME_RAW_LENGTH,
  MAX_OPTION_LENGTH,
  MAX_OPTIONS,
  MAX_REF_LENGTH,
  MAX_ROLE_ID_LENGTH,
  MAX_ROLES,
  MAX_TARGETS,
  MAX_TOKEN_LENGTH,
  parseClientMessage,
  type ClientMessage,
} from './index.js';

const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));

function expectOk(value: unknown): ClientMessage {
  const r = parse(value);
  if (!r.ok) throw new Error(`rejeté : ${r.code}`);
  return r.message;
}

function expectBad(value: unknown, ref?: string): void {
  const r = parse(value);
  expect(r.ok).toBe(false);
  if (!r.ok) {
    expect(r.code).toBe('BAD_MESSAGE');
    if (ref === undefined) expect('ref' in r).toBe(false);
    else expect(r.ref).toBe(ref);
  }
}

describe('messages valides', () => {
  it('join', () => {
    expect(expectOk({ type: 'join', name: 'Alice' })).toEqual({ type: 'join', name: 'Alice' });
    expect(expectOk({ type: 'join', name: '' })).toEqual({ type: 'join', name: '' });
  });
  it('resume', () => {
    expect(expectOk({ type: 'resume', token: 'abc' })).toEqual({ type: 'resume', token: 'abc' });
  });
  it('start, leave, playAgain', () => {
    for (const type of ['start', 'leave', 'playAgain'] as const) {
      expect(expectOk({ type })).toEqual({ type });
    }
  });
  it('kick', () => {
    expect(expectOk({ type: 'kick', playerId: 'p2' })).toEqual({ type: 'kick', playerId: 'p2' });
  });
  it('chat sur chaque canal', () => {
    for (const channel of ['public', 'wolves', 'dead'] as const) {
      expect(expectOk({ type: 'chat', channel, text: 'salut' })).toEqual({
        type: 'chat',
        channel,
        text: 'salut',
      });
    }
  });
  it('action night avec et sans options', () => {
    expect(expectOk({ type: 'action', action: { kind: 'night', targets: ['a', 'b'] } })).toEqual({
      type: 'action',
      action: { kind: 'night', targets: ['a', 'b'] },
    });
    const m = expectOk({ type: 'action', action: { kind: 'night', targets: [], options: ['x'] } });
    expect(m).toEqual({ type: 'action', action: { kind: 'night', targets: [], options: ['x'] } });
  });
  it('action vote avec cible et vote blanc', () => {
    expect(expectOk({ type: 'action', action: { kind: 'vote', target: 'p1' } })).toEqual({
      type: 'action',
      action: { kind: 'vote', target: 'p1' },
    });
    expect(expectOk({ type: 'action', action: { kind: 'vote', target: null } })).toEqual({
      type: 'action',
      action: { kind: 'vote', target: null },
    });
  });
  it('action deathAction', () => {
    expect(expectOk({ type: 'action', action: { kind: 'deathAction', targets: ['p1'] } })).toEqual({
      type: 'action',
      action: { kind: 'deathAction', targets: ['p1'] },
    });
  });
  it('ref conservé', () => {
    expect(expectOk({ type: 'start', ref: 'r1' })).toEqual({ type: 'start', ref: 'r1' });
    expect(expectOk({ type: 'join', name: 'A', ref: '' })).toEqual({
      type: 'join',
      name: 'A',
      ref: '',
    });
  });
});

describe('rejets', () => {
  it('JSON invalide, non-objet, null, tableau', () => {
    for (const raw of ['', '{', 'nope', '42', '"x"', 'null', '[]', '[{"type":"start"}]', 'true']) {
      const r = parseClientMessage(raw);
      expect(r).toEqual({ ok: false, code: 'BAD_MESSAGE' });
    }
  });
  it("entrée qui n'est pas une chaîne", () => {
    expect(parseClientMessage(42 as unknown as string)).toEqual({ ok: false, code: 'BAD_MESSAGE' });
  });
  it('type inconnu ou mal typé', () => {
    expectBad({});
    expectBad({ type: 'nope' });
    expectBad({ type: 3 });
    expectBad({ type: 'toString' });
    expectBad({ type: 'timeout' });
  });
  it('type hérité du prototype ignoré', () => {
    const r = parseClientMessage('{"__proto__":{"type":"start"}}');
    expect(r.ok).toBe(false);
  });
  it('join', () => {
    expectBad({ type: 'join' });
    expectBad({ type: 'join', name: 3 });
    expectBad({ type: 'join', name: 'x'.repeat(MAX_NAME_RAW_LENGTH + 1) });
    expect(expectOk({ type: 'join', name: 'x'.repeat(MAX_NAME_RAW_LENGTH) })).toBeTruthy();
  });
  it('resume', () => {
    expectBad({ type: 'resume' });
    expectBad({ type: 'resume', token: '' });
    expectBad({ type: 'resume', token: 5 });
    expectBad({ type: 'resume', token: 'x'.repeat(MAX_TOKEN_LENGTH + 1) });
    expect(expectOk({ type: 'resume', token: 'x'.repeat(MAX_TOKEN_LENGTH) })).toBeTruthy();
  });
  it('kick', () => {
    expectBad({ type: 'kick' });
    expectBad({ type: 'kick', playerId: '' });
    expectBad({ type: 'kick', playerId: 1 });
    expectBad({ type: 'kick', playerId: 'x'.repeat(MAX_ID_LENGTH + 1) });
  });
  it('chat', () => {
    expectBad({ type: 'chat', channel: 'public' });
    expectBad({ type: 'chat', text: 'a' });
    expectBad({ type: 'chat', channel: 'secret', text: 'a' });
    expectBad({ type: 'chat', channel: 'public', text: 5 });
    expectBad({ type: 'chat', channel: 'public', text: 'x'.repeat(MAX_CHAT_RAW_LENGTH + 1) });
    expect(
      expectOk({ type: 'chat', channel: 'public', text: 'x'.repeat(MAX_CHAT_RAW_LENGTH) }),
    ).toBeTruthy();
  });
  it('action : forme générale', () => {
    expectBad({ type: 'action' });
    expectBad({ type: 'action', action: null });
    expectBad({ type: 'action', action: 'vote' });
    expectBad({ type: 'action', action: [] });
    expectBad({ type: 'action', action: {} });
    expectBad({ type: 'action', action: { kind: 'dance' } });
  });
  it('action timeout refusée', () => {
    expectBad({ type: 'action', action: { kind: 'timeout' } });
    expectBad({ type: 'action', action: { type: 'timeout' } });
    expectBad({ type: 'timeout' });
  });
  it('action night', () => {
    expectBad({ type: 'action', action: { kind: 'night' } });
    expectBad({ type: 'action', action: { kind: 'night', targets: 'a' } });
    expectBad({ type: 'action', action: { kind: 'night', targets: [1] } });
    expectBad({ type: 'action', action: { kind: 'night', targets: [''] } });
    expectBad({ type: 'action', action: { kind: 'night', targets: [null] } });
    expectBad({
      type: 'action',
      action: { kind: 'night', targets: ['x'.repeat(MAX_ID_LENGTH + 1)] },
    });
    expectBad({
      type: 'action',
      action: {
        kind: 'night',
        targets: Array.from({ length: MAX_TARGETS + 1 }, (_, i) => `p${String(i)}`),
      },
    });
    expectBad({ type: 'action', action: { kind: 'night', targets: [], options: 'a' } });
    expectBad({ type: 'action', action: { kind: 'night', targets: [], options: null } });
    expectBad({ type: 'action', action: { kind: 'night', targets: [], options: [1] } });
    expectBad({
      type: 'action',
      action: { kind: 'night', targets: [], options: ['x'.repeat(MAX_OPTION_LENGTH + 1)] },
    });
    expectBad({
      type: 'action',
      action: {
        kind: 'night',
        targets: [],
        options: Array.from({ length: MAX_OPTIONS + 1 }, () => 'o'),
      },
    });
  });
  it('limites exactes acceptées', () => {
    const targets = Array.from({ length: MAX_TARGETS }, (_, i) => `p${String(i)}`);
    expect(expectOk({ type: 'action', action: { kind: 'night', targets } })).toBeTruthy();
    const options = Array.from({ length: MAX_OPTIONS }, () => 'o'.repeat(MAX_OPTION_LENGTH));
    expect(
      expectOk({ type: 'action', action: { kind: 'night', targets: [], options } }),
    ).toBeTruthy();
  });
  it('action vote', () => {
    expectBad({ type: 'action', action: { kind: 'vote' } });
    expectBad({ type: 'action', action: { kind: 'vote', target: 3 } });
    expectBad({ type: 'action', action: { kind: 'vote', target: '' } });
    expectBad({ type: 'action', action: { kind: 'vote', target: ['a'] } });
    expectBad({ type: 'action', action: { kind: 'vote', target: 'x'.repeat(MAX_ID_LENGTH + 1) } });
  });
  it('action deathAction', () => {
    expectBad({ type: 'action', action: { kind: 'deathAction' } });
    expectBad({ type: 'action', action: { kind: 'deathAction', targets: [2] } });
  });
});

describe('ref', () => {
  it('renvoyé dans le rejet quand il est valide', () => {
    expectBad({ type: 'join', ref: 'r9' }, 'r9');
    expectBad({ type: 'nope', ref: 'r9' }, 'r9');
  });
  it('ref invalide : rejet sans ref', () => {
    expectBad({ type: 'start', ref: 5 });
    expectBad({ type: 'start', ref: null });
    expectBad({ type: 'start', ref: 'x'.repeat(MAX_REF_LENGTH + 1) });
    expectBad({ type: 'start', ref: {} });
  });
  it('ref à la limite exacte', () => {
    const ref = 'x'.repeat(MAX_REF_LENGTH);
    expect(expectOk({ type: 'start', ref })).toEqual({ type: 'start', ref });
  });
});

describe('champs en trop et playerId', () => {
  it('non recopiés (premier niveau)', () => {
    const m = expectOk({ type: 'start', admin: true, __proto__: 1, constructor: 'x' });
    expect(m).toEqual({ type: 'start' });
    expect(Object.keys(m)).toEqual(['type']);
  });
  it('non recopiés (action)', () => {
    const m = expectOk({
      type: 'action',
      extra: 1,
      action: { kind: 'vote', target: 'p1', extra: 2, playerId: 'usurpé', type: 'timeout' },
    });
    expect(m).toEqual({ type: 'action', action: { kind: 'vote', target: 'p1' } });
  });
  it("playerId jamais présent dans l'action produite", () => {
    const actions = [
      { kind: 'night', targets: ['a'], options: ['o'], playerId: 'x' },
      { kind: 'vote', target: null, playerId: 'x' },
      { kind: 'deathAction', targets: [], playerId: 'x' },
    ];
    for (const action of actions) {
      const m = expectOk({ type: 'action', action, playerId: 'x' });
      if (m.type !== 'action') throw new Error('type');
      expect('playerId' in m).toBe(false);
      expect('playerId' in m.action).toBe(false);
    }
  });
  it('kick garde son playerId (cible)', () => {
    expect(expectOk({ type: 'kick', playerId: 'p3', extra: 1 })).toEqual({
      type: 'kick',
      playerId: 'p3',
    });
  });
});

describe('taille', () => {
  const pad = (bytesWanted: number, char: string, charBytes: number): string => {
    const base = JSON.stringify({ type: 'chat', channel: 'public', text: '' });
    const baseBytes = new TextEncoder().encode(base).length;
    const n = Math.floor((bytesWanted - baseBytes) / charBytes);
    return JSON.stringify({ type: 'chat', channel: 'public', text: char.repeat(n) });
  };
  it('exactement MAX_MESSAGE_BYTES passe la taille (rejet métier seulement si texte trop long)', () => {
    const raw = `{"type":"start"${' '.repeat(MAX_MESSAGE_BYTES - 16)}}`;
    expect(new TextEncoder().encode(raw).length).toBe(MAX_MESSAGE_BYTES);
    expect(parseClientMessage(raw)).toEqual({ ok: true, message: { type: 'start' } });
  });
  it('un octet de trop', () => {
    const raw = `{"type":"start"${' '.repeat(MAX_MESSAGE_BYTES - 15)}}`;
    expect(parseClientMessage(raw)).toEqual({ ok: false, code: 'MESSAGE_TOO_LARGE' });
  });
  it('mesure en octets UTF-8, pas en caractères', () => {
    // 1500 caractères de 3 octets : 1500 unités mais ~4500 octets.
    const raw = pad(MAX_MESSAGE_BYTES + 300, '€', 3);
    expect(raw.length).toBeLessThan(MAX_MESSAGE_BYTES);
    expect(parseClientMessage(raw)).toEqual({ ok: false, code: 'MESSAGE_TOO_LARGE' });
    const small = pad(MAX_MESSAGE_BYTES - 10, '€', 3);
    expect(new TextEncoder().encode(small).length).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
    expect(parseClientMessage(small).ok).toBe(true);
  });
  it('émojis (4 octets, 2 unités UTF-16)', () => {
    const raw = pad(MAX_MESSAGE_BYTES + 100, '😀', 4);
    expect(parseClientMessage(raw)).toEqual({ ok: false, code: 'MESSAGE_TOO_LARGE' });
  });
  it('très gros message', () => {
    expect(parseClientMessage('x'.repeat(1_000_000))).toEqual({
      ok: false,
      code: 'MESSAGE_TOO_LARGE',
    });
  });
});

describe('robustesse', () => {
  // PRNG mulberry32 à graine locale : pas de Math.random.
  function prng(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = prng(20261206);
  const int = (n: number) => Math.floor(rnd() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;

  // JSON.stringify(undefined) renvoie undefined malgré son typage.
  const jsonOrEmpty = (v: unknown): string => (typeof v === 'undefined' ? '' : JSON.stringify(v));

  function randomValue(depth: number): unknown {
    const k = int(depth > 3 ? 6 : 9);
    switch (k) {
      case 0:
        return null;
      case 1:
        return rnd() < 0.5;
      case 2:
        return int(1000) - 500;
      case 3:
        return 'x'.repeat(int(100));
      case 4:
        return pick(['join', 'start', 'action', 'chat', 'kick', 'vote', 'night', 'timeout', '€😀']);
      case 5:
        return undefined;
      case 6:
        return Array.from({ length: int(15) }, () => randomValue(depth + 1));
      default: {
        const o: Record<string, unknown> = {};
        const keys = [
          'type',
          'kind',
          'name',
          'token',
          'ref',
          'action',
          'targets',
          'options',
          'target',
          'channel',
          'text',
          'playerId',
          '__proto__',
          'x',
        ];
        for (let i = int(7); i > 0; i--) o[pick(keys)] = randomValue(depth + 1);
        return o;
      }
    }
  }

  it('aucune exception sur des milliers d’entrées malformées', () => {
    const alphabet = '{}[]":,-0123456789.eE truefalsnul\\€😀\u0000typeaction';
    for (let i = 0; i < 3000; i++) {
      let raw: string;
      const mode = i % 3;
      if (mode === 0) {
        raw = Array.from({ length: int(80) }, () => alphabet[int(alphabet.length)]).join('');
      } else if (mode === 1) {
        raw = jsonOrEmpty(randomValue(0));
      } else {
        const good = JSON.stringify({
          type: 'action',
          action: { kind: 'night', targets: ['a'] },
          ref: 'r',
        });
        const cut = int(good.length);
        raw = good.slice(0, cut) + good.slice(cut + int(3));
      }
      const r = parseClientMessage(raw);
      if (r.ok) {
        // Un message accepté est toujours reconstruit proprement.
        expect(typeof r.message.type).toBe('string');
        expect(JSON.stringify(r.message).length).toBeLessThanOrEqual(raw.length + 64);
      } else {
        expect(['BAD_MESSAGE', 'MESSAGE_TOO_LARGE']).toContain(r.code);
      }
    }
  });
});

describe('action day', () => {
  const day = (action: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    type: 'action',
    action: { kind: 'day', ...action },
    ...extra,
  });
  it('valide avec et sans options', () => {
    expect(expectOk(day({ targets: [] }))).toEqual({
      type: 'action',
      action: { kind: 'day', targets: [] },
    });
    expect(expectOk(day({ targets: [], options: ['annul'] }, { ref: 'r1' }))).toEqual({
      type: 'action',
      action: { kind: 'day', targets: [], options: ['annul'] },
      ref: 'r1',
    });
  });
  it('rejets, ref renvoyée', () => {
    const bad: Record<string, unknown>[] = [
      {},
      { targets: 'a' },
      { targets: [1] },
      { targets: Array.from({ length: MAX_TARGETS + 1 }, (_, i) => `p${String(i)}`) },
      { targets: ['x'.repeat(MAX_ID_LENGTH + 1)] },
      { targets: [], options: 'a' },
      { targets: [], options: Array.from({ length: MAX_OPTIONS + 1 }, () => 'o') },
      { targets: [], options: ['x'.repeat(MAX_OPTION_LENGTH + 1)] },
    ];
    for (const action of bad) expectBad(day(action, { ref: 'r9' }), 'r9');
  });
  it('champ en trop non recopié, timeout toujours refusé', () => {
    expect(expectOk(day({ targets: [], playerId: 'x', extra: 1 }))).toEqual({
      type: 'action',
      action: { kind: 'day', targets: [] },
    });
    expectBad({ type: 'action', action: { kind: 'timeout' } });
  });
});

describe('setRoles', () => {
  it('null et liste valide', () => {
    expect(expectOk({ type: 'setRoles', roles: null })).toEqual({ type: 'setRoles', roles: null });
    expect(expectOk({ type: 'setRoles', roles: null, ref: 'a' })).toEqual({
      type: 'setRoles',
      roles: null,
      ref: 'a',
    });
    expect(expectOk({ type: 'setRoles', roles: ['MOON', 'FOOL'], ref: 'b' })).toEqual({
      type: 'setRoles',
      roles: ['MOON', 'FOOL'],
      ref: 'b',
    });
    const max = Array.from({ length: MAX_ROLES }, () => 'R'.repeat(MAX_ROLE_ID_LENGTH));
    expect(expectOk({ type: 'setRoles', roles: max })).toBeTruthy();
    expect(expectOk({ type: 'setRoles', roles: [] })).toEqual({ type: 'setRoles', roles: [] });
  });
  it('rejets avec ref', () => {
    const bad: unknown[] = [
      undefined,
      'MOON',
      {},
      7,
      Array.from({ length: MAX_ROLES + 1 }, () => 'MOON'),
      ['MOON', 3],
      ['MOON', null],
      [''],
      ['R'.repeat(MAX_ROLE_ID_LENGTH + 1)],
    ];
    for (const roles of bad) expectBad({ type: 'setRoles', roles, ref: 'r2' }, 'r2');
    expectBad({ type: 'setRoles' });
  });
  it('champ en trop non recopié, propriété héritée ignorée', () => {
    expect(expectOk({ type: 'setRoles', roles: ['MOON'], extra: 1, playerId: 'x' })).toEqual({
      type: 'setRoles',
      roles: ['MOON'],
    });
    const r = parseClientMessage('{"type":"setRoles","__proto__":{"roles":["MOON"]}}');
    expect(r.ok).toBe(false);
  });
});
