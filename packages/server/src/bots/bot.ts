// Client de protocole d'un bot : une WebSocket vers un salon, la mémoire de la session (jeton,
// dernière vue, trames brutes) et la logique « répondre une fois par tour » de strategy.ts.
//
// API (utilisée par cli.ts et par le test e2e) :
//   new Bot({ url, code, name, origin, seed, index, lang, chat, strict, thinkMs?, log?, skipTurn? })
//   join() / resume() : ouvrent la socket, résolvent au `welcome` (rejettent en cas d'erreur).
//   start() : lance la partie (hôte). disconnect() : ferme sans `leave`. leave() : quitte.
//   setRoles(roles) : choisit la composition (hôte seulement, tests ; cli.ts ne l'appelle pas).
//   sendChat(channel, text) ; waitFor(pred, timeoutMs).
//   Lecture : playerId, token, view, frames, messages, errors, ended, connected, stopped, stopCode.
//
// Arrêt propre (mode non strict) : sur ROOM_FULL, GAME_ALREADY_STARTED, ROOM_NOT_FOUND, KICKED ou
// ROOM_EXPIRED, la socket est fermée et la promesse `stopped` se résout avec le code (stopCode
// le donne aussi). Une join()/resume() en attente est rejetée avec une `BotError` portant ce code.
//
// Ce fichier tourne sous tsx sans shared/dist : `@wolfsona/shared` n'y est importé qu'en type.
import WebSocket from 'ws';
import type { PlayerView } from '@wolfsona/shared';
import type { ChatChannel, ClientMessage, ServerMessage } from '../protocol/index.js';
import { dayPower, decide, turnKey } from './strategy.js';
import { chatLine, type BotLang } from './phrases.js';
import { wsUrl } from './http.js';

export interface BotOptions {
  readonly url: string;
  readonly code: string;
  readonly name: string;
  readonly origin: string;
  readonly seed: number;
  readonly index: number;
  readonly lang: BotLang;
  readonly thinkMs?: number;
  readonly chat: boolean;
  readonly strict: boolean;
  readonly log?: (line: string) => void;
  /**
   * Test de reprise : tant que la fonction renvoie vrai, le bot n'agit pas ; la clé n'est pas
   * marquée traitée, donc il agira au prochain état ou après une reprise.
   */
  readonly skipTurn?: (key: string, view: PlayerView) => boolean;
}

/** Erreur du bot ; `code` est un code de protocole ou de connexion. */
export class BotError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BotError';
  }
}

/** Codes qui mettent fin proprement au bot (mode non strict). */
const STOP_CODES: ReadonlySet<string> = new Set([
  'ROOM_FULL',
  'GAME_ALREADY_STARTED',
  'ROOM_NOT_FOUND',
  'KICKED',
  'ROOM_EXPIRED',
]);

/** Erreurs de course, attendues quand la partie avance : journalisées et ignorées. */
const RACE_CODES: ReadonlySet<string> = new Set([
  'WRONG_PHASE',
  'NOT_YOUR_TURN',
  'CHAT_CLOSED',
  'CHAT_FORBIDDEN',
  'PLAYER_DEAD',
]);

const MAX_NAME_LENGTH = 20;
const CLOSE_FALLBACK_MS = 1000;

function rawToString(data: WebSocket.RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return data.toString('utf8');
}

interface Pending {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

interface Waiter {
  readonly pred: (bot: Bot) => boolean;
  readonly resolve: () => void;
}

export class Bot {
  readonly frames: string[] = [];
  readonly messages: ServerMessage[] = [];
  readonly errors: Extract<ServerMessage, { type: 'error' | 'closed' }>[] = [];
  /** Se résout (avec le code) quand le bot s'arrête proprement. */
  readonly stopped: Promise<string>;
  stopCode: string | null = null;

  private readonly options: BotOptions;
  private readonly thinkMs: number;
  private resolveStopped: (code: string) => void = () => undefined;
  private ws: WebSocket | null = null;
  private currentName: string;
  private nameAttempts = 0;
  private _playerId: string | null = null;
  private _token: string | null = null;
  private _view: PlayerView | null = null;
  private _ended = false;
  private _connected = false;
  private pending: Pending | null = null;
  private readonly handled = new Set<string>();
  private pendingKey: string | null = null;
  private thinkTimer: NodeJS.Timeout | null = null;
  private deadChatSent = false;
  private readonly waiters = new Set<Waiter>();

  constructor(options: BotOptions) {
    this.options = options;
    this.thinkMs = options.thinkMs ?? 0;
    this.currentName = options.name;
    this.stopped = new Promise<string>((resolve) => {
      this.resolveStopped = resolve;
    });
  }

  get playerId(): string | null {
    return this._playerId;
  }
  get token(): string | null {
    return this._token;
  }
  get view(): PlayerView | null {
    return this._view;
  }
  get ended(): boolean {
    return this._ended;
  }
  get connected(): boolean {
    return this._connected;
  }
  /** Pseudo actuellement utilisé (suffixé après un NAME_TAKEN). */
  get name(): string {
    return this.currentName;
  }

  /** Ouvre la socket, envoie `join` et résout au `welcome`. */
  join(): Promise<void> {
    return this.open({ type: 'join', name: this.currentName });
  }

  /** Rouvre la socket avec le jeton mémorisé et résout au `welcome`. */
  resume(): Promise<void> {
    if (this._token === null) {
      return Promise.reject(new BotError('NO_TOKEN', 'Reprise impossible : aucun jeton mémorisé.'));
    }
    return this.open({ type: 'resume', token: this._token });
  }

  /** Lance la partie (l'hôte seulement ; sinon le serveur répond NOT_HOST). */
  start(): void {
    this.log('lance la partie');
    this.send({ type: 'start' });
  }

  /** Ferme la socket sans `leave` et attend la fermeture. */
  async disconnect(): Promise<void> {
    this.log('se déconnecte');
    await this.closeSocket();
  }

  /** Quitte le salon (`leave`) puis ferme la socket. */
  async leave(): Promise<void> {
    this.log('quitte le salon');
    this.send({ type: 'leave' });
    await this.closeSocket();
  }

  /** Choisit la composition des rôles (l'hôte seulement, avant la partie) ; null = par défaut. */
  setRoles(roles: readonly string[] | null): void {
    this.log('choisit la composition');
    this.send({ type: 'setRoles', roles });
  }

  sendChat(channel: ChatChannel, text: string): void {
    this.send({ type: 'chat', channel, text });
  }

  /** Attend que le prédicat soit vrai (réévalué à chaque message reçu et à chaque fermeture). */
  waitFor(pred: (bot: Bot) => boolean, timeoutMs: number): Promise<void> {
    if (pred(this)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        pred,
        resolve: () => {
          clearTimeout(timer);
          this.waiters.delete(waiter);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(
          new BotError(
            'WAIT_TIMEOUT',
            `${this.label()} : condition non remplie après ${String(timeoutMs)} ms.`,
          ),
        );
      }, timeoutMs);
      this.waiters.add(waiter);
    });
  }

  // --- Connexion ---------------------------------------------------------------------------

  private open(first: ClientMessage): Promise<void> {
    if (this.ws !== null && this.ws.readyState !== WebSocket.CLOSED) {
      return Promise.reject(new BotError('ALREADY_OPEN', `${this.label()} : déjà connecté.`));
    }
    return new Promise<void>((resolve, reject) => {
      this.pending = { resolve, reject };
      const ws = new WebSocket(wsUrl(this.options.url, this.options.code), {
        origin: this.options.origin,
      });
      this.ws = ws;
      ws.on('open', () => {
        this._connected = true;
        this.log(first.type === 'join' ? `rejoint le salon (${this.currentName})` : 'reprend');
        ws.send(JSON.stringify(first));
        this.notify();
      });
      ws.on('message', (data) => {
        this.onFrame(rawToString(data));
      });
      ws.on('error', (error) => {
        if (ws !== this.ws) return;
        const status = /response: (\d+)/.exec(error.message)?.[1];
        const code = status === '404' ? 'ROOM_NOT_FOUND' : 'CONNECTION_ERROR';
        this.log(`erreur de connexion : ${error.message}`);
        this.failPending(new BotError(code, `${this.label()} : ${error.message}`));
        if (!this.options.strict && STOP_CODES.has(code)) this.stop(code);
      });
      ws.on('close', () => {
        if (ws !== this.ws) return;
        this._connected = false;
        this.clearThink();
        this.failPending(new BotError('CLOSED', `${this.label()} : connexion fermée.`));
        this.log('connexion fermée');
        this.notify();
      });
    });
  }

  private closeSocket(): Promise<void> {
    const ws = this.ws;
    this.clearThink();
    if (ws === null || ws.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const fallback = setTimeout(() => {
        ws.terminate();
      }, CLOSE_FALLBACK_MS);
      ws.once('close', () => {
        clearTimeout(fallback);
        resolve();
      });
      if (ws.readyState === WebSocket.CONNECTING) ws.terminate();
      else ws.close();
    });
  }

  private stop(code: string): void {
    if (this.stopCode !== null) return;
    this.stopCode = code;
    this.log(`arrêt propre (${code})`);
    this.failPending(new BotError(code, `${this.label()} : arrêt (${code}).`));
    void this.closeSocket();
    this.resolveStopped(code);
  }

  private failPending(error: Error): void {
    const pending = this.pending;
    this.pending = null;
    pending?.reject(error);
  }

  private send(message: ClientMessage): void {
    const ws = this.ws;
    if (ws?.readyState !== WebSocket.OPEN) {
      this.log(`envoi ignoré (${message.type}) : socket fermée`);
      return;
    }
    ws.send(JSON.stringify(message));
  }

  // --- Réception ---------------------------------------------------------------------------

  private onFrame(raw: string): void {
    this.frames.push(raw);
    let message: ServerMessage;
    try {
      message = JSON.parse(raw) as ServerMessage;
    } catch {
      this.log('trame illisible ignorée');
      return;
    }
    this.messages.push(message);
    this.onMessage(message);
    this.notify();
  }

  private onMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome': {
        this._playerId = message.playerId;
        this._token = message.token;
        const pending = this.pending;
        this.pending = null;
        pending?.resolve();
        break;
      }
      case 'lobby':
        if (message.status === 'lobby') this.resetGame();
        break;
      case 'state':
        this._view = message.view;
        if (message.view.phase === 'ended') this._ended = true;
        this.onState(message.view);
        break;
      case 'error':
        this.errors.push(message);
        this.onError(message.code);
        break;
      case 'closed':
        this.errors.push(message);
        this.log(`salon fermé par le serveur (${message.code})`);
        if (this.options.strict) this.failPending(new BotError(message.code, message.code));
        else if (STOP_CODES.has(message.code)) this.stop(message.code);
        else this.failPending(new BotError(message.code, message.code));
        break;
      case 'chat':
      case 'chatHistory':
        break;
    }
  }

  private onError(code: string): void {
    this.log(`erreur serveur : ${code}`);
    if (this.options.strict) {
      this.failPending(new BotError(code, `${this.label()} : ${code}`));
      return;
    }
    if (code === 'NAME_TAKEN' && this.pending !== null) {
      this.nameAttempts += 1;
      const suffix = `-${String(this.nameAttempts + 1)}`;
      this.currentName = `${this.options.name.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
      this.log(`pseudo pris, nouvel essai : ${this.currentName}`);
      this.send({ type: 'join', name: this.currentName });
    } else if (STOP_CODES.has(code)) {
      this.stop(code);
    } else if (RACE_CODES.has(code)) {
      this.log(`erreur de course ignorée (${code})`);
    } else {
      this.failPending(new BotError(code, `${this.label()} : ${code}`));
    }
  }

  private resetGame(): void {
    this.handled.clear();
    this.pendingKey = null;
    this.deadChatSent = false;
    this._ended = false;
    this._view = null;
    this.clearThink();
  }

  // --- Jeu ---------------------------------------------------------------------------------

  private onState(view: PlayerView): void {
    if (this.options.chat && !view.you.alive && !this.deadChatSent && view.phase !== 'ended') {
      this.deadChatSent = true;
      this.sendChat('dead', this.line('dead', view));
    }
    const key = turnKey(view);
    if (key === null || this.handled.has(key) || this.pendingKey === key) return;
    if (this.options.skipTurn?.(key, view) === true) {
      // Le tour n'est pas marqué traité : après une reprise, le même état doit pouvoir déclencher
      // l'action (sinon le bot resterait muet jusqu'à la fin de l'échéance).
      this.log(`saute le tour ${key}`);
      return;
    }
    if (view.phase === 'day' && view.votes !== null && view.you.id in view.votes) {
      this.handled.add(key);
      return;
    }
    if (this.thinkMs <= 0) {
      this.act(key, view);
      return;
    }
    this.clearThink();
    this.pendingKey = key;
    this.thinkTimer = setTimeout(() => {
      this.thinkTimer = null;
      this.pendingKey = null;
      const current = this._view;
      if (current === null || turnKey(current) !== key) return;
      this.act(key, current);
    }, this.thinkMs);
  }

  private act(key: string, view: PlayerView): void {
    this.handled.add(key);
    if (this.options.chat) {
      if (view.phase === 'day') this.sendChat('public', this.line('day', view));
      else if (view.phase === 'night' && view.you.role === 'MOON') {
        this.sendChat('wolves', this.line('wolves', view));
      }
    }
    // Pouvoir de jour : le serveur répond par un état de même clé de tour, déjà marquée traitée.
    const power = dayPower(view, this.options.seed, this.options.index);
    if (power !== null) {
      this.log(`agit (${key}) : ${power.kind}`);
      this.send({ type: 'action', action: power });
    }
    const action = decide(view, this.options.seed, this.options.index);
    if (action === null) return;
    this.log(`agit (${key}) : ${action.kind}`);
    this.send({ type: 'action', action });
  }

  private line(kind: 'day' | 'wolves' | 'dead', view: PlayerView): string {
    return chatLine(
      this.options.lang,
      kind,
      this.options.seed + this.options.index * 7 + view.round,
    );
  }

  private clearThink(): void {
    if (this.thinkTimer !== null) clearTimeout(this.thinkTimer);
    this.thinkTimer = null;
    this.pendingKey = null;
  }

  private notify(): void {
    for (const waiter of [...this.waiters]) {
      if (waiter.pred(this)) waiter.resolve();
    }
  }

  private label(): string {
    return `Bot ${this.currentName}`;
  }

  private log(line: string): void {
    this.options.log?.(`[${this.currentName}] ${line}`);
  }
}
