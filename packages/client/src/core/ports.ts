// Ports du coeur du client : tout ce qui vient du navigateur (stockage, réseau, horloge,
// minuteurs) est injecté. Types seulement.

/** Sous-ensemble de `Storage` (localStorage) utilisé par le client. */
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Horloge locale en millisecondes (équivalent injecté de `Date.now`). */
export type ClockPort = () => number;

/** Rappels qu'une WebSocket ouverte appelle. */
export interface SocketHandlers {
  onOpen(): void;
  onMessage(raw: string): void;
  /** `code` : code de fermeture WebSocket (1006 si la connexion n'a jamais abouti). */
  onClose(code: number): void;
}

export interface SocketHandle {
  send(data: string): void;
  close(code?: number): void;
}

export type OpenSocketPort = (url: string, handlers: SocketHandlers) => SocketHandle;

export type TimerHandle = unknown;
export interface SchedulerPort {
  schedule(callback: () => void, delayMs: number): TimerHandle;
  cancel(handle: TimerHandle): void;
}

/** Sous-ensemble de la réponse de `fetch` utilisé par le client. */
export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export type FetchPort = (url: string, init?: { method: string }) => Promise<FetchResponse>;
