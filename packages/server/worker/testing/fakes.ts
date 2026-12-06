// Doublures des API Cloudflare pour les tests Vitest du Worker. Jamais importées en production.
import type { ServerMessage } from '../../src/protocol/index.js';

export class FakeStorage {
  readonly data = new Map<string, unknown>();
  alarm: number | null = null;
  writes = 0;
  alarmWrites = 0;
  /** Nombre de prochains `setAlarm` qui échouent (`Infinity` : en panne jusqu'à remise à 0). */
  failSetAlarm = 0;
  /** `get` en panne tant que vrai. */
  failGet = false;

  get(key: string): Promise<unknown> {
    if (this.failGet) return Promise.reject(new Error('lecture en panne'));
    return Promise.resolve(this.data.get(key));
  }
  put(key: string, value: unknown): Promise<void> {
    this.writes++;
    this.data.set(key, value);
    return Promise.resolve();
  }
  deleteAll(): Promise<void> {
    this.data.clear();
    return Promise.resolve();
  }
  getAlarm(): Promise<number | null> {
    return Promise.resolve(this.alarm);
  }
  setAlarm(at: number): Promise<void> {
    if (this.failSetAlarm > 0) {
      this.failSetAlarm--;
      return Promise.reject(new Error('setAlarm en panne'));
    }
    this.alarmWrites++;
    this.alarm = at;
    return Promise.resolve();
  }
  deleteAlarm(): Promise<void> {
    this.alarm = null;
    return Promise.resolve();
  }
}

export class FakeSocket {
  readonly sent: string[] = [];
  closedWith: number | null = null;
  attachment: unknown = null;
  /** Simule une prise morte : `send` lève. */
  broken = false;

  send(text: string): void {
    if (this.broken) throw new Error('prise morte');
    this.sent.push(text);
  }
  close(code?: number): void {
    if (this.closedWith !== null) throw new Error('déjà fermée');
    this.closedWith = code ?? 1000;
  }
  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }
  deserializeAttachment(): unknown {
    return structuredClone(this.attachment);
  }
  get messages(): ServerMessage[] {
    return this.sent.map((text) => JSON.parse(text) as ServerMessage);
  }
}

export class FakeState {
  readonly storage: FakeStorage;
  readonly sockets: FakeSocket[];
  /** Promesses de `blockConcurrencyWhile` : un test les attend avant d'agir. */
  readonly blocked: Promise<unknown>[] = [];
  autoResponse: { request: string; response: string } | null = null;
  /** Nombre d'appels à `setWebSocketAutoResponse`. */
  autoResponseCalls = 0;

  /** `storage` et `sockets` partagés entre deux instances simulent une hibernation. */
  constructor(storage = new FakeStorage(), sockets: FakeSocket[] = []) {
    this.storage = storage;
    this.sockets = sockets;
  }

  acceptWebSocket(ws: FakeSocket): void {
    this.sockets.push(ws);
  }
  getWebSockets(): FakeSocket[] {
    return [...this.sockets];
  }
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T> {
    const promise = callback();
    this.blocked.push(promise);
    return promise;
  }
  setWebSocketAutoResponse(pair: { request: string; response: string }): void {
    this.autoResponseCalls++;
    this.autoResponse = pair;
  }
  getWebSocketAutoResponse(): { request: string; response: string } | null {
    return this.autoResponse;
  }
  async ready(): Promise<void> {
    await Promise.all(this.blocked);
  }
}
