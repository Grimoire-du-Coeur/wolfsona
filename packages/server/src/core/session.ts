// Jetons de reprise de session : base64url(charge utile JSON) . base64url(HMAC-SHA256).
// Le HMAC et sa vérification sont ceux de WebCrypto (`crypto.subtle`) : aucune implémentation
// maison, aucune comparaison de chaînes de signature (la vérification est à temps constant).
import type { PlayerId } from '@wolfsona/shared';
import { DEFAULT_ROOM_CONFIG } from './config.js';

export interface TokenPayload {
  /** Code du salon. */
  readonly c: string;
  /** Identifiant du joueur. */
  readonly p: PlayerId;
  /** Émis à (ms depuis l'époque). */
  readonly iat: number;
}

export type TokenFailure = 'MALFORMED' | 'BAD_SIGNATURE' | 'EXPIRED' | 'WRONG_ROOM';

export type VerifyResult =
  | { readonly ok: true; readonly payload: TokenPayload }
  | { readonly ok: false; readonly reason: TokenFailure };

export interface TokenSigner {
  sign(payload: TokenPayload): Promise<string>;
  /** `roomCode` : le salon qui reçoit la reprise ; un jeton émis pour un autre salon est refusé. */
  verify(token: string, now: number, roomCode: string): Promise<VerifyResult>;
}

/** Écart d'horloge toléré entre l'émission et la vérification (plusieurs nœuds). */
const MAX_CLOCK_SKEW_MS = 60_000;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Décodage strict : alphabet exact et forme canonique (pas de bits de bourrage parasites). */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const padded =
    text.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (text.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return toBase64Url(bytes) === text ? bytes : null;
}

function parsePayload(bytes: Uint8Array): TokenPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { c, p, iat } = value as Record<string, unknown>;
  if (typeof c !== 'string' || typeof p !== 'string') return null;
  if (typeof iat !== 'number' || !Number.isSafeInteger(iat)) return null;
  return { c, p, iat };
}

export function createHmacSigner(
  secret: string,
  tokenTtlMs: number = DEFAULT_ROOM_CONFIG.tokenTtlMs,
): TokenSigner {
  if (secret === '') throw new RangeError('secret de session vide');
  let keyPromise: Promise<CryptoKey> | undefined;
  const key = (): Promise<CryptoKey> => {
    keyPromise ??= crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify'],
    );
    return keyPromise;
  };

  return {
    async sign(payload) {
      const body = toBase64Url(
        encoder.encode(JSON.stringify({ c: payload.c, p: payload.p, iat: payload.iat })),
      );
      const signature = await crypto.subtle.sign('HMAC', await key(), encoder.encode(body));
      return `${body}.${toBase64Url(new Uint8Array(signature))}`;
    },

    async verify(token, now, roomCode) {
      const parts = token.split('.');
      const [body, encodedSignature] = parts;
      if (parts.length !== 2 || body === undefined || encodedSignature === undefined) {
        return { ok: false, reason: 'MALFORMED' };
      }
      const signature = fromBase64Url(encodedSignature);
      const payloadBytes = fromBase64Url(body);
      if (signature === null || payloadBytes === null) return { ok: false, reason: 'MALFORMED' };

      // La signature d'abord : on ne fait confiance à aucun octet du corps avant de l'avoir vérifiée.
      const valid = await crypto.subtle.verify(
        'HMAC',
        await key(),
        signature,
        encoder.encode(body),
      );
      if (!valid) return { ok: false, reason: 'BAD_SIGNATURE' };

      const payload = parsePayload(payloadBytes);
      if (payload === null || payload.iat - now > MAX_CLOCK_SKEW_MS) {
        return { ok: false, reason: 'MALFORMED' };
      }
      if (now - payload.iat > tokenTtlMs) return { ok: false, reason: 'EXPIRED' };
      if (payload.c !== roomCode) return { ok: false, reason: 'WRONG_ROOM' };
      return { ok: true, payload };
    },
  };
}
