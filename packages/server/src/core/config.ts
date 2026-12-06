// Configuration du salon (durées, bornes) et lecture/validation de l'environnement du serveur.
// Aucun texte destiné au joueur ni à l'opérateur : uniquement des codes.

/** Réglages d'un salon. Toutes les durées sont en millisecondes. */
export interface RoomConfig {
  /** Durée d'une étape de nuit (un rôle agit à la fois). */
  readonly nightStepMs: number;
  /** Durée du jour (discussion et vote). */
  readonly dayMs: number;
  /** Durée laissée à un mort pour utiliser son pouvoir. */
  readonly deathActionMs: number;
  /** Un salon d'attente sans aucune connexion depuis ce délai expire. */
  readonly lobbyIdleMs: number;
  /** Une partie terminée depuis ce délai expire. */
  readonly endedTtlMs: number;
  /** Âge maximal absolu d'un salon, quel que soit son état. */
  readonly roomMaxAgeMs: number;
  /** Durée de validité d'un jeton de reprise. */
  readonly tokenTtlMs: number;
  readonly maxChatHistory: number;
  readonly maxChatLength: number;
  readonly maxNameLength: number;
  /** Appliqué par l'hôte réseau (le réducteur ne voit pas les connexions). */
  readonly maxConnectionsPerRoom: number;
  readonly minPlayers: number;
  readonly maxPlayers: number;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  nightStepMs: 45 * SECOND,
  dayMs: 240 * SECOND,
  deathActionMs: 30 * SECOND,
  lobbyIdleMs: 15 * MINUTE,
  endedTtlMs: 30 * MINUTE,
  roomMaxAgeMs: 24 * HOUR,
  tokenTtlMs: 24 * HOUR,
  maxChatHistory: 200,
  maxChatLength: 500,
  maxNameLength: 20,
  maxConnectionsPerRoom: 32,
  minPlayers: 6,
  maxPlayers: 12,
};

export type NodeEnv = 'development' | 'production' | 'test';

export interface ServerConfig {
  readonly port: number;
  readonly corsOrigins: readonly string[];
  /** `*` n'est honoré qu'hors production : à passer à `isOriginAllowed`. */
  readonly allowWildcardOrigin: boolean;
  /** Vrai derrière un proxy de confiance : l'IP du client est lue dans `X-Real-IP`. */
  readonly trustProxy: boolean;
  readonly sessionSecret: string;
  readonly nodeEnv: NodeEnv;
  readonly room: RoomConfig;
}

export type ConfigErrorCode =
  | 'BAD_NODE_ENV'
  | 'BAD_PORT'
  | 'BAD_CORS_ORIGINS'
  | 'SESSION_SECRET_MISSING'
  | 'SESSION_SECRET_TOO_SHORT'
  | 'SESSION_SECRET_IS_EXAMPLE'
  | 'BAD_DURATION';

/** Échec : un code et le nom de la variable fautive (jamais sa valeur : c'est parfois un secret). */
export type ConfigResult =
  | { readonly ok: true; readonly config: ServerConfig }
  | { readonly ok: false; readonly code: ConfigErrorCode; readonly variable: string };

/** Valeur d'exemple de .env.example : refusée en production. */
export const EXAMPLE_SESSION_SECRET = 'change-moi-en-production';
export const MIN_SESSION_SECRET_LENGTH = 32;
/** Secret de repli, hors production uniquement. */
export const DEV_SESSION_SECRET = 'dev-only-secret-never-use-in-production-0000';
export const DEFAULT_PORT = 3000;
export const DEFAULT_DEV_ORIGINS: readonly string[] = ['http://localhost:5173'];
const MAX_DURATION_SECONDS = 24 * 60 * 60;

const DURATION_VARIABLES = [
  ['NIGHT_STEP_SECONDS', 'nightStepMs'],
  ['DAY_SECONDS', 'dayMs'],
  ['DEATH_ACTION_SECONDS', 'deathActionMs'],
] as const;

const fail = (code: ConfigErrorCode, variable: string): ConfigResult => ({
  ok: false,
  code,
  variable,
});

/** Variable vide ou blanche = absente. */
function read(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function isNodeEnv(value: string): value is NodeEnv {
  return value === 'development' || value === 'production' || value === 'test';
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}

export function readServerConfig(env: Record<string, string | undefined>): ConfigResult {
  const rawEnv = read(env, 'NODE_ENV') ?? 'development';
  if (!isNodeEnv(rawEnv)) return fail('BAD_NODE_ENV', 'NODE_ENV');
  const nodeEnv = rawEnv;
  const production = nodeEnv === 'production';

  const rawPort = read(env, 'PORT');
  let port = DEFAULT_PORT;
  if (rawPort !== undefined) {
    port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : 0;
    if (port < 1 || port > 65535) return fail('BAD_PORT', 'PORT');
  }

  const rawCors = read(env, 'CORS_ORIGINS');
  let corsOrigins: readonly string[] = DEFAULT_DEV_ORIGINS;
  if (rawCors !== undefined) {
    corsOrigins = rawCors
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o !== '');
  } else if (production) {
    return fail('BAD_CORS_ORIGINS', 'CORS_ORIGINS');
  }
  const originOk = (o: string) => (o === '*' ? !production : isOrigin(o));
  if (corsOrigins.length === 0 || !corsOrigins.every(originOk)) {
    return fail('BAD_CORS_ORIGINS', 'CORS_ORIGINS');
  }

  const rawSecret = read(env, 'SESSION_SECRET');
  let sessionSecret = DEV_SESSION_SECRET;
  if (rawSecret !== undefined) sessionSecret = rawSecret;
  if (production) {
    if (rawSecret === undefined) return fail('SESSION_SECRET_MISSING', 'SESSION_SECRET');
    if (rawSecret === EXAMPLE_SESSION_SECRET) {
      return fail('SESSION_SECRET_IS_EXAMPLE', 'SESSION_SECRET');
    }
    if (rawSecret.length < MIN_SESSION_SECRET_LENGTH) {
      return fail('SESSION_SECRET_TOO_SHORT', 'SESSION_SECRET');
    }
  }

  const durations: Partial<Record<(typeof DURATION_VARIABLES)[number][1], number>> = {};
  for (const [variable, key] of DURATION_VARIABLES) {
    const raw = read(env, variable);
    if (raw === undefined) continue;
    const seconds = /^\d{1,6}$/.test(raw) ? Number(raw) : 0;
    if (seconds < 1 || seconds > MAX_DURATION_SECONDS) return fail('BAD_DURATION', variable);
    durations[key] = seconds * SECOND;
  }

  return {
    ok: true,
    config: {
      port,
      corsOrigins,
      allowWildcardOrigin: !production,
      trustProxy: read(env, 'TRUST_PROXY') === 'true',
      sessionSecret,
      nodeEnv,
      room: { ...DEFAULT_ROOM_CONFIG, ...durations },
    },
  };
}

/**
 * Une origine est autorisée si elle figure telle quelle dans la liste (comparaison exacte :
 * schéma, hôte et port). Une requête sans en-tête Origin (client non navigateur) est refusée :
 * c'est à l'hôte de décider de l'accepter explicitement, par exemple en test.
 *
 * Le joker `*` n'a d'effet que si l'appelant l'autorise (`allowWildcard`, faux par défaut) :
 * `readServerConfig` ne l'accepte hors production que pour faciliter le développement local,
 * et le refuse en production, où une WebSocket ouverte à toute origine permettrait à n'importe
 * quel site de se connecter au nom d'un visiteur.
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowed: readonly string[],
  options: { readonly allowWildcard?: boolean } = {},
): boolean {
  if (origin === undefined) return false;
  if (options.allowWildcard === true && allowed.includes('*')) return true;
  return allowed.includes(origin);
}
