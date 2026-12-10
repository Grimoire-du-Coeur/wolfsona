import type { RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { gameSeed } from './rng.js';
import { compare, runGames, simulate } from './simulate.js';
import type { GameRecord, PlayGame, PlayOptions, SimulationOptions } from './types.js';

const OPTIONS: SimulationOptions = {
  players: 4,
  games: 6,
  seed: 7,
  roles: ['MOON', 'DEATH', 'FOOL', 'FOOL'],
};

interface Call {
  roles: readonly RoleId[];
  seed: number;
  options: PlayOptions | undefined;
}

/** Faux pilote : le village gagne si la graine est paire ou si `DEATH` est en jeu et la graine < 2^31. */
function fakePlay(calls: Call[] = []): PlayGame {
  return (roles, seed, options) => {
    calls.push({ roles, seed, options });
    const village = seed % 2 === 0 || (roles.includes('DEATH') && seed < 2 ** 31);
    return {
      index: options?.index ?? 0,
      seed,
      roles,
      winner: village ? 'village' : 'wolves',
      rounds: 2 + (seed % 3),
      actions: 5,
      powers: {},
      deaths: {},
      anomalies: [],
    } satisfies GameRecord;
  };
}

describe('runGames', () => {
  it('joue games parties avec gameSeed et l’indice', () => {
    const calls: Call[] = [];
    const records = runGames({ ...OPTIONS, maxRounds: 9, maxActions: 99 }, fakePlay(calls));
    expect(records).toHaveLength(6);
    expect(calls.map((c) => c.seed)).toEqual(Array.from({ length: 6 }, (_, i) => gameSeed(7, i)));
    expect(calls[3]?.options).toEqual({ index: 3, maxRounds: 9, maxActions: 99 });
    expect(calls[0]?.roles).toBe(OPTIONS.roles);
  });
  it('n’envoie pas les plafonds absents', () => {
    const calls: Call[] = [];
    runGames({ ...OPTIONS, games: 1 }, fakePlay(calls));
    expect(calls[0]?.options).toEqual({ index: 0 });
  });
});

describe('simulate', () => {
  it('est déterministe', () => {
    expect(simulate(OPTIONS, fakePlay())).toEqual(simulate(OPTIONS, fakePlay()));
  });
  it('agrège les parties jouées', () => {
    const report = simulate(OPTIONS, fakePlay());
    const total = Object.values(report.wins).reduce((s, w) => s + w.count, 0);
    expect(total).toBe(6);
    expect(report.options).toBe(OPTIONS);
  });
});

describe('compare', () => {
  it('rôle présent : base sans le rôle, variante avec, mêmes graines', () => {
    const calls: Call[] = [];
    const report = compare(OPTIONS, 'DEATH', 'FOOL', fakePlay(calls));
    expect(report.base.options.roles).toEqual(['MOON', 'FOOL', 'FOOL', 'FOOL']);
    expect(report.variant.options.roles).toEqual(OPTIONS.roles);
    const seeds = calls.map((c) => c.seed);
    expect(seeds.slice(0, 6)).toEqual(seeds.slice(6));
    expect(seeds.slice(0, 6)).toEqual(Array.from({ length: 6 }, (_, i) => gameSeed(7, i)));
  });
  it('rôle absent : remplace un FOOL par le rôle', () => {
    const report = compare(OPTIONS, 'PRIESTESS', undefined, fakePlay());
    expect(report.replacement).toBe('FOOL');
    expect(report.base.options.roles).toEqual(OPTIONS.roles);
    expect(report.variant.options.roles).toEqual(['MOON', 'DEATH', 'PRIESTESS', 'FOOL']);
  });
  it('villageDelta = variante - base, apparié', () => {
    const report = compare(OPTIONS, 'DEATH', 'FOOL', fakePlay());
    const seeds = Array.from({ length: 6 }, (_, i) => gameSeed(7, i));
    const diff = seeds.reduce((s, seed) => s + (seed % 2 === 0 ? 0 : seed < 2 ** 31 ? 1 : 0), 0);
    expect(report.villageDelta.diff).toBeCloseTo(diff / 6, 10);
    expect(report.villageDelta.low).toBeLessThanOrEqual(report.villageDelta.diff);
    expect(report.villageDelta.high).toBeGreaterThanOrEqual(report.villageDelta.diff);
  });
  it('exception si le remplacement manque', () => {
    expect(() => compare(OPTIONS, 'PRIESTESS', 'HERMIT', fakePlay())).toThrow(/absent/);
  });
});
