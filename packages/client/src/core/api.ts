// Appels HTTP du client (création et consultation d'une salle). `fetch` est injecté.
import type { ProtocolErrorCode } from '@wolfsona/protocol';
import type { FetchPort } from './ports.js';
import type { ServerEndpoints } from './config.js';

/** Codes HTTP seulement (jamais dans `error`/`closed`), plus la panne réseau côté client. */
export type ApiErrorCode =
  ProtocolErrorCode | 'METHOD_NOT_ALLOWED' | 'NOT_FOUND' | 'FORBIDDEN' | 'RATE_LIMITED' | 'NETWORK';

export type ApiResult<T> =
  ({ readonly ok: true } & T) | { readonly ok: false; readonly code: ApiErrorCode };

export interface ApiDeps {
  readonly fetch: FetchPort;
  readonly endpoints: ServerEndpoints;
}

export interface RoomInfo {
  readonly code: string;
  readonly status: 'lobby' | 'playing' | 'ended';
  readonly players: number;
}

/** Majuscules, sans espace. L'alphabet n'est pas vérifié : le serveur répond ROOM_NOT_FOUND. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

const KNOWN_API_CODES: ReadonlySet<string> = new Set([
  'METHOD_NOT_ALLOWED',
  'NOT_FOUND',
  'FORBIDDEN',
  'RATE_LIMITED',
]);

function errorCodeOf(body: unknown, status: number): ApiErrorCode {
  const code = typeof body === 'object' && body !== null && 'code' in body ? body.code : null;
  if (typeof code === 'string' && (KNOWN_API_CODES.has(code) || code === 'ROOM_NOT_FOUND')) {
    return code as ApiErrorCode;
  }
  if (typeof code === 'string') return 'INTERNAL';
  return status === 404 ? 'NOT_FOUND' : 'INTERNAL';
}

async function call(
  deps: ApiDeps,
  path: string,
  method: string,
): Promise<{ ok: true; body: unknown } | { ok: false; code: ApiErrorCode }> {
  try {
    const response = await deps.fetch(`${deps.endpoints.http}${path}`, { method });
    const body: unknown = await response.json().catch(() => null);
    return response.ok
      ? { ok: true, body }
      : { ok: false, code: errorCodeOf(body, response.status) };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

/** POST /rooms : crée une salle et renvoie son code. */
export async function createRoom(deps: ApiDeps): Promise<ApiResult<{ code: string }>> {
  const result = await call(deps, '/rooms', 'POST');
  if (!result.ok) return result;
  const code = (result.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? { ok: true, code } : { ok: false, code: 'INTERNAL' };
}

/** GET /rooms/:code : existence et état de la salle (ni pseudos ni rôles). */
export async function getRoom(deps: ApiDeps, code: string): Promise<ApiResult<RoomInfo>> {
  const result = await call(deps, `/rooms/${encodeURIComponent(normalizeCode(code))}`, 'GET');
  if (!result.ok) return result;
  const body = result.body;
  if (typeof body === 'object' && body !== null) {
    const { code: roomCode, status, players } = body as Record<string, unknown>;
    if (
      typeof roomCode === 'string' &&
      (status === 'lobby' || status === 'playing' || status === 'ended') &&
      typeof players === 'number'
    ) {
      return { ok: true, code: roomCode, status, players };
    }
  }
  return { ok: false, code: 'INTERNAL' };
}
