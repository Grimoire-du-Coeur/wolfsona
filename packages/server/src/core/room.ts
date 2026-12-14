// Noyau d'un salon : un réducteur pur et synchrone, `handle(state, event, deps)`.
//
// Il ne connaît ni le réseau, ni l'horloge, ni le stockage : l'hôte (Node ou Worker) lui passe
// des événements datés (`now`), exécute les effets renvoyés, et persiste l'état.
// Garanties : l'état reçu n'est jamais muté ; si rien ne change, la MÊME référence est renvoyée ;
// chaque message sortant est adressé à UN joueur (jamais de diffusion aveugle) ; la `view` d'un
// message `state` est exactement `viewFor(game, joueur)`.
//
// CHOIX DE RÈGLES (à reporter dans docs/ENGINE.md au lot C7) :
//  1. Pseudo : NFC, espaces réduits, caractères de contrôle retirés, 1 à 20 points de code,
//     unique sans tenir compte de la casse. Ordre des refus à l'arrivée : GAME_ALREADY_STARTED
//     (tout statut autre que lobby, `ended` compris), ROOM_FULL, NAME_INVALID, NAME_TAKEN.
//  2. Hôte : le premier membre. Salon d'attente ou partie terminée : si l'hôte est absent ou
//     déconnecté, le plus ancien membre connecté devient hôte et ne le perd plus au retour de
//     l'ancien. Sans membre connecté, l'hôte déconnecté est conservé. Pendant la partie l'hôte
//     ne change pas (il n'a aucun pouvoir) ; il est réévalué à la fin.
//  3. `kick` : hôte seulement (NOT_HOST), salon d'attente seulement (GAME_ALREADY_STARTED).
//     Une cible inconnue, ou soi-même, donne NOT_A_PLAYER. L'exclu reçoit `closed KICKED`.
//  4. `leave` : salon d'attente = retrait du membre ; partie ou fin = simple déconnexion.
//  5. Un déconnecté du salon d'attente reste membre (il compte dans les 12 et réserve son
//     pseudo) mais `start` ne distribue que les CONNECTÉS, et retire les autres des membres.
//  6. Diffusion : `lobby` (liste, hôte, statut) à chaque connecté quand elle change, quel que soit
//     le statut (le client a besoin des pseudos en partie). `state {view, deadline, now}` à un
//     joueur seulement si sa vue ou son échéance visible change ; toujours à la (re)connexion.
//  7. Échéance visible : une étape de nuit n'est communiquée qu'aux joueurs dont `yourTurn` est
//     vrai (null aux autres) ; publique de jour et pendant deathTriggers ; null en fin de partie.
//  8. Minuteur : clé = (manche, phase, étape de nuit, tête de la file des morts). L'échéance n'est
//     réarmée que si la clé change. Au `tick` avec now >= échéance : UN `timeout`, puis l'échéance
//     est réarmée à now + durée (même si le moteur échoue ou lève : pas de boucle chaude).
//  9. Chat `public` : ouvert en salon d'attente, le jour, en deathTriggers et en fin de partie,
//     fermé la nuit (CHAT_CLOSED). En partie, seuls les vivants écrivent (mort : CHAT_FORBIDDEN) ;
//     en fin de partie tout le monde, morts compris, peut écrire. Tout le monde lit.
// 10. Chat `wolves` : loups VIVANTS seulement (campOf === 'wolves' et knowsAllies), écriture
//     pendant toute la nuit, fermé sinon (CHAT_CLOSED). Autre joueur : CHAT_FORBIDDEN.
// 11. Chat `dead` : morts entre eux, à tout moment de la partie, jamais transmis à un vivant ;
//     un vivant qui y écrit reçoit CHAT_FORBIDDEN. En salon d'attente : CHAT_CLOSED.
//     La permission est contrôlée avant l'état de la phase (un joueur non autorisé n'apprend
//     rien sur l'ouverture d'un canal qui ne le concerne pas).
// 12. Chaque message mémorise ses destinataires AU MOMENT de l'envoi (tous les membres, connectés
//     ou non). `chatHistory` à la (re)connexion est filtré sur cette liste figée, jamais sur
//     l'état courant. Historique borné aux `maxChatHistory` derniers messages (canaux mêlés).
// 13. `playAgain` : hôte (NOT_HOST), partie terminée (GAME_NOT_ENDED sinon) ; mêmes membres (les
//     déconnectés aussi) et même code ; game = null ; TOUT le chat est vidé (chaque connecté
//     reçoit un `chatHistory` vide) : on ne garde pas de messages de loups ou de morts.
// 14. Expiration : lobby sans connexion depuis lobbyIdleMs ; partie terminée depuis endedTtlMs ;
//     âge roomMaxAgeMs dans tous les cas. Une partie EN COURS sans connexion n'expire qu'à
//     roomMaxAgeMs. À l'expiration : `closed ROOM_EXPIRED` + `close` pour chaque connecté (et pour
//     l'auteur de l'événement), puis `destroy`. Vérifiée à chaque événement, pas seulement au tick.
// 15. `wakeAt` = min(échéance de phase, expiration) : l'hôte arme son alarme dessus.
// 16. `join` d'un identifiant déjà membre = `connect`. `join`/`resume` reçus en `message` (l'hôte
//     les traite) donnent ALREADY_AUTHENTICATED ; un expéditeur non membre, NOT_AUTHENTICATED.
//     `welcome` (avec le jeton) est envoyé par l'hôte, avant les effets renvoyés.
// 17. Une erreur du moteur est relayée telle quelle (`error {code, ref}`) au seul émetteur ;
//     une exception du moteur (par ex. RangeError de `at`) devient INTERNAL.
// 18. Réconciliation (`reconcile`, après une hibernation) : elle diffuse comme un événement. Si
//     la liste, l'hôte ou une vue change, chaque connecté reçoit `lobby` / `state` (mêmes règles 6
//     et 7) ; sans changement, la même référence d'état revient et aucun message ne part.
// 19. `setRoles` : hôte seulement (NOT_HOST), salon d'attente seulement (GAME_ALREADY_STARTED).
//     `roles: null` efface le choix. Sinon : BAD_PLAYER_COUNT si la longueur sort de
//     [minPlayers, maxPlayers] ; INVALID_COMPOSITION si un identifiant est inconnu, si une partie
//     d'essai échoue (erreur du moteur relayée, exception = INTERNAL) ou si elle serait déjà
//     gagnée (`checkVictory` non nul). Tout refus laisse l'état intact (même référence).
// 20. Les rôles choisis sont publics : stockés triés dans l'ordre du registre (jamais dans l'ordre
//     envoyé), diffusés à chaque connecté dans `lobby.roles` ; un choix identique ne diffuse rien.
// 21. `start` avec des rôles choisis : BAD_PLAYER_COUNT si le nombre de connectés diffère de la
//     longueur de la liste ; sinon la liste est mélangée avec le rng du salon puis distribuée
//     dans l'ordre des membres connectés. Elle l'emporte sur `createGameFn`. Sans choix, la
//     composition par défaut est inchangée.
// 22. Le choix survit à join, leave, kick, changement d'hôte, début et fin de partie, playAgain.
// 23. L'action de jour (`day`) est relayée telle quelle au moteur, sans règle serveur : elle ne
//     réarme pas le minuteur et ne clôt pas le vote ; seul l'acteur reçoit un `state` modifié.
import {
  ROLES,
  ROLE_IDS,
  apply,
  campOf,
  checkVictory,
  createGame,
  createGameWithRoles,
  shuffle,
  viewFor,
  type Action,
  type GameState,
  type PlayerId,
  type PlayerView,
  type RoleId,
  type Result,
  type Rng,
} from '@wolfsona/shared';
import type {
  ChatChannel,
  ChatMessage,
  ClientAction,
  ClientMessage,
  ProtocolErrorCode,
  RoomStatus,
  ServerMessage,
} from '../protocol/index.js';
import type { RoomConfig } from './config.js';
import { generateMessageId } from './ids.js';
import { cleanName, cleanText, nameKey, stableStringify, textLength } from './text.js';

export interface RoomMember {
  readonly id: PlayerId;
  readonly name: string;
  readonly connected: boolean;
  /** Instant d'arrivée ; l'ordre du tableau `members` est l'ordre d'arrivée. */
  readonly joinedAt: number;
}

/** Message de chat tel que stocké : le protocole plus la liste figée des destinataires. */
export interface StoredChatMessage extends ChatMessage {
  readonly to: readonly PlayerId[];
}

/** État complet d'un salon : du JSON pur, sérialisable tel quel par l'hôte. */
export interface RoomState {
  readonly v: 1;
  readonly code: string;
  readonly members: readonly RoomMember[];
  readonly hostId: PlayerId | null;
  readonly status: RoomStatus;
  readonly game: GameState | null;
  /** Échéance de la phase en cours (ms), ou null. */
  readonly deadline: number | null;
  /** Clé de phase pour laquelle `deadline` a été armée. */
  readonly timerKey: string | null;
  readonly chat: readonly StoredChatMessage[];
  readonly createdAt: number;
  /** Depuis quand plus aucun membre n'est connecté ; null si au moins un l'est. */
  readonly emptySince: number | null;
  readonly endedAt: number | null;
  /** Prochain réveil nécessaire : min(échéance de phase, expiration). */
  readonly wakeAt: number | null;
  readonly expired: boolean;
  /** Rôles choisis par l'hôte ; null ou absent = composition par défaut ; lecture tolérante : un instantané antérieur n'a pas le champ. */
  readonly roles?: readonly RoleId[] | null;
}

export type RoomEvent =
  | {
      readonly type: 'join';
      readonly now: number;
      readonly playerId: PlayerId;
      readonly name: string;
    }
  | { readonly type: 'connect'; readonly now: number; readonly playerId: PlayerId }
  | { readonly type: 'disconnect'; readonly now: number; readonly playerId: PlayerId }
  | {
      readonly type: 'message';
      readonly now: number;
      readonly playerId: PlayerId;
      readonly message: ClientMessage;
    }
  | { readonly type: 'tick'; readonly now: number };

export type Effect =
  | { readonly type: 'send'; readonly to: PlayerId; readonly message: ServerMessage }
  /** `code` null = fermeture normale (départ volontaire). */
  | { readonly type: 'close'; readonly playerId: PlayerId; readonly code: ProtocolErrorCode | null }
  | { readonly type: 'destroy' };

export interface RoomDeps {
  readonly rng: Rng;
  readonly config: RoomConfig;
  /**
   * Point d'injection de test : fabrique de la partie (par défaut `createGame` de shared).
   * Un test passe ici `createGameWithRoles` pour imposer les rôles.
   */
  readonly createGameFn?: (ids: readonly PlayerId[], rng: Rng) => Result;
}

export interface HandleResult {
  readonly state: RoomState;
  readonly effects: readonly Effect[];
}

// ── Aides publiques ───────────────────────────────────────────────────────────────

/** Vrai si le joueur est un loup vivant (sans jamais citer de rôle : données du registre). */
export function isWolfChannelMember(game: GameState, playerId: PlayerId): boolean {
  const player = game.players.find((p) => p.id === playerId);
  return (
    player !== undefined &&
    player.alive &&
    campOf(player.role) === 'wolves' &&
    ROLES[player.role].knowsAllies
  );
}

export interface Snapshot {
  readonly view: PlayerView | null;
  readonly deadline: number | null;
}

/** Ce que ce joueur a le droit de voir : sa vue exacte et l'échéance qui lui est communiquée. */
export function visibleSnapshot(state: RoomState, playerId: PlayerId): Snapshot {
  if (state.game === null) return { view: null, deadline: null };
  const view = viewFor(state.game, playerId);
  if (view === null) return { view: null, deadline: null };
  const hidden = view.phase === 'ended' || (view.phase === 'night' && !view.yourTurn);
  return { view, deadline: hidden ? null : state.deadline };
}

/** Les instantanés de tous les membres (utile aux tests). */
export function visibleSnapshots(state: RoomState): Record<PlayerId, Snapshot> {
  return Object.fromEntries(state.members.map((m) => [m.id, visibleSnapshot(state, m.id)]));
}

export function createRoom(code: string, now: number, config: RoomConfig): RoomState {
  return finalize(
    {
      v: 1,
      code,
      members: [],
      hostId: null,
      status: 'lobby',
      game: null,
      deadline: null,
      timerKey: null,
      chat: [],
      createdAt: now,
      emptySince: now,
      endedAt: null,
      wakeAt: null,
      expired: false,
      roles: null,
    },
    now,
    config,
  );
}

/**
 * Remet les drapeaux `connected` en accord avec les connexions réellement ouvertes (après un
 * redémarrage de l'hôte). Prend `config` en plus : l'expiration et `wakeAt` en dépendent.
 */
export function reconcileConnections(
  state: RoomState,
  connectedIds: readonly PlayerId[],
  now: number,
  config: RoomConfig,
): RoomState {
  const open = new Set(connectedIds);
  const members = state.members.map((m) =>
    m.connected === open.has(m.id) ? m : { ...m, connected: open.has(m.id) },
  );
  const changed = members.some((m, i) => m !== state.members[i]);
  return finalize(changed ? { ...state, members } : state, now, config);
}

/**
 * Réconciliation qui diffuse : `reconcileConnections`, puis les messages que le changement impose
 * (nouvel hôte, déconnectés, vues). Sans changement d'état : mêmes références, aucun effet.
 */
export function reconcile(
  state: RoomState,
  connectedIds: readonly PlayerId[],
  now: number,
  config: RoomConfig,
): HandleResult {
  const next = reconcileConnections(state, connectedIds, now, config);
  if (next === state) return { state, effects: [] };
  return { state: next, effects: diffEffects(state, next, now, null, config) };
}

// ── Réducteur ─────────────────────────────────────────────────────────────────────

interface Step {
  readonly state: RoomState;
  readonly effects: readonly Effect[];
  /** Joueur à resynchroniser entièrement (lobby, état, historique de chat). */
  readonly sync: PlayerId | null;
}

export function handle(state: RoomState, event: RoomEvent, deps: RoomDeps): HandleResult {
  const { now } = event;
  const actor = event.type === 'tick' ? null : event.playerId;

  if (state.expired) {
    return {
      state,
      effects: [...closedEffects(actor === null ? [] : [actor], 'ROOM_EXPIRED'), destroy],
    };
  }
  if (now >= expiresAt(state, deps.config)) return expire(state, actor);

  const step = route(state, event, deps);
  const next = finalize(syncTimer(step.state, now, deps.config), now, deps.config);
  const effects = [
    ...step.effects,
    ...diffEffects(state, next, now, step.sync, deps.config),
    ...historyEffects(next, step.sync),
  ];
  return { state: next, effects };
}

function route(state: RoomState, event: RoomEvent, deps: RoomDeps): Step {
  switch (event.type) {
    case 'join':
      return onJoin(state, event.playerId, event.name, event.now, deps);
    case 'connect':
      return onConnect(state, event.playerId);
    case 'disconnect':
      return onDisconnect(state, event.playerId);
    case 'tick':
      return onTick(state, event.now, deps);
    case 'message':
      return onMessage(state, event.playerId, event.message, event.now, deps);
  }
}

const destroy: Effect = { type: 'destroy' };
const send = (to: PlayerId, message: ServerMessage): Effect => ({ type: 'send', to, message });
const noop = (state: RoomState): Step => ({ state, effects: [], sync: null });
const reject = (state: RoomState, to: PlayerId, code: ProtocolErrorCode, ref?: string): Step => ({
  state,
  effects: [send(to, ref === undefined ? { type: 'error', code } : { type: 'error', code, ref })],
  sync: null,
});

function closedEffects(ids: readonly PlayerId[], code: ProtocolErrorCode): Effect[] {
  return ids.flatMap((id): Effect[] => [
    send(id, { type: 'closed', code }),
    { type: 'close', playerId: id, code },
  ]);
}

// ── Arrivée, connexion ────────────────────────────────────────────────────────────

function onJoin(
  state: RoomState,
  playerId: PlayerId,
  rawName: string,
  now: number,
  deps: RoomDeps,
): Step {
  if (state.members.some((m) => m.id === playerId)) return onConnect(state, playerId);
  if (state.status !== 'lobby') return reject(state, playerId, 'GAME_ALREADY_STARTED');
  if (state.members.length >= deps.config.maxPlayers) return reject(state, playerId, 'ROOM_FULL');
  const name = cleanName(rawName);
  const length = textLength(name);
  if (length < 1 || length > deps.config.maxNameLength || nameKey(name) === '') {
    return reject(state, playerId, 'NAME_INVALID');
  }
  if (state.members.some((m) => nameKey(m.name) === nameKey(name))) {
    return reject(state, playerId, 'NAME_TAKEN');
  }
  const member: RoomMember = { id: playerId, name, connected: true, joinedAt: now };
  return { state: { ...state, members: [...state.members, member] }, effects: [], sync: playerId };
}

function onConnect(state: RoomState, playerId: PlayerId): Step {
  const member = state.members.find((m) => m.id === playerId);
  if (member === undefined) {
    return {
      state,
      effects: [
        send(playerId, { type: 'error', code: 'BAD_TOKEN' }),
        { type: 'close', playerId, code: 'BAD_TOKEN' },
      ],
      sync: null,
    };
  }
  return { state: setConnected(state, playerId, true), effects: [], sync: playerId };
}

function onDisconnect(state: RoomState, playerId: PlayerId): Step {
  const member = state.members.find((m) => m.id === playerId);
  if (member?.connected !== true) return noop(state);
  return { state: setConnected(state, playerId, false), effects: [], sync: null };
}

function setConnected(state: RoomState, playerId: PlayerId, connected: boolean): RoomState {
  const members = state.members.map((m) => (m.id === playerId ? { ...m, connected } : m));
  return { ...state, members };
}

// ── Messages des clients ──────────────────────────────────────────────────────────

function onMessage(
  state: RoomState,
  from: PlayerId,
  message: ClientMessage,
  now: number,
  deps: RoomDeps,
): Step {
  const ref = message.ref;
  if (!state.members.some((m) => m.id === from))
    return reject(state, from, 'NOT_AUTHENTICATED', ref);
  switch (message.type) {
    case 'join':
    case 'resume':
      return reject(state, from, 'ALREADY_AUTHENTICATED', ref);
    case 'start':
      return onStart(state, from, ref, deps);
    case 'action':
      return onAction(state, from, message.action, now, ref, deps);
    case 'chat':
      return onChat(state, from, message.channel, message.text, now, ref, deps);
    case 'leave':
      return onLeave(state, from);
    case 'kick':
      return onKick(state, from, message.playerId, ref);
    case 'playAgain':
      return onPlayAgain(state, from, ref);
    case 'setRoles':
      return onSetRoles(state, from, message.roles, ref, deps);
  }
}

function onSetRoles(
  state: RoomState,
  from: PlayerId,
  roles: readonly string[] | null,
  ref: string | undefined,
  deps: RoomDeps,
): Step {
  if (state.hostId !== from) return reject(state, from, 'NOT_HOST', ref);
  if (state.status !== 'lobby') return reject(state, from, 'GAME_ALREADY_STARTED', ref);
  if (roles === null)
    return noop((state.roles ?? null) === null ? state : { ...state, roles: null });
  const { minPlayers, maxPlayers } = deps.config;
  if (roles.length < minPlayers || roles.length > maxPlayers)
    return reject(state, from, 'BAD_PLAYER_COUNT', ref);
  const known = new Set<string>(ROLE_IDS);
  if (!roles.every((id) => known.has(id))) return reject(state, from, 'INVALID_COMPOSITION', ref);
  const sorted = ROLE_IDS.flatMap((id) => roles.filter((r) => r === id).map(() => id));
  const trial = safeRun(() =>
    createGameWithRoles(sorted.map((role, i) => ({ id: `essai-${String(i)}`, role }))),
  );
  if (trial === null) return reject(state, from, 'INTERNAL', ref);
  if (!trial.ok) return reject(state, from, trial.code, ref);
  if (checkVictory(trial.state) !== null) return reject(state, from, 'INVALID_COMPOSITION', ref);
  const current = state.roles ?? null;
  if (current !== null && stableStringify(current) === stableStringify(sorted)) return noop(state);
  return noop({ ...state, roles: sorted });
}

function onStart(state: RoomState, from: PlayerId, ref: string | undefined, deps: RoomDeps): Step {
  if (state.hostId !== from) return reject(state, from, 'NOT_HOST', ref);
  if (state.status !== 'lobby') return reject(state, from, 'GAME_ALREADY_STARTED', ref);
  const present = state.members.filter((m) => m.connected);
  if (present.length < deps.config.minPlayers)
    return reject(state, from, 'NOT_ENOUGH_PLAYERS', ref);
  if (present.length > deps.config.maxPlayers) return reject(state, from, 'TOO_MANY_PLAYERS', ref);
  const chosen = state.roles ?? null;
  if (chosen !== null && present.length !== chosen.length)
    return reject(state, from, 'BAD_PLAYER_COUNT', ref);
  const created = safeRun(() => {
    if (chosen === null) {
      return (deps.createGameFn ?? createGame)(
        present.map((m) => m.id),
        deps.rng,
      );
    }
    const dealt = shuffle(deps.rng, chosen);
    return createGameWithRoles(present.map((m, i) => ({ id: m.id, role: dealt[i] as RoleId })));
  });
  if (created === null) return reject(state, from, 'INTERNAL', ref);
  if (!created.ok) return reject(state, from, created.code, ref);
  return {
    state: { ...state, members: present, status: 'playing', game: created.state },
    effects: [],
    sync: null,
  };
}

function toEngineAction(playerId: PlayerId, action: ClientAction): Action {
  switch (action.kind) {
    case 'night':
      return action.options === undefined
        ? { type: 'night', playerId, targets: action.targets }
        : { type: 'night', playerId, targets: action.targets, options: action.options };
    case 'day':
      return action.options === undefined
        ? { type: 'day', playerId, targets: action.targets }
        : { type: 'day', playerId, targets: action.targets, options: action.options };
    case 'vote':
      return { type: 'vote', playerId, target: action.target };
    case 'deathAction':
      return { type: 'deathAction', playerId, targets: action.targets };
  }
}

/** Exécute le moteur ; `null` si une exception (par ex. RangeError de `at`) s'en échappe. */
function safeRun<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}

function withGame(state: RoomState, game: GameState, now: number): RoomState {
  const over = game.phase.kind === 'ended';
  return {
    ...state,
    game,
    status: over ? 'ended' : 'playing',
    endedAt: over ? (state.endedAt ?? now) : null,
  };
}

function onAction(
  state: RoomState,
  from: PlayerId,
  action: ClientAction,
  now: number,
  ref: string | undefined,
  deps: RoomDeps,
): Step {
  const game = state.game;
  if (game === null) return reject(state, from, 'GAME_NOT_STARTED', ref);
  if (!game.players.some((p) => p.id === from)) return reject(state, from, 'NOT_A_PLAYER', ref);
  const result = safeRun(() => apply(game, toEngineAction(from, action), deps.rng));
  if (result === null) return reject(state, from, 'INTERNAL', ref);
  if (!result.ok) return reject(state, from, result.code, ref);
  return { state: withGame(state, result.state, now), effects: [], sync: null };
}

function onTick(state: RoomState, now: number, deps: RoomDeps): Step {
  const game = state.game;
  if (game === null || state.deadline === null || now < state.deadline) return noop(state);
  const result = safeRun(() => apply(game, { type: 'timeout' }, deps.rng));
  // Dans tous les cas la clé est effacée : l'échéance est réarmée depuis `now`, jamais rejouée.
  const base = result?.ok === true ? withGame(state, result.state, now) : state;
  return { state: { ...base, timerKey: null }, effects: [], sync: null };
}

// ── Départ, exclusion, nouvelle partie ────────────────────────────────────────────

function onLeave(state: RoomState, from: PlayerId): Step {
  if (state.status !== 'lobby') {
    return {
      state: setConnected(state, from, false),
      effects: [{ type: 'close', playerId: from, code: null }],
      sync: null,
    };
  }
  return {
    state: { ...state, members: state.members.filter((m) => m.id !== from) },
    effects: [{ type: 'close', playerId: from, code: null }],
    sync: null,
  };
}

function onKick(state: RoomState, from: PlayerId, target: PlayerId, ref: string | undefined): Step {
  if (state.hostId !== from) return reject(state, from, 'NOT_HOST', ref);
  if (state.status !== 'lobby') return reject(state, from, 'GAME_ALREADY_STARTED', ref);
  if (target === from || !state.members.some((m) => m.id === target)) {
    return reject(state, from, 'NOT_A_PLAYER', ref);
  }
  return {
    state: { ...state, members: state.members.filter((m) => m.id !== target) },
    effects: closedEffects([target], 'KICKED'),
    sync: null,
  };
}

function onPlayAgain(state: RoomState, from: PlayerId, ref: string | undefined): Step {
  if (state.hostId !== from) return reject(state, from, 'NOT_HOST', ref);
  if (state.status !== 'ended') return reject(state, from, 'GAME_NOT_ENDED', ref);
  return {
    state: {
      ...state,
      status: 'lobby',
      game: null,
      deadline: null,
      timerKey: null,
      endedAt: null,
      chat: [],
    },
    effects: state.members
      .filter((m) => m.connected)
      .map((m) => send(m.id, { type: 'chatHistory', messages: [] })),
    sync: null,
  };
}

// ── Chat ──────────────────────────────────────────────────────────────────────────

type Audience =
  | { readonly ok: true; readonly to: readonly PlayerId[] }
  | { readonly ok: false; readonly code: ProtocolErrorCode };

const denied = (code: ProtocolErrorCode): Audience => ({ ok: false, code });

function audienceFor(state: RoomState, from: PlayerId, channel: ChatChannel): Audience {
  const game = state.game;
  if (game === null) {
    return channel === 'public'
      ? { ok: true, to: state.members.map((m) => m.id) }
      : denied('CHAT_CLOSED');
  }
  const me = game.players.find((p) => p.id === from);
  if (me === undefined) return denied('NOT_A_PLAYER');
  const phase = game.phase.kind;
  switch (channel) {
    case 'public':
      if (!me.alive && phase !== 'ended') return denied('CHAT_FORBIDDEN');
      if (phase === 'night') return denied('CHAT_CLOSED');
      return { ok: true, to: game.players.map((p) => p.id) };
    case 'wolves':
      if (!isWolfChannelMember(game, from)) return denied('CHAT_FORBIDDEN');
      if (phase !== 'night') return denied('CHAT_CLOSED');
      return {
        ok: true,
        to: game.players.filter((p) => isWolfChannelMember(game, p.id)).map((p) => p.id),
      };
    case 'dead':
      if (me.alive) return denied('CHAT_FORBIDDEN');
      return { ok: true, to: game.players.filter((p) => !p.alive).map((p) => p.id) };
  }
}

function onChat(
  state: RoomState,
  from: PlayerId,
  channel: ChatChannel,
  rawText: string,
  now: number,
  ref: string | undefined,
  deps: RoomDeps,
): Step {
  const audience = audienceFor(state, from, channel);
  if (!audience.ok) return reject(state, from, audience.code, ref);
  const text = cleanText(rawText);
  const length = textLength(text);
  if (length < 1 || length > deps.config.maxChatLength) {
    return reject(state, from, 'TEXT_INVALID', ref);
  }
  const author = state.members.find((m) => m.id === from);
  if (author === undefined) return reject(state, from, 'NOT_AUTHENTICATED', ref);
  const stored: StoredChatMessage = {
    id: generateMessageId(deps.rng),
    channel,
    from,
    name: author.name,
    text,
    at: now,
    to: audience.to,
  };
  const chat = [...state.chat, stored].slice(-deps.config.maxChatHistory);
  const online = new Set(state.members.filter((m) => m.connected).map((m) => m.id));
  return {
    state: { ...state, chat },
    effects: audience.to
      .filter((id) => online.has(id))
      .map((id) => send(id, { type: 'chat', message: publicChat(stored) })),
    sync: null,
  };
}

function publicChat(message: StoredChatMessage): ChatMessage {
  return {
    id: message.id,
    channel: message.channel,
    from: message.from,
    name: message.name,
    text: message.text,
    at: message.at,
  };
}

/** L'historique d'un joueur : filtré sur les destinataires figés à l'envoi. */
function historyEffects(state: RoomState, sync: PlayerId | null): Effect[] {
  if (sync === null) return [];
  const messages = state.chat.filter((m) => m.to.includes(sync)).map(publicChat);
  return [send(sync, { type: 'chatHistory', messages })];
}

// ── Minuteur, hôte, expiration ────────────────────────────────────────────────────

function timerSpec(game: GameState | null, config: RoomConfig): { key: string; ms: number } | null {
  if (game === null) return null;
  const phase = game.phase;
  const round = String(game.round);
  switch (phase.kind) {
    case 'night':
      return { key: `${round}:night:${String(phase.step)}`, ms: config.nightStepMs };
    case 'day':
      return { key: `${round}:day`, ms: config.dayMs };
    case 'deathTriggers':
      return {
        key: `${round}:deathTriggers:${phase.queue[0] ?? ''}`,
        ms: config.deathActionMs,
      };
    case 'ended':
      return null;
  }
}

/** Arme l'échéance quand la clé de phase change ; ne la repousse jamais sinon. */
function syncTimer(state: RoomState, now: number, config: RoomConfig): RoomState {
  const spec = timerSpec(state.game, config);
  if (spec === null) {
    return state.timerKey === null && state.deadline === null
      ? state
      : { ...state, timerKey: null, deadline: null };
  }
  if (spec.key === state.timerKey) return state;
  return { ...state, timerKey: spec.key, deadline: now + spec.ms };
}

function expiresAt(state: RoomState, config: RoomConfig): number {
  let at = state.createdAt + config.roomMaxAgeMs;
  if (state.status === 'lobby' && state.emptySince !== null) {
    at = Math.min(at, state.emptySince + config.lobbyIdleMs);
  }
  if (state.status === 'ended' && state.endedAt !== null) {
    at = Math.min(at, state.endedAt + config.endedTtlMs);
  }
  return at;
}

function electHost(state: RoomState): PlayerId | null {
  if (state.status === 'playing') return state.hostId;
  const current = state.members.find((m) => m.id === state.hostId);
  if (current?.connected === true) return current.id;
  const oldest = state.members.find((m) => m.connected);
  return oldest?.id ?? current?.id ?? state.members[0]?.id ?? null;
}

/** Hôte, `emptySince` et `wakeAt` : les champs dérivés. Même référence si rien ne change. */
function finalize(state: RoomState, now: number, config: RoomConfig): RoomState {
  const hostId = electHost(state);
  const anyConnected = state.members.some((m) => m.connected);
  const emptySince = anyConnected ? null : (state.emptySince ?? now);
  const base = { ...state, hostId, emptySince };
  const wakeAt = Math.min(state.deadline ?? Infinity, expiresAt(base, config));
  if (hostId === state.hostId && emptySince === state.emptySince && wakeAt === state.wakeAt) {
    return state;
  }
  return { ...base, wakeAt };
}

function expire(state: RoomState, actor: PlayerId | null): HandleResult {
  const ids = new Set(state.members.filter((m) => m.connected).map((m) => m.id));
  if (actor !== null) ids.add(actor);
  return {
    state: {
      ...state,
      members: state.members.map((m) => (m.connected ? { ...m, connected: false } : m)),
      deadline: null,
      timerKey: null,
      wakeAt: null,
      expired: true,
    },
    effects: [...closedEffects([...ids], 'ROOM_EXPIRED'), destroy],
  };
}

// ── Diffusion ─────────────────────────────────────────────────────────────────────

function lobbySignature(state: RoomState): string {
  return stableStringify([
    state.status,
    state.hostId,
    state.members.map((m) => [m.id, m.name, m.connected]),
    state.roles ?? null,
  ]);
}

function lobbyMessage(state: RoomState, hostId: PlayerId, config: RoomConfig): ServerMessage {
  return {
    type: 'lobby',
    code: state.code,
    status: state.status,
    hostId,
    players: state.members.map((m) => ({
      id: m.id,
      name: m.name,
      connected: m.connected,
      isHost: m.id === hostId,
    })),
    roles: state.roles ?? null,
    minPlayers: config.minPlayers,
    maxPlayers: config.maxPlayers,
  };
}

/**
 * Messages à envoyer après un changement : `lobby` si la liste change, `state` à chaque joueur
 * dont la vue ou l'échéance visible diffère. `force` : joueur resynchronisé quoi qu'il arrive.
 */
function diffEffects(
  before: RoomState,
  after: RoomState,
  now: number,
  force: PlayerId | null,
  config: RoomConfig,
): Effect[] {
  const hostId = after.hostId;
  const online = after.members.filter((m) => m.connected);
  if (hostId === null || online.length === 0) return [];
  const lobbyChanged = lobbySignature(before) !== lobbySignature(after);
  const effects: Effect[] = [];
  for (const member of online) {
    if (lobbyChanged || member.id === force)
      effects.push(send(member.id, lobbyMessage(after, hostId, config)));
  }
  for (const member of online) {
    const next = visibleSnapshot(after, member.id);
    if (next.view === null) continue;
    const changed =
      member.id === force ||
      stableStringify(visibleSnapshot(before, member.id)) !== stableStringify(next);
    if (changed) {
      effects.push(
        send(member.id, { type: 'state', view: next.view, deadline: next.deadline, now }),
      );
    }
  }
  return effects;
}
