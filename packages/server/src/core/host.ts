// Hôte d'un salon, indépendant de la plateforme : il relie le réducteur pur (`room.ts`) au monde
// extérieur par des PORTS (stockage, réveil, connexions, horloge, aléatoire, signature).
// Les adaptateurs Node et Cloudflare n'ont qu'à fournir ces ports et à appeler `onOpen`,
// `onMessage`, `onClose` et `onWake`.
//
// Garanties :
//  - FILE SÉRIE : toutes les entrées d'un salon sont traitées une par une, dans l'ordre d'arrivée.
//    La vérification d'un jeton est asynchrone ; sans file, deux messages s'entrelaceraient autour
//    d'un `await`. Chaque méthode publique renvoie une promesse qui ne rejette jamais.
//  - Aucune exception ne s'échappe : un échec (moteur, stockage, signature) répond `error
//    INTERNAL` à l'émetteur et CONSERVE l'état précédent (rien n'est publié en mémoire tant que
//    la sauvegarde n'a pas réussi).
//  - On ne sauvegarde que si la référence de l'état a changé.
//  - Une connexion appartient à au plus un joueur et un joueur a au plus une connexion : une
//    reprise de session ferme l'ancienne (`closed SESSION_REPLACED`). Le lien connexion -> joueur
//    est retiré AVANT la fermeture : la fermeture de l'ancienne connexion ne déconnecte donc pas
//    le joueur qui vient de reprendre.
//  - `join` n'appelle que l'événement `join` du réducteur : il marque déjà le joueur connecté et
//    le resynchronise (liste, état, historique). Y ajouter `connect` enverrait tout en double.
//  - `welcome` (avec le jeton) part toujours avant les messages de synchronisation, sauf quand la
//    reprise tombe dans un salon expiré : il n'y a alors ni `welcome`, ni signature, ni rattachement,
//    et la connexion reçoit seulement `closed ROOM_EXPIRED`.
//  - Le réveil est armé avec jusqu'à `WAKE_ATTEMPTS` tentatives immédiates ; si toutes échouent il
//    reste non armé (`wakeArmed` faux) et sera retenté à l'événement suivant.
import type { PlayerId, Result, Rng } from '@wolfsona/shared';
import {
  closeCodeFor,
  parseClientMessage,
  serializeServerMessage,
  type ClientMessage,
  type ProtocolErrorCode,
  type ServerMessage,
} from '../protocol/index.js';
import type { RoomConfig } from './config.js';
import { generatePlayerId } from './ids.js';
import {
  createRoom,
  handle,
  reconcile,
  type Effect,
  type HandleResult,
  type RoomDeps,
  type RoomEvent,
  type RoomState,
} from './room.js';
import type { TokenSigner } from './session.js';

// ── Ports ─────────────────────────────────────────────────────────────────────────

export interface RoomStorage {
  load(): Promise<RoomState | null>;
  save(state: RoomState): Promise<void>;
  delete(): Promise<void>;
}

export interface Scheduler {
  /** Arme (ou, avec `null`, désarme) l'unique réveil du salon, en ms depuis l'époque. */
  setWake(at: number | null): Promise<void> | void;
}

export interface Connections {
  send(connId: string, text: string): void;
  /** `code` : code de fermeture WebSocket (voir `closeCodeFor`). */
  close(connId: string, code: number): void;
}

export interface RoomHostPorts {
  readonly storage: RoomStorage;
  readonly scheduler: Scheduler;
  readonly connections: Connections;
  readonly clock: () => number;
  readonly rng: Rng;
  readonly signer: TokenSigner;
  readonly config: RoomConfig;
  /** Point d'injection de test : fabrique de la partie (voir `RoomDeps`). */
  readonly createGameFn?: (ids: readonly PlayerId[], rng: Rng) => Result;
}

/** Une connexion ouverte telle que la plateforme la retrouve après un redémarrage. */
export interface OpenConnection {
  readonly connId: string;
  readonly playerId: PlayerId | null;
}

interface Context {
  readonly connId: string | null;
  ref: string | undefined;
}

type JoinMessage = Extract<ClientMessage, { type: 'join' }>;
type ResumeMessage = Extract<ClientMessage, { type: 'resume' }>;

const MAX_ID_ATTEMPTS = 8;
/** Tentatives immédiates (sans délai) d'armement du réveil avant d'y renoncer jusqu'à l'événement suivant. */
const WAKE_ATTEMPTS = 3;

/** Issue de `restore` : instantané rechargé, aucun instantané, ou chargement en échec. */
export type RestoreOutcome = 'restored' | 'absent' | 'failed';

function errorMessage(code: ProtocolErrorCode, ref: string | undefined): ServerMessage {
  return ref === undefined ? { type: 'error', code } : { type: 'error', code, ref };
}

/** Ajoute `ref` aux refus du réducteur adressés à `to` (le réducteur ignore la `ref` d'un join). */
function withRef(effects: readonly Effect[], to: PlayerId, ref: string | undefined): Effect[] {
  if (ref === undefined) return [...effects];
  return effects.map((effect) =>
    effect.type === 'send' &&
    effect.to === to &&
    effect.message.type === 'error' &&
    effect.message.ref === undefined
      ? { ...effect, message: { ...effect.message, ref } }
      : effect,
  );
}

export class RoomHost {
  private readonly ports: RoomHostPorts;
  private readonly deps: RoomDeps;
  private current: RoomState | null = null;
  private destroyed = false;
  /** Dernier réveil armé ; `undefined` = inconnu (il faut réarmer). */
  private armed: number | null | undefined = undefined;
  private readonly openConnections = new Set<string>();
  private readonly byConnection = new Map<string, PlayerId>();
  private tail: Promise<unknown> = Promise.resolve();

  constructor(ports: RoomHostPorts) {
    this.ports = ports;
    this.deps = {
      rng: ports.rng,
      config: ports.config,
      ...(ports.createGameFn === undefined ? {} : { createGameFn: ports.createGameFn }),
    };
  }

  /** L'état courant (lecture seule) ; `null` avant `create`/`restore` et après la destruction. */
  get state(): RoomState | null {
    return this.destroyed ? null : this.current;
  }

  /**
   * connId -> playerId des connexions identifiées. Exposé pour que l'adaptateur Cloudflare le
   * sérialise dans les attachements des WebSockets et le restitue à `reconcile`.
   */
  get attachments(): ReadonlyMap<string, PlayerId> {
    return this.byConnection;
  }

  /** Vrai s'il n'y a pas d'état, ou si le dernier réveil armé est celui que l'état demande. */
  get wakeArmed(): boolean {
    return this.current === null || this.armed === this.current.wakeAt;
  }

  get connectionCount(): number {
    return this.openConnections.size;
  }

  // ── Cycle de vie ────────────────────────────────────────────────────────────────

  /** Crée un salon vide avec ce code et le sauvegarde. */
  create(code: string): Promise<void> {
    return this.enqueue(
      null,
      async () => {
        const state = createRoom(code, this.ports.clock(), this.ports.config);
        await this.ports.storage.save(state);
        this.destroyed = false;
        this.current = state;
        this.armed = undefined;
        await this.arm(state.wakeAt);
      },
      undefined,
    );
  }

  /**
   * Recharge l'instantané : `'restored'`, `'absent'` s'il n'y en a pas (salon détruit ou jamais
   * créé), `'failed'` si le chargement lève (stockage en panne : l'instantané existe peut-être
   * encore, l'appelant ne doit pas conclure que le salon a expiré). Ne rejette jamais.
   */
  restore(): Promise<RestoreOutcome> {
    return this.enqueue(
      null,
      async () => {
        const loaded = await this.ports.storage.load();
        if (loaded === null) return 'absent';
        this.destroyed = false;
        this.current = loaded;
        this.armed = undefined;
        await this.arm(loaded.wakeAt);
        return 'restored';
      },
      'failed',
    );
  }

  /**
   * Remet l'hôte en accord avec les connexions réellement ouvertes (après une hibernation ou un
   * redémarrage) : `playerId` est l'attachement restitué, ou `null` pour une connexion qui ne
   * s'est pas identifiée.
   */
  reconcile(open: readonly OpenConnection[]): Promise<void> {
    return this.enqueue(
      null,
      async () => {
        const state = this.state;
        if (state === null) return;
        this.openConnections.clear();
        this.byConnection.clear();
        for (const { connId, playerId } of open) {
          this.openConnections.add(connId);
          if (playerId === null || !state.members.some((m) => m.id === playerId)) continue;
          const previous = this.connectionOf(playerId);
          if (previous !== undefined) this.replace(previous);
          this.byConnection.set(connId, playerId);
        }
        const result = reconcile(
          state,
          [...this.byConnection.values()],
          this.ports.clock(),
          this.ports.config,
        );
        this.armed = undefined;
        await this.commit(result);
      },
      undefined,
    );
  }

  // ── Entrées ─────────────────────────────────────────────────────────────────────

  onOpen(connId: string): Promise<void> {
    return this.enqueue(
      connId,
      () => {
        if (this.state === null) {
          this.refuse(connId, this.destroyed ? 'ROOM_EXPIRED' : 'ROOM_NOT_FOUND');
        } else if (
          !this.openConnections.has(connId) &&
          this.openConnections.size >= this.ports.config.maxConnectionsPerRoom
        ) {
          // Au plafond, seules les connexions identifiées sont protégées : on ferme la plus
          // ancienne qui ne l'est pas (ordre d'insertion du Set). Pas de délai d'identification :
          // une alarme par connexion coûterait une écriture facturée et empêcherait l'hibernation.
          // Après une hibernation, `reconcile` rend l'ordre quelconque : acceptable, une anonyme
          // qui a survécu à une hibernation est forcément ancienne.
          const victim = this.oldestAnonymous();
          if (victim === undefined) {
            this.refuse(connId, 'ROOM_FULL');
          } else {
            this.openConnections.delete(victim);
            this.refuse(victim, 'NOT_AUTHENTICATED');
            this.openConnections.add(connId);
          }
        } else {
          this.openConnections.add(connId);
        }
        return Promise.resolve();
      },
      undefined,
    );
  }

  onMessage(connId: string, raw: string): Promise<void> {
    return this.enqueue(
      connId,
      async (ctx) => {
        if (!this.openConnections.has(connId) || this.state === null) return;
        const parsed = parseClientMessage(raw);
        if (!parsed.ok) {
          this.sendTo(connId, errorMessage(parsed.code, parsed.ref));
          return;
        }
        const message = parsed.message;
        ctx.ref = message.ref;
        const playerId = this.byConnection.get(connId);
        if (message.type === 'join' || message.type === 'resume') {
          if (playerId !== undefined) {
            this.sendTo(connId, errorMessage('ALREADY_AUTHENTICATED', ctx.ref));
          } else if (message.type === 'join') {
            await this.join(connId, message);
          } else {
            await this.resume(connId, message);
          }
          return;
        }
        if (playerId === undefined) {
          this.sendTo(connId, errorMessage('NOT_AUTHENTICATED', ctx.ref));
        } else {
          await this.step({ type: 'message', now: this.ports.clock(), playerId, message });
        }
      },
      undefined,
    );
  }

  onClose(connId: string): Promise<void> {
    return this.enqueue(
      connId,
      async () => {
        this.openConnections.delete(connId);
        const playerId = this.byConnection.get(connId);
        if (playerId === undefined) return;
        this.byConnection.delete(connId);
        if (this.state === null) return;
        await this.step({ type: 'disconnect', now: this.ports.clock(), playerId });
      },
      undefined,
    );
  }

  /** Le réveil armé par `Scheduler` a sonné (il est consommé : il faut le réarmer). */
  onWake(): Promise<void> {
    return this.enqueue(
      null,
      async () => {
        this.armed = undefined;
        if (this.state === null) return;
        await this.step({ type: 'tick', now: this.ports.clock() });
      },
      undefined,
    );
  }

  // ── File série ──────────────────────────────────────────────────────────────────

  /** Enchaîne `task` après toutes les précédentes ; la promesse rendue ne rejette jamais. */
  private enqueue<T>(
    connId: string | null,
    task: (ctx: Context) => Promise<T>,
    fallback: T,
  ): Promise<T> {
    const ctx: Context = { connId, ref: undefined };
    const run = this.tail.then(async () => {
      try {
        return await task(ctx);
      } catch {
        this.reportInternal(ctx);
        return fallback;
      }
    });
    this.tail = run;
    return run;
  }

  private reportInternal(ctx: Context): void {
    if (ctx.connId !== null && this.openConnections.has(ctx.connId)) {
      this.sendTo(ctx.connId, errorMessage('INTERNAL', ctx.ref));
    }
  }

  // ── Identification ──────────────────────────────────────────────────────────────

  private async join(connId: string, message: JoinMessage): Promise<void> {
    const state = this.state;
    if (state === null) return;
    const now = this.ports.clock();
    let playerId = generatePlayerId(this.ports.rng);
    for (let i = 1; state.members.some((m) => m.id === playerId); i++) {
      if (i >= MAX_ID_ATTEMPTS) throw new RangeError('identifiant de joueur introuvable');
      playerId = generatePlayerId(this.ports.rng);
    }
    const attach = (): void => {
      // Lien provisoire : il achemine aussi le refus (pseudo pris, salon plein...) vers cette
      // connexion, qui reste ouverte pour un nouvel essai.
      this.byConnection.set(connId, playerId);
    };
    try {
      const result = handle(state, { type: 'join', now, playerId, name: message.name }, this.deps);
      if (!result.state.members.some((m) => m.id === playerId)) {
        await this.commit(
          { state: result.state, effects: withRef(result.effects, playerId, message.ref) },
          { attach },
        );
        return;
      }
      const token = await this.ports.signer.sign({ c: state.code, p: playerId, iat: now });
      const welcome: Effect = {
        type: 'send',
        to: playerId,
        message: { type: 'welcome', playerId, token, code: state.code },
      };
      await this.commit(result, { attach, pre: [welcome] });
    } finally {
      if (this.state?.members.some((m) => m.id === playerId) !== true) {
        this.byConnection.delete(connId);
      }
    }
  }

  private async resume(connId: string, message: ResumeMessage): Promise<void> {
    const state = this.state;
    if (state === null) return;
    const now = this.ports.clock();
    const verified = await this.ports.signer.verify(message.token, now, state.code);
    if (!verified.ok || !state.members.some((m) => m.id === verified.payload.p)) {
      this.sendTo(connId, errorMessage('BAD_TOKEN', message.ref));
      return;
    }
    const { p: playerId, iat } = verified.payload;
    const result = handle(state, { type: 'connect', now, playerId }, this.deps);
    if (result.effects.some((e) => e.type === 'destroy')) {
      // Salon expiré dont le tick n'a pas encore eu lieu : ni welcome, ni jeton, ni rattachement.
      // La connexion demandeuse (ouverte, non identifiée) reçoit `closed` au balayage de destroy().
      await this.commit(result);
      return;
    }
    // Jeton renouvelé quand plus de la moitié de sa durée de vie est écoulée.
    const renew = now - iat > this.ports.config.tokenTtlMs / 2;
    const token = renew
      ? await this.ports.signer.sign({ c: state.code, p: playerId, iat: now })
      : message.token;
    const welcome: Effect = {
      type: 'send',
      to: playerId,
      message: { type: 'welcome', playerId, token, code: state.code },
    };
    await this.commit(result, {
      pre: [welcome],
      attach: () => {
        const previous = this.connectionOf(playerId);
        if (previous !== undefined) this.replace(previous);
        this.byConnection.set(connId, playerId);
      },
    });
  }

  /** Ferme une connexion remplacée par une reprise (le lien est retiré avant la fermeture). */
  private replace(connId: string): void {
    this.detach(connId);
    this.sendTo(connId, { type: 'closed', code: 'SESSION_REPLACED' });
    this.closeConnection(connId, 'SESSION_REPLACED');
  }

  // ── Application d'un événement ──────────────────────────────────────────────────

  private async step(event: RoomEvent): Promise<void> {
    const state = this.state;
    if (state === null) return;
    await this.commit(handle(state, event, this.deps));
  }

  /**
   * Publie le résultat : sauvegarde (si la référence a changé), état en mémoire, réveil, puis
   * effets. Si la sauvegarde échoue, l'exception remonte et l'état précédent est conservé.
   */
  private async commit(
    result: HandleResult,
    options: { readonly pre?: readonly Effect[]; readonly attach?: () => void } = {},
  ): Promise<void> {
    const destroying = result.effects.some((e) => e.type === 'destroy');
    if (!destroying && result.state !== this.current) await this.ports.storage.save(result.state);
    this.current = result.state;
    if (!destroying) await this.arm(result.state.wakeAt);
    options.attach?.();
    for (const effect of [...(options.pre ?? []), ...result.effects]) {
      await this.execute(effect);
    }
  }

  private async execute(effect: Effect): Promise<void> {
    switch (effect.type) {
      case 'send': {
        const connId = this.connectionOf(effect.to);
        if (connId !== undefined) this.sendTo(connId, effect.message);
        return;
      }
      case 'close': {
        const connId = this.connectionOf(effect.playerId);
        if (connId === undefined) return;
        this.detach(connId);
        this.closeConnection(connId, effect.code);
        return;
      }
      case 'destroy':
        await this.destroy();
    }
  }

  private async destroy(): Promise<void> {
    await this.ports.storage.delete();
    this.destroyed = true;
    // Les membres ont déjà reçu `closed` ; restent les connexions jamais identifiées.
    for (const connId of [...this.openConnections]) this.refuse(connId, 'ROOM_EXPIRED');
    this.openConnections.clear();
    this.byConnection.clear();
    await this.arm(null);
  }

  /** Arme le réveil si la valeur diffère de la dernière armée ; une panne sera retentée. */
  private async arm(wake: number | null): Promise<void> {
    if (this.armed === wake) return;
    for (let attempt = 0; attempt < WAKE_ATTEMPTS; attempt++) {
      try {
        await this.ports.scheduler.setWake(wake);
        this.armed = wake;
        return;
      } catch {
        // nouvelle tentative immédiate ; après la dernière, `armed` reste indéfini.
      }
    }
    this.armed = undefined;
  }

  // ── Connexions ──────────────────────────────────────────────────────────────────

  private connectionOf(playerId: PlayerId): string | undefined {
    for (const [connId, id] of this.byConnection) if (id === playerId) return connId;
    return undefined;
  }

  /** La plus ancienne connexion ouverte qui ne s'est pas identifiée (absente de `byConnection`). */
  private oldestAnonymous(): string | undefined {
    for (const connId of this.openConnections) {
      if (!this.byConnection.has(connId)) return connId;
    }
    return undefined;
  }

  private detach(connId: string): void {
    this.byConnection.delete(connId);
    this.openConnections.delete(connId);
  }

  private refuse(connId: string, code: ProtocolErrorCode): void {
    this.sendTo(connId, { type: 'closed', code });
    this.closeConnection(connId, code);
  }

  /** Une prise défaillante ne doit ni interrompre une diffusion ni faire échouer l'événement. */
  private sendTo(connId: string, message: ServerMessage): void {
    try {
      this.ports.connections.send(connId, serializeServerMessage(message));
    } catch {
      // connexion déjà morte : l'adaptateur recevra son `onClose`.
    }
  }

  private closeConnection(connId: string, code: ProtocolErrorCode | null): void {
    try {
      this.ports.connections.close(connId, closeCodeFor(code));
    } catch {
      // déjà fermée.
    }
  }
}
