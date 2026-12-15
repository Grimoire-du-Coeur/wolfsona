// Validation à la main des messages client : `unknown` partout, ne lève jamais.
import {
  MAX_CHAT_RAW_LENGTH,
  MAX_ID_LENGTH,
  MAX_MESSAGE_BYTES,
  MAX_NAME_RAW_LENGTH,
  MAX_OPTION_LENGTH,
  MAX_OPTIONS,
  MAX_ROLE_ID_LENGTH,
  MAX_ROLES,
  MAX_REF_LENGTH,
  MAX_TARGETS,
  MAX_TOKEN_LENGTH,
} from './limits.js';
import type { ChatChannel, ClientAction, ClientMessage } from './messages.js';

export type ParseResult =
  | { readonly ok: true; readonly message: ClientMessage }
  | {
      readonly ok: false;
      readonly code: 'BAD_MESSAGE' | 'MESSAGE_TOO_LARGE';
      readonly ref?: string;
    };

type Obj = Readonly<Record<string, unknown>>;

const encoder = new TextEncoder();

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Lit une propriété propre (jamais héritée du prototype). */
function field(obj: Obj, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function boundedString(value: unknown, max: number, allowEmpty: boolean): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  if (!allowEmpty && value.length === 0) return null;
  return value;
}

function stringList(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value as unknown[]) {
    const s = boundedString(item, maxLength, false);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}

/** Corps commun des actions `night` et `day` : cibles obligatoires, options facultatives. */
function parseTargetsAction(raw: Obj, kind: 'night' | 'day'): ClientAction | null {
  const targets = stringList(field(raw, 'targets'), MAX_TARGETS, MAX_ID_LENGTH);
  if (targets === null) return null;
  const rawOptions = field(raw, 'options');
  if (rawOptions === undefined) return { kind, targets };
  const options = stringList(rawOptions, MAX_OPTIONS, MAX_OPTION_LENGTH);
  return options === null ? null : { kind, targets, options };
}

function parseAction(raw: unknown): ClientAction | null {
  if (!isObject(raw)) return null;
  const kind = field(raw, 'kind');
  if (kind === 'night' || kind === 'day') return parseTargetsAction(raw, kind);
  if (kind === 'vote') {
    const target = field(raw, 'target');
    if (target === null) return { kind, target: null };
    const id = boundedString(target, MAX_ID_LENGTH, false);
    return id === null ? null : { kind, target: id };
  }
  if (kind === 'deathAction') {
    const targets = stringList(field(raw, 'targets'), MAX_TARGETS, MAX_ID_LENGTH);
    return targets === null ? null : { kind, targets };
  }
  // Inclut 'timeout' : réservé au serveur.
  return null;
}

function parseChannel(value: unknown): ChatChannel | null {
  return value === 'public' || value === 'wolves' || value === 'dead' ? value : null;
}

/** Reconstruit le message : les champs en trop ne sont jamais recopiés. */
function build(obj: Obj, ref: string | undefined): ClientMessage | null {
  const withRef = <T extends object>(m: T): T & { readonly ref?: string } =>
    ref === undefined ? m : { ...m, ref };
  const type = field(obj, 'type');
  switch (type) {
    case 'join': {
      const name = boundedString(field(obj, 'name'), MAX_NAME_RAW_LENGTH, true);
      return name === null ? null : withRef({ type, name });
    }
    case 'resume': {
      const token = boundedString(field(obj, 'token'), MAX_TOKEN_LENGTH, false);
      return token === null ? null : withRef({ type, token });
    }
    case 'start':
    case 'leave':
    case 'playAgain':
      return withRef({ type });
    case 'action': {
      const action = parseAction(field(obj, 'action'));
      return action === null ? null : withRef({ type, action });
    }
    case 'chat': {
      const channel = parseChannel(field(obj, 'channel'));
      const text = boundedString(field(obj, 'text'), MAX_CHAT_RAW_LENGTH, true);
      return channel === null || text === null ? null : withRef({ type, channel, text });
    }
    case 'kick': {
      const playerId = boundedString(field(obj, 'playerId'), MAX_ID_LENGTH, false);
      return playerId === null ? null : withRef({ type, playerId });
    }
    case 'setRoles': {
      if (!Object.hasOwn(obj, 'roles')) return null;
      const rawRoles = obj['roles'];
      if (rawRoles === null) return withRef({ type, roles: null });
      const roles = stringList(rawRoles, MAX_ROLES, MAX_ROLE_ID_LENGTH);
      return roles === null ? null : withRef({ type, roles });
    }
    default:
      return null;
  }
}

/** Ne lève jamais. `ref` n'est renvoyé dans l'échec que s'il est lui-même valide. */
export function parseClientMessage(raw: string): ParseResult {
  try {
    if (typeof raw !== 'string') return { ok: false, code: 'BAD_MESSAGE' };
    // Un octet UTF-8 vaut au moins une unité UTF-16 : court-circuit sans allouer.
    if (raw.length > MAX_MESSAGE_BYTES || encoder.encode(raw).length > MAX_MESSAGE_BYTES) {
      return { ok: false, code: 'MESSAGE_TOO_LARGE' };
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, code: 'BAD_MESSAGE' };
    }
    if (!isObject(json)) return { ok: false, code: 'BAD_MESSAGE' };

    const rawRef = field(json, 'ref');
    let ref: string | undefined;
    if (rawRef !== undefined) {
      const checked = boundedString(rawRef, MAX_REF_LENGTH, true);
      if (checked === null) return { ok: false, code: 'BAD_MESSAGE' };
      ref = checked;
    }
    const message = build(json, ref);
    if (message === null) {
      return ref === undefined
        ? { ok: false, code: 'BAD_MESSAGE' }
        : { ok: false, code: 'BAD_MESSAGE', ref };
    }
    return { ok: true, message };
  } catch {
    return { ok: false, code: 'BAD_MESSAGE' };
  }
}
