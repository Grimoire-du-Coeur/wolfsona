import type { RoleId, Winner } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { aggregate, pairedDiff, wilson } from './stats.js';
import type { Anomaly, GameRecord, SimulationOptions } from './types.js';

const OPTIONS: SimulationOptions = {
  players: 4,
  games: 4,
  seed: 1,
  roles: ['MOON', 'DEATH', 'FOOL', 'FOOL'],
};

function record(index: number, winner: Winner | null, extra: Partial<GameRecord> = {}): GameRecord {
  return {
    index,
    seed: 100 + index,
    roles: OPTIONS.roles,
    winner,
    rounds: 3,
    actions: 10,
    powers: {},
    deaths: {},
    anomalies: [],
    ...extra,
  };
}

const ANOMALY: Anomaly = { kind: 'rejected', message: 'x', round: 1 };

describe('wilson', () => {
  it('0/n : borne basse nulle', () => {
    const w = wilson(0, 10);
    expect(w.rate).toBe(0);
    expect(w.low).toBe(0);
    expect(w.high).toBeGreaterThan(0.2);
  });
  it('n/n : borne haute à 1', () => {
    const w = wilson(10, 10);
    expect(w.rate).toBe(1);
    expect(w.high).toBe(1);
    expect(w.low).toBeLessThan(0.8);
  });
  it('0/0 : ignorance totale', () => {
    expect(wilson(0, 0)).toEqual({ rate: 0, low: 0, high: 1 });
  });
  it('valeur connue 50/100', () => {
    const w = wilson(50, 100);
    expect(w.rate).toBe(0.5);
    expect(w.low).toBeCloseTo(0.404, 3);
    expect(w.high).toBeCloseTo(0.596, 3);
  });
  it('z personnalisé élargit l’intervalle', () => {
    expect(wilson(5, 10, 2.58).high).toBeGreaterThan(wilson(5, 10).high);
  });
});

describe('pairedDiff', () => {
  it('séries identiques : écart nul', () => {
    const r = pairedDiff([true, false, true], [true, false, true]);
    expect(r.diff).toBe(0);
    expect(r.low).toBe(0);
    expect(r.high).toBe(0);
  });
  it('b - a, bornée à [-1, 1]', () => {
    const a = Array.from({ length: 20 }, () => false);
    const b = Array.from({ length: 20 }, () => true);
    expect(pairedDiff(a, b)).toEqual({ diff: 1, low: 1, high: 1 });
    expect(pairedDiff(b, a).diff).toBe(-1);
  });
  it('cas mixte : intervalle autour de la moyenne', () => {
    const a = [false, false, false, false, true, true];
    const b = [true, true, false, false, true, false];
    const r = pairedDiff(a, b);
    expect(r.diff).toBeCloseTo(1 / 6, 10);
    expect(r.low).toBeLessThan(r.diff);
    expect(r.high).toBeGreaterThan(r.diff);
    expect(r.low).toBeGreaterThanOrEqual(-1);
    expect(r.high).toBeLessThanOrEqual(1);
  });
  it('trop peu de paires : intervalle non informatif', () => {
    expect(pairedDiff([], [])).toEqual({ diff: 0, low: -1, high: 1 });
    expect(pairedDiff([false], [true])).toEqual({ diff: 1, low: -1, high: 1 });
  });
  it('longueurs différentes : exception', () => {
    expect(() => pairedDiff([true], [])).toThrow(RangeError);
  });
});

describe('aggregate', () => {
  it('compte les issues dans l’ordre des clés', () => {
    const report = aggregate(OPTIONS, [
      record(0, 'village'),
      record(1, 'village'),
      record(2, 'wolves'),
      record(3, null, { rounds: 50 }),
    ]);
    expect(Object.keys(report.wins)).toEqual([
      'village',
      'wolves',
      'lovers',
      'hangedMan',
      'devil',
      'none',
      'unfinished',
    ]);
    expect(report.wins.village.count).toBe(2);
    expect(report.wins.village.rate).toBe(0.5);
    expect(report.wins.unfinished.count).toBe(1);
    expect(report.wins.devil.count).toBe(0);
    expect(report.wins.devil.low).toBe(0);
    expect(report.meanRounds).toBe(3);
    expect(report.maxRounds).toBe(50);
  });
  it('série vide : zéros et ignorance', () => {
    const report = aggregate(OPTIONS, []);
    expect(report.wins.village).toEqual({ count: 0, rate: 0, low: 0, high: 1 });
    expect(report.meanRounds).toBe(0);
    expect(report.maxRounds).toBe(0);
    expect(report.powers).toEqual({});
  });
  it('moyennes de pouvoir par partie où le rôle est présent', () => {
    const withDeath = (i: number, submitted: number): GameRecord =>
      record(i, 'village', {
        powers: {
          DEATH: {
            submitted,
            abstained: 1,
            rejected: 0,
            effects: { revived: i, attackSurvived: 1 },
          },
        },
      });
    const noDeath = record(2, 'wolves', { roles: ['MOON', 'FOOL'] as RoleId[] });
    const report = aggregate(OPTIONS, [withDeath(0, 2), withDeath(1, 3), noDeath]);
    expect(report.powers.DEATH).toEqual({
      games: 2,
      submittedPerGame: 2.5,
      abstainedPerGame: 1,
      effectsPerGame: { attackSurvived: 1, revived: 0.5 },
    });
    expect(report.powers.MOON?.games).toBe(3);
    expect(report.powers.FOOL?.submittedPerGame).toBe(0);
    expect(Object.keys(report.powers)).toEqual(['FOOL', 'DEATH', 'MOON']);
  });
  it('somme les morts par cause', () => {
    const report = aggregate(OPTIONS, [
      record(0, 'village', { deaths: { night: 2, vote: 1 } }),
      record(1, 'village', { deaths: { night: 1, grief: 1 } }),
    ]);
    expect(report.deaths).toEqual({ night: 3, vote: 1, grief: 1 });
  });
  it('compte les anomalies et garde les 20 premières', () => {
    const many = Array.from({ length: 30 }, () => ANOMALY);
    const report = aggregate(OPTIONS, [
      record(0, 'village', { anomalies: [ANOMALY] }),
      record(1, 'village', { anomalies: many }),
    ]);
    expect(report.anomalyCount).toBe(31);
    expect(report.anomalies).toHaveLength(20);
    expect(report.anomalies[0]).toEqual({ index: 0, seed: 100, anomaly: ANOMALY });
    expect(report.anomalies[1]?.index).toBe(1);
  });
});
