import { describe, expect, it } from 'vitest';
import { USAGE, parseArgs } from './args.js';
import { defaultCompositionFor } from './bases.js';

const ok = (argv: string[]) => {
  const r = parseArgs(argv);
  if (!r.ok) throw new Error(r.error);
  return r.command;
};
const err = (argv: string[]): string => {
  const r = parseArgs(argv);
  if (r.ok) throw new Error('erreur attendue');
  return r.error;
};

describe('parseArgs', () => {
  it('cas nominal avec les défauts', () => {
    const cmd = ok(['--players', '7']);
    expect(cmd).toMatchObject({ kind: 'simulate', json: false, source: 'engine' });
    if (cmd.kind !== 'simulate') throw new Error();
    expect(cmd.options).toMatchObject({ players: 7, games: 2000, seed: 1 });
    expect(cmd.options.roles).toEqual(defaultCompositionFor(7).roles);
    expect(cmd.options.label).toContain('7 joueurs');
    expect('maxRounds' in cmd.options).toBe(false);
  });

  it('effectif extrapolé, --games, --seed, --max-rounds, --json', () => {
    const cmd = ok([
      '--players',
      '14',
      '--games',
      '10',
      '--seed',
      '0',
      '--max-rounds',
      '30',
      '--json',
    ]);
    if (cmd.kind !== 'simulate') throw new Error();
    expect(cmd).toMatchObject({ json: true, source: 'extrapolated' });
    expect(cmd.options).toMatchObject({ players: 14, games: 10, seed: 0, maxRounds: 30 });
  });

  it('--roles : source explicite, effectif déduit', () => {
    const cmd = ok(['--roles', 'moon:2,PRIESTESS,DEATH,TOWER,FOOL:2']);
    if (cmd.kind !== 'simulate') throw new Error();
    expect(cmd.source).toBe('explicit');
    expect(cmd.options.players).toBe(7);
    expect(ok(['--players', '7', '--roles', 'MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2'])).toMatchObject({
      source: 'explicit',
    });
  });

  it('--compare', () => {
    const cmd = ok(['--players', '9', '--compare', 'death']);
    expect(cmd).toMatchObject({ kind: 'compare', role: 'DEATH', source: 'engine', json: false });
  });

  it('--replay', () => {
    const cmd = ok(['--players', '7', '--games', '20', '--replay', '12']);
    expect(cmd).toMatchObject({ kind: 'replay', index: 12 });
  });

  it('--help prime, même sans effectif', () => {
    expect(ok(['--help'])).toEqual({ kind: 'help' });
    expect(ok(['--players', '7', '--help'])).toEqual({ kind: 'help' });
    expect(USAGE).toContain(
      'npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1',
    );
  });

  it("erreurs d'effectif", () => {
    expect(err([])).toContain('--players est obligatoire');
    expect(err(['--players', '4'])).toContain('entre 5 et 18');
    expect(err(['--players', '19'])).toContain('entre 5 et 18');
    expect(err(['--players', '0'])).toContain('au moins 1');
    expect(err(['--roles', 'MOON,FOOL,FOOL'])).toContain('entre 5 et 18');
  });

  it('erreurs de composition', () => {
    expect(err(['--players', '7', '--roles', 'MOON,FOOL'])).toContain('2 rôles pour 7');
    expect(err(['--players', '7', '--roles', 'WIZARD'])).toContain('Rôle inconnu');
    expect(err(['--players', '5', '--roles', 'MOON,DEATH,DEATH,FOOL,FOOL'])).toContain('maximum 1');
  });

  it("erreurs d'options", () => {
    expect(err(['--players', '7', '--bogus'])).toContain('Option inconnue');
    expect(err(['--players'])).toContain('attend une valeur');
    expect(err(['--players', '--games', '5'])).toContain('attend une valeur');
    expect(err(['--players', '7', '--players', '8'])).toContain('deux fois');
  });

  it.each([
    ['--players', '7.5'],
    ['--players', 'abc'],
    ['--games', '-1'],
    ['--games', '0'],
    ['--seed', '-1'],
    ['--seed', '1e3'],
    ['--max-rounds', '0'],
    ['--games', '99999999999999999999'],
  ])('refuse %s %s', (option, value) => {
    const argv = option === '--players' ? [option, value] : ['--players', '7', option, value];
    expect(parseArgs(argv).ok).toBe(false);
  });

  it('refuse les usages de --compare et --replay incohérents', () => {
    expect(err(['--players', '7', '--compare', 'DEATH', '--replay', '1'])).toContain(
      'mutuellement',
    );
    expect(err(['--players', '7', '--compare', 'WIZARD'])).toContain('Rôle inconnu');
    expect(err(['--players', '7', '--compare', 'FOOL'])).toContain('FOOL');
    expect(err(['--players', '7', '--compare', 'HERMIT'])).toContain('pas dans la composition');
    expect(err(['--players', '7', '--games', '5', '--replay', '5'])).toContain('hors de 0 à 4');
  });
});
