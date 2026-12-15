// Machine de connexion : ouvre la WebSocket, envoie `join` ou `resume`, mémorise le jeton,
// reconnecte avec un délai croissant. Tout ce qui touche au navigateur est un port injecté.
// Le jeton ne voyage JAMAIS dans l'URL : il est envoyé dans le message `resume`.
import type { ClientAction, ClientMessage, ProtocolErrorCode } from '@wolfsona/protocol';
import { normalizeCode } from './api.js';
import type { ServerEndpoints } from './config.js';
import { parseServerMessage } from './parse.js';
import type {
  ClockPort,
  OpenSocketPort,
  SchedulerPort,
  SocketHandle,
  StoragePort,
  TimerHandle,
} from './ports.js';
import { clearRevealAck } from './reveal.js';
import type { ClientEvent } from './store.js';

export const RECONNECT_MIN_MS = 500;
export const RECONNECT_MAX_MS = 10_000;

/** Fermetures définitives : aucune reconnexion. */
const TERMINAL_CODES: ReadonlySet<ProtocolErrorCode> = new Set([
  'SESSION_REPLACED',
  'KICKED',
  'ROOM_EXPIRED',
  'ROOM_NOT_FOUND',
]);
/** Terminaux pour lesquels le jeton ne servirait plus à rien. */
const TOKEN_DEAD_CODES: ReadonlySet<ProtocolErrorCode> = new Set([
  'KICKED',
  'ROOM_EXPIRED',
  'ROOM_NOT_FOUND',
]);

export function sessionKey(code: string): string {
  return `wolfsona.session.${normalizeCode(code)}`;
}

export interface StoredSession {
  readonly token: string;
  readonly playerId: string;
}

export function readSession(storage: StoragePort, code: string): StoredSession | null {
  const raw = storage.getItem(sessionKey(code));
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (typeof data === 'object' && data !== null) {
      const { token, playerId } = data as Record<string, unknown>;
      if (typeof token === 'string' && token !== '' && typeof playerId === 'string') {
        return { token, playerId };
      }
    }
  } catch {
    // JSON illisible : traité comme une absence de session.
  }
  return null;
}

export interface ConnectionDeps {
  readonly endpoints: ServerEndpoints;
  readonly openSocket: OpenSocketPort;
  readonly storage: StoragePort;
  readonly clock: ClockPort;
  readonly scheduler: SchedulerPort;
  /** Reçoit chaque événement à appliquer au réducteur du store. */
  readonly dispatch: (event: ClientEvent) => void;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Un message sortant ordinaire, sans `ref` (ajouté par `send`) ; `join`/`resume` sont internes. */
export type Outgoing = DistributiveOmit<Exclude<ClientMessage, { type: 'join' | 'resume' }>, 'ref'>;

export interface Connection {
  /**
   * Ouvre la connexion à une salle. Avec un jeton mémorisé pour ce code : `resume` ; sinon `join`
   * avec `name`. Sans jeton ni pseudo : ne fait rien et renvoie `false`.
   */
  connect(code: string, name: string | null): boolean;
  /** Envoie un message et renvoie son `ref`, ou `null` si la connexion n'est pas prête. */
  send(message: Outgoing): string | null;
  sendAction(action: ClientAction): string | null;
  /** Départ volontaire. Au salon d'attente, efface le jeton ; en partie, le jeton reste valable. */
  leave(): void;
  /** Coupe tout sans rien envoyer ni dispatcher (démontage de l'interface). */
  dispose(): void;
}

/** Délai avant la tentative n (0 = première) : 0,5 s, 1 s, 2 s... plafonné à 10 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** attempt);
}

export function createConnection(deps: ConnectionDeps): Connection {
  let code: string | null = null;
  let name: string | null = null;
  let socket: SocketHandle | null = null;
  let ready = false; // socket ouverte ET identification envoyée
  let identified = false; // `welcome` reçu sur la socket courante
  let attempt = 0;
  let timer: { readonly handle: TimerHandle } | null = null;
  let stopped = true; // aucune reconnexion à prévoir
  let lobbyStatus: 'lobby' | 'playing' | 'ended' | null = null;
  let refCounter = 0;
  let generation = 0; // invalide les rappels d'une ancienne socket

  const emit = (event: ClientEvent): void => {
    deps.dispatch(event);
  };

  const clearTimer = (): void => {
    if (timer !== null) deps.scheduler.cancel(timer.handle);
    timer = null;
  };

  const forget = (): void => {
    if (code !== null) deps.storage.removeItem(sessionKey(code));
  };

  const sendRaw = (message: ClientMessage): void => {
    socket?.send(JSON.stringify(message));
  };

  const nextRef = (): string => {
    refCounter += 1;
    return `r${String(refCounter)}`;
  };

  const stop = (): void => {
    stopped = true;
    ready = false;
    identified = false;
    clearTimer();
    generation += 1;
    const current = socket;
    socket = null;
    current?.close();
  };

  const scheduleReconnect = (): void => {
    emit({ type: 'reconnecting' });
    const delay = reconnectDelay(attempt);
    attempt += 1;
    timer = {
      handle: deps.scheduler.schedule(() => {
        timer = null;
        open();
      }, delay),
    };
  };

  const handleMessage = (raw: string): void => {
    const message = parseServerMessage(raw);
    if (message === null) return;
    switch (message.type) {
      case 'welcome':
        // Le jeton est renouvelé : on remplace l'ancien à chaque `welcome` (C4).
        deps.storage.setItem(
          sessionKey(message.code),
          JSON.stringify({ token: message.token, playerId: message.playerId }),
        );
        attempt = 0;
        identified = true;
        break;
      case 'lobby':
        lobbyStatus = message.status;
        // Retour au salon (playAgain) : la partie suivante révélera de nouveau le rôle.
        if (message.status === 'lobby') clearRevealAck(deps.storage, message.code);
        break;
      case 'error':
        if (message.code === 'BAD_TOKEN') {
          forget();
          emit({ type: 'message', message, at: deps.clock() });
          const back = code;
          stop();
          emit({ type: 'toForm', code: back });
          return;
        }
        if (!identified) {
          // Join refusé (NAME_TAKEN, ROOM_FULL...) : le serveur garde une socket anonyme qu'il
          // finirait par évincer. On la ferme nous-mêmes ; l'erreur reste sur le formulaire.
          emit({ type: 'message', message, at: deps.clock() });
          stop();
          emit({ type: 'close' });
          return;
        }
        break;
      case 'closed':
        if (message.code === 'NOT_AUTHENTICATED' && !identified) {
          // Éviction d'une socket anonyme (plafond serveur) : sans effet pour l'utilisateur.
          stop();
          emit({ type: 'close' });
          return;
        }
        if (TERMINAL_CODES.has(message.code)) {
          if (TOKEN_DEAD_CODES.has(message.code)) forget();
          stopped = true;
          clearTimer();
        }
        break;
      case 'state':
      case 'chat':
      case 'chatHistory':
        break;
    }
    emit({ type: 'message', message, at: deps.clock() });
  };

  function open(): void {
    if (code === null) return;
    const mine = ++generation;
    identified = false;
    const url = `${deps.endpoints.ws}/rooms/${encodeURIComponent(code)}/ws`;
    socket = deps.openSocket(url, {
      onOpen() {
        if (mine !== generation || code === null) return;
        const stored = readSession(deps.storage, code);
        if (stored !== null) sendRaw({ type: 'resume', token: stored.token });
        else if (name !== null) sendRaw({ type: 'join', name });
        ready = true;
        emit({ type: 'open' });
      },
      onMessage(raw) {
        if (mine === generation) handleMessage(raw);
      },
      onClose() {
        if (mine !== generation) return;
        ready = false;
        socket = null;
        if (stopped) {
          emit({ type: 'close' });
          return;
        }
        scheduleReconnect();
      },
    });
  }

  const send = (message: Outgoing): string | null => {
    if (!ready) return null;
    const ref = nextRef();
    sendRaw({ ...message, ref });
    return ref;
  };

  return {
    connect(roomCode, playerName) {
      const normalized = normalizeCode(roomCode);
      if (readSession(deps.storage, normalized) === null && playerName === null) return false;
      stop();
      code = normalized;
      name = playerName;
      stopped = false;
      attempt = 0;
      lobbyStatus = null;
      open();
      return true;
    },
    send,
    sendAction(action) {
      return send({ type: 'action', action });
    },
    leave() {
      if (code === null) return;
      const back = code;
      if (ready) sendRaw({ type: 'leave' });
      if (lobbyStatus !== 'playing') forget();
      stop();
      emit({ type: 'toForm', code: back });
    },
    dispose() {
      stop();
    },
  };
}
