// Harnais de TEST du salon : horloge manuelle, stockage / connexions / réveil en mémoire, signer
// HMAC réel (secret de test), enregistrement de TOUS les messages sortants et aides pour jouer
// une partie complète. Utilisé seulement par les `*.test.ts` ; exclu de la couverture (voir
// vitest.config.ts). Ne jamais l'importer en production.
import {
  createGameWithRoles,
  pick,
  type GameState,
  type PlayerId,
  type PlayerView,
  type Result,
  type RoleId,
  type Rng,
} from '@wolfsona/shared';
import type { ClientMessage, ProtocolErrorCode, ServerMessage } from '../../protocol/index.js';
import { DEFAULT_ROOM_CONFIG, type RoomConfig } from '../config.js';
import {
  RoomHost,
  type Connections,
  type RoomHostPorts,
  type RoomStorage,
  type Scheduler,
} from '../host.js';
import type { RoomState } from '../room.js';
import { createHmacSigner, type TokenSigner } from '../session.js';
import { seededRng } from './seeded-rng.js';

export const TEST_SECRET = 'secret-de-test-0123456789-abcdefghij';
export const T0 = 1_000_000;
export const TEST_CODE = 'AB2CD';

// ── Ports en mémoire ──────────────────────────────────────────────────────────────

export class ManualClock {
  now: number;
  constructor(start = T0) {
    this.now = start;
  }
  readonly read = (): number => this.now;
  advance(ms: number): void {
    this.now += ms;
  }
  set(at: number): void {
    this.now = at;
  }
}

export class MemoryStorage implements RoomStorage {
  stored: RoomState | null = null;
  saves = 0;
  deletes = 0;
  failSaves = false;
  failLoads = false;

  load(): Promise<RoomState | null> {
    if (this.failLoads) return Promise.reject(new Error('load'));
    return Promise.resolve(this.stored);
  }
  save(state: RoomState): Promise<void> {
    if (this.failSaves) return Promise.reject(new Error('save'));
    this.saves++;
    this.stored = state;
    return Promise.resolve();
  }
  delete(): Promise<void> {
    this.deletes++;
    this.stored = null;
    return Promise.resolve();
  }
}

export class MemoryScheduler implements Scheduler {
  /** Tous les appels, dans l'ordre. */
  readonly calls: (number | null)[] = [];
  /** Échoue au prochain appel seulement. */
  failNext = false;
  /** Échoue aux `failures` prochains appels (décompté à chaque échec). */
  failures = 0;
  /** Échoue à tous les appels tant qu'il est vrai. */
  failAlways = false;
  /** Nombre total d'appels reçus, échecs compris. */
  attempts = 0;
  get current(): number | null | undefined {
    return this.calls.at(-1);
  }
  setWake(at: number | null): void {
    this.attempts++;
    if (this.failAlways || this.failures > 0 || this.failNext) {
      if (this.failures > 0) this.failures--;
      this.failNext = false;
      throw new Error('setWake');
    }
    this.calls.push(at);
  }
}

export interface LoggedMessage {
  readonly seq: number;
  readonly connId: string;
  readonly message: ServerMessage;
  /** L'état COMPLET du salon au moment exact de l'envoi. */
  readonly room: RoomState | null;
}

export class MemoryConnections implements Connections {
  readonly log: LoggedMessage[] = [];
  readonly closes: { readonly connId: string; readonly code: number }[] = [];
  /** Connexions dont `send` lève (prise morte). */
  readonly broken = new Set<string>();
  probe: () => RoomState | null = () => null;
  onSend: (connId: string, message: ServerMessage) => void = () => undefined;

  send(connId: string, text: string): void {
    if (this.broken.has(connId)) throw new Error('prise morte');
    const message = JSON.parse(text) as ServerMessage;
    this.log.push({ seq: this.log.length, connId, message, room: this.probe() });
    this.onSend(connId, message);
  }
  close(connId: string, code: number): void {
    if (this.broken.has(connId)) throw new Error('prise morte');
    this.closes.push({ connId, code });
  }
}

// ── Le banc d'essai ───────────────────────────────────────────────────────────────

export interface RigOptions {
  readonly seed?: number;
  readonly config?: Partial<RoomConfig>;
  readonly secret?: string;
  readonly signer?: TokenSigner;
  readonly rng?: Rng;
  readonly createGameFn?: RoomHostPorts['createGameFn'];
  readonly storage?: MemoryStorage;
  readonly clock?: ManualClock;
}

/** Douze sièges au plus : un tuple, pour destructurer sans `undefined` (le test connaît l'effectif). */
export type Seats = [
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
  Client,
];

export class Rig {
  readonly clock: ManualClock;
  readonly storage: MemoryStorage;
  readonly scheduler = new MemoryScheduler();
  readonly connections = new MemoryConnections();
  readonly config: RoomConfig;
  readonly signer: TokenSigner;
  readonly host: RoomHost;
  readonly clients: Client[] = [];
  private nextConn = 1;
  private readonly byConn = new Map<string, Client>();

  constructor(options: RigOptions = {}) {
    this.clock = options.clock ?? new ManualClock();
    this.storage = options.storage ?? new MemoryStorage();
    this.config = { ...DEFAULT_ROOM_CONFIG, ...options.config };
    this.signer =
      options.signer ?? createHmacSigner(options.secret ?? TEST_SECRET, this.config.tokenTtlMs);
    this.host = new RoomHost({
      storage: this.storage,
      scheduler: this.scheduler,
      connections: this.connections,
      clock: this.clock.read,
      rng: options.rng ?? seededRng(options.seed ?? 1),
      signer: this.signer,
      config: this.config,
      ...(options.createGameFn === undefined ? {} : { createGameFn: options.createGameFn }),
    });
    this.connections.probe = () => this.host.state;
    this.connections.onSend = (connId, message) => {
      if (message.type === 'welcome')
        this.byConn.get(connId)?.learn(message.playerId, message.token);
    };
  }

  /** Un banc avec un salon déjà créé. */
  static async started(options: RigOptions = {}): Promise<Rig> {
    const rig = new Rig(options);
    await rig.host.create(TEST_CODE);
    return rig;
  }

  /** Un banc dont le salon est créé et rempli de `count` joueurs identifiés (P0 est l'hôte). */
  static async withPlayers(count: number, options: RigOptions = {}): Promise<Rig> {
    const rig = await Rig.started(options);
    await rig.fill(count);
    return rig;
  }

  newClient(): Client {
    const client = new Client(this);
    this.clients.push(client);
    return client;
  }

  /** Ouvre une connexion et la rattache à ce client. */
  async openFor(client: Client): Promise<string> {
    const connId = `c${String(this.nextConn++)}`;
    this.byConn.set(connId, client);
    await this.host.onOpen(connId);
    return connId;
  }

  clientOf(connId: string): Client | undefined {
    return this.byConn.get(connId);
  }

  async fill(count: number, prefix = 'P'): Promise<Client[]> {
    const added: Client[] = [];
    for (let i = 0; i < count; i++) {
      const index = this.clients.length;
      const client = this.newClient();
      await client.join(`${prefix}${String(index)}`);
      added.push(client);
    }
    return added;
  }

  get state(): RoomState {
    const state = this.host.state;
    if (state === null) throw new Error('salon absent');
    return state;
  }

  get game(): GameState {
    const game = this.state.game;
    if (game === null) throw new Error('pas de partie');
    return game;
  }

  /** Les clients dans l'ordre d'arrivée (P0 est l'hôte), typés comme un tuple de 12. */
  get seats(): Seats {
    return this.clients as Seats;
  }

  get host0(): Client {
    const first = this.clients[0];
    if (first === undefined) throw new Error('aucun client');
    return first;
  }

  /** Avance l'horloge jusqu'à l'échéance courante et sonne le réveil. */
  async expire(): Promise<void> {
    const deadline = this.state.deadline;
    if (deadline !== null) this.clock.set(Math.max(this.clock.now, deadline));
    await this.host.onWake();
  }

  /** Tous les messages sortants adressés à un joueur (toutes ses connexions confondues). */
  messagesTo(playerId: PlayerId): LoggedMessage[] {
    const client = this.clients.find((c) => c.playerId === playerId);
    return client === undefined ? [] : client.logged;
  }

  get allMessages(): readonly LoggedMessage[] {
    return this.connections.log;
  }
}

export class Client {
  playerId: PlayerId | null = null;
  token: string | null = null;
  readonly connIds: string[] = [];
  private readonly rig: Rig;

  constructor(rig: Rig) {
    this.rig = rig;
  }

  learn(playerId: PlayerId, token: string): void {
    this.playerId = playerId;
    this.token = token;
  }

  get connId(): string {
    const id = this.connIds.at(-1);
    if (id === undefined) throw new Error('connexion non ouverte');
    return id;
  }

  async open(): Promise<void> {
    this.connIds.push(await this.rig.openFor(this));
  }

  async sendRaw(raw: string): Promise<void> {
    await this.rig.host.onMessage(this.connId, raw);
  }

  async send(message: unknown): Promise<void> {
    await this.sendRaw(JSON.stringify(message));
  }

  async join(name: string, ref?: string): Promise<void> {
    await this.open();
    await this.send(ref === undefined ? { type: 'join', name } : { type: 'join', name, ref });
  }

  /** Nouvelle connexion avec le jeton (par défaut le dernier reçu). */
  async resume(token: string | null = this.token): Promise<void> {
    await this.open();
    await this.send({ type: 'resume', token: token ?? '' });
  }

  async drop(): Promise<void> {
    await this.rig.host.onClose(this.connId);
  }

  async chat(channel: 'public' | 'wolves' | 'dead', text: string): Promise<void> {
    await this.send({ type: 'chat', channel, text });
  }

  get logged(): LoggedMessage[] {
    return this.rig.connections.log.filter((l) => this.connIds.includes(l.connId));
  }

  get messages(): ServerMessage[] {
    return this.logged.map((l) => l.message);
  }

  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  }

  /** Les messages reçus depuis le n-ième message déjà enregistré. */
  since(count: number): ServerMessage[] {
    return this.messages.slice(count);
  }

  get lastState(): Extract<ServerMessage, { type: 'state' }> | undefined {
    return this.of('state').at(-1);
  }

  get view(): PlayerView | null {
    return this.lastState?.view ?? null;
  }

  get errors(): ProtocolErrorCode[] {
    return this.of('error').map((m) => m.code);
  }

  get closedCode(): ProtocolErrorCode | null {
    return this.of('closed').at(-1)?.code ?? null;
  }

  /** Les codes de fermeture WebSocket demandés pour ses connexions. */
  get closeCodes(): number[] {
    return this.rig.connections.closes
      .filter((c) => this.connIds.includes(c.connId))
      .map((c) => c.code);
  }

  get lastError(): ProtocolErrorCode | undefined {
    return this.errors.at(-1);
  }
}

// ── Jouer une partie ──────────────────────────────────────────────────────────────

/** Une action valide (ou presque) pour la vue donnée, ou `null` si ce joueur n'a rien à faire. */
export function chooseAction(view: PlayerView, rng: Rng): ClientMessage | null {
  if (!view.yourTurn) return null;
  const others = view.players.filter((p) => p.alive && p.id !== view.you.id);
  const some = (): PlayerId | undefined => pick(rng, others)?.id;
  switch (view.phase) {
    case 'day': {
      const target = rng() < 0.2 ? null : (some() ?? null);
      return { type: 'action', action: { kind: 'vote', target } };
    }
    case 'deathTriggers': {
      const target = rng() < 0.2 ? undefined : some();
      return {
        type: 'action',
        action: { kind: 'deathAction', targets: target === undefined ? [] : [target] },
      };
    }
    case 'ended':
      return null;
    case 'night':
      return nightAction(view, others, rng);
  }
}

function nightAction(
  view: PlayerView,
  others: PlayerView['players'],
  rng: Rng,
): ClientMessage | null {
  const night = (targets: PlayerId[], options?: string[]): ClientMessage => ({
    type: 'action',
    action:
      options === undefined ? { kind: 'night', targets } : { kind: 'night', targets, options },
  });
  const first = pick(rng, others)?.id;
  switch (view.you.role) {
    case 'MOON': {
      const prey = pick(
        rng,
        others.filter((p) => p.role !== 'MOON'),
      );
      return night(prey === undefined ? [] : [prey.id]);
    }
    case 'PRIESTESS':
      return night(first === undefined ? [] : [first]);
    case 'EMPRESS':
    case 'HIEROPHANT':
    case 'DEVIL':
      return night(first === undefined ? [] : [first]);
    case 'HERMIT':
      return night([], rng() < 0.7 ? ['peek'] : []);
    case 'LOVERS': {
      const a = pick(
        rng,
        view.players.filter((p) => p.alive),
      )?.id;
      const b = pick(
        rng,
        view.players.filter((p) => p.alive && p.id !== a),
      )?.id;
      return night(a === undefined || b === undefined ? [] : [a, b]);
    }
    case 'DEATH': {
      const attacked = (view.attacks?.length ?? 0) > 0;
      const save = attacked && view.you.roleState['healUsed'] !== true && rng() < 0.5;
      const poison = view.you.roleState['poisonUsed'] !== true && rng() < 0.15 ? first : undefined;
      return night(poison === undefined ? [] : [poison], save ? ['save'] : []);
    }
    case 'SUN':
      return night([]);
    case 'MAGICIAN': {
      const target = pick(
        rng,
        view.players.filter((p) => p.alive),
      )?.id;
      return night(target === undefined ? [] : [target]);
    }
    case 'FORTUNE':
      return night(first === undefined ? [] : [first]);
    case 'JUDGEMENT':
      return night([]);
    case 'FOOL':
    case 'EMPEROR':
    case 'TEMPERANCE':
    case 'TOWER':
    case 'CHARIOT':
    case 'STRENGTH':
    case 'WORLD':
    case 'JUSTICE':
    case 'STAR':
    case 'HANGED_MAN':
      return null;
  }
}

export interface PlayOptions {
  /** Graine des décisions des joueurs (distincte de celle du salon). */
  readonly seed: number;
  /** Probabilité qu'un joueur dont c'est le tour agisse (sinon le minuteur tranche). */
  readonly act?: number;
  /** Nombre maximal d'itérations avant d'abandonner (garde-fou). */
  readonly maxSteps?: number;
  /** Envoie des messages de chat aléatoires à chaque itération. */
  readonly chat?: boolean;
  /** Probabilité, par itération, qu'un joueur se déconnecte puis reprenne sa session. */
  readonly churn?: number;
  /** S'arrête (sans erreur) après ce nombre d'itérations : sert à figer une partie à mi-course. */
  readonly stopAfter?: number;
  /** Appelé après chaque itération. */
  readonly onStep?: (rig: Rig) => void;
}

/** Joue jusqu'à la fin de la partie : chaque joueur lit SA vue pour savoir s'il doit agir. */
export async function playToEnd(rig: Rig, players: readonly Client[], options: PlayOptions) {
  const rng = seededRng(options.seed);
  const act = options.act ?? 0.9;
  const maxSteps = options.maxSteps ?? 600;
  let steps = 0;
  while (!isOver(rig)) {
    if (options.stopAfter !== undefined && steps >= options.stopAfter) return;
    if (steps++ >= maxSteps) throw new Error('la partie ne se termine pas');
    const keyBefore = rig.state.timerKey;
    if (options.chat === true) await randomChat(players, rng);
    if (options.churn !== undefined && rng() < options.churn) {
      const victim = pick(rng, players);
      if (victim !== undefined) {
        await victim.drop();
        await victim.resume();
      }
    }
    for (const player of players) {
      const view = player.view;
      if (view === null || isOver(rig)) continue;
      const action = chooseAction(view, rng);
      if (action !== null && rng() < act) await player.send(action);
    }
    if (rig.state.timerKey === keyBefore && !isOver(rig)) {
      await rig.expire();
    }
    options.onStep?.(rig);
  }
}

/** Vrai quand il n'y a pas (ou plus) de partie en cours. */
export function isOver(rig: Rig): boolean {
  const game = rig.state.game;
  return game === null || game.phase.kind === 'ended';
}

async function randomChat(players: readonly Client[], rng: Rng): Promise<void> {
  const speaker = pick(rng, players);
  const channel = pick(rng, ['public', 'wolves', 'dead'] as const);
  if (speaker === undefined || channel === undefined) return;
  await speaker.chat(channel, `msg-${String(Math.floor(rng() * 1e6))}`);
}

// ── Parties à rôles imposés ───────────────────────────────────────────────────────

/** Composition de 6 : P0 et P1 loups (La Lune), P2 La Papesse, P3 La Mort, P4 et P5 le Mat. */
export const ROLES_6: readonly RoleId[] = ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL'];

/** `createGameFn` qui donne `roles[i]` au i-ème joueur (ordre d'arrivée). */
export function forcedRoles(roles: readonly RoleId[]): (ids: readonly PlayerId[]) => Result {
  return (ids) => createGameWithRoles(ids.map((id, i) => ({ id, role: roles[i] ?? 'FOOL' })));
}

/** Un salon rempli, lancé, avec les rôles imposés. P0 est l'hôte. */
export async function startedGame(
  roles: readonly RoleId[] = ROLES_6,
  options: RigOptions = {},
): Promise<Rig> {
  const rig = await Rig.withPlayers(roles.length, { ...options, createGameFn: forcedRoles(roles) });
  await rig.host0.send({ type: 'start' });
  return rig;
}

/** Fait expirer les étapes jusqu'au jour. */
export async function untilDay(rig: Rig): Promise<void> {
  for (let i = 0; i < 20 && rig.game.phase.kind !== 'day'; i++) await rig.expire();
  if (rig.game.phase.kind !== 'day') throw new Error('le jour ne se lève pas');
}

/** Tous les vivants votent contre `target` (lui-même vote blanc). */
export async function everyoneVotes(rig: Rig, target: Client | undefined): Promise<void> {
  for (const voter of rig.clients) {
    if (voter.view?.you.alive !== true) continue;
    const self = voter.playerId === target?.playerId;
    await voter.send({
      type: 'action',
      action: { kind: 'vote', target: self ? null : (target?.playerId ?? null) },
    });
  }
}

// ── Choix des rôles par l'hôte ────────────────────────────────────────────────────

/** Composition de 6 avec de nouveaux arcanes : un loup (La Lune), La Tempérance, L'Empereur, Le Diable. */
export const ROLES_6_NEW: readonly RoleId[] = [
  'MOON',
  'TEMPERANCE',
  'EMPEROR',
  'DEVIL',
  'FOOL',
  'FOOL',
];

/** Le client envoie `setRoles` (liste libre : des identifiants invalides servent aux tests de refus). */
export async function setRoles(
  client: Client,
  roles: readonly string[] | null,
  ref?: string,
): Promise<void> {
  await client.send(
    ref === undefined ? { type: 'setRoles', roles } : { type: 'setRoles', roles, ref },
  );
}
