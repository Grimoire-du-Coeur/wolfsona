// Parties complètes simulées, TOUS les messages sortants enregistrés : aucune fuite
// d'information cachée, cadence des envois, aucune chaîne destinée au joueur.
import {
  campOf,
  ROLE_IDS,
  ROLES,
  viewFor,
  type GameState,
  type PlayerId,
  type Player,
} from '@wolfsona/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { KNOWN_PROTOCOL_CODES, type ServerMessage } from '../protocol/index.js';
import { playToEnd, Rig, TEST_CODE, type LoggedMessage } from './testing/harness.js';

/**
 * Graines trouvées par recherche : la partie contient un tir de La Tour (un mort abat un joueur).
 * 7 joueurs : seed 1 ; 12 joueurs : seed 4 (avec un couple d'Amoureux).
 */
const GAMES = [
  { players: 7, seed: 1, play: 1001 },
  { players: 12, seed: 4, play: 1004 },
] as const;

interface Played {
  readonly players: number;
  readonly rig: Rig;
  readonly log: readonly LoggedMessage[];
  readonly towerShot: boolean;
  readonly ended: boolean;
}

async function simulate(players: number, seed: number, play: number): Promise<Played> {
  const rig = await Rig.withPlayers(players, { seed });
  await rig.host0.send({ type: 'start' });
  let towerShot = false;
  await playToEnd(rig, rig.clients, {
    seed: play,
    chat: true,
    churn: 0.05,
    onStep: (r) => {
      if (r.state.game?.phase.kind === 'deathTriggers') towerShot = true;
    },
  });
  // Après la partie : un refus avec `ref`, et une reprise qui en remplace une autre.
  await rig.clients[0]?.send({ type: 'chat', channel: 'public', text: ' ', ref: 'r1' });
  await rig.clients[1]?.resume();
  await rig.clients[1]?.resume();
  return {
    players,
    rig,
    log: rig.allMessages,
    towerShot,
    ended: rig.game.phase.kind === 'ended',
  };
}

let games: Played[] = [];
beforeAll(async () => {
  games = [];
  for (const g of GAMES) games.push(await simulate(g.players, g.seed, g.play));
});

const playerOf = (rig: Rig, entry: LoggedMessage): PlayerId => {
  const id = rig.clientOf(entry.connId)?.playerId ?? undefined;
  if (id === undefined) throw new Error('connexion inconnue');
  return id;
};

const gameOf = (entry: LoggedMessage): GameState => {
  const game = entry.room?.game;
  if (game === null || game === undefined) throw new Error('pas de partie à l’envoi');
  return game;
};

function mayKnow(game: GameState, viewer: Player, other: Player): boolean {
  if (game.phase.kind === 'ended') return true;
  if (other.id === viewer.id || !other.alive) return true;
  if (game.bonds.some((b) => b.players.includes(viewer.id) && b.players.includes(other.id))) {
    return true;
  }
  return ROLES[viewer.role].knowsAllies && viewer.role === other.role;
}

type Path = readonly (string | number)[];

function walk(value: unknown, path: Path, visit: (path: Path, leaf: string) => void): void {
  if (typeof value === 'string') visit(path, value);
  else if (Array.isArray(value)) {
    (value as unknown[]).forEach((item, i) => {
      walk(item, [...path, i], visit);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) walk(item, [...path, key], visit);
  }
}

/** Les rôles d'autres joueurs présents dans un message, hors ce que `viewFor` autorise. */
function roleLeaks(entry: LoggedMessage, viewerId: PlayerId): string[] {
  const roleIds = new Set<string>(ROLE_IDS);
  const leaks: string[] = [];
  if (entry.message.type !== 'state') {
    // Hors `state`, aucun rôle n'a de raison d'apparaître (jeton exclu : c'est une seule chaîne).
    walk(entry.message, [], (path, leaf) => {
      if (roleIds.has(leaf)) leaks.push(`${path.join('.')}=${leaf}`);
    });
    return leaks;
  }
  const game = gameOf(entry);
  const viewer = game.players.find((p) => p.id === viewerId);
  if (viewer === undefined) return ['spectateur inconnu'];
  const known = (id: PlayerId | undefined): boolean => {
    const other = game.players.find((p) => p.id === id);
    return other !== undefined && mayKnow(game, viewer, other);
  };
  const view = entry.message.view;
  walk(entry.message, [], (path, leaf) => {
    if (!roleIds.has(leaf)) return;
    const [root, section, index, field] = path;
    const label = `${path.join('.')}=${leaf}`;
    if (root !== 'view') leaks.push(label);
    else if (section === 'you' && index === 'role') {
      if (leaf !== viewer.role) leaks.push(label);
    } else if (section === 'players' && field === 'role' && typeof index === 'number') {
      if (!known(view.players[index]?.id)) leaks.push(label);
    } else if (section === 'events' && typeof index === 'number') {
      const event = view.events[index];
      if (event?.kind === 'death' && field === 'role' && known(event.player)) return;
      if (event?.kind === 'bonded' && field === 'partnerRole' && known(event.partner)) return;
      leaks.push(label);
    } else leaks.push(label);
  });
  return leaks;
}

const VIEW_KEYS = [
  'allyChoices',
  'attacks',
  'events',
  'phase',
  'pendingDeathAction',
  'players',
  'round',
  'votes',
  'winner',
  'you',
  'yourTurn',
].sort();

describe('anti-fuite sur parties complètes (7 et 12 joueurs)', () => {
  it('les parties simulées vont à leur terme et contiennent un tir de La Tour', () => {
    expect(games.map((g) => g.players)).toEqual([7, 12]);
    for (const g of games) {
      expect(g.ended).toBe(true);
      expect(g.towerShot).toBe(true);
      expect(
        g.rig.game.log.some((e) => e.event.kind === 'death' && e.event.cause === 'ability'),
      ).toBe(true);
      expect(g.log.length).toBeGreaterThan(100);
    }
  });

  it('(a) chaque message state est exactement viewFor(état complet) et rien de plus', () => {
    let checked = 0;
    for (const g of games) {
      for (const entry of g.log) {
        if (entry.message.type !== 'state') continue;
        const id = playerOf(g.rig, entry);
        expect(Object.keys(entry.message).sort()).toEqual(['deadline', 'now', 'type', 'view']);
        expect(entry.message.view).toEqual(viewFor(gameOf(entry), id));
        expect(Object.keys(entry.message.view).sort()).toEqual(VIEW_KEYS);
        expect(typeof entry.message.now).toBe('number');
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('(b) aucun message ne contient le rôle d’un joueur vivant que le destinataire ne peut pas connaître', () => {
    let hiddenSeen = 0;
    for (const g of games) {
      for (const entry of g.log) {
        const id = playerOf(g.rig, entry);
        expect(roleLeaks(entry, id), `${entry.message.type} -> ${id}`).toEqual([]);
        if (entry.message.type === 'state') {
          hiddenSeen += entry.message.view.players.filter((p) => p.role === null).length;
        }
      }
    }
    // Garde-fou : les vues contiennent bien des rôles masqués (le test n'est pas vide).
    expect(hiddenSeen).toBeGreaterThan(500);
  });

  it('(b) le contrôle détecte une fuite fabriquée', () => {
    const g = games[0] as Played;
    const entry = g.log.find(
      (l) => l.message.type === 'state' && l.message.view.phase === 'night' && l.room?.game,
    ) as LoggedMessage;
    const id = playerOf(g.rig, entry);
    const game = gameOf(entry);
    const viewer = game.players.find((p) => p.id === id) as Player;
    const secret = game.players.find((p) => p.alive && !mayKnow(game, viewer, p)) as Player;
    const view = (entry.message as Extract<ServerMessage, { type: 'state' }>).view;
    const leaky = {
      ...entry,
      message: {
        ...entry.message,
        view: {
          ...view,
          players: view.players.map((p) => (p.id === secret.id ? { ...p, role: secret.role } : p)),
        },
      },
    } as LoggedMessage;
    expect(roleLeaks(leaky, id)).toHaveLength(1);
    const chatLeak = {
      ...entry,
      message: { type: 'lobby', status: 'MOON' },
    } as unknown as LoggedMessage;
    expect(roleLeaks(chatLeak, id)).toEqual(['status=MOON']);
  });

  it('(c) le canal des loups et celui des morts ne sortent jamais de leur audience', () => {
    let wolfLive = 0;
    let wolfReplayed = 0;
    let deadLive = 0;
    for (const g of games) {
      const wolvesAtWrite = new Map<string, Set<PlayerId>>();
      const deadAtWrite = new Map<string, Set<PlayerId>>();
      const livingWolf = (game: GameState, id: PlayerId): boolean => {
        const p = game.players.find((q) => q.id === id);
        return (
          p !== undefined && p.alive && campOf(p.role) === 'wolves' && ROLES[p.role].knowsAllies
        );
      };
      for (const entry of g.log) {
        if (entry.message.type !== 'chat') continue;
        const { message } = entry.message;
        const game = gameOf(entry);
        const to = playerOf(g.rig, entry);
        if (message.channel === 'wolves') {
          expect(livingWolf(game, to), `loup vivant ${to}`).toBe(true);
          wolvesAtWrite.set(
            message.id,
            new Set(game.players.filter((p) => livingWolf(game, p.id)).map((p) => p.id)),
          );
          wolfLive++;
        }
        if (message.channel === 'dead') {
          expect(game.players.find((p) => p.id === to)?.alive, `mort ${to}`).toBe(false);
          deadAtWrite.set(
            message.id,
            new Set(game.players.filter((p) => !p.alive).map((p) => p.id)),
          );
          deadLive++;
        }
      }
      for (const entry of g.log) {
        if (entry.message.type !== 'chatHistory') continue;
        const to = playerOf(g.rig, entry);
        for (const m of entry.message.messages) {
          if (m.channel === 'wolves') {
            // Le destinataire était un loup vivant lorsque le message a été écrit.
            expect(wolvesAtWrite.get(m.id)?.has(to), `${m.id} -> ${to}`).toBe(true);
            wolfReplayed++;
          }
          if (m.channel === 'dead') expect(deadAtWrite.get(m.id)?.has(to)).toBe(true);
        }
      }
      // Les rôles ne changent jamais : un non-loup ne reçoit aucun message de loups, jamais.
      for (const entry of g.log) {
        const to = playerOf(g.rig, entry);
        const player = g.rig.game.players.find((p) => p.id === to);
        const wolf = player !== undefined && ROLES[player.role].knowsAllies;
        const texts =
          entry.message.type === 'chat'
            ? [entry.message.message]
            : entry.message.type === 'chatHistory'
              ? entry.message.messages
              : [];
        if (!wolf) expect(texts.filter((m) => m.channel === 'wolves')).toEqual([]);
      }
    }
    expect(wolfLive).toBeGreaterThan(5);
    expect(deadLive).toBeGreaterThan(2);
    expect(wolfReplayed).toBeGreaterThan(0);
  });
});

describe('cadence des envois', () => {
  it('l’échéance d’une étape de nuit n’est envoyée qu’à celui dont c’est le tour', () => {
    let nightStates = 0;
    for (const g of games) {
      for (const entry of g.log) {
        if (entry.message.type !== 'state') continue;
        const { view, deadline } = entry.message;
        if (view.phase === 'night') {
          expect(deadline !== null, `${view.you.id} ${String(view.round)}`).toBe(view.yourTurn);
          nightStates++;
        }
        if (view.phase === 'ended') expect(deadline).toBeNull();
        if (view.phase === 'day') expect(deadline).not.toBeNull();
      }
    }
    expect(nightStates).toBeGreaterThan(50);
  });

  it('aucun message state superflu : deux envois consécutifs sur une connexion diffèrent', () => {
    for (const g of games) {
      const last = new Map<string, string>();
      for (const entry of g.log) {
        if (entry.message.type !== 'state') continue;
        const body = JSON.stringify([entry.message.view, entry.message.deadline]);
        expect(last.get(entry.connId)).not.toBe(body);
        last.set(entry.connId, body);
      }
    }
  });
});

// ── Aucune chaîne destinée au joueur ──────────────────────────────────────────────

const PLAYER_ID = /^p_[a-z0-9]{16}$/;
const MESSAGE_ID = /^m_[a-z0-9]{12}$/;
const NAME = /^P\d+$/;
const TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const KEYS: Record<ServerMessage['type'], readonly string[]> = {
  welcome: ['code', 'playerId', 'token', 'type'],
  lobby: ['code', 'hostId', 'maxPlayers', 'minPlayers', 'players', 'status', 'type'],
  state: ['deadline', 'now', 'type', 'view'],
  chat: ['message', 'type'],
  chatHistory: ['messages', 'type'],
  error: ['code', 'ref', 'type'],
  closed: ['code', 'type'],
};
const CHAT_KEYS = ['at', 'channel', 'from', 'id', 'name', 'text'];

/**
 * Les chaînes libres d'un message sortant : seulement pseudos, corps de chat, codes connus,
 * identifiants, code du salon, jeton, ou (pour `state`) la vue elle-même (comparée à `viewFor`
 * par le test (a)). Renvoie les violations.
 */
function stringViolations(message: ServerMessage, roomCode: string): string[] {
  const bad: string[] = [];
  const need = (label: string, ok: boolean, value: unknown): void => {
    if (!ok) bad.push(`${label}=${JSON.stringify(value)}`);
  };
  const keys = Object.keys(message).sort();
  const allowed = KEYS[message.type];
  need(
    'clés',
    keys.every((k) => allowed.includes(k)),
    keys,
  );
  const chat = (m: Record<string, unknown>): void => {
    need('clés chat', Object.keys(m).sort().join() === CHAT_KEYS.join(), Object.keys(m));
    need('id', MESSAGE_ID.test(String(m['id'])), m['id']);
    need('canal', ['public', 'wolves', 'dead'].includes(String(m['channel'])), m['channel']);
    need('from', PLAYER_ID.test(String(m['from'])), m['from']);
    need('name', NAME.test(String(m['name'])), m['name']);
    need('texte', /^msg-\d+$/.test(String(m['text'])), m['text']);
  };
  switch (message.type) {
    case 'welcome':
      need('playerId', PLAYER_ID.test(message.playerId), message.playerId);
      need('token', TOKEN.test(message.token), 'jeton');
      need('code', message.code === roomCode, message.code);
      break;
    case 'lobby':
      need('code', message.code === roomCode, message.code);
      need('status', ['lobby', 'playing', 'ended'].includes(message.status), message.status);
      need('hostId', PLAYER_ID.test(message.hostId), message.hostId);
      for (const p of message.players) {
        need('id', PLAYER_ID.test(p.id), p.id);
        need('pseudo', NAME.test(p.name), p.name);
      }
      break;
    case 'state':
      need('deadline', message.deadline === null || typeof message.deadline === 'number', 0);
      need('now', typeof message.now === 'number', 0);
      break;
    case 'chat':
      chat({ ...message.message });
      break;
    case 'chatHistory':
      for (const m of message.messages) chat({ ...m });
      break;
    case 'error':
      need(
        'code',
        (KNOWN_PROTOCOL_CODES as readonly string[]).includes(message.code),
        message.code,
      );
      need('ref', message.ref === undefined || message.ref === 'r1', message.ref);
      break;
    case 'closed':
      need(
        'code',
        (KNOWN_PROTOCOL_CODES as readonly string[]).includes(message.code),
        message.code,
      );
      break;
  }
  return bad;
}

describe('aucune chaîne destinée au joueur', () => {
  it('toutes les chaînes libres sont des pseudos, textes de chat, codes, identifiants ou jetons', () => {
    const seen = new Set<string>();
    const codes = new Set<string>();
    for (const g of games) {
      for (const entry of g.log) {
        expect(stringViolations(entry.message, TEST_CODE), entry.message.type).toEqual([]);
        seen.add(entry.message.type);
        if (entry.message.type === 'error' || entry.message.type === 'closed') {
          codes.add(entry.message.code);
        }
      }
    }
    expect([...seen].sort()).toEqual(
      ['chat', 'chatHistory', 'closed', 'error', 'lobby', 'state', 'welcome'].sort(),
    );
    expect(codes.size).toBeGreaterThan(3);
    expect(codes.has('SESSION_REPLACED')).toBe(true);
  });

  it('le contrôle détecte une phrase en dur', () => {
    const wrong: ServerMessage[] = [
      { type: 'error', code: 'Une erreur est survenue' as never },
      { ...({ type: 'error', code: 'INTERNAL' } as const), message: 'Oups' } as ServerMessage,
      { type: 'closed', code: 'Salon fermé' as never },
      { type: 'welcome', playerId: 'Alice', token: 'x', code: TEST_CODE },
      {
        type: 'chat',
        message: {
          id: 'm_aaaaaaaaaaaa',
          channel: 'public',
          from: 'p_aaaaaaaaaaaaaaaa',
          name: 'P1',
          text: 'Bonjour',
          at: 1,
        },
      },
    ];
    for (const message of wrong) {
      expect(stringViolations(message, TEST_CODE), JSON.stringify(message)).not.toEqual([]);
    }
  });
});
