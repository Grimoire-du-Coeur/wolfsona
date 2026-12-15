// Durable Object d'un salon : le MÊME `RoomHost` que sur Node, branché sur les API Cloudflare.
//
//  - Stockage : `ctx.storage` (SQLite), un instantané JSON sous une clé unique, écrit seulement
//    quand l'état change (l'hôte compare les références) ; `deleteAll()` + `deleteAlarm()` à la
//    destruction.
//  - Réveil : l'unique alarme du DO (`setAlarm`) ; `alarm()` appelle `host.onWake()`.
//  - Connexions : API d'hibernation (`ctx.acceptWebSocket`). Aucun minuteur JavaScript et
//    aucun état seulement en mémoire : le DO peut hiberner à tout moment, son constructeur est
//    alors rejoué. Il recharge l'instantané, reconstruit connId -> joueur depuis les attachements
//    des WebSockets (`serializeAttachment`) et appelle `reconcile`.
//  - Rien de caché ne sort d'ici : seuls les textes produits par l'hôte (`viewFor` par joueur)
//    partent vers les WebSockets.
import { DurableObject } from 'cloudflare:workers';
import type { PlayerId } from '@wolfsona/shared';
import {
  createHmacSigner,
  cryptoRng,
  isValidRoomCode,
  normalizeRoomCode,
  readServerConfig,
  RoomHost,
  type Connections,
  type OpenConnection,
  type RoomState,
  type RoomStorage,
  type Scheduler,
} from '../src/core/index.js';
import {
  closeCodeFor,
  MAX_MESSAGE_BYTES,
  serializeServerMessage,
  type ProtocolErrorCode,
} from '../src/protocol/index.js';
import { configSource, type Env } from './env.js';

const STATE_KEY = 'state';
const CLOSE_UNSUPPORTED_DATA = 1003;
const CLOSE_MESSAGE_TOO_BIG = 1009;
const PING = 'ping';
const PONG = 'pong';
const textEncoder = new TextEncoder();

// ── Ports ─────────────────────────────────────────────────────────────────────────

function isRoomState(value: unknown): value is RoomState {
  if (typeof value !== 'object' || value === null) return false;
  const { v, code, members } = value as Record<string, unknown>;
  return v === 1 && typeof code === 'string' && Array.isArray(members);
}

export function createDurableStorage(storage: DurableObjectStorage): RoomStorage {
  return {
    async load() {
      const raw = await storage.get<string>(STATE_KEY);
      if (raw === undefined) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isRoomState(parsed)) throw new RangeError('instantané illisible');
      return parsed;
    },
    save: (state) => storage.put(STATE_KEY, JSON.stringify(state)),
    async delete() {
      await storage.deleteAll();
      // `deleteAll` ne touche pas à l'alarme.
      await storage.deleteAlarm();
    },
  };
}

/**
 * L'unique alarme du DO. On lit avant d'écrire : chaque `setAlarm` coûte une ligne écrite, et
 * le réveil d'une hibernation réarme sinon à vide.
 */
export function createAlarmScheduler(storage: DurableObjectStorage): Scheduler {
  return {
    async setWake(at) {
      const current = await storage.getAlarm();
      if (at === null) {
        if (current !== null) await storage.deleteAlarm();
      } else if (current !== at) {
        await storage.setAlarm(at);
      }
    },
  };
}

// ── Attachement des WebSockets ────────────────────────────────────────────────────

/** Ce qui survit à l'hibernation, par WebSocket (16 Kio au plus : ici quelques dizaines d'octets). */
interface Attachment {
  readonly connId: string;
  readonly playerId: PlayerId | null;
}

function readAttachment(ws: WebSocket): Attachment | null {
  const value: unknown = ws.deserializeAttachment();
  if (typeof value !== 'object' || value === null) return null;
  const { connId, playerId } = value as Record<string, unknown>;
  if (typeof connId !== 'string') return null;
  if (playerId !== null && typeof playerId !== 'string') return null;
  return { connId, playerId };
}

interface Socket {
  readonly ws: WebSocket;
  /** Dernier `playerId` écrit dans l'attachement. */
  playerId: PlayerId | null;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// ── Le Durable Object ─────────────────────────────────────────────────────────────

export class RoomDurableObject extends DurableObject<Env> {
  /** `null` si la configuration est invalide : le DO refuse alors tout (500 INTERNAL). */
  private readonly host: RoomHost | null;
  /** Cache connId -> WebSocket, reconstruit à chaque réveil depuis `ctx.getWebSockets()`. */
  private readonly sockets = new Map<string, Socket>();
  /** Posé de façon synchrone pendant `/init` : deux créations concurrentes ne peuvent pas réussir. */
  private creating = false;
  /** Posé quand la lecture de l'instantané a échoué : le salon existe peut-être, on ne conclut rien. */
  private unreadable = false;
  /** Rechargement en cours (partagé : plusieurs événements concurrents ne relisent qu'une fois). */
  private reloading: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const parsed = readServerConfig(configSource(env));
    if (!parsed.ok) {
      console.error(`[wolfsona] configuration invalide : ${parsed.code} (${parsed.variable})`);
      this.host = null;
      return;
    }
    const { config } = parsed;
    const connections: Connections = {
      send: (connId, text) => {
        this.socketOf(connId).ws.send(text);
      },
      close: (connId, code) => {
        const socket = this.socketOf(connId);
        // Une socket fermée peut rester dans `getWebSockets()` : on retire d'abord le joueur de
        // son attachement, sinon un réveil le lui rattacherait (et fermerait la connexion neuve).
        try {
          socket.ws.serializeAttachment({ connId, playerId: null } satisfies Attachment);
        } catch {
          // prise morte : la fermeture doit quand même avoir lieu.
        }
        socket.playerId = null;
        socket.ws.close(code);
      },
    };
    this.host = new RoomHost({
      storage: createDurableStorage(ctx.storage),
      scheduler: createAlarmScheduler(ctx.storage),
      connections,
      clock: () => Date.now(),
      rng: cryptoRng(),
      signer: createHmacSigner(config.sessionSecret, config.room.tokenTtlMs),
      config: config.room,
    });
    const host = this.host;
    void ctx.blockConcurrencyWhile(() => this.wake(host));
  }

  /**
   * Réveil (création ou sortie d'hibernation) : instantané, puis connexions réellement ouvertes.
   * Lecture en échec : on ne ferme ni ne réconcilie rien, et `ensureLoaded` réessaiera.
   */
  private async wake(host: RoomHost): Promise<void> {
    const outcome = await host.restore();
    this.unreadable = outcome === 'failed';
    if (this.unreadable) return;
    const restored = outcome === 'restored';
    const open: OpenConnection[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = readAttachment(ws);
      if (!restored || attachment === null) {
        // Salon détruit ou socket jamais enregistrée : rien ne la rattache à un salon.
        this.closeQuietly(ws, closeCodeFor(restored ? null : 'ROOM_EXPIRED'));
        continue;
      }
      this.sockets.set(attachment.connId, { ws, playerId: attachment.playerId });
      open.push({ connId: attachment.connId, playerId: attachment.playerId });
    }
    if (restored) await host.reconcile(open);
  }

  /** Rejoue le réveil si la lecture a échoué ; `false` tant que l'instantané reste illisible. */
  private async ensureLoaded(host: RoomHost): Promise<boolean> {
    if (!this.unreadable) return true;
    this.reloading ??= this.wake(host).finally(() => {
      this.reloading = null;
    });
    await this.reloading;
    return !this.unreadable;
  }

  /** Dans une méthode à part : TypeScript ne doit pas figer `host.state` d'un `await` à l'autre. */
  private exists(host: RoomHost): boolean {
    return host.state !== null;
  }

  private socketOf(connId: string): Socket {
    const socket = this.sockets.get(connId);
    if (socket === undefined) throw new Error('connexion inconnue');
    return socket;
  }

  private closeQuietly(ws: WebSocket, code: number): void {
    try {
      ws.close(code);
    } catch {
      // déjà fermée.
    }
  }

  // ── HTTP interne (le Worker est le seul appelant) ───────────────────────────────

  override async fetch(request: Request): Promise<Response> {
    const host = this.host;
    if (host === null) return jsonResponse(500, { code: 'INTERNAL' });
    const { pathname } = new URL(request.url);
    if (['/init', '/info', '/ws'].includes(pathname) && !(await this.ensureLoaded(host))) {
      return jsonResponse(500, { code: 'INTERNAL' });
    }

    if (pathname === '/init' && request.method === 'POST') return this.init(host, request);

    if (pathname === '/info' && request.method === 'GET') {
      const state = host.state;
      if (state === null) return jsonResponse(404, { code: 'ROOM_NOT_FOUND' });
      return jsonResponse(200, {
        code: state.code,
        status: state.status,
        players: state.members.length,
      });
    }

    if (pathname === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse(426, { code: 'UPGRADE_REQUIRED' });
      }
      // Salon inconnu : 404 AVANT d'accepter la socket, et rien n'est écrit.
      if (host.state === null) return jsonResponse(404, { code: 'ROOM_NOT_FOUND' });
      return this.accept(host);
    }
    return jsonResponse(404, { code: 'NOT_FOUND' });
  }

  private async init(host: RoomHost, request: Request): Promise<Response> {
    const body: unknown = await request.json().catch(() => null);
    const raw =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>)['code'] : null;
    if (typeof raw !== 'string' || !isValidRoomCode(raw)) {
      return jsonResponse(400, { code: 'BAD_MESSAGE' });
    }
    const code = normalizeRoomCode(raw);
    // Code déjà pris : le Worker en tirera un autre.
    if (this.creating || this.exists(host)) return jsonResponse(409, { code: 'ROOM_EXISTS' });
    this.creating = true;
    try {
      await host.create(code);
    } finally {
      this.creating = false;
    }
    if (!this.exists(host)) return jsonResponse(500, { code: 'INTERNAL' });
    return jsonResponse(201, { code });
  }

  private async accept(host: RoomHost): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const connId = crypto.randomUUID();
    // Ping/pong applicatif sans réveiller le DO. Posé ici et non au constructeur : un DO au code
    // inconnu n'écrit rien (l'appel n'est pas documenté comme gratuit), et une fois suffit.
    if (this.ctx.getWebSocketAutoResponse() === null) {
      this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    }
    // Hibernation API : le DO n'est pas gardé en mémoire par cette socket.
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connId, playerId: null } satisfies Attachment);
    this.sockets.set(connId, { ws: server, playerId: null });
    await host.onOpen(connId);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ── Gestionnaires de l'API d'hibernation ────────────────────────────────────────

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const host = this.host;
    const attachment = readAttachment(ws);
    if (host === null || attachment === null) return;
    if (!(await this.ensureLoaded(host))) {
      // Instantané illisible : on répond sans fermer, le joueur réessaiera.
      try {
        ws.send(serializeServerMessage({ type: 'error', code: 'INTERNAL' }));
      } catch {
        // déjà morte.
      }
      return;
    }
    const { connId } = attachment;
    if (typeof message !== 'string') {
      await this.refuse(host, ws, connId, 'BAD_MESSAGE', CLOSE_UNSUPPORTED_DATA);
      return;
    }
    // Borne vérifiée AVANT tout traitement (un caractère occupe au moins un octet : le test de
    // longueur évite d'encoder un texte énorme).
    if (
      message.length > MAX_MESSAGE_BYTES ||
      textEncoder.encode(message).length > MAX_MESSAGE_BYTES
    ) {
      await this.refuse(host, ws, connId, 'MESSAGE_TOO_LARGE', CLOSE_MESSAGE_TOO_BIG);
      return;
    }
    await host.onMessage(connId, message);
    this.syncAttachment(host, ws, connId);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    // La réponse à la trame Close est automatique (compatibility_date récente).
    await this.drop(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  /** Lève si le réveil n'est pas armé : la plateforme rejoue alors l'alarme (backoff, 6 essais). */
  override async alarm(): Promise<void> {
    const host = this.host;
    if (host === null) return;
    if (!(await this.ensureLoaded(host))) throw new Error('instantané illisible');
    await host.onWake();
    if (!host.wakeArmed) throw new Error('alarme non armée');
  }

  // ── Aides ───────────────────────────────────────────────────────────────────────

  private async refuse(
    host: RoomHost,
    ws: WebSocket,
    connId: string,
    code: ProtocolErrorCode,
    closeCode: number,
  ): Promise<void> {
    try {
      ws.send(serializeServerMessage({ type: 'error', code }));
    } catch {
      // déjà morte.
    }
    this.closeQuietly(ws, closeCode);
    this.sockets.delete(connId);
    await host.onClose(connId);
  }

  private async drop(ws: WebSocket): Promise<void> {
    const attachment = readAttachment(ws);
    if (this.host === null || attachment === null) return;
    if (!(await this.ensureLoaded(this.host))) return;
    this.sockets.delete(attachment.connId);
    await this.host.onClose(attachment.connId);
  }

  /** Écrit dans l'attachement le joueur que l'hôte vient d'associer à la connexion. */
  private syncAttachment(host: RoomHost, ws: WebSocket, connId: string): void {
    const socket = this.sockets.get(connId);
    if (socket === undefined) return;
    const playerId = host.attachments.get(connId) ?? null;
    if (playerId === socket.playerId) return;
    socket.playerId = playerId;
    ws.serializeAttachment({ connId, playerId } satisfies Attachment);
  }
}
