import { ROLES, type RoleId } from '@wolfsona/shared';
import { describe, expect, it } from 'vitest';
import { findLeaks, type BotTrace } from './leak-check.js';

const ROLE_OF: Readonly<Record<string, RoleId>> = {
  m1: 'MOON',
  m2: 'MOON',
  pr: 'PRIESTESS',
  de: 'DEATH',
  f1: 'FOOL',
  f2: 'FOOL',
};
const IDS = Object.keys(ROLE_OF);
const tokenOf = (id: string) => `tok-${id}-0123456789abcdef`;

interface StateOpts {
  readonly phase?: 'night' | 'day' | 'ended';
  readonly yourTurn?: boolean;
  readonly dead?: readonly string[];
  readonly reveal?: readonly string[];
  readonly allyChoices?: Record<string, unknown> | null;
  readonly attacks?: readonly string[] | null;
  readonly deadline?: number | null;
  readonly events?: readonly unknown[];
  readonly forceRole?: Record<string, RoleId>;
  /** Allégeances exposées dans `players[].camp` (absent = champ omis). */
  readonly camps?: Record<string, string | null>;
  /** Rôles montrés même si le joueur est vivant (sans passer par `reveal`). */
  readonly showAlive?: readonly string[];
}

function state(viewer: string, o: StateOpts = {}): string {
  const phase = o.phase ?? 'night';
  const dead = o.dead ?? [];
  const reveal = o.reveal ?? [];
  const players = IDS.map((id) => {
    const shown =
      id === viewer || dead.includes(id) || reveal.includes(id) || phase === 'ended'
        ? (o.forceRole?.[id] ?? ROLE_OF[id])
        : null;
    const base = { id, alive: !dead.includes(id), role: shown ?? null };
    return o.camps !== undefined && id in o.camps ? { ...base, camp: o.camps[id] } : base;
  });
  return JSON.stringify({
    type: 'state',
    view: {
      you: { id: viewer, role: ROLE_OF[viewer], alive: !dead.includes(viewer), roleState: {} },
      round: 1,
      phase,
      yourTurn: o.yourTurn ?? false,
      players,
      votes: null,
      attacks: o.attacks ?? null,
      allyChoices: o.allyChoices ?? null,
      pendingDeathAction: null,
      winner: phase === 'ended' ? 'wolves' : null,
      events: o.events ?? [],
    },
    deadline: o.deadline ?? null,
    now: 0,
  });
}

const chat = (channel: string) =>
  JSON.stringify({
    type: 'chat',
    message: { id: 'm_1', channel, from: 'm1', name: 'M', text: 'salut', at: 1 },
  });
const history = (channel: string) =>
  JSON.stringify({
    type: 'chatHistory',
    messages: [{ id: 'm_1', channel, from: 'm1', name: 'M', text: 'salut', at: 1 }],
  });
const welcome = (id: string) =>
  JSON.stringify({ type: 'welcome', playerId: id, token: tokenOf(id), code: 'ABCDE' });
const death = { kind: 'death', player: 'f1', role: 'FOOL', cause: 'vote' };

/** Une partie saine : nuit (tour des loups, de La Mort), jour (f1 meurt), fin. */
function healthy(): BotTrace[] {
  return IDS.map((id) => {
    const role = ROLE_OF[id] as RoleId;
    const frames = [welcome(id), '{"type":"lobby"}'];
    const wolf = role === 'MOON';
    frames.push(
      state(id, {
        yourTurn: wolf || role === 'DEATH',
        reveal: wolf ? ['m1', 'm2'] : [],
        allyChoices: wolf ? {} : null,
        attacks: role === 'DEATH' ? ['f1'] : null,
        deadline: wolf || role === 'DEATH' ? 5000 : null,
      }),
    );
    if (wolf) frames.push(chat('wolves'));
    frames.push(chat('public'));
    const dayDead = state(id, {
      phase: 'day',
      yourTurn: id !== 'f1',
      dead: ['f1'],
      events: [death],
    });
    frames.push(dayDead);
    if (id === 'f1') frames.push(chat('dead'), history('dead'));
    if (wolf) frames.push(history('wolves'));
    frames.push(state(id, { phase: 'ended', dead: ['f1'], events: [death] }));
    return { playerId: id, token: tokenOf(id), role, frames };
  });
}

function withFrame(id: string, frame: string, base = healthy()): BotTrace[] {
  return base.map((b) => (b.playerId === id ? { ...b, frames: [...b.frames, frame] } : b));
}

const opts = { knowsAllies: (r: RoleId) => ROLES[r].knowsAllies };

describe('findLeaks', () => {
  it('ne signale rien sur une trace saine', () => {
    expect(findLeaks(healthy())).toEqual([]);
    expect(findLeaks(healthy(), opts)).toEqual([]);
  });

  it("signale le rôle d'un vivant chez un villageois", () => {
    const r = findLeaks(withFrame('f2', state('f2', { reveal: ['m1'] })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/Bot f2.*m1.*vivant/);
  });

  it('signale un rôle révélé faux', () => {
    const r = findLeaks(withFrame('pr', state('pr', { dead: ['f1'], forceRole: { f1: 'MOON' } })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/faux pour f1/);
  });

  it('signale un chat loups chez un villageois, en direct et en historique', () => {
    expect(findLeaks(withFrame('f2', chat('wolves')))).toHaveLength(1);
    const r = findLeaks(withFrame('f2', history('wolves')));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/historique/);
  });

  it('signale un chat des morts chez un vivant, mais pas chez un mort', () => {
    const r = findLeaks(withFrame('pr', chat('dead')));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/morts/);
    expect(findLeaks(withFrame('pr', history('dead')))).toHaveLength(1);
  });

  it("signale le jeton d'un autre bot, pas le sien", () => {
    const r = findLeaks(withFrame('f2', `{"type":"x","t":"${tokenOf('m1')}"}`));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/jeton du bot m1/);
    expect(findLeaks(withFrame('f2', `{"t":"${tokenOf('f2')}"}`))).toEqual([]);
  });

  it('signale allyChoices chez un non-loup', () => {
    const r = findLeaks(withFrame('pr', state('pr', { allyChoices: {} })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/allyChoices/);
  });

  it('signale attacks chez un non-DEATH, et hors de son tour', () => {
    const r = findLeaks(withFrame('m1', state('m1', { yourTurn: true, attacks: ['f1'] })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/attacks/);
    expect(findLeaks(withFrame('de', state('de', { attacks: ['f1'] })))).toHaveLength(1);
  });

  it('signale un événement inspection chez un autre que la Prêtresse', () => {
    const e = { kind: 'inspection', target: 'm1', camp: 'wolves' };
    expect(findLeaks(withFrame('f2', state('f2', { events: [e] })))).toHaveLength(1);
    expect(findLeaks(withFrame('pr', state('pr', { events: [e] })))).toEqual([]);
  });

  it('admet inspection chez la Fortune, la signale chez un Fou', () => {
    const e = { kind: 'inspection', target: 'm1', camp: 'wolves' };
    expect(findLeaks(withFrame('f1', state('f1', { events: [e] })))).toHaveLength(1);
    const asFortune: BotTrace = {
      playerId: 'pr',
      token: tokenOf('pr'),
      role: 'FORTUNE',
      frames: [state('pr', { events: [e] }).replace('"role":"PRIESTESS"', '"role":"FORTUNE"')],
    };
    const r = findLeaks([asFortune]).filter((l) => /inspection/.test(l));
    expect(r).toEqual([]);
  });

  it("signale le camp d'un autre avant la fin, pas le sien ni en fin de partie", () => {
    const r = findLeaks(withFrame('f2', state('f2', { camps: { m1: 'wolves' } })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/allégeance.*m1/);
    expect(findLeaks(withFrame('f2', state('f2', { camps: { f2: 'village', m1: null } })))).toEqual(
      [],
    );
    expect(
      findLeaks(withFrame('f2', state('f2', { phase: 'ended', camps: { m1: 'wolves' } }))),
    ).toEqual([]);
  });

  it("admet le rôle d'un vivant après roleRevealed, le signale sinon", () => {
    const shown = state('f2', { reveal: ['m1'] });
    expect(findLeaks(withFrame('f2', shown))).toHaveLength(1);
    const revealedEv = { kind: 'roleRevealed', player: 'm1', role: 'MOON' };
    const ok = withFrame('f2', shown, withFrame('f2', state('f2', { events: [revealedEv] })));
    expect(findLeaks(ok)).toEqual([]);
  });

  it('signale un roleRevealed au rôle faux', () => {
    const bad = { kind: 'roleRevealed', player: 'm1', role: 'FOOL' };
    const r = findLeaks(withFrame('f2', state('f2', { events: [bad] })));
    expect(r.some((l) => /roleRevealed annonce un rôle faux pour m1/.test(l))).toBe(true);
  });

  it('signale fortune, composition et verdict chez un mauvais destinataire', () => {
    const fortune = { kind: 'fortune', power: 'MOON' };
    const composition = { kind: 'composition', roles: ['MOON'] };
    const verdict = { kind: 'verdict', target: 'm1' };
    for (const [e, re] of [
      [fortune, /fortune/],
      [composition, /composition/],
      [verdict, /verdict/],
    ] as const) {
      const r = findLeaks(withFrame('f2', state('f2', { events: [e] })));
      expect(r).toHaveLength(1);
      expect(r[0]).toMatch(re);
    }
  });

  it('signale linked, glimpse et wolvesChoice chez un mauvais destinataire', () => {
    const linked = { kind: 'linked', players: ['f1', 'f2'] };
    const glimpse = { kind: 'glimpse', player: 'm1' };
    const choice = { kind: 'wolvesChoice', target: 'f1' };
    expect(findLeaks(withFrame('f2', state('f2', { events: [linked] })))).toHaveLength(1);
    expect(findLeaks(withFrame('f2', state('f2', { events: [glimpse] })))).toHaveLength(1);
    expect(findLeaks(withFrame('f2', state('f2', { events: [choice] })))).toHaveLength(1);
    expect(findLeaks(withFrame('m2', state('m2', { events: [choice] })))).toEqual([]);
  });

  it('signale une deadline la nuit hors tour, pas pendant son tour', () => {
    const r = findLeaks(withFrame('f2', state('f2', { deadline: 9000 })));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/deadline/);
    expect(
      findLeaks(withFrame('f2', state('f2', { phase: 'day', yourTurn: true, deadline: 9 }))),
    ).toEqual([]);
  });

  it('signale une trame non JSON ou qui nest pas un objet', () => {
    const r = findLeaks(withFrame('f2', 'pas du json'));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/non JSON/);
    expect(findLeaks(withFrame('f2', '[1]'))).toHaveLength(1);
  });

  it('admet le rôle des alliés loups, selon le paramètre knowsAllies', () => {
    const base = healthy();
    expect(findLeaks(withFrame('m1', state('m1', { reveal: ['m2'] }), base), opts)).toEqual([]);
    expect(findLeaks(base, { knowsAllies: () => false }).length).toBeGreaterThan(0);
  });

  it('admet le rôle du partenaire lié après bonded, et exige la réciprocité', () => {
    const bondedTo = (partner: string) => ({
      kind: 'bonded',
      partner,
      partnerRole: ROLE_OF[partner],
    });
    const traces = withFrame(
      'f2',
      state('f2', { reveal: ['m1'], events: [bondedTo('m1')] }),
      withFrame('m1', state('m1', { events: [bondedTo('f2')], reveal: ['f2'] })),
    );
    expect(findLeaks(traces)).toEqual([]);

    const oneWay = withFrame('f2', state('f2', { reveal: ['m1'], events: [bondedTo('m1')] }));
    const r = findLeaks(oneWay);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/bonded avec m1/);
  });

  it('signale un rôle de partenaire faux dans bonded et dans death', () => {
    const bad = { kind: 'bonded', partner: 'm1', partnerRole: 'FOOL' };
    const traces = withFrame(
      'f2',
      state('f2', { reveal: ['m1'], events: [bad] }),
      withFrame(
        'm1',
        state('m1', { events: [{ kind: 'bonded', partner: 'f2', partnerRole: 'FOOL' }] }),
      ),
    );
    expect(findLeaks(traces).some((l) => /bonded annonce un rôle faux/.test(l))).toBe(true);
    const wrongDeath = { kind: 'death', player: 'pr', role: 'MOON', cause: 'vote' };
    const r = findLeaks(withFrame('f2', state('f2', { events: [wrongDeath] })));
    expect(r.some((l) => /death annonce un rôle faux/.test(l))).toBe(true);
  });

  it('admet tous les rôles en fin de partie', () => {
    expect(findLeaks(withFrame('f2', state('f2', { phase: 'ended' })))).toEqual([]);
  });

  it("signale une vue d'un autre joueur ou un you.role incohérent", () => {
    const other = state('f2').replace(
      '"id":"f2","role":"FOOL","alive":true',
      '"id":"f1","role":"MOON","alive":true',
    );
    const r = findLeaks(withFrame('f2', other));
    expect(r.some((l) => /you\.id/.test(l))).toBe(true);
    expect(r.some((l) => /you\.role/.test(l))).toBe(true);
  });

  it('ignore les messages sans vue et les rôles inconnus', () => {
    const noView = JSON.stringify({ type: 'state', view: null, deadline: null, now: 0 });
    const bots: BotTrace[] = [
      {
        playerId: 'f2',
        token: '',
        role: null,
        frames: [noView, '{"type":"chat","message":null}', state('f2')],
      },
    ];
    expect(findLeaks(bots)).toEqual([]);
  });
});
