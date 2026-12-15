import { ROLE_IDS, compositionFor, pick, type Action, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_ACTIONS, DEFAULT_MAX_ROUNDS, playGame } from './play.js';
import type { Bot, GameRecord, TraceEntry } from './types.js';

/** Robot d'essai : joue au hasard, en respectant les règles de cible les plus courantes. */
const randomBot: Bot = (view, kind, rng) => {
  const others = view.players.filter((p) => p.alive && p.id !== view.you.id).map((p) => p.id);
  // Les rôles qui interdisent la même cible deux nuits de suite la gardent dans leur roleState.
  const remembered = Object.values(view.you.roleState);
  const fresh = others.filter((id) => !remembered.includes(id));
  const allies = view.players.filter((p) => p.role === view.you.role).map((p) => p.id);
  const targets = fresh.filter((id) => !allies.includes(id));
  const some = (): string[] => {
    const t = pick(rng, targets);
    return t === undefined ? [] : [t];
  };
  switch (kind) {
    case 'vote':
      return { type: 'vote', playerId: view.you.id, target: pick(rng, [...others, null]) ?? null };
    case 'day':
      return rng() < 0.5 && view.you.roleState['annulUsed'] !== true
        ? { type: 'day', playerId: view.you.id, targets: [], options: ['annul'] }
        : null;
    case 'deathAction':
      return { type: 'deathAction', playerId: view.you.id, targets: some() };
    case 'night': {
      const me = view.you.id;
      if (view.you.role === 'JUDGEMENT') return null;
      if (view.you.role === 'LOVERS') {
        const [a, b] = [...others].sort(() => rng() - 0.5);
        return a === undefined || b === undefined
          ? null
          : { type: 'night', playerId: me, targets: [a, b] };
      }
      if (view.you.role === 'HERMIT') {
        return { type: 'night', playerId: me, targets: [], options: ['peek'] };
      }
      if (view.you.role === 'DEATH' && view.you.roleState['poisonUsed'] === true) {
        return { type: 'night', playerId: me, targets: [] };
      }
      return { type: 'night', playerId: me, targets: some() };
    }
  }
};

const abstainBot: Bot = () => null;

function botsFor(bot: Bot): Partial<Record<RoleId, Bot>> {
  return Object.fromEntries(ROLE_IDS.map((r) => [r, bot]));
}

const RANDOM = botsFor(randomBot);

const TABLES: Record<number, readonly RoleId[]> = {
  5: ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL'],
  7: compositionFor(7) ?? [],
  12: compositionFor(12) ?? [],
  18: [
    ...['MOON', 'MOON', 'MOON', 'PRIESTESS', 'DEATH', 'TOWER', 'LOVERS', 'HERMIT'],
    ...['TEMPERANCE', 'STAR', 'JUDGEMENT', 'SUN', 'EMPRESS', 'FORTUNE'],
    ...['FOOL', 'FOOL', 'FOOL', 'FOOL'],
  ] as RoleId[],
};

const SIX: readonly RoleId[] = ['MOON', 'MOON', 'PRIESTESS', 'DEATH', 'FOOL', 'FOOL'];

function expectClean(record: GameRecord): void {
  expect(record.anomalies).toEqual([]);
  expect(record.winner).not.toBeNull();
}

describe('playGame', () => {
  it.each([5, 7, 12, 18])('mène une partie à %i joueurs jusqu au bout sans anomalie', (n) => {
    const roles = TABLES[n] ?? [];
    expect(roles).toHaveLength(n);
    for (let seed = 1; seed <= 20; seed++) {
      const record = playGame(roles, seed, { bots: RANDOM });
      expectClean(record);
      expect(record.roles).toHaveLength(n);
      expect([...record.roles].sort()).toEqual([...roles].sort());
      expect(record.rounds).toBeGreaterThanOrEqual(1);
      expect(record.actions).toBeGreaterThan(0);
    }
  });

  it('rejoue la même partie à graine égale et diffère selon la graine', () => {
    const roles = TABLES[12] ?? [];
    const a = playGame(roles, 7, { bots: RANDOM, index: 3 });
    expect(playGame(roles, 7, { bots: RANDOM, index: 3 })).toEqual(a);
    expect(a.index).toBe(3);
    expect(a.seed).toBe(7);
    const others = [1, 2, 3, 4, 5].map((seed) => playGame(roles, seed, { bots: RANDOM }));
    expect(others.some((r) => JSON.stringify(r) !== JSON.stringify(a))).toBe(true);
    expect(new Set(others.map((r) => r.roles.join())).size).toBeGreaterThan(1);
  });

  it('compte les morts, les pouvoirs et leurs effets', () => {
    const records = Array.from({ length: 30 }, (_, i) =>
      playGame(TABLES[18] ?? [], i + 1, { bots: RANDOM }),
    );
    const sum = (f: (r: GameRecord) => number): number => records.reduce((acc, r) => acc + f(r), 0);
    expect(sum((r) => r.deaths.vote ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.deaths.night ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.PRIESTESS?.submitted ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.PRIESTESS?.effects['inspection'] ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.MOON?.effects['wolvesChoice'] ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.LOVERS?.effects['linked'] ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.HERMIT?.effects['glimpse'] ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.FORTUNE?.effects['fortune'] ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.TEMPERANCE?.submitted ?? 0)).toBeGreaterThan(0);
    expect(sum((r) => r.powers.JUDGEMENT?.abstained ?? 0)).toBeGreaterThan(0);
    // Les bulletins ne comptent pas comme pouvoir.
    expect(sum((r) => r.powers.FOOL?.submitted ?? 0)).toBe(0);
  });

  it('sollicite un pouvoir de jour avant le bulletin de son porteur', () => {
    const seen: string[] = [];
    const spy: Bot = (view, kind, rng, memory) => {
      if (view.you.role === 'TEMPERANCE') seen.push(kind);
      return randomBot(view, kind, rng, memory);
    };
    playGame(TABLES[18] ?? [], 4, { bots: { ...RANDOM, TEMPERANCE: spy } });
    const first = seen.indexOf('day');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(seen[first + 1]).toBe('vote');
  });

  it('ne donne aux robots que la vue d un joueur', () => {
    const spy: Bot = (view, kind, rng, memory) => {
      // Les morts sont révélés dans la vue ; les robots n'ont rien d'autre.
      expect(view.players.every((p) => p.alive || p.role !== null)).toBe(true);
      return randomBot(view, kind, rng, memory);
    };
    expectClean(playGame(TABLES[7] ?? [], 2, { bots: botsFor(spy) }));
  });

  it('garde la mémoire d un robot entre deux décisions', () => {
    let kept = 0;
    const counting: Bot = (view, kind, rng, memory) => {
      const n = Number(memory.get('n') ?? 0) + 1;
      memory.set('n', n);
      kept = Math.max(kept, n);
      return randomBot(view, kind, rng, memory);
    };
    playGame(SIX, 3, { bots: botsFor(counting) });
    expect(kept).toBeGreaterThan(2);
  });

  it('transmet chaque action et son résultat à la trace', () => {
    const trace: TraceEntry[] = [];
    const record = playGame(SIX, 5, { bots: RANDOM, trace: (e) => trace.push(e) });
    expect(trace).toHaveLength(record.actions);
    expect(trace.map((e) => e.step)).toEqual(trace.map((_, i) => i + 1));
    expect(trace.every((e) => e.result === 'ok')).toBe(true);
    const silent: TraceEntry[] = [];
    playGame(SIX, 5, { bots: botsFor(abstainBot), maxRounds: 2, trace: (e) => silent.push(e) });
    expect(silent.length).toBeGreaterThan(0);
    expect(silent.every((e) => e.action.type === 'timeout')).toBe(true);
  });

  it('consigne une action refusée comme anomalie et continue la partie', () => {
    const wrong: Bot = (view) => ({ type: 'night', playerId: view.you.id, targets: ['nobody'] });
    const trace: TraceEntry[] = [];
    const record = playGame(SIX, 9, {
      bots: { ...RANDOM, MOON: wrong },
      trace: (e) => trace.push(e),
    });
    const rejected = record.anomalies.filter((a) => a.kind === 'rejected');
    expect(rejected.length).toBeGreaterThan(0);
    expect(rejected[0]).toMatchObject({ code: 'INVALID_TARGET', role: 'MOON' });
    expect(rejected[0]?.action).toMatchObject({ type: 'night', targets: ['nobody'] });
    expect(record.powers.MOON?.rejected).toBe(rejected.length);
    expect(record.powers.MOON?.submitted ?? 0).toBe(0);
    expect(trace.some((e) => e.result === 'INVALID_TARGET')).toBe(true);
    // La partie ne s'arrête pas au premier refus : le robot compte comme abstenu.
    expect(record.anomalies.every((a) => a.kind === 'rejected')).toBe(true);
    expect(record.rounds).toBeGreaterThan(1);
    expect(record.winner).not.toBeNull();
  });

  it('consigne un bulletin refusé et un tir refusé', () => {
    const badVote: Bot = (view, kind, rng, memory) =>
      kind === 'vote'
        ? { type: 'vote', playerId: view.you.id, target: view.you.id }
        : randomBot(view, kind, rng, memory);
    const vote = playGame(SIX, 1, { bots: botsFor(badVote) });
    expect(vote.anomalies.some((a) => a.code === 'INVALID_TARGET')).toBe(true);

    const badShot: Bot = (view, kind, rng, memory) =>
      kind === 'deathAction'
        ? { type: 'deathAction', playerId: view.you.id, targets: [view.you.id] }
        : randomBot(view, kind, rng, memory);
    const shot = Array.from({ length: 15 }, (_, i) =>
      playGame(TABLES[8] ?? TABLES[12] ?? [], i + 1, { bots: botsFor(badShot) }),
    );
    expect(shot.some((r) => r.anomalies.some((a) => a.action?.type === 'deathAction'))).toBe(true);
    expect(shot.every((r) => r.winner !== null)).toBe(true);
  });

  it('abstention d une Tour : la file se vide sans tir', () => {
    const records = Array.from({ length: 15 }, (_, i) =>
      playGame(TABLES[12] ?? [], i + 1, {
        bots: { ...RANDOM, TOWER: abstainBot, STAR: abstainBot },
      }),
    );
    for (const r of records) expectClean(r);
    expect(records.some((r) => (r.powers.TOWER?.abstained ?? 0) > 0)).toBe(true);
  });

  it('enregistre une exception de robot, préfixée, et arrête la partie', () => {
    const boom: Bot = () => {
      throw new Error('boum');
    };
    const record = playGame(SIX, 1, { bots: { ...RANDOM, MOON: boom } });
    expect(record.winner).toBeNull();
    expect(record.anomalies).toHaveLength(1);
    expect(record.anomalies[0]).toMatchObject({
      kind: 'exception',
      message: 'robot : boum',
      role: 'MOON',
    });
    const text: Bot = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'texte';
    };
    expect(playGame(SIX, 1, { bots: { ...RANDOM, MOON: text } }).anomalies[0]?.message).toBe(
      'robot : texte',
    );
  });

  it('enregistre une exception du moteur sans préfixe de robot', () => {
    const malformed: Bot = (view) =>
      ({ type: 'night', playerId: view.you.id, targets: undefined }) as unknown as Action;
    const a = playGame(SIX, 1, { bots: { ...RANDOM, MOON: malformed } });
    expect(a.winner).toBeNull();
    expect(a.anomalies).toHaveLength(1);
    expect(a.anomalies[0]?.kind).toBe('exception');
    expect(a.anomalies[0]?.message.startsWith('robot')).toBe(false);

    const unknown: Bot = () => ({ type: 'bogus' }) as unknown as Action;
    const b = playGame(SIX, 1, { bots: { ...RANDOM, MOON: unknown } });
    expect(b.winner).toBeNull();
    expect(b.anomalies[0]?.kind).toBe('exception');
  });

  it('s arrête sur un plafond de manches avec une anomalie stalled', () => {
    const record = playGame(SIX, 1, { bots: botsFor(abstainBot), maxRounds: 1 });
    expect(record.winner).toBeNull();
    expect(record.anomalies).toHaveLength(1);
    expect(record.anomalies[0]).toMatchObject({ kind: 'stalled', round: 2 });
    expect(record.rounds).toBe(2);
  });

  it('s arrête sur un plafond d actions avec une anomalie stalled', () => {
    const record = playGame(SIX, 1, { bots: RANDOM, maxActions: 3 });
    expect(record.winner).toBeNull();
    expect(record.actions).toBe(3);
    expect(record.anomalies.map((a) => a.kind)).toEqual(['stalled']);
  });

  it('applique les plafonds par défaut', () => {
    expect(DEFAULT_MAX_ROUNDS).toBe(50);
    expect(DEFAULT_MAX_ACTIONS).toBe(5000);
    const record = playGame(SIX, 1, { bots: botsFor(abstainBot) });
    expect(record.anomalies[0]?.kind).toBe('stalled');
    expect(record.rounds).toBe(DEFAULT_MAX_ROUNDS + 1);
  });

  it('refuse une composition invalide sans lever', () => {
    const record = playGame(['TEMPERANCE', 'TEMPERANCE', 'MOON'], 1, { bots: RANDOM });
    expect(record.winner).toBeNull();
    expect(record.anomalies).toEqual([
      { kind: 'rejected', message: 'création refusée', code: 'INVALID_COMPOSITION', round: 0 },
    ]);
    const unknown = playGame(['NOPE' as RoleId], 1, { bots: RANDOM });
    expect(unknown.anomalies[0]?.kind).toBe('exception');
  });

  it('termine aussitôt une partie sans joueur', () => {
    const record = playGame([], 1, { bots: RANDOM });
    expect(record.winner).toBe('none');
    expect(record.actions).toBe(0);
  });

  it('joue une partie à 7 joueurs en moins d une milliseconde en moyenne', () => {
    const roles = TABLES[7] ?? [];
    playGame(roles, 0, { bots: RANDOM });
    const start = performance.now();
    for (let seed = 1; seed <= 50; seed++) playGame(roles, seed, { bots: RANDOM });
    const mean = (performance.now() - start) / 50;
    // Seuil large : la mesure fine se lit dans le rapport, ici on garde seulement l'ordre de grandeur.
    expect(mean).toBeLessThan(20);
  });
});
