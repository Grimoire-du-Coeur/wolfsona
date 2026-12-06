// Adaptateur Node du serveur temps réel : `node:http` + `ws`, un `RoomHost` par salon, stockage en
// mémoire. C'est le SEUL endroit (avec `src/index.ts`) où l'on a le droit d'utiliser des minuteurs.
//
// Un redémarrage du processus Node perd les salons et les parties en cours : c'est assumé (la
// persistance durable est le rôle de l'adaptateur Cloudflare ; voir docs/DEPLOY.md).
//
// Rien de caché ne sort d'ici : l'adaptateur ne fait que relayer les textes produits par l'hôte
// (`serializeServerMessage`), qui n'envoie que des projections `viewFor` par joueur.
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';
import type { Rng } from '@wolfsona/shared';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import {
  CREATE_LIMIT_GLOBAL,
  CREATE_LIMIT_PER_IP,
  CREATE_MAX_KEYS,
  CREATE_WINDOW_MS,
  createRateLimiter,
  cryptoRng,
  generateRoomCode,
  isOriginAllowed,
  isValidRoomCode,
  normalizeRoomCode,
  RoomHost,
  type Connections,
  type RoomConfig,
  type RoomState,
  type RoomStorage,
  type Scheduler,
  type ServerConfig,
  type TokenSigner,
} from '../core/index.js';
import { MAX_MESSAGE_BYTES } from '../protocol/index.js';

export interface NodeServerOptions {
  readonly config: ServerConfig;
  readonly signer: TokenSigner;
  readonly clock?: () => number;
  readonly rng?: Rng;
  /** Réglages de salon ; par défaut ceux de `config.room`. */
  readonly roomConfig?: RoomConfig;
  /** Limite de création de salons par fenêtre ; par défaut 5 par IP et 12 au total par minute. */
  readonly createLimit?: {
    readonly perIp: number;
    readonly global: number;
    readonly windowMs: number;
  };
  /** Période du ping/pong ; 30 s par défaut. */
  readonly heartbeatMs?: number;
  /** Journal d'exploitation (hors protocole) ; `console.error` par défaut. */
  readonly log?: (message: string, error?: unknown) => void;
}

export interface NodeServer {
  listen(port: number): Promise<{ port: number }>;
  close(): Promise<void>;
}

const DEFAULT_HEARTBEAT_MS = 30_000;
/** Un `setTimeout` ne supporte pas plus de 2^31 - 1 ms ; on se réveille plus tôt et on réarme. */
const MAX_TIMER_MS = 2_147_483_647;
const CODE_ATTEMPTS = 20;
/** Garde-fou mémoire : au-delà, la création de salon est refusée (503). */
const MAX_ROOMS = 5000;
const CLOSE_UNSUPPORTED_DATA = 1003;
const CLOSE_GOING_AWAY = 1001;

const WS_PATH = /^\/rooms\/([^/]+)\/ws$/;
const ROOM_PATH = /^\/rooms\/([^/]+)$/;

interface Room {
  readonly host: RoomHost;
  timer: NodeJS.Timeout | undefined;
}

interface Socket {
  readonly ws: WebSocket;
  alive: boolean;
}

export function createServer(options: NodeServerOptions): NodeServer {
  const { config, signer } = options;
  const clock = options.clock ?? (() => Date.now());
  const rng = options.rng ?? cryptoRng();
  const roomConfig = options.roomConfig ?? config.room;
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  const log =
    options.log ??
    ((message: string, error?: unknown) => {
      console.error(`[wolfsona] ${message}`, error ?? '');
    });

  const createLimit = options.createLimit ?? {
    perIp: CREATE_LIMIT_PER_IP,
    global: CREATE_LIMIT_GLOBAL,
    windowMs: CREATE_WINDOW_MS,
  };
  const perIpLimiter = createRateLimiter({
    limit: createLimit.perIp,
    windowMs: createLimit.windowMs,
    maxKeys: CREATE_MAX_KEYS,
  });
  const globalLimiter = createRateLimiter({
    limit: createLimit.global,
    windowMs: createLimit.windowMs,
    maxKeys: 1,
  });
  const retryAfter = String(Math.ceil(createLimit.windowMs / 1000));

  const rooms = new Map<string, Room>();
  const sockets = new Map<string, Socket>();
  let nextConnection = 0;
  let closing = false;

  // ── Ports d'un salon ──────────────────────────────────────────────────────────

  const connections: Connections = {
    send(connId, text) {
      const socket = sockets.get(connId);
      if (socket === undefined) throw new Error('connexion inconnue');
      socket.ws.send(text);
    },
    close(connId, code) {
      const socket = sockets.get(connId);
      if (socket === undefined) throw new Error('connexion inconnue');
      socket.ws.close(code);
    },
  };

  function removeRoom(code: string): void {
    const room = rooms.get(code);
    if (room === undefined) return;
    clearTimeout(room.timer);
    rooms.delete(code);
  }

  function makeRoom(code: string): Room {
    let state: RoomState | null = null;
    const storage: RoomStorage = {
      load: () => Promise.resolve(state),
      save: (next) => {
        state = next;
        return Promise.resolve();
      },
      delete: () => {
        state = null;
        removeRoom(code);
        return Promise.resolve();
      },
    };
    // Un seul minuteur par salon, remplacé à chaque appel.
    const scheduler: Scheduler = {
      setWake(at) {
        clearTimeout(room.timer);
        room.timer = undefined;
        if (at === null || closing) return;
        const delay = Math.min(Math.max(0, at - clock()), MAX_TIMER_MS);
        room.timer = setTimeout(() => {
          room.timer = undefined;
          // Délai plafonné : l'échéance réelle n'est pas encore atteinte, on réarme.
          if (delay === MAX_TIMER_MS && at > clock()) void scheduler.setWake(at);
          else void room.host.onWake();
        }, delay);
      },
    };
    const room: Room = {
      timer: undefined,
      host: new RoomHost({
        storage,
        scheduler,
        connections,
        clock,
        rng,
        signer,
        config: roomConfig,
      }),
    };
    return room;
  }

  async function createRoom(): Promise<string | null> {
    if (rooms.size >= MAX_ROOMS) return null;
    for (let i = 0; i < CODE_ATTEMPTS; i++) {
      const code = generateRoomCode(rng);
      if (rooms.has(code)) continue;
      const room = makeRoom(code);
      rooms.set(code, room);
      await room.host.create(code);
      if (room.host.state === null) {
        removeRoom(code);
        return null;
      }
      return code;
    }
    return null;
  }

  function findRoom(rawCode: string): Room | undefined {
    if (!isValidRoomCode(rawCode)) return undefined;
    return rooms.get(normalizeRoomCode(rawCode));
  }

  // ── HTTP ────────────────────────────────────────────────────────────────────

  const originAllowed = (origin: string | undefined): boolean =>
    isOriginAllowed(origin, config.corsOrigins, { allowWildcard: config.allowWildcardOrigin });

  /** IP du client : celle de la socket, ou `X-Real-IP` derrière un proxy de confiance. */
  function clientIp(req: IncomingMessage): string {
    const forwarded = config.trustProxy ? req.headers['x-real-ip'] : undefined;
    const ip = typeof forwarded === 'string' ? forwarded.trim() : req.socket.remoteAddress;
    return ip === undefined || ip === '' ? 'inconnue' : ip;
  }

  function corsHeaders(req: IncomingMessage): Record<string, string> {
    const origin = req.headers.origin;
    if (!originAllowed(origin) || origin === undefined) return { Vary: 'Origin' };
    return {
      Vary: 'Origin',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
    };
  }

  function sendJson(
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    body: unknown,
    extraHeaders: Record<string, string> = {},
  ): void {
    res.writeHead(status, {
      ...corsHeaders(req),
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    req.resume();
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const method = req.method ?? 'GET';

    if (method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }
    if (path === '/health') {
      if (method !== 'GET') {
        sendJson(req, res, 405, { code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      sendJson(req, res, 200, { ok: true });
      return;
    }
    if (path === '/rooms') {
      if (method !== 'POST') {
        sendJson(req, res, 405, { code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const origin = req.headers.origin;
      if (origin === undefined || !originAllowed(origin)) {
        sendJson(req, res, 403, { code: 'FORBIDDEN' });
        return;
      }
      const now = clock();
      if (!perIpLimiter.allow(clientIp(req), now) || !globalLimiter.allow('global', now)) {
        sendJson(req, res, 429, { code: 'RATE_LIMITED' }, { 'Retry-After': retryAfter });
        return;
      }
      const code = await createRoom();
      if (code === null) {
        sendJson(req, res, 503, { code: 'INTERNAL' });
        return;
      }
      sendJson(req, res, 201, { code });
      return;
    }
    const match = ROOM_PATH.exec(path);
    if (match !== null) {
      if (method !== 'GET') {
        sendJson(req, res, 405, { code: 'METHOD_NOT_ALLOWED' });
        return;
      }
      const state = findRoom(match[1] ?? '')?.host.state ?? null;
      if (state === null) {
        sendJson(req, res, 404, { code: 'ROOM_NOT_FOUND' });
        return;
      }
      // Informations publiques seulement : jamais de pseudos, de rôles ni d'identifiants.
      sendJson(req, res, 200, {
        code: state.code,
        status: state.status,
        players: state.members.length,
      });
      return;
    }
    sendJson(req, res, 404, { code: 'NOT_FOUND' });
  }

  const http = createHttpServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      log('erreur HTTP', error);
      if (!res.headersSent) sendJson(req, res, 500, { code: 'INTERNAL' });
      else res.destroy();
    });
  });
  http.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    else socket.destroy();
  });

  // ── WebSocket ───────────────────────────────────────────────────────────────

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  wss.on('error', (error) => {
    log('erreur WebSocketServer', error);
  });

  function reject(socket: Duplex, status: number, reason: string): void {
    socket.on('error', () => undefined);
    socket.end(
      `HTTP/1.1 ${String(status)} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    );
    socket.destroy();
  }

  function attach(ws: WebSocket, room: Room): void {
    nextConnection += 1;
    const connId = `c${String(nextConnection)}`;
    const socket: Socket = { ws, alive: true };
    sockets.set(connId, socket);
    ws.on('pong', () => {
      socket.alive = true;
    });
    ws.on('error', (error) => {
      log('erreur de connexion', error);
    });
    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        ws.close(CLOSE_UNSUPPORTED_DATA);
        return;
      }
      // `maxPayload` borne déjà la taille ; le texte est décodé en UTF-8 par `ws`.
      void room.host.onMessage(connId, rawToString(data));
    });
    ws.on('close', () => {
      sockets.delete(connId);
      void room.host.onClose(connId);
    });
    void room.host.onOpen(connId);
  }

  http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      // CORS ne protège pas les WebSockets : l'origine est vérifiée ici, avant tout.
      if (!originAllowed(req.headers.origin)) {
        reject(socket, 403, 'Forbidden');
        return;
      }
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      const match = WS_PATH.exec(path);
      const room = match === null ? undefined : findRoom(match[1] ?? '');
      if (room?.host.state == null || closing) {
        reject(socket, 404, 'Not Found');
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        attach(ws, room);
      });
    } catch (error) {
      log("erreur à l'upgrade", error);
      reject(socket, 400, 'Bad Request');
    }
  });

  // Battement : une connexion qui n'a pas répondu au ping précédent est morte.
  let heartbeat: NodeJS.Timeout | undefined;
  function startHeartbeat(): void {
    heartbeat = setInterval(() => {
      for (const socket of sockets.values()) {
        if (!socket.alive) {
          socket.ws.terminate();
          continue;
        }
        socket.alive = false;
        try {
          socket.ws.ping();
        } catch (error) {
          log('ping impossible', error);
        }
      }
    }, heartbeatMs);
    heartbeat.unref();
  }

  // ── Cycle de vie ────────────────────────────────────────────────────────────

  return {
    listen(port) {
      return new Promise((resolve, reject) => {
        const onError = (error: Error): void => {
          reject(error);
        };
        http.once('error', onError);
        http.listen(port, () => {
          http.off('error', onError);
          http.on('error', (error) => {
            log('erreur du serveur HTTP', error);
          });
          const address = http.address();
          if (address === null || typeof address === 'string') {
            reject(new Error('adresse du serveur introuvable'));
            return;
          }
          closing = false;
          startHeartbeat();
          resolve({ port: address.port });
        });
      });
    },
    async close() {
      closing = true;
      clearInterval(heartbeat);
      for (const room of rooms.values()) clearTimeout(room.timer);
      rooms.clear();
      for (const socket of sockets.values()) socket.ws.close(CLOSE_GOING_AWAY);
      for (const socket of sockets.values()) socket.ws.terminate();
      await new Promise<void>((resolve) => {
        wss.close(() => {
          resolve();
        });
      });
      await new Promise<void>((resolve) => {
        if (!http.listening) {
          resolve();
          return;
        }
        http.close(() => {
          resolve();
        });
        http.closeAllConnections();
      });
    },
  };
}

function rawToString(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return data.toString('utf8');
}
