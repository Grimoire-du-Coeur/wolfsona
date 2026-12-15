// Analyse des arguments du script bots. Fonction pure : ni process.exit, ni console.

export interface BotsOptions {
  url: string;
  code: string;
  count: number;
  origin: string;
  seed: number;
  lang: 'fr' | 'en';
  delayMs: number;
  chat: boolean;
}

export type ParseArgsResult =
  { ok: true; options: BotsOptions } | { ok: false; message: string; help?: boolean };

export const PRODUCTION_WARNING =
  'Les bots ne servent qu’aux tests sur un serveur local : jamais dans une vraie partie, ni sur un serveur déployé.';

export const USAGE = `Bots de test Wolfsona : remplissent un salon existant sur un serveur local (localhost, 127.0.0.1, [::1]).

Usage :
  npm run bots --workspace @wolfsona/server -- --url <adresse> --code <CODE> --count <1-11> [options]

Options obligatoires :
  --url <adresse>          Adresse du serveur local (http://, https://, ws:// ou wss://)
  --code <CODE>            Code du salon (5 caractères, casse ignorée)
  --count <n>              Nombre de bots, de 1 à 11

Options facultatives :
  --origin <adresse>       En-tête Origin envoyé (défaut : http://localhost:5173)
  --seed <entier>          Graine de la stratégie des bots (défaut : 1)
  --lang fr|en             Langue des phrases et des pseudos (défaut : fr)
  --delay <ms>             Délai entre deux actions, en millisecondes (défaut : 1500)
  --no-chat                Les bots ne parlent pas dans le chat
  --help, -h               Affiche cette aide

Les formes « --option valeur » et « --option=valeur » sont acceptées.

${PRODUCTION_WARNING}
`;

const LOCAL_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]', '::1'];
const ROOM_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;
const INTEGER = /^[+-]?\d+$/;

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** Vrai si l'adresse vise la machine locale (localhost, 127.0.0.1, ::1). */
export function isLocalHost(url: string): boolean {
  const parsed = parseUrl(url);
  return parsed !== null && LOCAL_HOSTS.includes(parsed.hostname.toLowerCase());
}

type Fail = { ok: false; message: string; help?: boolean };

const fail = (message: string): Fail => ({ ok: false, message });

function parseInteger(name: string, raw: string, min: number, max?: number): number | Fail {
  if (!INTEGER.test(raw)) return fail(`${name} : « ${raw} » n'est pas un entier.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) return fail(`${name} : « ${raw} » est trop grand.`);
  if (value < min || (max !== undefined && value > max)) {
    const range =
      max === undefined ? `au moins ${String(min)}` : `de ${String(min)} à ${String(max)}`;
    return fail(`${name} : la valeur doit être ${range} (reçu ${String(value)}).`);
  }
  return value;
}

const VALUE_OPTIONS = ['--url', '--code', '--count', '--origin', '--seed', '--lang', '--delay'];
const FLAG_OPTIONS = ['--no-chat'];

export function parseArgs(argv: readonly string[]): ParseArgsResult {
  const values = new Map<string, string>();
  let chat = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--help' || arg === '-h') return { ok: false, help: true, message: USAGE };
    if (!arg.startsWith('--')) return fail(`Argument inattendu : « ${arg} ». Voir --help.`);

    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);

    if (FLAG_OPTIONS.includes(name)) {
      if (inline !== undefined) return fail(`L'option ${name} ne prend pas de valeur.`);
      chat = false;
      continue;
    }
    if (!VALUE_OPTIONS.includes(name)) return fail(`Option inconnue : ${name}. Voir --help.`);

    let value = inline;
    if (value === undefined) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        return fail(`L'option ${name} demande une valeur.`);
      }
      value = next;
      i++;
    }
    if (value === '') return fail(`L'option ${name} demande une valeur.`);
    values.set(name, value);
  }

  const url = values.get('--url');
  if (url === undefined) return fail('L’option --url est obligatoire.');
  const parsedUrl = parseUrl(url);
  if (parsedUrl === null || !['http:', 'https:', 'ws:', 'wss:'].includes(parsedUrl.protocol)) {
    return fail(`--url : « ${url} » n'est pas une adresse http(s):// ou ws(s):// valide.`);
  }

  const rawCode = values.get('--code');
  if (rawCode === undefined) return fail('L’option --code est obligatoire.');
  const code = rawCode.trim().toUpperCase();
  if (!ROOM_CODE.test(code)) {
    return fail(`--code : « ${rawCode} » n'est pas un code de salon valide (5 caractères).`);
  }

  const rawCount = values.get('--count');
  if (rawCount === undefined) return fail('L’option --count est obligatoire.');
  const count = parseInteger('--count', rawCount, 1, 11);
  if (typeof count !== 'number') return count;

  const origin = values.get('--origin') ?? 'http://localhost:5173';
  const parsedOrigin = parseUrl(origin);
  if (parsedOrigin === null || !['http:', 'https:'].includes(parsedOrigin.protocol)) {
    return fail(`--origin : « ${origin} » n'est pas une adresse http(s):// valide.`);
  }

  const seed = parseInteger('--seed', values.get('--seed') ?? '1', Number.MIN_SAFE_INTEGER);
  if (typeof seed !== 'number') return seed;

  const lang = values.get('--lang') ?? 'fr';
  if (lang !== 'fr' && lang !== 'en') {
    return fail(`--lang : « ${lang} » inconnu, choisir fr ou en.`);
  }

  const delayMs = parseInteger('--delay', values.get('--delay') ?? '1500', 0);
  if (typeof delayMs !== 'number') return delayMs;

  // Aucune option ne lève ce refus : pas de bots dans une vraie partie (décision de l'équipe).
  if (!isLocalHost(url)) {
    return fail(`Le serveur ${parsedUrl.host} n'est pas local. ${PRODUCTION_WARNING}`);
  }

  return {
    ok: true,
    options: {
      url,
      code,
      count,
      origin: parsedOrigin.origin,
      seed,
      lang,
      delayMs,
      chat,
    },
  };
}
