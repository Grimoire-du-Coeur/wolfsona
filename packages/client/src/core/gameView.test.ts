import { describe, expect, it } from 'vitest';
import {
  actionChoice,
  actionState,
  announcementsFor,
  countdownThreshold,
  describeChoice,
  formatAnnouncement,
  freshEventStart,
  isChatError,
  nightDeaths,
  nightRevivals,
  ownCamp,
  ownVote,
  pendingChoiceOf,
  phaseSignature,
  phaseTitle,
  playerRows,
  potionState,
  powerStatus,
  readOnlyReason,
  SOLO_WINNER_ROLES,
  soloWinner,
  spokenEvents,
  themeOf,
  voteTally,
} from './gameView.js';
import { makeLobby, makeView, stateWith, viewAs } from './fixtures.js';

const six = [
  { id: 'p1', alive: true, role: 'MOON' as const, camp: null },
  { id: 'p2', alive: true, role: 'MOON' as const, camp: null },
  { id: 'p3', alive: true, role: null, camp: null },
  { id: 'p4', alive: false, role: 'DEATH' as const, camp: null },
  { id: 'p5', alive: true, role: null, camp: null },
];

describe('themeOf', () => {
  it('suit le dernier phaseStarted', () => {
    const events = [
      { kind: 'phaseStarted', phase: 'night', round: 1 },
      { kind: 'phaseStarted', phase: 'day', round: 1 },
    ] as const;
    expect(themeOf(makeView({ phase: 'deathTriggers', events }))).toBe('day');
    expect(themeOf(makeView({ phase: 'night', events: [events[0]] }))).toBe('night');
  });
  it('sans événement : le jour est clair, le reste est sombre', () => {
    expect(themeOf(makeView({ phase: 'day' }))).toBe('day');
    expect(themeOf(makeView({ phase: 'night' }))).toBe('night');
    expect(themeOf(makeView({ phase: 'ended' }))).toBe('night');
  });
});

describe('annonces', () => {
  const night = makeView({ phase: 'night', round: 1, yourTurn: false });
  it('rien à la première vue', () => {
    expect(announcementsFor(null, night)).toEqual([]);
  });
  it('phase, tour et mort', () => {
    const day = makeView({ phase: 'day', round: 1, yourTurn: true });
    expect(announcementsFor(night, day)).toEqual([
      { kind: 'phase', phase: 'day', round: 1 },
      { kind: 'turn' },
    ]);
    expect(announcementsFor(day, day)).toEqual([]);
    const dead = makeView({ ...day, you: { ...day.you, alive: false }, yourTurn: false });
    expect(announcementsFor(day, dead)).toEqual([{ kind: 'death' }]);
  });
  it('phrases traduites', () => {
    expect(formatAnnouncement('fr', { kind: 'phase', phase: 'night', round: 2 })).toBe('Nuit 2');
    expect(formatAnnouncement('en', { kind: 'phase', phase: 'ended', round: 2 })).toBe('Game over');
    expect(formatAnnouncement('fr', { kind: 'turn' })).toBe('C’est ton tour');
    expect(formatAnnouncement('en', { kind: 'death' })).toContain('dead');
    expect(phaseTitle('fr', 'day', 3)).toBe('Jour 3');
    expect(phaseSignature(night)).toBe('night:1');
  });
});

describe('événements nouveaux', () => {
  it('freshEventStart', () => {
    expect(freshEventStart(null, 4)).toBe(4);
    expect(freshEventStart(2, 5)).toBe(2);
    expect(freshEventStart(5, 5)).toBe(5);
    expect(freshEventStart(5, 3)).toBe(3);
  });
  it('spokenEvents écarte les débuts de phase', () => {
    const events = [
      { kind: 'noElimination' },
      { kind: 'phaseStarted', phase: 'night', round: 2 },
      { kind: 'glimpse', player: 'p2' },
    ] as const;
    expect(spokenEvents(events, 0)).toEqual([events[0], events[2]]);
    expect(spokenEvents(events, 2)).toEqual([events[2]]);
  });
});

describe('countdownThreshold', () => {
  it('seuils 30 s, 10 s, fin', () => {
    expect(countdownThreshold(60_000)).toBeNull();
    expect(countdownThreshold(30_000)).toBe(30);
    expect(countdownThreshold(10_001)).toBe(30);
    expect(countdownThreshold(10_000)).toBe(10);
    expect(countdownThreshold(0)).toBe(0);
  });
});

describe('playerRows', () => {
  const lobby = makeLobby({
    players: [
      { id: 'p1', name: 'Alice', connected: true, isHost: true },
      { id: 'p2', name: 'Bob', connected: false, isHost: false },
      { id: 'p4', name: 'Dan', connected: true, isHost: false },
    ],
  });
  const state = stateWith({ lobby });
  it('alliés, amoureux, morts, inconnus', () => {
    const view = viewAs('MOON', {
      players: six,
      events: [{ kind: 'bonded', partner: 'p3', partnerRole: 'FOOL' }],
    });
    const rows = playerRows(state, view);
    expect(rows.map((r) => r.relation)).toEqual([null, 'ally', 'lover', null, null]);
    expect(rows[0]).toMatchObject({ name: 'Alice', isSelf: true, isHost: true, connected: true });
    expect(rows[1]).toMatchObject({ name: 'Bob', connected: false });
    expect(rows[3]).toMatchObject({ alive: false, role: 'DEATH' });
    expect(rows[4]?.name).toBe('un joueur inconnu');
  });
  it('un joueur au rôle public n’est pas un allié, un loup allié l’est toujours', () => {
    const view = viewAs('MOON', {
      players: six,
      events: [{ kind: 'roleRevealed', player: 'p5', role: 'EMPEROR' }],
    });
    const players = view.players.map((p) =>
      p.id === 'p5' ? { ...p, role: 'EMPEROR' as const } : p,
    );
    const rows = playerRows(state, { ...view, players });
    expect(rows.map((r) => r.relation)).toEqual([null, 'ally', null, null, null]);
  });
  it('liés par soi : amoureux même sans rôle révélé ; fin de partie : plus d’alliés', () => {
    const view = viewAs('LOVERS', {
      players: six,
      events: [{ kind: 'linked', players: ['p3', 'p5'] }],
    });
    expect(playerRows(state, view).map((r) => r.relation)).toEqual([
      null,
      'ally',
      'lover',
      null,
      'lover',
    ]);
    const ended = makeView({ phase: 'ended', players: six });
    expect(playerRows(state, ended).every((r) => r.relation === null || r.isSelf)).toBe(true);
  });
});

describe('votes', () => {
  const players = [
    { id: 'p1', alive: true, role: null, camp: null },
    { id: 'p2', alive: true, role: null, camp: null },
    { id: 'p3', alive: true, role: null, camp: null },
    { id: 'p4', alive: true, role: null, camp: null },
    { id: 'p5', alive: false, role: null, camp: null },
  ];
  it('null hors du jour', () => {
    expect(voteTally(makeView({ votes: null }))).toBeNull();
    expect(ownVote(makeView({ votes: null }))).toBeUndefined();
  });
  it('décompte, blancs, absents', () => {
    const view = makeView({ players, votes: { p1: 'p3', p2: 'p3', p3: null, p5: 'p1' } });
    expect(voteTally(view)).toEqual({
      rows: [
        { target: 'p3', count: 2, voters: ['p1', 'p2'], weighted: 2, doubleVoters: [] },
        { target: 'p1', count: 1, voters: ['p5'], weighted: 1, doubleVoters: [] },
      ],
      blanks: ['p3'],
      pending: ['p4'],
    });
    expect(ownVote(view)).toBe('p3');
    expect(ownVote(makeView({ votes: { p1: null } }))).toBeNull();
    expect(ownVote(makeView({ votes: {} }))).toBeUndefined();
  });
});

describe('potions', () => {
  it('lues dans roleState et attacks', () => {
    expect(
      potionState(
        viewAs('DEATH', { you: { id: 'p1', role: 'DEATH', alive: true, roleState: {} } }),
      ),
    ).toEqual({
      healSpent: false,
      poisonSpent: false,
      victimsToSave: false,
    });
    const spent = viewAs('DEATH', {
      attacks: ['p2'],
      you: {
        id: 'p1',
        role: 'DEATH',
        alive: true,
        roleState: { healUsed: true, poisonUsed: true },
      },
    });
    expect(potionState(spent)).toEqual({ healSpent: true, poisonSpent: true, victimsToSave: true });
  });
});

describe('describeChoice et pendingChoiceOf', () => {
  const lobby = makeLobby();
  it('cibles, options, rien', () => {
    expect(describeChoice('fr', lobby, { targets: ['p2'], options: ['save', 'x'] })).toBe(
      'Bob, Sauver la victime des loups',
    );
    expect(describeChoice('en', lobby, { targets: ['zz'], options: [] })).toBe('an unknown player');
    expect(describeChoice('fr', null, { targets: [], options: [] })).toBe('Aucun choix');
  });
  it('mémorise manche et phase', () => {
    const view = makeView({ round: 3, phase: 'night' });
    expect(pendingChoiceOf('night', ['p2'], [], 'r1', view)).toEqual({
      kind: 'night',
      targets: ['p2'],
      options: [],
      ref: 'r1',
      round: 3,
      phase: 'night',
    });
  });
});

describe('actionChoice', () => {
  it('extrait cibles et options de chaque action', () => {
    expect(actionChoice({ kind: 'vote', target: 'p2' })).toEqual({ targets: ['p2'], options: [] });
    expect(actionChoice({ kind: 'vote', target: null })).toEqual({ targets: [], options: [] });
    expect(actionChoice({ kind: 'night', targets: ['p2'], options: ['save'] })).toEqual({
      targets: ['p2'],
      options: ['save'],
    });
    expect(actionChoice({ kind: 'night', targets: [] })).toEqual({ targets: [], options: [] });
    expect(actionChoice({ kind: 'day', targets: [], options: ['annul'] })).toEqual({
      targets: [],
      options: ['annul'],
    });
    expect(actionChoice({ kind: 'deathAction', targets: ['p3'] })).toEqual({
      targets: ['p3'],
      options: [],
    });
  });
});

describe('actionState', () => {
  it('invite quand c’est le tour', () => {
    expect(actionState(viewAs('MOON', { phase: 'night', yourTurn: true })).kind).toBe('prompt');
    expect(actionState(makeView({ phase: 'day', yourTurn: true })).kind).toBe('prompt');
  });
  it('nouveau rôle de nuit : invite ; Empereur la nuit : endormi', () => {
    expect(actionState(viewAs('MAGICIAN', { phase: 'night', yourTurn: true })).kind).toBe('prompt');
    expect(actionState(viewAs('EMPEROR', { phase: 'night', yourTurn: false }))).toEqual({
      kind: 'asleep',
    });
  });
  it('dernier souffle : attente des autres ; le tireur a son invite', () => {
    expect(
      actionState(makeView({ phase: 'deathTriggers', yourTurn: false, pendingDeathAction: 'p3' })),
    ).toEqual({ kind: 'deathWait', who: 'p3' });
    expect(
      actionState(
        viewAs('TOWER', { phase: 'deathTriggers', yourTurn: true, pendingDeathAction: 'p1' }),
      ).kind,
    ).toBe('prompt');
  });
  it('mort, endormi, attente', () => {
    const dead = makeView({
      phase: 'day',
      yourTurn: false,
      you: { id: 'p1', role: 'FOOL', alive: false, roleState: {} },
    });
    expect(actionState(dead)).toEqual({ kind: 'spectator' });
    expect(actionState(viewAs('FOOL', { phase: 'night', yourTurn: false }))).toEqual({
      kind: 'asleep',
    });
    expect(actionState(viewAs('MOON', { phase: 'night', yourTurn: false }))).toEqual({
      kind: 'wait',
    });
    expect(actionState(makeView({ phase: 'deathTriggers', yourTurn: false }))).toEqual({
      kind: 'wait',
    });
  });
});

describe('erreurs et saisie', () => {
  it('isChatError', () => {
    expect(isChatError('CHAT_CLOSED')).toBe(true);
    expect(isChatError('TEXT_INVALID')).toBe(true);
    expect(isChatError('INVALID_TARGET')).toBe(false);
  });
  it('readOnlyReason', () => {
    const dead = { you: { id: 'p1', role: 'FOOL' as const, alive: false, roleState: {} } };
    expect(readOnlyReason(makeView({ phase: 'night' }), 'public')).toBe('chat.nightClosed');
    expect(readOnlyReason(makeView({ phase: 'day' }), 'public')).toBe('chat.readOnly');
    expect(readOnlyReason(makeView({ phase: 'day', ...dead }), 'public')).toBe(
      'chat.deadCannotWrite',
    );
    expect(readOnlyReason(makeView({ phase: 'ended', ...dead }), 'public')).toBe('chat.readOnly');
    expect(readOnlyReason(makeView({ phase: 'day' }), 'wolves')).toBe('chat.wolvesNightOnly');
    expect(readOnlyReason(makeView({ phase: 'night' }), 'wolves')).toBe('chat.readOnly');
    expect(readOnlyReason(makeView({ phase: 'night' }), 'dead')).toBe('chat.deadOnly');
    expect(readOnlyReason(makeView({ phase: 'night', ...dead }), 'dead')).toBe('chat.readOnly');
    expect(readOnlyReason(null, 'public')).toBe('chat.readOnly');
  });
});

describe('nightDeaths', () => {
  const night = (round: number) => ({ kind: 'phaseStarted', phase: 'night', round }) as const;
  const day = (round: number) => ({ kind: 'phaseStarted', phase: 'day', round }) as const;
  const death = (player: string, cause: 'night' | 'vote' = 'night') =>
    ({ kind: 'death', player, role: 'MOON', cause }) as const;

  it('null hors du jour', () => {
    expect(nightDeaths(makeView({ phase: 'night', events: [night(1)] }))).toBeNull();
    expect(nightDeaths(makeView({ phase: 'ended', events: [] }))).toBeNull();
  });
  it('nuit sans mort', () => {
    expect(nightDeaths(makeView({ phase: 'day', events: [night(1), day(1)] }))).toEqual([]);
  });
  it('plusieurs morts, avec rôle et cause des événements', () => {
    const view = makeView({
      phase: 'day',
      events: [night(1), death('p2'), death('p3'), day(1)],
    });
    expect(nightDeaths(view)).toEqual([
      { player: 'p2', role: 'MOON', cause: 'night' },
      { player: 'p3', role: 'MOON', cause: 'night' },
    ]);
  });
  it('reprise en cours de jour : ne compte pas les morts du vote', () => {
    const view = makeView({
      phase: 'day',
      events: [night(1), death('p2'), day(1), death('p3', 'vote')],
    });
    expect(nightDeaths(view)).toEqual([{ player: 'p2', role: 'MOON', cause: 'night' }]);
  });
  it('manche 2 : ne reprend pas les morts de la manche 1', () => {
    const view = makeView({
      round: 2,
      phase: 'day',
      events: [night(1), death('p2'), day(1), night(2), day(2)],
    });
    expect(nightDeaths(view)).toEqual([]);
  });
  it('sans début de nuit ni de jour dans les événements : lit tout', () => {
    expect(nightDeaths(makeView({ phase: 'day', events: [death('p2')] }))).toEqual([
      { player: 'p2', role: 'MOON', cause: 'night' },
    ]);
  });
});

describe('playerRows : publics, convertis, ressuscités', () => {
  const state = stateWith({ lobby: makeLobby() });
  const emperor = {
    id: 'p2',
    alive: true,
    role: 'EMPEROR' as const,
    camp: null,
  };
  it('un joueur au rôle public n’est pas un allié', () => {
    const view = viewAs('MOON', {
      players: [
        { id: 'p1', alive: true, role: 'MOON', camp: 'wolves' },
        emperor,
        { id: 'p3', alive: true, role: 'MOON', camp: null },
      ],
      events: [{ kind: 'roleRevealed', player: 'p2', role: 'EMPEROR' }],
    });
    const rows = playerRows(state, view);
    expect(rows[1]).toMatchObject({ relation: null, isPublic: true, camp: 'village' });
    expect(rows[2]).toMatchObject({ relation: 'ally', isPublic: false, camp: 'wolves' });
    expect(rows[0]).toMatchObject({ isPublic: false, converted: false });
  });
  it('converti : camp de la vue différent du camp du rôle', () => {
    const view = viewAs('FOOL', {
      players: [
        { id: 'p1', alive: true, role: 'FOOL', camp: 'wolves' },
        { id: 'p2', alive: true, role: null, camp: null },
      ],
    });
    const rows = playerRows(state, view);
    expect(rows[0]).toMatchObject({ camp: 'wolves', converted: true });
    expect(rows[1]).toMatchObject({ camp: null, converted: false, role: null });
  });
  it('ressuscité : vivant avec un événement revived ; mort : non', () => {
    const view = makeView({
      players: [
        { id: 'p1', alive: true, role: 'FOOL', camp: 'village' },
        { id: 'p2', alive: true, role: 'MOON', camp: null },
        { id: 'p3', alive: false, role: 'MOON', camp: null },
      ],
      events: [
        { kind: 'revived', player: 'p2' },
        { kind: 'revived', player: 'p3' },
      ],
    });
    expect(playerRows(state, view).map((r) => r.revived)).toEqual([false, true, false]);
  });
});

describe('voteTally pondéré', () => {
  const votes = { p1: 'p3', p2: 'p4', p4: 'p4' };
  const mk = (emperorRole: 'EMPEROR' | null) =>
    makeView({
      players: [
        { id: 'p1', alive: true, role: emperorRole, camp: null },
        { id: 'p2', alive: true, role: null, camp: null },
        { id: 'p3', alive: true, role: null, camp: null },
        { id: 'p4', alive: true, role: 'FOOL', camp: null },
      ],
      votes,
    });
  it('Empereur révélé : poids 2', () => {
    const tally = voteTally(mk('EMPEROR'));
    expect(tally?.rows[0]).toMatchObject({ target: 'p4', count: 2, weighted: 2 });
    const rows = voteTally(
      makeView({
        players: mk('EMPEROR').players,
        votes: { p1: 'p3', p2: 'p4' },
      }),
    )?.rows;
    expect(rows?.[0]).toMatchObject({ target: 'p3', count: 1, weighted: 2, doubleVoters: ['p1'] });
    expect(rows?.[1]).toMatchObject({ target: 'p4', weighted: 1, doubleVoters: [] });
  });
  it('Empereur non révélé : poids 1', () => {
    const rows = voteTally(
      makeView({ players: mk(null).players, votes: { p1: 'p3', p2: 'p4' } }),
    )?.rows;
    expect(rows?.map((r) => r.weighted)).toEqual([1, 1]);
    expect(rows?.every((r) => r.doubleVoters.length === 0)).toBe(true);
  });
});

describe('powerStatus', () => {
  const as = (
    role: 'HIEROPHANT' | 'TEMPERANCE' | 'DEATH' | 'FOOL' | 'JUDGEMENT',
    roleState = {},
    round = 2,
  ) => viewAs(role, { round, you: { id: 'p1', role, alive: true, roleState } });
  it('ready / spent selon la clé du rôle', () => {
    expect(powerStatus(as('HIEROPHANT'))).toBe('ready');
    expect(powerStatus(as('HIEROPHANT', { conversionUsed: true }))).toBe('spent');
    expect(powerStatus(as('JUDGEMENT', { revivalUsed: true }))).toBe('spent');
    expect(powerStatus(viewAs('CHARIOT', {}))).toBe('ready');
    expect(
      powerStatus(
        viewAs('STRENGTH', {
          you: { id: 'p1', role: 'STRENGTH', alive: true, roleState: { resisted: true } },
        }),
      ),
    ).toBe('spent');
  });
  it('Tempérance : ready, declared (manche courante), spent', () => {
    expect(powerStatus(as('TEMPERANCE'))).toBe('ready');
    expect(powerStatus(as('TEMPERANCE', { annulUsed: false, annulRound: 2 }))).toBe('declared');
    expect(powerStatus(as('TEMPERANCE', { annulRound: 1 }))).toBe('ready');
    expect(powerStatus(as('TEMPERANCE', { annulUsed: true, annulRound: 2 }))).toBe('spent');
  });
  it('null sans ressource, et pour La Mort', () => {
    expect(powerStatus(as('FOOL'))).toBeNull();
    expect(powerStatus(as('DEATH', { healUsed: true }))).toBeNull();
  });
});

describe('ownCamp', () => {
  it('camp de soi dans la vue', () => {
    const view = makeView({ players: [{ id: 'p1', alive: true, role: 'FOOL', camp: 'wolves' }] });
    expect(ownCamp(view)).toBe('wolves');
    expect(ownCamp(makeView({ players: [] }))).toBeNull();
  });
});

describe('soloWinner', () => {
  const players = [
    { id: 'p1', alive: true, role: 'HANGED_MAN' as const, camp: 'solo' as const },
    { id: 'p2', alive: false, role: 'DEVIL' as const, camp: 'solo' as const },
    { id: 'p3', alive: true, role: 'FOOL' as const, camp: 'village' as const },
  ];
  it('table des rôles solitaires', () => {
    expect(SOLO_WINNER_ROLES.hangedMan).toBe('HANGED_MAN');
    expect(SOLO_WINNER_ROLES.devil).toBe('DEVIL');
    expect(SOLO_WINNER_ROLES.village).toBeNull();
  });
  it('pendu, diable, village et partie en cours', () => {
    expect(soloWinner(makeView({ phase: 'ended', winner: 'hangedMan', players }))).toEqual({
      role: 'HANGED_MAN',
      players: ['p1'],
    });
    expect(soloWinner(makeView({ phase: 'ended', winner: 'devil', players }))).toEqual({
      role: 'DEVIL',
      players: ['p2'],
    });
    expect(soloWinner(makeView({ phase: 'ended', winner: 'village', players }))).toBeNull();
    expect(soloWinner(makeView({ winner: null, players }))).toBeNull();
  });
});

describe('nightRevivals', () => {
  const night = { kind: 'phaseStarted', phase: 'night', round: 1 } as const;
  const day = { kind: 'phaseStarted', phase: 'day', round: 1 } as const;
  it('null hors du jour', () => {
    expect(nightRevivals(makeView({ phase: 'night', events: [night] }))).toBeNull();
  });
  it('ressuscités de l’aube seulement', () => {
    const view = makeView({
      phase: 'day',
      events: [
        { kind: 'revived', player: 'p9' },
        night,
        { kind: 'death', player: 'p2', role: 'MOON', cause: 'night' },
        { kind: 'revived', player: 'p3' },
        day,
        { kind: 'revived', player: 'p4' },
      ],
    });
    expect(nightRevivals(view)).toEqual(['p3']);
    expect(nightDeaths(view)).toEqual([{ player: 'p2', role: 'MOON', cause: 'night' }]);
  });
});

describe('actionState : pouvoir épuisé', () => {
  it('la nuit, un pouvoir épuisé reste un prompt', () => {
    const view = viewAs('HIEROPHANT', {
      phase: 'night',
      yourTurn: true,
      you: { id: 'p1', role: 'HIEROPHANT', alive: true, roleState: { conversionUsed: true } },
    });
    expect(actionState(view).kind).toBe('prompt');
  });
});
