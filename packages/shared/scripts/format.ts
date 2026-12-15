/**
 * Mise en forme des résultats du simulateur : texte Markdown ou JSON.
 *
 * Pur et déterministe : ni date, ni durée, ni horloge. Deux exécutions de mêmes arguments
 * produisent la même sortie, octet pour octet.
 */
import type { Action, RoleId, Winner } from '@wolfsona/shared';
import { formatRoles } from './bases.js';
import type {
  Anomaly,
  ComparisonReport,
  GameRecord,
  Rate,
  SimulationReport,
  TraceEntry,
} from './types.js';

/** Libellés des issues ; le type garantit qu'aucune valeur de Winner n'est oubliée. */
const OUTCOME_LABELS: Record<Winner | 'unfinished', string> = {
  village: 'village',
  wolves: 'loups',
  lovers: 'amoureux',
  hangedMan: 'pendu',
  devil: 'diable',
  none: 'personne (aucun survivant)',
  unfinished: 'parties non terminées',
};

/** Ordre d'affichage des issues d'une partie, dérivé des libellés. */
const OUTCOMES = Object.keys(OUTCOME_LABELS) as (keyof typeof OUTCOME_LABELS)[];

const SOURCE_LABELS: Record<string, string> = {
  engine: 'composition du moteur',
  extrapolated: 'base extrapolée, hors compositions du moteur',
  explicit: 'composition explicite',
};

function pct(x: number): string {
  return `${(x * 100).toFixed(1)} %`;
}

function rateCell(r: Rate): string {
  return `${pct(r.rate)} [${pct(r.low)} ; ${pct(r.high)}]`;
}

function num(x: number): string {
  return x.toFixed(2);
}

function row(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  return [row(header), row(header.map(() => '---')), ...rows.map((r) => row(r))];
}

/**
 * Composition relisible par `--roles`, dans l'ordre exact (le mélange des sièges en dépend) :
 * seules les répétitions consécutives sont regroupées (ex. « MOON:2,FOOL,MOON »).
 */
function rolesSpec(roles: readonly RoleId[]): string {
  const runs: { role: RoleId; n: number }[] = [];
  for (const role of roles) {
    const last = runs[runs.length - 1];
    if (last?.role === role) last.n += 1;
    else runs.push({ role, n: 1 });
  }
  return runs.map(({ role, n }) => (n > 1 ? `${role}:${String(n)}` : role)).join(',');
}

function replayCommand(r: SimulationReport, index: number, source?: string): string {
  const o = r.options;
  const parts = [
    'npm run simulate --workspace @wolfsona/shared --',
    `--players ${String(o.players)}`,
    `--games ${String(o.games)}`,
    `--seed ${String(o.seed)}`,
  ];
  if (source === undefined || source === 'explicit') parts.push(`--roles ${rolesSpec(o.roles)}`);
  if (o.maxRounds !== undefined) parts.push(`--max-rounds ${String(o.maxRounds)}`);
  parts.push(`--replay ${String(index)}`);
  return parts.join(' ');
}

function describeAnomaly(a: Anomaly): string {
  const bits = [a.message];
  if (a.code !== undefined) bits.push(`code ${a.code}`);
  if (a.role !== undefined) bits.push(`rôle ${a.role}`);
  bits.push(`manche ${String(a.round)}`);
  return bits.join(' ; ');
}

/** Rapport d'une série, en texte ou en JSON. */
export function formatReport(r: SimulationReport, json: boolean, source?: string): string {
  if (json) return JSON.stringify(r, null, 2);
  const o = r.options;
  const lines: string[] = [];
  lines.push(`# Simulation${o.label === undefined ? '' : ` : ${o.label}`}`);
  lines.push('');
  if (r.anomalyCount > 0) {
    lines.push(
      `**Attention : ${String(r.anomalyCount)} anomalie(s) relevée(s) (détail en fin de rapport).**`,
      '',
    );
  }
  lines.push(`- Effectif : ${String(o.players)} joueurs`);
  lines.push(`- Composition : ${formatRoles(o.roles)}`);
  if (source !== undefined) lines.push(`- Source : ${SOURCE_LABELS[source] ?? source}`);
  lines.push(`- Parties : ${String(o.games)}`);
  lines.push(`- Graine : ${String(o.seed)}`);
  lines.push('');

  lines.push('## Taux de victoire (IC de Wilson à 95 %)', '');
  lines.push(
    ...table(
      ['Issue', 'Parties', 'Taux [bas ; haut]'],
      OUTCOMES.map((k) => [OUTCOME_LABELS[k], String(r.wins[k].count), rateCell(r.wins[k])]),
    ),
  );
  lines.push('');
  lines.push(
    `Durée moyenne : ${num(r.meanRounds)} manches ; maximum : ${String(r.maxRounds)} manches.`,
  );
  lines.push('');

  const powerRoles = Object.keys(r.powers) as RoleId[];
  lines.push('## Pouvoirs par rôle', '');
  if (powerRoles.length === 0) {
    lines.push('Aucun rôle présent.');
  } else {
    lines.push(
      ...table(
        ['Rôle', 'Parties', 'Soumissions/partie', 'Abstentions/partie', 'Effets/partie'],
        powerRoles.map((role) => {
          const p = r.powers[role];
          if (p === undefined) return [role, '0', '-', '-', '-'];
          const effects = Object.keys(p.effectsPerGame)
            .sort()
            .map((k) => `${k} ${num(p.effectsPerGame[k] ?? 0)}`)
            .join(', ');
          return [
            role,
            String(p.games),
            num(p.submittedPerGame),
            num(p.abstainedPerGame),
            effects === '' ? '-' : effects,
          ];
        }),
      ),
    );
  }
  lines.push('');

  lines.push('## Morts par cause', '');
  const causes = Object.keys(r.deaths).sort();
  if (causes.length === 0) {
    lines.push('Aucune mort.');
  } else {
    lines.push(
      ...table(
        ['Cause', 'Morts'],
        causes.map((c) => [c, String(r.deaths[c as keyof typeof r.deaths] ?? 0)]),
      ),
    );
  }
  lines.push('');

  lines.push('## Anomalies', '');
  if (r.anomalyCount === 0) {
    lines.push('Aucune anomalie.');
  } else {
    lines.push(
      `${String(r.anomalyCount)} anomalie(s), ${String(r.anomalies.length)} listée(s) :`,
      '',
    );
    for (const a of r.anomalies) {
      lines.push(
        `- partie ${String(a.index)} (graine ${String(a.seed)}) : ${a.anomaly.kind} : ${describeAnomaly(a.anomaly)}`,
        `  Rejeu : \`${replayCommand(r, a.index, source)}\``,
      );
    }
  }
  return lines.join('\n');
}

/** Rapport d'une comparaison, en texte ou en JSON. */
export function formatComparison(c: ComparisonReport, json: boolean): string {
  if (json) return JSON.stringify(c, null, 2);
  const d = c.villageDelta;
  const sign = d.diff >= 0 ? '+' : '';
  const lines = [
    `# Comparaison : effet de ${c.role} (remplacé par ${c.replacement} dans la série sans lui)`,
    '',
    `- Effectif : ${String(c.base.options.players)} joueurs`,
    `- Parties par série : ${String(c.base.options.games)} (mêmes graines)`,
    `- Graine : ${String(c.base.options.seed)}`,
    '',
    ...table(
      ['Série', 'Composition', 'Victoire du village [bas ; haut]'],
      [
        [
          `sans ${c.role} (${c.replacement} à la place)`,
          formatRoles(c.base.options.roles),
          rateCell(c.base.wins.village),
        ],
        [`avec ${c.role}`, formatRoles(c.variant.options.roles), rateCell(c.variant.wins.village)],
      ],
    ),
    '',
    `Effet de ${c.role} sur le village (avec - sans) : ${sign}${pct(d.diff)} [${pct(d.low)} ; ${pct(d.high)}] (IC à 95 %).`,
  ];
  const anomalies = c.base.anomalyCount + c.variant.anomalyCount;
  if (anomalies > 0) {
    lines.push(
      '',
      `**Attention : ${String(anomalies)} anomalie(s) relevée(s) dans les deux séries.**`,
    );
  }
  return lines.join('\n');
}

function describeAction(a: Action): string {
  switch (a.type) {
    case 'timeout':
      return 'minuteur expiré';
    case 'vote':
      return `${a.playerId} vote ${a.target ?? 'blanc'}`;
    case 'night':
    case 'day':
    case 'deathAction': {
      const options = 'options' in a ? (a.options ?? []) : [];
      const opts = options.length > 0 ? ` [${options.join(', ')}]` : '';
      const targets = a.targets.length > 0 ? ` -> ${a.targets.join(', ')}` : ' (sans cible)';
      return `${a.playerId} ${a.type}${targets}${opts}`;
    }
  }
}

/** Identifiant de joueur du pilote (play.ts) : les sièges sont numérotés à partir de 1. */
function seatId(i: number): string {
  return `p${String(i + 1)}`;
}

/** Trace d'une partie rejouée. */
export function formatTrace(entries: readonly TraceEntry[], record: GameRecord): string {
  const lines = [`# Partie ${String(record.index)} (graine ${String(record.seed)})`, ''];
  lines.push('## Rôles par siège', '');
  record.roles.forEach((role, i) => {
    lines.push(`- ${seatId(i)} : ${role}`);
  });
  lines.push('', '## Déroulé', '');
  for (const e of entries) {
    const res = e.result === 'ok' ? '' : ` [refusé : ${e.result}]`;
    lines.push(
      `${String(e.step)}. manche ${String(e.round)}, ${e.phase} : ${describeAction(e.action)}${res}`,
    );
  }
  if (entries.length === 0) lines.push('(aucune action)');
  lines.push('', '## Issue', '');
  lines.push(`- Vainqueur : ${record.winner ?? 'aucun (partie non terminée)'}`);
  lines.push(`- Manches : ${String(record.rounds)} ; actions : ${String(record.actions)}`);
  if (record.anomalies.length === 0) {
    lines.push('- Anomalies : aucune');
  } else {
    lines.push(`- Anomalies : ${String(record.anomalies.length)}`);
    for (const a of record.anomalies) lines.push(`  - ${a.kind} : ${describeAnomaly(a)}`);
  }
  return lines.join('\n');
}
