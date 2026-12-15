import { describe, expect, it } from 'vitest';
import { createRoom, getRoom, normalizeCode, type ApiDeps } from './api.js';
import type { FetchPort } from './ports.js';

const endpoints = { http: 'http://srv.test:3000', ws: 'ws://srv.test:3000' };

function deps(status: number, body: unknown, calls: string[] = []): ApiDeps {
  const fetchFn: FetchPort = (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () =>
        body === undefined ? Promise.reject(new Error('pas de JSON')) : Promise.resolve(body),
    });
  };
  return { fetch: fetchFn, endpoints };
}

describe('normalizeCode', () => {
  it('met en majuscules et retire les espaces', () => {
    expect(normalizeCode(' ab c\td e ')).toBe('ABCDE');
    expect(normalizeCode('ioU01')).toBe('IOU01');
  });
});

describe('createRoom', () => {
  it('POST /rooms renvoie le code', async () => {
    const calls: string[] = [];
    expect(await createRoom(deps(201, { code: 'ABCDE' }, calls))).toEqual({
      ok: true,
      code: 'ABCDE',
    });
    expect(calls).toEqual(['POST http://srv.test:3000/rooms']);
  });

  it('429 RATE_LIMITED et 403 FORBIDDEN gardent leur code', async () => {
    expect(await createRoom(deps(429, { code: 'RATE_LIMITED' }))).toEqual({
      ok: false,
      code: 'RATE_LIMITED',
    });
    expect(await createRoom(deps(403, { code: 'FORBIDDEN' }))).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
  });

  it('un code inconnu devient INTERNAL', async () => {
    expect(await createRoom(deps(400, { code: 'WHATEVER' }))).toEqual({
      ok: false,
      code: 'INTERNAL',
    });
  });

  it('503 INTERNAL', async () => {
    expect(await createRoom(deps(503, { code: 'INTERNAL' }))).toEqual({
      ok: false,
      code: 'INTERNAL',
    });
  });

  it('réponse sans code ou illisible', async () => {
    expect(await createRoom(deps(201, {}))).toEqual({ ok: false, code: 'INTERNAL' });
    expect(await createRoom(deps(201, null))).toEqual({ ok: false, code: 'INTERNAL' });
    expect(await createRoom(deps(500, undefined))).toEqual({ ok: false, code: 'INTERNAL' });
  });

  it('panne réseau', async () => {
    const failing: ApiDeps = { fetch: () => Promise.reject(new Error('hors ligne')), endpoints };
    expect(await createRoom(failing)).toEqual({ ok: false, code: 'NETWORK' });
  });
});

describe('getRoom', () => {
  it('GET /rooms/:code avec le code normalisé', async () => {
    const calls: string[] = [];
    const result = await getRoom(
      deps(200, { code: 'ABCDE', status: 'lobby', players: 3 }, calls),
      ' abcde ',
    );
    expect(result).toEqual({ ok: true, code: 'ABCDE', status: 'lobby', players: 3 });
    expect(calls).toEqual(['GET http://srv.test:3000/rooms/ABCDE']);
  });

  it('404 ROOM_NOT_FOUND, NOT_FOUND, 405, code inconnu', async () => {
    expect(await getRoom(deps(404, { code: 'ROOM_NOT_FOUND' }), 'A')).toEqual({
      ok: false,
      code: 'ROOM_NOT_FOUND',
    });
    expect(await getRoom(deps(404, { code: 'NOT_FOUND' }), 'A')).toEqual({
      ok: false,
      code: 'NOT_FOUND',
    });
    expect(await getRoom(deps(405, { code: 'METHOD_NOT_ALLOWED' }), 'A')).toEqual({
      ok: false,
      code: 'METHOD_NOT_ALLOWED',
    });
    expect(await getRoom(deps(400, { code: 'TRUC' }), 'A')).toEqual({
      ok: false,
      code: 'INTERNAL',
    });
    expect(await getRoom(deps(404, null), 'A')).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await getRoom(deps(500, 'x'), 'A')).toEqual({ ok: false, code: 'INTERNAL' });
  });

  it('réponse 200 mal formée', async () => {
    expect(await getRoom(deps(200, { code: 'A', status: 'x', players: 1 }), 'A')).toEqual({
      ok: false,
      code: 'INTERNAL',
    });
    expect(await getRoom(deps(200, null), 'A')).toEqual({ ok: false, code: 'INTERNAL' });
  });
});
