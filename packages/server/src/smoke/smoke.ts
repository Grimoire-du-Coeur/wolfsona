// Smoke test d'un serveur Wolfsona déployé (Node ou Worker) : un seul salon, deux joueurs,
// toutes les étapes qui touchent la configuration réelle (CORS, origine WebSocket, reprise).
// Le test envoie l'origine du client déployé à la création du salon et sur la WebSocket,
// et vérifie que le serveur refuse les autres (origine étrangère ou absente).
// Sortie développeur : les textes sont en français et ne passent pas par le système de traduction.
import WebSocket from 'ws';
import type { ServerMessage } from '../protocol/index.js';

export interface SmokeOptions {
  readonly serverUrl: string;
  readonly clientOrigin: string;
  /** Délai maximal de chaque étape, en millisecondes. */
  readonly timeoutMs: number;
  /** Si défini : attente sans trafic (ms), puis échange de chat pour vérifier la connexion. */
  readonly idleMs?: number;
  readonly log: (line: string) => void;
}

export interface SmokeStep {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface SmokeResult {
  readonly ok: boolean;
  readonly steps: readonly SmokeStep[];
}

const FOREIGN_ORIGIN = 'https://origine-non-autorisee.invalid';

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Connexion WebSocket qui mémorise les messages reçus. */
class Conn {
  readonly messages: ServerMessage[] = [];
  closed = false;
  private readonly waiters: (() => void)[] = [];

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      try {
        this.messages.push(JSON.parse((data as Buffer).toString('utf8')) as ServerMessage);
      } catch {
        // message illisible : ignoré, l'étape en cours échouera sur son délai.
      }
      this.wake();
    });
    ws.on('close', () => {
      this.closed = true;
      this.wake();
    });
    // Sans écouteur, une erreur tardive ferait tomber le processus.
    ws.on('error', () => undefined);
  }

  static open(url: string, origin: string): Promise<Conn> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { origin });
      ws.once('open', () => {
        resolve(new Conn(ws));
      });
      ws.once('error', (error) => {
        reject(error);
      });
      ws.once('unexpected-response', (_req, res) => {
        res.destroy();
        reject(new Error(`refusée par le serveur (HTTP ${String(res.statusCode)})`));
      });
    });
  }

  private wake(): void {
    for (const resolve of this.waiters.splice(0)) resolve();
  }

  send(message: object): void {
    this.ws.send(JSON.stringify(message));
  }

  /** Attend un message du type voulu qui satisfait le prédicat (déjà reçu ou à venir). */
  async waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate: (message: Of<T>) => boolean = () => true,
  ): Promise<Of<T>> {
    for (let seen = 0; ;) {
      for (; seen < this.messages.length; seen += 1) {
        const message = this.messages[seen];
        if (message?.type === type && predicate(message as Of<T>)) return message as Of<T>;
      }
      const errorMessage = this.messages.find((m) => m.type === 'error');
      if (errorMessage?.type === 'error') {
        throw new Error(`erreur du serveur : ${errorMessage.code}`);
      }
      if (this.closed) throw new Error(`connexion fermée avant « ${type} »`);
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
  }

  async waitClosed(): Promise<void> {
    while (!this.closed) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
  }

  terminate(): void {
    this.ws.terminate();
  }
}

function wsUrl(serverUrl: string, code: string): string {
  const url = new URL(`${serverUrl}/rooms/${code}/ws`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

interface Context {
  code: string;
  conns: Conn[];
  players: { id: string; token: string; conn: Conn }[];
}

/** Exécute le smoke test. Ne lève jamais, ne termine jamais le processus. */
export async function runSmoke(options: SmokeOptions): Promise<SmokeResult> {
  const serverUrl = options.serverUrl.replace(/\/+$/, '');
  const origin = options.clientOrigin;
  const { timeoutMs, idleMs, log } = options;
  const steps: SmokeStep[] = [];
  const ctx: Context = { code: '', conns: [], players: [] };

  const join = async (name: string): Promise<{ id: string; token: string; conn: Conn }> => {
    const conn = await Conn.open(wsUrl(serverUrl, ctx.code), origin);
    ctx.conns.push(conn);
    conn.send({ type: 'join', name });
    const welcome = await conn.waitFor('welcome');
    if (welcome.token === '') throw new Error(`jeton vide pour ${name}`);
    return { id: welcome.playerId, token: welcome.token, conn };
  };

  const definitions: { name: string; budget: number; run: () => Promise<string> }[] = [
    {
      name: 'health',
      budget: timeoutMs,
      run: async () => {
        const res = await fetch(`${serverUrl}/health`, { signal: AbortSignal.timeout(timeoutMs) });
        const body = (await res.json()) as { ok?: unknown };
        if (res.status !== 200 || body.ok !== true) {
          throw new Error(`HTTP ${String(res.status)}, corps inattendu`);
        }
        return 'GET /health -> 200 {ok:true}';
      },
    },
    {
      name: 'cors-preflight',
      budget: timeoutMs,
      run: async () => {
        const res = await fetch(`${serverUrl}/rooms`, {
          method: 'OPTIONS',
          headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const allowed = res.headers.get('access-control-allow-origin');
        if (allowed !== origin) {
          throw new Error(
            `Access-Control-Allow-Origin vaut ${allowed ?? 'absent'} au lieu de ${origin} (HTTP ${String(res.status)})`,
          );
        }
        return `OPTIONS /rooms -> ${String(res.status)}, origine ${origin} autorisée`;
      },
    },
    {
      name: 'create-room-refusee',
      budget: 2 * timeoutMs,
      run: async () => {
        const attempt = async (headers: Record<string, string>): Promise<Response> => {
          const res = await fetch(`${serverUrl}/rooms`, {
            method: 'POST',
            headers,
            signal: AbortSignal.timeout(timeoutMs),
          });
          // Corps ignoré (texte brut ou JSON selon le serveur) : on libère la connexion.
          await res.body?.cancel().catch(() => undefined);
          return res;
        };
        const noOrigin = await attempt({});
        if (noOrigin.status !== 403) {
          throw new Error(
            `création acceptée sans origine autorisée (HTTP ${String(noOrigin.status)}) : la protection d'origine n'est pas active`,
          );
        }
        const foreign = await attempt({ Origin: FOREIGN_ORIGIN });
        if (foreign.status !== 403 || foreign.headers.has('access-control-allow-origin')) {
          throw new Error(
            `création acceptée sans origine autorisée (HTTP ${String(foreign.status)}) : la protection d'origine n'est pas active`,
          );
        }
        return 'POST /rooms refusé (403) sans Origin et depuis une origine étrangère';
      },
    },
    {
      name: 'create-room',
      budget: timeoutMs,
      run: async () => {
        const res = await fetch(`${serverUrl}/rooms`, {
          method: 'POST',
          headers: { Origin: origin },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 429) {
          const retryAfter = res.headers.get('retry-after');
          await res.body?.cancel().catch(() => undefined);
          throw new Error(
            `création limitée (HTTP 429, RATE_LIMITED) : ${
              retryAfter === null ? 'Retry-After absent' : `réessayer dans ${retryAfter} s`
            }`,
          );
        }
        if (res.status === 403) {
          await res.body?.cancel().catch(() => undefined);
          throw new Error(`HTTP 403 : l'origine ${origin} n'est pas dans CORS_ORIGINS du serveur`);
        }
        if (res.status !== 201) throw new Error(`HTTP ${String(res.status)} au lieu de 201`);
        const allowed = res.headers.get('access-control-allow-origin');
        if (allowed !== origin) {
          throw new Error(`Access-Control-Allow-Origin vaut ${allowed ?? 'absent'}`);
        }
        const body = (await res.json()) as { code?: unknown };
        if (typeof body.code !== 'string' || body.code === '') throw new Error('code absent');
        ctx.code = body.code;
        return `salon ${body.code} créé`;
      },
    },
    {
      name: 'ws-origin-refusee',
      budget: 2 * timeoutMs,
      run: async () => {
        const refusedStatus = (wsOrigin?: string): Promise<number> =>
          new Promise<number>((resolve, reject) => {
            const url = wsUrl(serverUrl, ctx.code);
            const ws = new WebSocket(
              url,
              wsOrigin === undefined ? undefined : { origin: wsOrigin },
            );
            ws.once('open', () => {
              ws.terminate();
              reject(new Error('connexion acceptée depuis une origine non autorisée'));
            });
            ws.once('unexpected-response', (_req, res) => {
              res.destroy();
              resolve(res.statusCode ?? 0);
            });
            ws.once('error', (error) => {
              reject(error);
            });
          });
        const foreign = await refusedStatus(FOREIGN_ORIGIN);
        if (foreign !== 403) throw new Error(`HTTP ${String(foreign)} au lieu de 403`);
        const none = await refusedStatus();
        if (none !== 403) throw new Error(`sans Origin : HTTP ${String(none)} au lieu de 403`);
        return 'WebSocket refusée (403) depuis une origine étrangère et sans Origin';
      },
    },
    {
      name: 'join',
      budget: timeoutMs,
      run: async () => {
        const first = await join('Fumee1');
        const second = await join('Fumee2');
        ctx.players.push(first, second);
        if (first.id === second.id) throw new Error('identifiants de joueur identiques');
        const lobby = await second.conn.waitFor('lobby', (l) => l.players.length === 2);
        if (!('roles' in lobby)) {
          throw new Error("lobby sans champ roles : serveur antérieur à la composition par l'hôte");
        }
        return `2 joueurs dans le lobby (${lobby.code})`;
      },
    },
    {
      name: 'room-info',
      budget: timeoutMs,
      run: async () => {
        const res = await fetch(`${serverUrl}/rooms/${ctx.code}`, {
          headers: { Origin: origin },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const body = (await res.json()) as { players?: unknown };
        if (res.status !== 200 || body.players !== 2) {
          throw new Error(`HTTP ${String(res.status)}, joueurs : ${String(body.players)}`);
        }
        return 'GET /rooms/:code -> 2 joueurs';
      },
    },
    {
      name: 'deconnexion',
      budget: timeoutMs,
      run: async () => {
        const [first, second] = ctx.players;
        if (!first || !second) throw new Error('joueurs absents');
        second.conn.ws.close();
        await first.conn.waitFor('lobby', (l) =>
          l.players.some((p) => p.id === second.id && !p.connected),
        );
        return 'joueur 2 marqué déconnecté dans le lobby';
      },
    },
    {
      name: 'resume',
      budget: timeoutMs,
      run: async () => {
        const [first, second] = ctx.players;
        if (!first || !second) throw new Error('joueurs absents');
        const conn = await Conn.open(wsUrl(serverUrl, ctx.code), origin);
        ctx.conns.push(conn);
        conn.send({ type: 'resume', token: second.token });
        const welcome = await conn.waitFor('welcome');
        if (welcome.playerId !== second.id) throw new Error('identifiant de joueur différent');
        await conn.waitFor(
          'lobby',
          (l) => l.players.length === 2 && l.players.every((p) => p.connected),
        );
        ctx.players[1] = { ...second, conn };
        return 'même joueur repris avec son jeton, lobby cohérent';
      },
    },
  ];

  if (idleMs !== undefined) {
    definitions.push({
      name: 'idle',
      budget: idleMs + timeoutMs,
      run: async () => {
        const [first, second] = ctx.players;
        if (!first || !second) throw new Error('joueurs absents');
        await sleep(idleMs);
        const text = 'smoke-idle';
        first.conn.send({ type: 'chat', channel: 'public', text });
        await second.conn.waitFor('chat', (c) => c.message.text === text);
        return `chat reçu après ${String(idleMs)} ms sans trafic`;
      },
    });
  }

  definitions.push({
    name: 'leave',
    budget: timeoutMs,
    run: async () => {
      for (const player of ctx.players) {
        player.conn.send({ type: 'leave' });
        player.conn.ws.close();
      }
      await Promise.all(ctx.players.map((p) => p.conn.waitClosed()));
      return 'les deux joueurs ont quitté, connexions fermées';
    },
  });

  try {
    for (const definition of definitions) {
      let timer: NodeJS.Timeout | undefined;
      let step: SmokeStep;
      try {
        const detail = await Promise.race([
          definition.run(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              reject(new Error(`délai dépassé (${String(definition.budget)} ms)`));
            }, definition.budget);
          }),
        ]);
        step = { name: definition.name, ok: true, detail };
      } catch (error) {
        step = { name: definition.name, ok: false, detail: errorText(error) };
      } finally {
        clearTimeout(timer);
      }
      steps.push(step);
      log(`${step.ok ? 'OK    ' : 'ÉCHEC '} ${step.name} : ${step.detail}`);
      if (!step.ok) break;
    }
  } finally {
    for (const conn of ctx.conns) conn.terminate();
  }
  return { ok: steps.length === definitions.length && steps.every((s) => s.ok), steps };
}
