// Identifiants : codes de salon, joueurs, messages. Tout l'aléatoire est injecté (`Rng`).
import { pickIndex, type PlayerId, type Rng } from '@wolfsona/shared';

/** Sans I, L, O, 0, 1 : indistinguables à l'oral ou en police sans empattement. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const PLAYER_ID_LENGTH = 16;
const MESSAGE_ID_LENGTH = 12;

function randomString(rng: Rng, alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet.charAt(pickIndex(rng, alphabet.length));
  return out;
}

export function generateRoomCode(rng: Rng): string {
  return randomString(rng, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH);
}

/** Ce que tape un joueur : espaces autour ignorés, casse ignorée. */
export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidRoomCode(input: string): boolean {
  const code = normalizeRoomCode(input);
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const char of code) if (!ROOM_CODE_ALPHABET.includes(char)) return false;
  return true;
}

/** Identifiant opaque : n'encode ni pseudo ni ordre d'arrivée. */
export function generatePlayerId(rng: Rng): PlayerId {
  return `p_${randomString(rng, ID_ALPHABET, PLAYER_ID_LENGTH)}`;
}

export function generateMessageId(rng: Rng): string {
  return `m_${randomString(rng, ID_ALPHABET, MESSAGE_ID_LENGTH)}`;
}

/**
 * Générateur de production, fondé sur `crypto.getRandomValues` (global WebCrypto, présent sous
 * Node 22 et dans les Workers). C'est l'un des deux seuls endroits du noyau qui touchent aux
 * globaux de crypto ; il est injecté partout ailleurs.
 */
export function cryptoRng(): Rng {
  const buffer = new Uint32Array(2);
  return () => {
    crypto.getRandomValues(buffer);
    // 53 bits (26 + 27) : exactement la précision d'un double, résultat dans [0, 1).
    const high = (buffer[0] ?? 0) >>> 5;
    const low = (buffer[1] ?? 0) >>> 6;
    return (high * 67108864 + low) / 9007199254740992;
  };
}
