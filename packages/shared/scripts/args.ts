import { ROLE_IDS, type RoleId } from '@wolfsona/shared';
import {
  MAX_SIM_PLAYERS,
  MIN_SIM_PLAYERS,
  defaultCompositionFor,
  formatRoles,
  parseRoles,
  validateComposition,
} from './bases.js';
import type { CliCommand, CompositionSource, SimulationOptions } from './types.js';

export const USAGE = `Simulateur d'équilibrage Wolfsona (outil de développement).

Usage :
  npm run simulate --workspace @wolfsona/shared -- --players N [options]

Options :
  --players N      Effectif, de ${String(MIN_SIM_PLAYERS)} à ${String(MAX_SIM_PLAYERS)} (obligatoire, sauf si --roles le donne).
  --games N        Nombre de parties, au moins 1 (défaut : 2000).
  --seed N         Graine entière, 0 ou plus (défaut : 1).
  --roles SPEC     Composition ROLE[:n],ROLE[:n]... (défaut : la base de l'effectif).
                   Sans --players, l'effectif est le nombre de rôles de SPEC.
  --compare ROLE   Compare avec et sans ce rôle (remplacé par FOOL), mêmes graines.
  --replay INDEX   Rejoue la partie INDEX (0 à games-1) et affiche sa trace.
  --max-rounds N   Plafond de manches par partie (au moins 1).
  --json           Sortie JSON (ignorée avec --replay).
  --help           Affiche cette aide.

Rôles : ${ROLE_IDS.join(', ')}.
Bases : 6 à 12 joueurs, composition du moteur ; 5 et 13 à 18, base extrapolée par l'outil.

Exemples :
  npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1
  npm run simulate --workspace @wolfsona/shared -- --roles MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2
  npm run simulate --workspace @wolfsona/shared -- --players 9 --compare DEATH
  npm run simulate --workspace @wolfsona/shared -- --players 7 --seed 3 --replay 12
`;

type Result = { ok: true; command: CliCommand } | { ok: false; error: string };

const VALUE_OPTIONS = [
  '--players',
  '--games',
  '--seed',
  '--roles',
  '--compare',
  '--replay',
  '--max-rounds',
];

function parseInteger(option: string, raw: string, min: number): number | string {
  if (!/^\d+$/.test(raw)) {
    return `${option} attend un entier positif ou nul (reçu : « ${raw} »).`;
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return `${option} : « ${raw} » est trop grand.`;
  if (n < min) return `${option} doit valoir au moins ${String(min)} (reçu : ${String(n)}).`;
  return n;
}

/**
 * Lit la ligne de commande. `--players` est obligatoire, sauf avec `--help` ou si `--roles` est
 * donné : l'effectif est alors le nombre de rôles listés (s'il y a les deux, ils doivent
 * concorder).
 */
export function parseArgs(argv: readonly string[]): Result {
  const values = new Map<string, string>();
  let json = false;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--help') help = true;
    else if (arg === '--json') json = true;
    else if (VALUE_OPTIONS.includes(arg)) {
      const value = argv[i + 1];
      if (value === undefined || (value.startsWith('--') && arg !== '--roles')) {
        return { ok: false, error: `${arg} attend une valeur.` };
      }
      if (values.has(arg)) return { ok: false, error: `${arg} est donné deux fois.` };
      values.set(arg, value);
      i++;
    } else {
      return { ok: false, error: `Option inconnue : « ${arg} ».` };
    }
  }
  if (help) return { ok: true, command: { kind: 'help' } };

  const ints: Record<string, number> = {};
  for (const [option, min, fallback] of [
    ['--players', 1, undefined],
    ['--games', 1, 2000],
    ['--seed', 0, 1],
    ['--replay', 0, undefined],
    ['--max-rounds', 1, undefined],
  ] as const) {
    const raw = values.get(option);
    if (raw === undefined) {
      if (fallback !== undefined) ints[option] = fallback;
      continue;
    }
    const n = parseInteger(option, raw, min);
    if (typeof n === 'string') return { ok: false, error: n };
    ints[option] = n;
  }

  let roles: RoleId[];
  let source: CompositionSource;
  const spec = values.get('--roles');
  let players = ints['--players'];
  if (spec !== undefined) {
    const parsed = parseRoles(spec);
    if (!parsed.ok) return parsed;
    roles = parsed.roles;
    source = 'explicit';
    players ??= roles.length;
  } else {
    if (players === undefined) {
      return { ok: false, error: '--players est obligatoire (ou --roles, ou --help).' };
    }
    if (players < MIN_SIM_PLAYERS || players > MAX_SIM_PLAYERS) {
      return {
        ok: false,
        error: `--players doit être compris entre ${String(MIN_SIM_PLAYERS)} et ${String(MAX_SIM_PLAYERS)} (reçu : ${String(players)}).`,
      };
    }
    ({ roles, source } = defaultCompositionFor(players));
  }
  const problem = validateComposition(roles, players);
  if (problem !== null) return { ok: false, error: problem };

  const compare = values.get('--compare');
  const replay = ints['--replay'];
  if (compare !== undefined && replay !== undefined) {
    return { ok: false, error: "--compare et --replay s'excluent mutuellement." };
  }
  const games = ints['--games'] ?? 2000;
  const options: SimulationOptions = {
    players,
    games,
    seed: ints['--seed'] ?? 1,
    roles,
    label: `${String(players)} joueurs : ${formatRoles(roles)}`,
    ...(ints['--max-rounds'] === undefined ? {} : { maxRounds: ints['--max-rounds'] }),
  };

  if (replay !== undefined) {
    if (replay >= games) {
      return {
        ok: false,
        error: `--replay ${String(replay)} hors de 0 à ${String(games - 1)} (--games ${String(games)}).`,
      };
    }
    return { ok: true, command: { kind: 'replay', options, index: replay } };
  }
  if (compare !== undefined) {
    const role = compare.toUpperCase();
    const known = ROLE_IDS.find((id) => id === role);
    if (known === undefined) {
      return {
        ok: false,
        error: `Rôle inconnu « ${compare} ». Rôles connus : ${ROLE_IDS.join(', ')}.`,
      };
    }
    if (known === 'FOOL') {
      return { ok: false, error: "--compare FOOL n'a pas de sens : FOOL sert de remplaçant." };
    }
    if (!roles.includes(known)) {
      return { ok: false, error: `--compare ${known} : ce rôle n'est pas dans la composition.` };
    }
    return { ok: true, command: { kind: 'compare', options, role: known, json, source } };
  }
  return { ok: true, command: { kind: 'simulate', options, json, source } };
}
