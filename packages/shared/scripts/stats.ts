import { ROLE_IDS, type DeathCause, type RoleId, type Winner } from '@wolfsona/shared';
import type { GameRecord, Rate, SimulationOptions, SimulationReport } from './types.js';

/** Issues d'une partie dans l'ordre des clés du rapport. */
const OUTCOMES: readonly (Winner | 'unfinished')[] = [
  'village',
  'wolves',
  'lovers',
  'hangedMan',
  'devil',
  'none',
  'unfinished',
];

const DEATH_CAUSES: readonly DeathCause[] = ['night', 'vote', 'grief', 'ability'];

/** Nombre maximal d'anomalies détaillées dans un rapport. */
export const MAX_ANOMALIES = 20;

/** Arrondi à 4 décimales : les rapports ne portent ni bruit flottant ni dépendance à l'ordre. */
function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

/**
 * Intervalle de score de Wilson d'une proportion k/n.
 *
 *   p = k/n,  d = 1 + z²/n
 *   centre = (p + z²/2n) / d
 *   demi-largeur = z · sqrt(p(1-p)/n + z²/4n²) / d
 *
 * Correct aux bords : low = 0 si k = 0, high = 1 si k = n.
 * Sans observation (n = 0) : {rate: 0, low: 0, high: 1} (ignorance totale).
 * Valeurs non arrondies.
 */
export function wilson(
  k: number,
  n: number,
  z = 1.96,
): { rate: number; low: number; high: number } {
  if (n <= 0) return { rate: 0, low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return {
    rate: p,
    low: k <= 0 ? 0 : Math.max(0, centre - half),
    high: k >= n ? 1 : Math.min(1, centre + half),
  };
}

/**
 * Écart de proportions appariées `b - a` (mêmes graines, partie i de a avec partie i de b).
 *
 * Méthode : différences d_i = b_i - a_i ∈ {-1, 0, 1}, moyenne `diff = mean(d)`,
 * écart-type d'échantillon s (diviseur n-1), erreur standard s/√n, intervalle
 * `diff ± z · s/√n` (approximation normale), borné à [-1, 1].
 * Moins de 2 paires : intervalle non informatif [-1, 1] (n = 0 : diff = 0).
 * Les deux séries doivent avoir la même longueur (sinon exception).
 */
export function pairedDiff(
  a: readonly boolean[],
  b: readonly boolean[],
  z = 1.96,
): { diff: number; low: number; high: number } {
  if (a.length !== b.length) {
    throw new RangeError(
      `séries appariées de longueurs différentes : ${String(a.length)} et ${String(b.length)}`,
    );
  }
  const n = a.length;
  if (n === 0) return { diff: 0, low: -1, high: 1 };
  const d = a.map((x, i) => Number(b[i]) - Number(x));
  const mean = d.reduce((s, x) => s + x, 0) / n;
  if (n < 2) return { diff: mean, low: -1, high: 1 };
  const variance = d.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
  const half = z * Math.sqrt(variance / n);
  return { diff: mean, low: Math.max(-1, mean - half), high: Math.min(1, mean + half) };
}

function rate(count: number, n: number): Rate {
  const w = wilson(count, n);
  return { count, rate: round4(w.rate), low: round4(w.low), high: round4(w.high) };
}

/**
 * Agrège les parties d'une série en un rapport.
 * Moyennes de manches sur les parties terminées seulement ; moyennes de pouvoir par partie
 * où le rôle est présent. Ordre des clés déterministe (ordre de `Winner`, `ROLE_IDS`).
 */
export function aggregate(
  options: SimulationOptions,
  records: readonly GameRecord[],
): SimulationReport {
  const n = records.length;
  const counts = new Map<Winner | 'unfinished', number>();
  for (const r of records) {
    const key = r.winner ?? 'unfinished';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const wins = {} as Record<Winner | 'unfinished', Rate>;
  for (const o of OUTCOMES) wins[o] = rate(counts.get(o) ?? 0, n);

  const finished = records.filter((r) => r.winner !== null);
  const meanRounds = finished.length
    ? round4(finished.reduce((s, r) => s + r.rounds, 0) / finished.length)
    : 0;
  const maxRounds = records.reduce((m, r) => Math.max(m, r.rounds), 0);

  const powers: SimulationReport['powers'] = {};
  for (const role of ROLE_IDS) {
    const present = records.filter((r) => r.roles.includes(role));
    if (present.length === 0) continue;
    powers[role] = powerReport(role, present);
  }

  const deathTotals: Partial<Record<DeathCause, number>> = {};
  for (const cause of DEATH_CAUSES) {
    const total = records.reduce((s, r) => s + (r.deaths[cause] ?? 0), 0);
    if (total > 0) deathTotals[cause] = total;
  }

  const anomalies: SimulationReport['anomalies'][number][] = [];
  let anomalyCount = 0;
  for (const r of records) {
    for (const anomaly of r.anomalies) {
      anomalyCount += 1;
      if (anomalies.length < MAX_ANOMALIES)
        anomalies.push({ index: r.index, seed: r.seed, anomaly });
    }
  }

  return {
    options,
    wins,
    meanRounds,
    maxRounds,
    powers,
    deaths: deathTotals,
    anomalyCount,
    anomalies,
  };
}

function powerReport(
  role: RoleId,
  present: readonly GameRecord[],
): NonNullable<SimulationReport['powers'][RoleId]> {
  const games = present.length;
  let submitted = 0;
  let abstained = 0;
  const effects = new Map<string, number>();
  for (const r of present) {
    const usage = r.powers[role];
    if (!usage) continue;
    submitted += usage.submitted;
    abstained += usage.abstained;
    for (const [type, c] of Object.entries(usage.effects))
      effects.set(type, (effects.get(type) ?? 0) + c);
  }
  const effectsPerGame: Record<string, number> = {};
  for (const type of [...effects.keys()].sort()) {
    effectsPerGame[type] = round4((effects.get(type) ?? 0) / games);
  }
  return {
    games,
    submittedPerGame: round4(submitted / games),
    abstainedPerGame: round4(abstained / games),
    effectsPerGame,
  };
}
