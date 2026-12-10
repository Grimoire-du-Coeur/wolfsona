// Validation à la main des trames reçues du serveur. Ne lève jamais : toute trame inexploitable
// (JSON invalide, type inconnu, champ manquant ou mal typé, `pong`) renvoie `null` et est ignorée.
import { KNOWN_PROTOCOL_CODES } from '@wolfsona/protocol';
import type {
  ChatChannel,
  ChatMessage,
  LobbyPlayer,
  ProtocolErrorCode,
  RoomStatus,
  ServerMessage,
} from '@wolfsona/protocol';
import { ROLES } from '@wolfsona/shared';
import type {
  Camp,
  DeathCause,
  GameEvent,
  NightChoice,
  PlayerSummary,
  PlayerView,
  RoleId,
  Winner,
} from '@wolfsona/shared';

type Rec = Readonly<Record<string, unknown>>;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isStrArray = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every(isStr);
const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);

const isRoleId = (v: unknown): v is RoleId => isStr(v) && Object.hasOwn(ROLES, v);
const isCamp = oneOf<Camp>(['village', 'wolves', 'solo']);
const isCause = oneOf<DeathCause>(['night', 'vote', 'grief', 'ability']);
/** Table exhaustive : le compilateur force l'ajout de tout futur `Winner`. */
const WINNERS: Readonly<Record<Winner, true>> = {
  village: true,
  wolves: true,
  lovers: true,
  hangedMan: true,
  devil: true,
  none: true,
};
const isWinner = oneOf<Winner>(Object.keys(WINNERS) as Winner[]);
const isPhase = oneOf<PlayerView['phase']>(['night', 'day', 'deathTriggers', 'ended']);
const isChannel = oneOf<ChatChannel>(['public', 'wolves', 'dead']);
const isStatus = oneOf<RoomStatus>(['lobby', 'playing', 'ended']);

const known: ReadonlySet<string> = new Set(KNOWN_PROTOCOL_CODES);

/** Un code inconnu (serveur plus récent que le client) est rabattu sur `INTERNAL`. */
function toCode(v: unknown): ProtocolErrorCode | null {
  if (!isStr(v)) return null;
  return known.has(v) ? (v as ProtocolErrorCode) : 'INTERNAL';
}

function mapRecord<T>(v: unknown, check: (x: unknown) => T | null): Record<string, T> | null {
  if (!isRecord(v)) return null;
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(v)) {
    const checked = check(value);
    if (checked === null) return null;
    out[key] = checked;
  }
  return out;
}

/** Un vote vaut un identifiant, ou `null` (vote blanc) : on l'enveloppe pour `mapRecord`. */
function parseVotes(v: unknown): Record<string, string | null> | null {
  const wrapped = mapRecord(v, (x) => (x === null || isStr(x) ? { value: x } : null));
  if (wrapped === null) return null;
  return Object.fromEntries(Object.entries(wrapped).map(([k, w]) => [k, w.value]));
}

/**
 * Un événement inconnu ou mal formé renvoie `null`, et `parseView` refuse alors la vue entière :
 * mieux vaut ignorer la trame que d'afficher un état que le client ne comprend pas.
 */
function parseEvent(v: unknown): GameEvent | null {
  if (!isRecord(v)) return null;
  switch (v['kind']) {
    case 'phaseStarted': {
      const { phase, round } = v;
      return (phase === 'night' || phase === 'day') && isNum(round)
        ? { kind: 'phaseStarted', phase, round }
        : null;
    }
    case 'death': {
      const { player, role, cause } = v;
      return isStr(player) && isRoleId(role) && isCause(cause)
        ? { kind: 'death', player, role, cause }
        : null;
    }
    case 'noElimination':
      return { kind: 'noElimination' };
    case 'inspection': {
      const { target, camp } = v;
      return isStr(target) && isCamp(camp) ? { kind: 'inspection', target, camp } : null;
    }
    case 'linked': {
      const { players } = v;
      const [a, b] = Array.isArray(players) ? (players as unknown[]) : [];
      return isStr(a) && isStr(b) ? { kind: 'linked', players: [a, b] } : null;
    }
    case 'bonded': {
      const { partner, partnerRole } = v;
      return isStr(partner) && isRoleId(partnerRole)
        ? { kind: 'bonded', partner, partnerRole }
        : null;
    }
    case 'glimpse':
      return isStr(v['player']) ? { kind: 'glimpse', player: v['player'] } : null;
    case 'wolvesChoice': {
      const { target } = v;
      return target === null || isStr(target) ? { kind: 'wolvesChoice', target } : null;
    }
    case 'revived':
      return isStr(v['player']) ? { kind: 'revived', player: v['player'] } : null;
    case 'fortune':
      return isRoleId(v['power']) ? { kind: 'fortune', power: v['power'] } : null;
    case 'attackSurvived':
      return isStr(v['player']) ? { kind: 'attackSurvived', player: v['player'] } : null;
    case 'composition': {
      const { roles } = v;
      return Array.isArray(roles) && roles.every(isRoleId) ? { kind: 'composition', roles } : null;
    }
    case 'verdict': {
      const { player, just, wolfVote } = v;
      return isStr(player) && isBool(just) && isBool(wolfVote)
        ? { kind: 'verdict', player, just, wolfVote }
        : null;
    }
    case 'roleRevealed': {
      const { player, role } = v;
      return isStr(player) && isRoleId(role) ? { kind: 'roleRevealed', player, role } : null;
    }
    case 'converted':
      return isCamp(v['camp']) ? { kind: 'converted', camp: v['camp'] } : null;
    case 'sentenceLifted':
      return isStr(v['player']) ? { kind: 'sentenceLifted', player: v['player'] } : null;
    case 'gameOver':
      return isWinner(v['winner']) ? { kind: 'gameOver', winner: v['winner'] } : null;
    default:
      return null;
  }
}

function parseSummary(v: unknown): PlayerSummary | null {
  if (!isRecord(v)) return null;
  const { id, alive, role, camp } = v;
  if (!isStr(id) || !isBool(alive)) return null;
  if (camp !== null && !isCamp(camp)) return null;
  if (role === null) return { id, alive, role: null, camp };
  return isRoleId(role) ? { id, alive, role, camp } : null;
}

function parseNightChoice(v: unknown): NightChoice | null {
  if (!isRecord(v)) return null;
  const { targets, options } = v;
  return isStrArray(targets) && isStrArray(options) ? { targets, options } : null;
}

/** Valide `view` au niveau nécessaire à l'affichage (champs lus par l'interface). */
function parseView(v: unknown): PlayerView | null {
  if (!isRecord(v)) return null;
  const you = v['you'];
  if (!isRecord(you)) return null;
  const { id, role, alive, roleState } = you;
  if (!isStr(id) || !isRoleId(role) || !isBool(alive) || !isRecord(roleState)) return null;

  const { round, phase, yourTurn, players, votes, attacks, allyChoices, pendingDeathAction } = v;
  const { winner, events } = v;
  if (!isNum(round) || !isPhase(phase) || !isBool(yourTurn)) return null;
  if (!Array.isArray(players) || !Array.isArray(events)) return null;
  if (pendingDeathAction !== null && !isStr(pendingDeathAction)) return null;
  if (winner !== null && !isWinner(winner)) return null;
  if (attacks !== null && !isStrArray(attacks)) return null;

  const summaries: PlayerSummary[] = [];
  for (const p of players as unknown[]) {
    const summary = parseSummary(p);
    if (summary === null) return null;
    summaries.push(summary);
  }
  const parsedEvents: GameEvent[] = [];
  for (const e of events as unknown[]) {
    const event = parseEvent(e);
    if (event === null) return null;
    parsedEvents.push(event);
  }
  const parsedVotes = votes === null ? null : parseVotes(votes);
  if (votes !== null && parsedVotes === null) return null;
  const parsedAllies = allyChoices === null ? null : mapRecord(allyChoices, parseNightChoice);
  if (allyChoices !== null && parsedAllies === null) return null;

  return {
    you: { id, role, alive, roleState },
    round,
    phase,
    yourTurn,
    players: summaries,
    votes: parsedVotes,
    attacks,
    allyChoices: parsedAllies,
    pendingDeathAction,
    winner,
    events: parsedEvents,
  };
}

function parseChatMessage(v: unknown): ChatMessage | null {
  if (!isRecord(v)) return null;
  const { id, channel, from, name, text, at } = v;
  return isStr(id) && isChannel(channel) && isStr(from) && isStr(name) && isStr(text) && isNum(at)
    ? { id, channel, from, name, text, at }
    : null;
}

function parseLobbyPlayer(v: unknown): LobbyPlayer | null {
  if (!isRecord(v)) return null;
  const { id, name, connected, isHost } = v;
  return isStr(id) && isStr(name) && isBool(connected) && isBool(isHost)
    ? { id, name, connected, isHost }
    : null;
}

/** `roles` du lobby : `null` ou liste d'identifiants connus ; `undefined` = message refusé. */
function parseRoleList(v: unknown): readonly RoleId[] | null | undefined {
  if (v === null) return null;
  const list = parseList(v, (x) => (isRoleId(x) ? x : null));
  return list ?? undefined;
}

function parseList<T>(v: unknown, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const item of v as unknown[]) {
    const parsed = parse(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function parseMessage(v: Rec): ServerMessage | null {
  switch (v['type']) {
    case 'welcome': {
      const { playerId, token, code } = v;
      return isStr(playerId) && isStr(token) && isStr(code)
        ? { type: 'welcome', playerId, token, code }
        : null;
    }
    case 'lobby': {
      const { code, status, hostId, players, minPlayers, maxPlayers, roles } = v;
      const list = parseList(players, parseLobbyPlayer);
      if (!isStr(code) || !isStatus(status) || !isStr(hostId) || list === null) return null;
      if (!isNum(minPlayers) || !isNum(maxPlayers)) return null;
      const parsedRoles = parseRoleList(roles);
      if (parsedRoles === undefined) return null;
      // Le type du protocole fige 6 et 12 (constantes de `shared`) ; la valeur reçue est conservée.
      return {
        type: 'lobby',
        code,
        status,
        hostId,
        players: list,
        roles: parsedRoles,
        minPlayers: minPlayers as 6,
        maxPlayers: maxPlayers as 12,
      };
    }
    case 'state': {
      const view = parseView(v['view']);
      const { deadline, now } = v;
      if (view === null || !isNum(now)) return null;
      if (deadline !== null && !isNum(deadline)) return null;
      return { type: 'state', view, deadline, now };
    }
    case 'chat': {
      const message = parseChatMessage(v['message']);
      return message === null ? null : { type: 'chat', message };
    }
    case 'chatHistory': {
      const messages = parseList(v['messages'], parseChatMessage);
      return messages === null ? null : { type: 'chatHistory', messages };
    }
    case 'error': {
      const code = toCode(v['code']);
      if (code === null) return null;
      const { ref } = v;
      if (ref === undefined) return { type: 'error', code };
      return isStr(ref) ? { type: 'error', code, ref } : null;
    }
    case 'closed': {
      const code = toCode(v['code']);
      return code === null ? null : { type: 'closed', code };
    }
    default:
      return null;
  }
}

/** `null` : trame à ignorer. Le battement (`pong`) est celui de la WebSocket, pas du JSON. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  return isRecord(data) ? parseMessage(data) : null;
}
