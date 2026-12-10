import { pathToFileURL } from 'node:url';
import type { RoleId } from '@wolfsona/shared';
import {
  ALL_ARCANA_ROLES,
  MAX_SIM_PLAYERS,
  defaultCompositionFor,
  formatRoles,
  parseRoles,
  validateComposition,
} from './bases.js';
import { compare, simulate } from './simulate.js';
import { wilson } from './stats.js';
import type { SimulationReport } from './types.js';

/**
 * Campagne d'équilibrage reproductible : produit en Markdown les tableaux de docs/EQUILIBRAGE.md.
 * Pure : aucune horloge, aucun hasard, aucune durée dans la sortie. `runCampaign(games, seed)`
 * renvoie toujours le même texte. Seul le point d'entrée (bas du fichier) touche `process`.
 */

/** Effectifs des compositions par défaut (tableau 1). */
const DEFAULT_SIZES: readonly number[] = Array.from({ length: 14 }, (_, i) => i + 5);

/** Effectifs de l'effet apparié (tableau 2). */
const EFFECT_SIZES: readonly number[] = [6, 8, 10, 12, 15, 18];

/** Seuils de la définition de « casse » (voir `judge`). */
export const BREAK_THRESHOLDS = {
  /** Écart apparié, en points de taux de victoire du village. */
  deltaPoints: 10,
  /** Taux de victoire du village acceptable : [low ; high]. */
  villageLow: 0.4,
  villageHigh: 0.6,
} as const;

/** Rôles dont le pouvoir se déclenche par une action du joueur (nuit, jour ou mort). */
const ACTIVE_ROLES: ReadonlySet<RoleId> = new Set<RoleId>([
  'MAGICIAN',
  'PRIESTESS',
  'EMPRESS',
  'HIEROPHANT',
  'LOVERS',
  'HERMIT',
  'FORTUNE',
  'DEATH',
  'TEMPERANCE',
  'DEVIL',
  'TOWER',
  'STAR',
  'MOON',
  'SUN',
  'JUDGEMENT',
]);

/**
 * Compositions candidates : une par effectif de 5 à 18, réglées pour viser un taux de victoire du
 * village dans [40 % ; 60 %] face à des robots (qui désavantagent le village) et couvrant
 * ensemble les 22 arcanes. Chacune est une PROPOSITION : `compositions.ts` ne change pas.
 * `roles` suit la syntaxe de `parseRoles` / `--roles`. À ajuster librement.
 */
export const CANDIDATES: readonly { players: number; label: string; roles: string }[] = [
  { players: 5, label: 'base : un loup, Papesse, Mort', roles: 'MOON,PRIESTESS,DEATH,FOOL:2' },
  { players: 6, label: 'Amoureux', roles: 'MOON,PRIESTESS,DEATH,LOVERS,FOOL:2' },
  {
    players: 7,
    label: 'information : Ermite, Jugement',
    roles: 'MOON:2,PRIESTESS,HERMIT,DEATH,JUDGEMENT,FOOL',
  },
  {
    players: 8,
    label: 'protection : Impératrice, Chariot',
    roles: 'MOON:2,PRIESTESS,DEATH,EMPRESS,CHARIOT,TOWER,HERMIT',
  },
  {
    players: 9,
    label: 'information : Justice, Monde, Étoile',
    roles: 'MOON:2,PRIESTESS,DEATH,HERMIT,JUSTICE,WORLD,TOWER,STAR',
  },
  {
    players: 10,
    label: 'vote : Empereur, Tempérance, Soleil',
    roles: 'MOON:2,PRIESTESS,DEATH,EMPEROR,TEMPERANCE,SUN,HERMIT,TOWER,FOOL',
  },
  {
    players: 11,
    label: 'camps solitaires : Diable, Pendu',
    roles: 'MOON:2,PRIESTESS,DEATH,DEVIL,HANGED_MAN,TOWER,HERMIT,JUDGEMENT,STAR,FOOL',
  },
  {
    players: 12,
    label: 'destin : Étoile, Jugement, Roue',
    roles: 'MOON:3,PRIESTESS,DEATH,LOVERS,TOWER,STAR,JUDGEMENT,FORTUNE,HERMIT,FOOL',
  },
  {
    players: 13,
    label: 'protection : Chariot, Force',
    roles: 'MOON:3,PRIESTESS,DEATH,CHARIOT,STRENGTH,HERMIT,TOWER,STAR,JUDGEMENT,FOOL:2',
  },
  {
    players: 14,
    label: 'vote : Bateleur, Empereur, Pape, Impératrice',
    roles: 'MOON:3,MAGICIAN,PRIESTESS,DEATH,EMPEROR,HIEROPHANT,TOWER,HERMIT,STAR,EMPRESS,FOOL:2',
  },
  {
    players: 15,
    label: 'camp solitaire : Diable',
    roles: 'MOON:3,PRIESTESS,DEATH,DEVIL,JUDGEMENT,EMPRESS,LOVERS,TOWER,HERMIT,STAR,FOOL:3',
  },
  {
    players: 16,
    label: 'protection : Impératrice, Chariot, Force',
    roles:
      'MOON:4,PRIESTESS,DEATH,LOVERS,TOWER,STAR,JUDGEMENT,FORTUNE,STRENGTH,HERMIT,EMPEROR,EMPRESS,CHARIOT',
  },
  {
    players: 17,
    label: 'mélange : Bateleur, Pape, Soleil',
    roles:
      'MOON:3,MAGICIAN,PRIESTESS,DEATH,EMPRESS,HIEROPHANT,HERMIT,JUSTICE,TEMPERANCE,SUN,TOWER,STAR,JUDGEMENT,FOOL:2',
  },
  {
    players: 18,
    label: 'mélange : Empereur, Chariot, Force, Roue',
    roles:
      'MOON:4,PRIESTESS,DEATH,EMPEROR,CHARIOT,STRENGTH,STAR,JUDGEMENT,FORTUNE,TOWER,LOVERS,HERMIT,EMPRESS,FOOL:2',
  },
];

/**
 * Spec `--roles` qui redonne exactement la liste ORDONNÉE simulée : l'ordre change l'attribution
 * des sièges, donc les parties. Les rôles consécutifs identiques sont regroupés (`MOON:2`).
 */
export function orderedSpec(roles: readonly RoleId[]): string {
  const parts: string[] = [];
  for (let i = 0; i < roles.length;) {
    let j = i;
    while (j < roles.length && roles[j] === roles[i]) j++;
    parts.push(j - i === 1 ? String(roles[i]) : `${String(roles[i])}:${String(j - i)}`);
    i = j;
  }
  return parts.join(',');
}

/** Commande `simulate` qui rejoue exactement une ligne de tableau. */
export function simulateCommand(
  players: number,
  games: number,
  seed: number,
  roles: readonly RoleId[],
): string {
  return `npm run simulate --workspace @wolfsona/shared -- --players ${String(players)} --games ${String(games)} --seed ${String(seed)} --roles ${orderedSpec(roles)}`;
}

/** Pourcentage à une décimale, virgule française, sans dépendre de la locale. */
function pct(x: number): string {
  return `${(x * 100).toFixed(1).replace('.', ',')} %`;
}

/** Écart en points, signé, une décimale. */
function points(x: number): string {
  const v = (x * 100).toFixed(1).replace('.', ',');
  return x > 0 ? `+${v}` : v;
}

function num(x: number): string {
  return x.toFixed(2).replace('.', ',');
}

function row(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  return [row(header), row(header.map(() => '---')), ...rows.map(row)];
}

/** Part des victoires hors village et loups (Amoureux, Pendu, Diable, personne). */
function otherWins(r: SimulationReport): number {
  return r.wins.lovers.rate + r.wins.hangedMan.rate + r.wins.devil.rate + r.wins.none.rate;
}

/** Verdict de « casse » d'une cellule de l'effet apparié. */
export interface Verdict {
  broken: boolean;
  reasons: string[];
}

/**
 * Définition de « casse » : un rôle casse à un effectif si l'une de ces trois conditions tient.
 *  - |écart apparié| > 10 points ET l'intervalle de confiance exclut 0 ;
 *  - le taux de victoire du village sort de [40 % ; 60 %] ;
 *  - le pouvoir n'est jamais utilisé (0 action soumise sur toute la série), pour les rôles à pouvoir actif.
 */
export function judge(
  delta: { diff: number; low: number; high: number },
  villageRate: number,
  role: RoleId,
  submittedPerGame: number,
): Verdict {
  const reasons: string[] = [];
  const t = BREAK_THRESHOLDS;
  const excludesZero = delta.low > 0 || delta.high < 0;
  if (Math.abs(delta.diff) * 100 > t.deltaPoints && excludesZero) reasons.push('écart');
  if (villageRate < t.villageLow || villageRate > t.villageHigh) reasons.push('taux');
  if (ACTIVE_ROLES.has(role) && submittedPerGame === 0) reasons.push('inutilisé');
  return { broken: reasons.length > 0, reasons };
}

/** Lit `--games N --seed N` ; `null` si l'argument est invalide. */
export function parseCampaignArgs(argv: readonly string[]): { games: number; seed: number } | null {
  let games = 2000;
  let seed = 1;
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const raw = argv[i + 1];
    const value = Number(raw);
    if (raw === undefined || !Number.isInteger(value)) return null;
    if (flag === '--games' && value >= 1) games = value;
    else if (flag === '--seed' && value >= 0) seed = value;
    else return null;
  }
  return { games, seed };
}

/** Une cellule du tableau 2 : texte, ou raison de non-applicabilité. */
export type EffectCell = { text: string; broken: boolean } | { na: string };

/**
 * Cellule de l'effet apparié. Convention de `compare` (simulate.ts) : `base` = SANS l'arcane,
 * `variant` = AVEC, `villageDelta` = avec - sans, déjà dans le bon sens. On passe donc toujours
 * une composition qui CONTIENT l'arcane ; le taux et l'usage lus sont ceux de `variant`.
 * `run` et `standardFor` sont injectables pour les tests.
 */
export function effectCell(
  role: RoleId,
  players: number,
  games: number,
  seed: number,
  run: typeof compare = compare,
  standardFor: typeof defaultCompositionFor = defaultCompositionFor,
): EffectCell {
  if (role === 'FOOL') return { na: 'Le Mat est le rôle de remplacement.' };
  const { roles: standard } = standardFor(players);
  let withRole: RoleId[] = [...standard];
  if (!standard.includes(role)) {
    const at = standard.indexOf('FOOL');
    if (at === -1) return { na: 'pas de Mat à remplacer dans la composition par défaut.' };
    withRole = standard.map((r, i) => (i === at ? role : r));
  }
  const problem = validateComposition(withRole, players);
  if (problem !== null) return { na: problem };
  const cmp = run({ players, games, seed, roles: withRole }, role, 'FOOL');
  const delta = cmp.villageDelta;
  const villageRate = cmp.variant.wins.village.rate;
  const used = cmp.variant.powers[role]?.submittedPerGame ?? 0;
  const verdict = judge(delta, villageRate, role, used);
  const mark = verdict.broken ? ` **casse** (${verdict.reasons.join(', ')})` : '';
  return {
    text: `${points(delta.diff)} [${points(delta.low)} ; ${points(delta.high)}], ${pct(villageRate)}${mark}`,
    broken: verdict.broken,
  };
}

/** Lance la campagne et renvoie le rapport Markdown. */
export function runCampaign(games: number, seed: number): string {
  const effectGames = Math.max(1, Math.round(games / 4));
  const out: string[] = [];
  const sim = (players: number, roles: readonly RoleId[], n: number): SimulationReport =>
    simulate({ players, games: n, seed, roles });
  const cmd = (players: number, n: number, roles: readonly RoleId[]): string =>
    `\`${simulateCommand(players, n, seed, roles)}\``;

  out.push(
    "# Campagne d'équilibrage",
    '',
    `Commande : \`npm run campaign --workspace @wolfsona/shared -- --games ${String(games)} --seed ${String(seed)}\``,
    '',
    `Graine : ${String(seed)}. Parties par ligne : ${String(games)} (tableaux 1 et 3), ${String(effectGames)} par série dans le tableau 2 (le quart, pour tenir en quelques minutes).`,
    '',
    "Reproduction : la partie d'indice i d'une série a pour graine un mélange déterministe de la graine et de i ; pour une composition donnée, une même graine rejoue donc les mêmes parties. L'ordre des rôles compte (il décide de l'attribution des sièges) : la commande de la dernière colonne des tableaux 1 et 3 écrit les rôles dans l'ordre exact simulé, et redonne les chiffres de sa ligne.",
    '',
    'Aucune durée ni date dans ce rapport : relancer la même commande redonne le même texte.',
    '',
  );

  // (1) Compositions par défaut.
  out.push('## 1. Compositions par défaut', '');
  const defaults = DEFAULT_SIZES.map((n) => {
    const { roles, source } = defaultCompositionFor(n);
    const r = sim(n, roles, games);
    const ci = wilson(r.wins.village.count, games);
    return [
      String(n),
      formatRoles(roles),
      source === 'engine' ? 'moteur' : 'extrapolée',
      pct(r.wins.village.rate),
      pct(r.wins.wolves.rate),
      pct(otherWins(r)),
      `[${pct(ci.low)} ; ${pct(ci.high)}]`,
      num(r.meanRounds),
      String(r.wins.unfinished.count),
      String(r.anomalyCount),
      cmd(n, games, roles),
    ];
  });
  out.push(
    ...table(
      [
        'Joueurs',
        'Composition',
        'Source',
        '% village',
        '% loups',
        '% autres',
        'IC village (95 %)',
        'Manches moy.',
        'Non finies',
        'Anomalies',
        'Commande',
      ],
      defaults,
    ),
    '',
  );

  // (2) Effet apparié par arcane.
  const t = BREAK_THRESHOLDS;
  out.push(
    '## 2. Effet apparié par arcane',
    '',
    "Pour chaque arcane et chaque effectif : la composition par défaut où l'arcane remplace un Mat (ou, s'il y est déjà, la composition par défaut telle quelle) est comparée, sur les mêmes graines, à la même composition où l'arcane est remplacé par un Mat. Cellule : écart du taux de victoire du village en points (avec l'arcane moins sans), intervalle de confiance à 95 % entre crochets, puis taux de victoire du village avec l'arcane.",
    '',
    `**Casse** : l'arcane casse à cet effectif quand |écart| > ${String(t.deltaPoints)} points ET l'intervalle de confiance exclut 0 (« écart »), OU que le taux de victoire du village sort de [${pct(t.villageLow)} ; ${pct(t.villageHigh)}] (« taux »), OU que le pouvoir n'est jamais utilisé, 0 action soumise sur toute la série, pour un arcane à pouvoir actif (« inutilisé »).`,
    '',
  );
  const notes: string[] = [];
  const effectRows = ALL_ARCANA_ROLES.map((role) => {
    const cells = EFFECT_SIZES.map((n) => {
      const cell = effectCell(role, n, effectGames, seed);
      if ('na' in cell) {
        notes.push(`- ${role} à ${String(n)} : ${cell.na}`);
        return 'n/a';
      }
      return cell.text;
    });
    return [role, ...cells];
  });
  out.push(
    ...table(['Arcane', ...EFFECT_SIZES.map((n) => `${String(n)} joueurs`)], effectRows),
    '',
  );
  if (notes.length > 0) out.push('Cellules « n/a » :', '', ...notes, '');
  out.push(
    `Pour refaire une cellule : lancer \`simulate\` avec \`--games ${String(effectGames)} --seed ${String(seed)}\` sur la composition par défaut de l'effectif (tableau 1) où un Mat est remplacé par l'arcane (\`--roles\`), puis sur la même composition avec le Mat. Le premier Mat est remplacé sur place, dans l'ordre de la composition par défaut (l'ordre des rôles décide des sièges) ; l'écart est la différence des taux de victoire du village, sur les mêmes parties.`,
    '',
  );

  // (3) Compositions candidates.
  out.push('## 3. Compositions candidates', '');
  const candidateRows = CANDIDATES.map((c) => {
    const parsed = parseRoles(c.roles);
    if (!parsed.ok) {
      return [
        String(c.players),
        c.label,
        c.roles,
        `invalide : ${parsed.error}`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ];
    }
    const problem = validateComposition(parsed.roles, c.players);
    if (problem !== null) {
      return [
        String(c.players),
        c.label,
        c.roles,
        `invalide : ${problem}`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ];
    }
    const r = sim(c.players, parsed.roles, games);
    const ci = wilson(r.wins.village.count, games);
    return [
      String(c.players),
      c.label,
      formatRoles(parsed.roles),
      pct(r.wins.village.rate),
      pct(r.wins.wolves.rate),
      pct(otherWins(r)),
      `[${pct(ci.low)} ; ${pct(ci.high)}]`,
      num(r.meanRounds),
      String(r.wins.unfinished.count),
      String(r.anomalyCount),
      cmd(c.players, games, parsed.roles),
    ];
  });
  out.push(
    ...table(
      [
        'Joueurs',
        'Lot',
        'Composition',
        '% village',
        '% loups',
        '% autres',
        'IC village (95 %)',
        'Manches moy.',
        'Non finies',
        'Anomalies',
        'Commande',
      ],
      candidateRows,
    ),
    '',
    `Effectifs simulables : 5 à ${String(MAX_SIM_PLAYERS)}.`,
  );

  return out.join('\n');
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const args = parseCampaignArgs(process.argv.slice(2));
  if (args === null) {
    process.stderr.write(
      'Usage : npm run campaign --workspace @wolfsona/shared -- [--games N] [--seed N]\n',
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(`${runCampaign(args.games, args.seed)}\n`);
  }
}
