/**
 * Tests de bout en bout du simulateur : vrais robots, vrai moteur, aucune doublure.
 * Un échec ici désigne soit un robot fautif (à corriger dans bots.ts), soit un bug du moteur
 * (à consigner, pas à corriger dans ce lot).
 */
import { HANDLERS, ROLE_IDS, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { parseArgs } from './args.js';
import {
  ALL_ARCANA_ROLES,
  ALL_ARCANA_SPLIT,
  MAX_SIM_PLAYERS,
  MIN_SIM_PLAYERS,
  defaultCompositionFor,
} from './bases.js';
import { main } from './cli.js';
import { playGame } from './play.js';
import { gameSeed } from './rng.js';
import { runGames, simulate } from './simulate.js';
import type { Bot, GameRecord, SimulationOptions } from './types.js';

const GAMES_PER_SIZE = 20;

function options(roles: readonly RoleId[], games: number, seed: number): SimulationOptions {
  return { players: roles.length, games, seed, roles };
}

/** Anomalies d'une série, avec de quoi la rejouer. */
function problems(records: readonly GameRecord[]): string[] {
  return records.flatMap((r) =>
    r.anomalies.map(
      (a) =>
        `graine ${String(r.seed)} (${r.roles.join(',')}) : ${a.kind} ${a.message}${a.role === undefined ? '' : ` [${a.role}]`}`,
    ),
  );
}

describe('déterminisme', () => {
  const opts = options(defaultCompositionFor(8).roles, 30, 5);

  it('même graine : même rapport', () => {
    expect(simulate(opts)).toEqual(simulate(opts));
  });

  it('graine différente : rapport différent', () => {
    expect(simulate({ ...opts, seed: 6 })).not.toEqual(simulate(opts));
  });
});

describe('effectifs 5 à 18', () => {
  for (let n = MIN_SIM_PLAYERS; n <= MAX_SIM_PLAYERS; n += 1) {
    it(`${String(n)} joueurs : toutes les parties finissent sans anomalie`, () => {
      const { roles } = defaultCompositionFor(n);
      expect(roles).toHaveLength(n);
      const records = runGames(options(roles, GAMES_PER_SIZE, 100 + n));
      expect(problems(records)).toEqual([]);
      for (const r of records) expect(r.winner).not.toBeNull();
    });
  }
});

describe('les 22 arcanes', () => {
  it('une partie à 22 joueurs (un de chaque) finit sans anomalie', () => {
    const records = runGames(options(ALL_ARCANA_ROLES, 30, 7));
    expect(problems(records)).toEqual([]);
    for (const r of records) expect(r.winner).not.toBeNull();
  });

  it('les deux compositions couvrant les 22 arcanes finissent sans anomalie', () => {
    const covered = new Set<RoleId>(ALL_ARCANA_SPLIT.flat());
    expect(covered.size).toBe(ROLE_IDS.length);
    for (const roles of ALL_ARCANA_SPLIT) {
      const records = runGames(options(roles, 30, 11));
      expect(problems(records)).toEqual([]);
      for (const r of records) expect(r.winner).not.toBeNull();
    }
  });

  it('chaque rôle à pouvoir actif exerce son pouvoir sans refus du moteur', () => {
    const records = [
      ...runGames(options(ALL_ARCANA_ROLES, 60, 21)),
      ...runGames(options(ALL_ARCANA_SPLIT[0] ?? [], 60, 22)),
      ...runGames(options(ALL_ARCANA_SPLIT[1] ?? [], 60, 23)),
    ];
    const totals = new Map<RoleId, { submitted: number; rejected: number }>();
    for (const r of records) {
      for (const [role, usage] of Object.entries(r.powers) as [
        RoleId,
        (typeof r.powers)[RoleId],
      ][]) {
        if (usage === undefined) continue;
        const t = totals.get(role) ?? { submitted: 0, rejected: 0 };
        t.submitted += usage.submitted;
        t.rejected += usage.rejected;
        totals.set(role, t);
      }
    }
    const active = ROLE_IDS.filter((role) => {
      const h = HANDLERS[role];
      return h.night !== undefined || h.day !== undefined || h.onDeath !== undefined;
    });
    expect(active.length).toBeGreaterThan(10);
    for (const role of active) {
      const t = totals.get(role);
      expect(t?.submitted ?? 0, `${role} n'exerce jamais son pouvoir`).toBeGreaterThan(0);
    }
    for (const [role, t] of totals) expect(t.rejected, `${role} refusé`).toBe(0);
  });
});

describe('pilote', () => {
  it("des robots passifs avec un plafond bas : anomalie 'stalled'", () => {
    const passive: Bot = () => null;
    const bots: Partial<Record<RoleId, Bot>> = {};
    for (const role of ROLE_IDS) bots[role] = passive;
    const record = playGame(defaultCompositionFor(7).roles, 3, { bots, maxActions: 3 });
    expect(record.winner).toBeNull();
    expect(record.anomalies.map((a) => a.kind)).toContain('stalled');
  });

  it("un plafond de manches bas : anomalie 'stalled'", () => {
    const passive: Bot = () => null;
    const bots: Partial<Record<RoleId, Bot>> = {};
    for (const role of ROLE_IDS) bots[role] = passive;
    const record = playGame(defaultCompositionFor(7).roles, 3, { bots, maxRounds: 1 });
    expect(record.winner).toBeNull();
    expect(record.anomalies.some((a) => a.kind === 'stalled')).toBe(true);
  });

  it('un robot qui lève : anomalie exception, sans exception du pilote', () => {
    const boom: Bot = () => {
      throw new Error('boum');
    };
    const record = playGame(defaultCompositionFor(7).roles, 3, {
      bots: { MOON: boom, FOOL: boom },
    });
    expect(record.anomalies.some((a) => a.kind === 'exception')).toBe(true);
  });

  it('une même graine rejoue la même partie', () => {
    const roles = defaultCompositionFor(9).roles;
    expect(playGame(roles, gameSeed(1, 4))).toEqual(playGame(roles, gameSeed(1, 4)));
  });
});

describe('ligne de commande', () => {
  function run(argv: string[]): { code: number; out: string; err: string } {
    let out = '';
    let err = '';
    const code = main(
      argv,
      (s) => (out += s),
      (s) => (err += s),
    );
    return { code, out, err };
  }

  it('simulate de bout en bout', () => {
    const argv = ['--players', '7', '--games', '30', '--seed', '1'];
    expect(parseArgs(argv).ok).toBe(true);
    const a = run(argv);
    expect(a.code).toBe(0);
    expect(a.out).not.toBe('');
    expect(run(argv).out).toBe(a.out);
  });

  it('json, compare et replay', () => {
    const j = run(['--players', '7', '--games', '10', '--json']);
    expect(j.code).toBe(0);
    expect(() => JSON.parse(j.out) as unknown).not.toThrow();
    expect(run(['--players', '8', '--games', '10', '--compare', 'DEATH']).code).toBe(0);
    const r = run(['--players', '7', '--games', '5', '--replay', '2']);
    expect(r.code).toBe(0);
    expect(r.out).not.toBe('');
  });

  it('erreurs : code non nul, message, sans exception', () => {
    for (const argv of [
      ['--players', '4'],
      ['--players', '7', '--roles', 'MOON,FOO'],
      ['--players', '7', '--roles', 'MOON,DEATH'],
      ['--players', '7', '--roles', 'DEATH:2,MOON:2,FOOL:3'],
      ['--players', '7', '--games', '5', '--replay', '9'],
      ['--bogus'],
      [],
    ]) {
      const r = run(argv);
      expect(r.code, argv.join(' ')).not.toBe(0);
      expect(r.err).not.toBe('');
    }
  });
});
