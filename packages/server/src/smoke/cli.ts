// Ligne de commande du smoke test :
//   npm run smoke --workspace @wolfsona/server -- --server <url> --origin <origine> [--idle <s>] [--timeout <ms>]
// Sortie développeur en français (pas une chaîne vue par un joueur).
import { fileURLToPath } from 'node:url';
import { runSmoke } from './smoke.js';

export interface CliOptions {
  readonly serverUrl: string;
  readonly clientOrigin: string;
  readonly timeoutMs: number;
  readonly idleMs?: number;
}

export type ParsedArgs =
  | { readonly ok: true; readonly options: CliOptions }
  | { readonly ok: false; readonly error: string };

export const USAGE =
  'Usage : npm run smoke --workspace @wolfsona/server -- --server <url> --origin <origine> ' +
  '[--idle <secondes>] [--timeout <ms>]';

const DEFAULT_TIMEOUT_MS = 10_000;

function parseHttpUrl(value: string, flag: string): string | { error: string } {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { error: `${flag} : URL invalide « ${value} ».` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: `${flag} : l'URL doit commencer par http:// ou https://.` };
  }
  return value.replace(/\/+$/, '');
}

/** Origine navigateur normalisée (schéma, hôte, port éventuel), comparée telle quelle par le serveur. */
function parseOrigin(value: string, flag: string): string | { error: string } {
  const invalid = {
    error: `${flag} : origine attendue (schéma, hôte, port éventuel), sans chemin ni paramètres.`,
  };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { error: `${flag} : URL invalide « ${value} ».` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: `${flag} : l'URL doit commencer par http:// ou https://.` };
  }
  if (
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    return invalid;
  }
  return url.origin;
}

function parseNumber(value: string, flag: string, allowZero: boolean): number | { error: string } {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) {
    return {
      error: `${flag} : nombre ${allowZero ? 'positif ou nul' : 'strictement positif'} attendu.`,
    };
  }
  return n;
}

/** Analyse pure des arguments (sans `node` ni le chemin du script). */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i] ?? '';
    if (!['--server', '--origin', '--idle', '--timeout'].includes(flag)) {
      return { ok: false, error: `Argument inconnu : « ${flag} ».` };
    }
    const value = argv[i + 1];
    if (value === undefined) return { ok: false, error: `${flag} : valeur manquante.` };
    values.set(flag, value);
  }
  const server = values.get('--server');
  const origin = values.get('--origin');
  if (server === undefined) return { ok: false, error: '--server est obligatoire.' };
  if (origin === undefined) return { ok: false, error: '--origin est obligatoire.' };
  const serverUrl = parseHttpUrl(server, '--server');
  if (typeof serverUrl !== 'string') return { ok: false, error: serverUrl.error };
  const clientOrigin = parseOrigin(origin, '--origin');
  if (typeof clientOrigin !== 'string') return { ok: false, error: clientOrigin.error };

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  const timeout = values.get('--timeout');
  if (timeout !== undefined) {
    const parsed = parseNumber(timeout, '--timeout', false);
    if (typeof parsed !== 'number') return { ok: false, error: parsed.error };
    timeoutMs = parsed;
  }
  const idle = values.get('--idle');
  if (idle === undefined) return { ok: true, options: { serverUrl, clientOrigin, timeoutMs } };
  const idleSeconds = parseNumber(idle, '--idle', true);
  if (typeof idleSeconds !== 'number') return { ok: false, error: idleSeconds.error };
  return {
    ok: true,
    options: { serverUrl, clientOrigin, timeoutMs, idleMs: idleSeconds * 1000 },
  };
}

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`${parsed.error}\n${USAGE}`);
    return 2;
  }
  const { options } = parsed;
  console.warn(`Smoke test de ${options.serverUrl} (origine ${options.clientOrigin})`);
  const result = await runSmoke({
    ...options,
    log: (line) => {
      console.warn(line);
    },
  });
  console.warn(result.ok ? 'Smoke test réussi.' : 'Smoke test en ÉCHEC.');
  return result.ok ? 0 : 1;
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
