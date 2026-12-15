import { describe, expect, it } from 'vitest';
import { main } from './cli.js';
import { formatComparison, formatReport, formatTrace } from './format.js';
import type { ComparisonReport, GameRecord, Rate, SimulationReport, TraceEntry } from './types.js';

const rate = (count: number, games: number): Rate => ({
  count,
  rate: count / games,
  low: Math.max(0, count / games - 0.05),
  high: Math.min(1, count / games + 0.05),
});

function report(extra: Partial<SimulationReport> = {}): SimulationReport {
  return {
    options: {
      players: 6,
      games: 100,
      seed: 42,
      roles: ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL'],
    },
    wins: {
      village: rate(50, 100),
      wolves: rate(40, 100),
      lovers: rate(0, 100),
      hangedMan: rate(0, 100),
      devil: rate(0, 100),
      none: rate(8, 100),
      unfinished: rate(2, 100),
    },
    meanRounds: 3.456,
    maxRounds: 9,
    powers: {
      PRIESTESS: {
        games: 100,
        submittedPerGame: 1.5,
        abstainedPerGame: 0.25,
        effectsPerGame: { inspection: 1.5 },
      },
      FOOL: { games: 200, submittedPerGame: 0, abstainedPerGame: 0, effectsPerGame: {} },
    },
    deaths: { night: 120, vote: 80 },
    anomalyCount: 0,
    anomalies: [],
    ...extra,
  };
}

describe('formatReport', () => {
  it('affiche toutes les issues, les IC et le détail', () => {
    const t = formatReport(report(), false, 'engine');
    for (const w of [
      'village',
      'loups',
      'amoureux',
      'pendu',
      'diable',
      'personne',
      'non terminées',
    ])
      expect(t).toContain(w);
    expect(t).toContain('50.0 % [45.0 % ; 55.0 %]');
    expect(t).toContain('composition du moteur');
    expect(t).toContain('3.46 manches');
    expect(t).toContain('PRIESTESS');
    expect(t).toContain('inspection 1.50');
    expect(t).toContain('night');
    expect(t).toContain('Graine : 42');
    expect(t).toContain('Aucune anomalie');
  });

  it('mentionne les sources extrapolée et explicite', () => {
    expect(formatReport(report(), false, 'extrapolated')).toContain('hors compositions du moteur');
    expect(formatReport(report(), false, 'explicit')).toContain('composition explicite');
  });

  it('liste les anomalies avec leur commande de rejeu', () => {
    const r = report({
      anomalyCount: 3,
      anomalies: [
        {
          index: 7,
          seed: 99,
          anomaly: { kind: 'rejected', message: 'refus', round: 2, code: 'INVALID_TARGET' },
        },
      ],
    });
    const t = formatReport(r, false, 'engine');
    expect(t).toContain('Attention : 3 anomalie(s)');
    expect(t).toContain('partie 7 (graine 99)');
    expect(t).toContain('--replay 7');
    expect(t).toContain('npm run simulate --workspace @wolfsona/shared --');
    expect(t).not.toContain('--max-rounds');
    expect(t).toContain('--seed 42');
    expect(t).not.toContain('--roles');
    expect(formatReport(r, false, 'explicit')).toContain('--roles MOON:2,PRIESTESS,DEATH,FOOL:2');
  });

  it('ne contient ni date ni durée et est stable', () => {
    const t = formatReport(report(), false, 'engine');
    expect(t).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(t).not.toMatch(/\d\s*(ms|secondes?)\b/);
    expect(formatReport(report(), false, 'engine')).toBe(t);
  });

  it('gère une série sans pouvoir ni mort', () => {
    const t = formatReport(report({ powers: {}, deaths: {} }), false);
    expect(t).toContain('Aucun rôle présent');
    expect(t).toContain('Aucune mort');
  });

  it('produit un JSON re-parsable et égal', () => {
    const r = report();
    const j = formatReport(r, true, 'engine');
    expect(JSON.parse(j)).toEqual(r);
    expect(formatReport(r, true)).toBe(j);
  });
});

describe('formatComparison', () => {
  const c: ComparisonReport = {
    role: 'DEATH',
    replacement: 'FOOL',
    base: report(),
    variant: report({ wins: { ...report().wins, village: rate(30, 100) } }),
    villageDelta: { diff: -0.2, low: -0.3, high: -0.1 },
  };

  it('affiche les taux et l’écart apparié', () => {
    const t = formatComparison(c, false);
    expect(t).toContain('effet de DEATH');
    expect(t).toContain('sans DEATH (FOOL à la place)');
    expect(t).toContain('avec DEATH');
    expect(t).toContain('(avec - sans)');
    expect(t).toContain('50.0 %');
    expect(t).toContain('30.0 %');
    expect(t).toContain('-20.0 % [-30.0 % ; -10.0 %]');
  });

  it('signale les anomalies et le signe positif, et sort du JSON', () => {
    const t = formatComparison(
      { ...c, base: report({ anomalyCount: 1 }), villageDelta: { diff: 0.1, low: 0, high: 0.2 } },
      false,
    );
    expect(t).toContain('+10.0 %');
    expect(t).toContain('1 anomalie(s)');
    expect(JSON.parse(formatComparison(c, true))).toEqual(c);
  });
});

describe('commande de rejeu', () => {
  const anomaly = {
    index: 3,
    seed: 5,
    anomaly: { kind: 'stalled' as const, message: 'x', round: 1 },
  };

  it('reprend --max-rounds et l’ordre exact des rôles explicites', () => {
    const base = report();
    const r = report({
      options: {
        ...base.options,
        maxRounds: 5,
        roles: ['MOON', 'FOOL', 'MOON', 'MOON', 'DEATH', 'PRIESTESS'],
      },
      anomalyCount: 1,
      anomalies: [anomaly],
    });
    const t = formatReport(r, false, 'explicit');
    expect(t).toContain('--roles MOON,FOOL,MOON:2,DEATH,PRIESTESS --max-rounds 5 --replay 3');
  });
});

describe('formatTrace', () => {
  const record: GameRecord = {
    index: 3,
    seed: 5,
    roles: ['MOON', 'FOOL'],
    winner: null,
    rounds: 2,
    actions: 3,
    powers: {},
    deaths: {},
    anomalies: [{ kind: 'stalled', message: 'bloquée', round: 2 }],
  };
  const entries: TraceEntry[] = [
    {
      step: 1,
      round: 1,
      phase: 'night',
      action: { type: 'night', playerId: 'p1', targets: ['p2'], options: ['x'] },
      result: 'ok',
    },
    {
      step: 2,
      round: 1,
      phase: 'night',
      action: { type: 'night', playerId: 'p2', targets: [] },
      result: 'INVALID_TARGET',
    },
    {
      step: 3,
      round: 1,
      phase: 'day',
      action: { type: 'vote', playerId: 'p1', target: null },
      result: 'ok',
    },
    { step: 4, round: 1, phase: 'day', action: { type: 'timeout' }, result: 'ok' },
  ];

  it('décrit le fil de la partie', () => {
    const t = formatTrace(entries, record);
    expect(t).toContain('p1 : MOON');
    expect(t).toContain('p1 night -> p2 [x]');
    expect(t).toContain('refusé : INVALID_TARGET');
    expect(t).toContain('p1 vote blanc');
    expect(t).toContain('minuteur expiré');
    expect(t).toContain('non terminée');
    expect(t).toContain('stalled');
  });

  it('gère une partie sans action et un vainqueur', () => {
    const t = formatTrace([], { ...record, winner: 'village', anomalies: [] });
    expect(t).toContain('aucune action');
    expect(t).toContain('Vainqueur : village');
    expect(t).toContain('Anomalies : aucune');
  });
});

describe('main', () => {
  function run(argv: string[]): { code: number; out: string[]; err: string[] } {
    const out: string[] = [];
    const err: string[] = [];
    const code = main(
      argv,
      (s) => out.push(s),
      (s) => err.push(s),
    );
    return { code, out, err };
  }

  it('--help renvoie 0 et affiche l’usage', () => {
    const r = run(['--help']);
    expect(r.code).toBe(0);
    expect(r.out.length).toBe(1);
    expect(r.err).toEqual([]);
  });

  it('une erreur d’arguments renvoie un code non nul sans lever', () => {
    const r = run(['--inconnu']);
    expect(r.code).not.toBe(0);
    expect(r.err.length).toBeGreaterThan(0);
    expect(r.err.join('\n')).not.toContain('    at ');
    expect(r.out).toEqual([]);
  });

  it('un indice de rejeu hors limites est refusé', () => {
    const r = run(['--players', '6', '--games', '2', '--replay', '5']);
    expect(r.code).toBe(2);
    expect(r.err.join('\n')).toContain('--help');
  });
});
