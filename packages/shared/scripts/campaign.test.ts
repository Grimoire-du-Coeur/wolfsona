import { ROLE_IDS } from '@wolfsona/shared';
import type { RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import {
  MAX_SIM_PLAYERS,
  defaultCompositionFor,
  parseRoles,
  validateComposition,
} from './bases.js';
import {
  CANDIDATES,
  effectCell,
  judge,
  orderedSpec,
  parseCampaignArgs,
  simulateCommand,
} from './campaign.js';
import type { compare } from './simulate.js';
import type { SimulationReport } from './types.js';

const rate = (r: number): { count: number; rate: number; low: number; high: number } => ({
  count: 0,
  rate: r,
  low: r,
  high: r,
});

function report(village: number, used: number | null, role: RoleId): SimulationReport {
  return {
    wins: { village: rate(village) },
    powers:
      used === null
        ? {}
        : { [role]: { games: 1, submittedPerGame: used, abstainedPerGame: 0, effectsPerGame: {} } },
  } as unknown as SimulationReport;
}

/** Faux `compare` : `base` sans le rôle, `variant` avec, comme le vrai. */
function fakeCompare(opts: {
  without: number;
  with: number;
  used: number | null;
  delta: { diff: number; low: number; high: number };
}): typeof compare {
  return (_options, role) => ({
    role,
    replacement: 'FOOL',
    base: report(opts.without, 0, role),
    variant: report(opts.with, opts.used, role),
    villageDelta: opts.delta,
  });
}

describe('judge', () => {
  const ok = { diff: 0.02, low: -0.01, high: 0.05 };
  it('ne casse pas dans la zone saine', () => {
    expect(judge(ok, 0.5, 'MOON', 3)).toEqual({ broken: false, reasons: [] });
  });
  it('casse sur un écart > 10 points dont l’IC exclut 0', () => {
    expect(judge({ diff: 0.15, low: 0.1, high: 0.2 }, 0.5, 'MOON', 1).reasons).toEqual(['écart']);
    expect(judge({ diff: -0.15, low: -0.2, high: -0.1 }, 0.5, 'MOON', 1).reasons).toEqual([
      'écart',
    ]);
  });
  it('ne casse pas si l’IC contient 0 ou si l’écart vaut exactement 10 points', () => {
    expect(judge({ diff: 0.15, low: -0.01, high: 0.3 }, 0.5, 'MOON', 1).broken).toBe(false);
    expect(judge({ diff: 0.1, low: 0.05, high: 0.15 }, 0.5, 'MOON', 1).broken).toBe(false);
  });
  it('casse hors de [40 % ; 60 %], bornes incluses comme saines', () => {
    expect(judge(ok, 0.39, 'FOOL', 0).reasons).toEqual(['taux']);
    expect(judge(ok, 0.61, 'FOOL', 0).reasons).toEqual(['taux']);
    expect(judge(ok, 0.4, 'FOOL', 0).broken).toBe(false);
    expect(judge(ok, 0.6, 'FOOL', 0).broken).toBe(false);
  });
  it('casse si un pouvoir actif n’est jamais utilisé, pas un rôle passif', () => {
    expect(judge(ok, 0.5, 'PRIESTESS', 0).reasons).toEqual(['inutilisé']);
    expect(judge(ok, 0.5, 'CHARIOT', 0).broken).toBe(false);
  });
  it('cumule les motifs', () => {
    expect(judge({ diff: 0.3, low: 0.2, high: 0.4 }, 0.9, 'DEATH', 0).reasons).toEqual([
      'écart',
      'taux',
      'inutilisé',
    ]);
  });
});

describe('parseCampaignArgs', () => {
  it('donne les valeurs par défaut', () => {
    expect(parseCampaignArgs([])).toEqual({ games: 2000, seed: 1 });
  });
  it('lit --games et --seed', () => {
    expect(parseCampaignArgs(['--games', '40', '--seed', '0'])).toEqual({ games: 40, seed: 0 });
  });
  it('refuse drapeaux inconnus, valeurs manquantes ou invalides', () => {
    expect(parseCampaignArgs(['--foo', '1'])).toBeNull();
    expect(parseCampaignArgs(['--games'])).toBeNull();
    expect(parseCampaignArgs(['--games', 'x'])).toBeNull();
    expect(parseCampaignArgs(['--games', '0'])).toBeNull();
    expect(parseCampaignArgs(['--seed', '-1'])).toBeNull();
    expect(parseCampaignArgs(['--games', '1.5'])).toBeNull();
  });
});

describe('effectCell', () => {
  it('lit le signe et le taux de la série AVEC le rôle (MOON : un loup de plus)', () => {
    const cell = effectCell(
      'MOON',
      10,
      50,
      1,
      fakeCompare({
        without: 0.8,
        with: 0.5,
        used: 2,
        delta: { diff: -0.3, low: -0.4, high: -0.2 },
      }),
    );
    expect('text' in cell).toBe(true);
    if ('text' in cell) {
      expect(cell.text).toContain('-30,0 [-40,0 ; -20,0]');
      expect(cell.text).toContain('50,0 %');
      expect(cell.text).not.toContain('80,0 %');
      expect(cell.text).toContain('écart');
      expect(cell.text).not.toContain('inutilisé');
    }
  });
  it('lit l’usage du pouvoir dans la série avec le rôle', () => {
    const used = effectCell(
      'PRIESTESS',
      8,
      50,
      1,
      fakeCompare({ without: 0.5, with: 0.5, used: 1, delta: { diff: 0, low: -0.05, high: 0.05 } }),
    );
    expect(used).toEqual({ text: '0,0 [-5,0 ; +5,0], 50,0 %', broken: false });
    const unused = effectCell(
      'PRIESTESS',
      8,
      50,
      1,
      fakeCompare({ without: 0.5, with: 0.5, used: 0, delta: { diff: 0, low: -0.05, high: 0.05 } }),
    );
    expect(unused).toMatchObject({ broken: true });
  });
  it('passe une composition qui contient le rôle', () => {
    let seen: readonly RoleId[] = [];
    effectCell('PRIESTESS', 12, 5, 3, (options, role) => {
      seen = options.roles;
      return fakeCompare({
        without: 0.5,
        with: 0.5,
        used: 1,
        delta: { diff: 0, low: 0, high: 0 },
      })(options, role);
    });
    expect(seen).toContain('PRIESTESS');
    expect(seen).toHaveLength(12);
  });
  const never = (): never => {
    throw new Error('ne doit pas jouer');
  };
  it('écrit n/a pour le Mat', () => {
    expect(effectCell('FOOL', 8, 5, 1, never)).toEqual({
      na: 'Le Mat est le rôle de remplacement.',
    });
  });
  it('écrit n/a quand la composition par défaut n’a pas de Mat à remplacer', () => {
    const noFool = (): { roles: RoleId[]; source: 'engine' } => ({
      roles: ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'TOWER', 'LOVERS'],
      source: 'engine',
    });
    expect(effectCell('HERMIT', 6, 5, 1, never, noFool)).toEqual({
      na: 'pas de Mat à remplacer dans la composition par défaut.',
    });
  });
  it('écrit n/a quand validateComposition refuse (maxCount dépassé)', () => {
    const twoTowers = (): { roles: RoleId[]; source: 'engine' } => ({
      roles: ['MOON', 'MOON', 'PRIESTESS', 'TOWER', 'TOWER', 'FOOL'],
      source: 'engine',
    });
    const cell = effectCell('TOWER', 6, 5, 1, never, twoTowers);
    expect(cell).toHaveProperty('na');
    expect('na' in cell && cell.na).toMatch(/TOWER/);
  });
  it('remplace le premier Mat sur place', () => {
    let seen: readonly RoleId[] = [];
    effectCell(
      'HERMIT',
      6,
      5,
      1,
      (options, role) => {
        seen = options.roles;
        return fakeCompare({
          without: 0.5,
          with: 0.5,
          used: 1,
          delta: { diff: 0, low: 0, high: 0 },
        })(options, role);
      },
      () => ({ roles: ['FOOL', 'MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL'], source: 'engine' }),
    );
    expect(seen).toEqual(['HERMIT', 'MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL']);
  });
});

describe('commandes de reproduction', () => {
  it('orderedSpec relu par parseRoles redonne exactement la liste ordonnée', () => {
    const lists: RoleId[][] = [
      ['FOOL', 'FOOL', 'MOON', 'PRIESTESS', 'DEATH', 'MOON'],
      ['MOON', 'MOON', 'MOON', 'FOOL'],
      ['TOWER'],
    ];
    for (const roles of lists) {
      expect(parseRoles(orderedSpec(roles))).toEqual({ ok: true, roles });
    }
  });
  it('la commande des compositions par défaut et candidates rejoue la liste simulée', () => {
    for (let n = 5; n <= MAX_SIM_PLAYERS; n++) {
      const { roles } = defaultCompositionFor(n);
      const spec = /--roles (\S+)$/.exec(simulateCommand(n, 10, 3, roles))?.[1] ?? '';
      expect(parseRoles(spec)).toEqual({ ok: true, roles });
    }
    for (const c of CANDIDATES) {
      const parsed = parseRoles(c.roles);
      if (!parsed.ok) throw new Error(c.label);
      const spec = /--roles (\S+)$/.exec(simulateCommand(c.players, 10, 3, parsed.roles))?.[1];
      expect(parseRoles(spec ?? '')).toEqual({ ok: true, roles: parsed.roles });
    }
  });
  it('la commande porte effectif, parties et graine', () => {
    expect(simulateCommand(6, 20, 7, ['MOON', 'FOOL'])).toBe(
      'npm run simulate --workspace @wolfsona/shared -- --players 6 --games 20 --seed 7 --roles MOON,FOOL',
    );
  });
});

describe('CANDIDATES', () => {
  it('fait l’effectif annoncé et passe validateComposition', () => {
    for (const c of CANDIDATES) {
      const parsed = parseRoles(c.roles);
      expect(parsed.ok, c.label).toBe(true);
      if (parsed.ok) {
        expect(parsed.roles, c.label).toHaveLength(c.players);
        expect(validateComposition(parsed.roles, c.players), c.label).toBeNull();
      }
    }
  });
  it('couvre les 22 arcanes', () => {
    const seen = new Set<string>();
    for (const c of CANDIDATES) {
      const parsed = parseRoles(c.roles);
      if (parsed.ok) for (const r of parsed.roles) seen.add(r);
    }
    expect([...seen].sort()).toEqual([...ROLE_IDS].sort());
  });
});
