import { describe, expect, it } from 'vitest';
// Test d'intégration uniquement : le code du client, lui, n'importe jamais le moteur.
// eslint-disable-next-line no-restricted-imports
import { apply, createGameWithRoles, ROLE_IDS, viewFor } from '@wolfsona/shared';
import type { GameState } from '@wolfsona/shared';
import { makeView } from './fixtures.js';
import { parseServerMessage } from './parse.js';

const lobby = {
  type: 'lobby',
  code: 'ABCDE',
  status: 'lobby',
  hostId: 'p1',
  players: [{ id: 'p1', name: 'Alice', connected: true, isHost: true }],
  roles: null,
  minPlayers: 6,
  maxPlayers: 12,
};
const chatMessage = {
  id: 'm1',
  channel: 'public',
  from: 'p1',
  name: 'Alice',
  text: 'salut',
  at: 5,
};
const parse = (value: unknown) => parseServerMessage(JSON.stringify(value));

describe('parseServerMessage : trames valides', () => {
  it('welcome', () => {
    const message = { type: 'welcome', playerId: 'p1', token: 'jeton', code: 'ABCDE' };
    expect(parse(message)).toEqual(message);
  });

  it('lobby', () => {
    expect(parse(lobby)).toEqual(lobby);
  });

  it('lobby avec composition et bornes de la configuration', () => {
    const custom = { ...lobby, roles: ['FOOL', 'MOON'], minPlayers: 4, maxPlayers: 18 };
    expect(parse(custom)).toEqual(custom);
  });

  it('summary avec camp', () => {
    for (const camp of ['wolves', null]) {
      const view = makeView({ players: [{ id: 'p1', alive: false, role: 'FOOL', camp }] as never });
      expect(parse({ type: 'state', view, deadline: null, now: 1 })).toMatchObject({ view });
    }
  });

  it('gagnants hangedMan et devil', () => {
    for (const winner of ['hangedMan', 'devil']) {
      const view = makeView({ winner } as never);
      expect(parse({ type: 'state', view, deadline: null, now: 1 })).toMatchObject({ view });
    }
  });

  it('nouveaux événements', () => {
    const events = [
      { kind: 'revived', player: 'p2' },
      { kind: 'fortune', power: 'MOON' },
      { kind: 'attackSurvived', player: 'p2' },
      { kind: 'composition', roles: ['FOOL', 'MOON'] },
      { kind: 'verdict', player: 'p2', just: true, wolfVote: false },
      { kind: 'roleRevealed', player: 'p2', role: 'FOOL' },
      { kind: 'converted', camp: 'wolves' },
      { kind: 'sentenceLifted', player: 'p2' },
    ];
    const view = makeView({ events } as never);
    expect(parse({ type: 'state', view, deadline: null, now: 1 })).toMatchObject({ view });
  });

  it('state, avec échéance ou sans', () => {
    const view = makeView({
      votes: { p1: 'p2', p2: null },
      attacks: ['p2'],
      allyChoices: { p4: { targets: ['p2'], options: [] } },
      pendingDeathAction: 'p3',
      winner: 'village',
      players: [
        { id: 'p1', alive: true, role: 'FOOL', camp: 'village' },
        { id: 'p2', alive: true, role: null, camp: null },
      ],
      events: [
        { kind: 'phaseStarted', phase: 'night', round: 1 },
        { kind: 'death', player: 'p2', role: 'MOON', cause: 'vote' },
        { kind: 'noElimination' },
        { kind: 'inspection', target: 'p2', camp: 'wolves' },
        { kind: 'linked', players: ['p1', 'p2'] },
        { kind: 'bonded', partner: 'p2', partnerRole: 'LOVERS' },
        { kind: 'glimpse', player: 'p3' },
        { kind: 'wolvesChoice', target: null },
        { kind: 'wolvesChoice', target: 'p2' },
        { kind: 'revived', player: 'p3' },
        { kind: 'fortune', power: 'SUN' },
        { kind: 'attackSurvived', player: 'p1' },
        { kind: 'composition', roles: ['FOOL', 'MOON', 'FOOL'] },
        { kind: 'verdict', player: 'p2', just: true, wolfVote: false },
        { kind: 'roleRevealed', player: 'p2', role: 'EMPEROR' },
        { kind: 'converted', camp: 'wolves' },
        { kind: 'sentenceLifted', player: 'p2' },
        { kind: 'gameOver', winner: 'none' },
      ],
    });
    expect(parse({ type: 'state', view, deadline: 99, now: 10 })).toEqual({
      type: 'state',
      view,
      deadline: 99,
      now: 10,
    });
    expect(parse({ type: 'state', view: makeView(), deadline: null, now: 10 })).toMatchObject({
      deadline: null,
    });
  });

  it.each(['hangedMan', 'devil'] as const)('vainqueur %s', (winner) => {
    const view = makeView({ winner, events: [{ kind: 'gameOver', winner }] });
    expect(parse({ type: 'state', view, deadline: null, now: 1 })).toMatchObject({ view });
  });

  it('chat et chatHistory', () => {
    expect(parse({ type: 'chat', message: chatMessage })).toEqual({
      type: 'chat',
      message: chatMessage,
    });
    expect(parse({ type: 'chatHistory', messages: [chatMessage] })).toEqual({
      type: 'chatHistory',
      messages: [chatMessage],
    });
    expect(parse({ type: 'chatHistory', messages: [] })).toEqual({
      type: 'chatHistory',
      messages: [],
    });
  });

  it('error avec ou sans ref, closed', () => {
    expect(parse({ type: 'error', code: 'NAME_TAKEN' })).toEqual({
      type: 'error',
      code: 'NAME_TAKEN',
    });
    expect(parse({ type: 'error', code: 'INVALID_TARGET', ref: 'r1' })).toEqual({
      type: 'error',
      code: 'INVALID_TARGET',
      ref: 'r1',
    });
    expect(parse({ type: 'closed', code: 'KICKED' })).toEqual({ type: 'closed', code: 'KICKED' });
  });

  it('rabat un code d’erreur inconnu sur INTERNAL', () => {
    expect(parse({ type: 'error', code: 'NOUVEAU_CODE' })).toEqual({
      type: 'error',
      code: 'INTERNAL',
    });
    expect(parse({ type: 'closed', code: 'NOUVEAU_CODE' })).toEqual({
      type: 'closed',
      code: 'INTERNAL',
    });
  });
});

describe('parseServerMessage : trames ignorées sans exception', () => {
  const view = makeView();
  const cases: readonly [string, string][] = [
    ['JSON invalide', '{pas du json'],
    ['chaîne vide', ''],
    ['null', 'null'],
    ['tableau', '[]'],
    ['nombre', '3'],
    ['pong', '{"type":"pong"}'],
    ['type inconnu', '{"type":"inconnu"}'],
    ['sans type', '{}'],
    ['type mal typé', '{"type":3}'],
    ['welcome sans jeton', '{"type":"welcome","playerId":"p1","code":"A"}'],
    ['welcome mal typé', '{"type":"welcome","playerId":1,"token":"t","code":"A"}'],
    ['lobby statut inconnu', JSON.stringify({ ...lobby, status: 'x' })],
    ['lobby sans joueurs', JSON.stringify({ ...lobby, players: undefined })],
    ['lobby joueur invalide', JSON.stringify({ ...lobby, players: [{ id: 'p1' }] })],
    ['lobby sans bornes', JSON.stringify({ ...lobby, minPlayers: 'six' })],
    ['lobby sans roles', JSON.stringify({ ...lobby, roles: undefined })],
    ['lobby roles non tableau', JSON.stringify({ ...lobby, roles: 'FOOL' })],
    ['lobby roles inconnu', JSON.stringify({ ...lobby, roles: ['FOOL', 'DRAGON'] })],
    ['lobby roles élément non texte', JSON.stringify({ ...lobby, roles: [3] })],
    ['lobby sans code', JSON.stringify({ ...lobby, code: 4 })],
    ['state sans now', JSON.stringify({ type: 'state', view, deadline: null })],
    ['state échéance invalide', JSON.stringify({ type: 'state', view, deadline: 'x', now: 1 })],
    ['state sans vue', JSON.stringify({ type: 'state', deadline: null, now: 1 })],
    ['chat sans message', '{"type":"chat"}'],
    [
      'chat canal inconnu',
      JSON.stringify({ type: 'chat', message: { ...chatMessage, channel: 'x' } }),
    ],
    ['chatHistory non tableau', '{"type":"chatHistory","messages":3}'],
    ['chatHistory message invalide', '{"type":"chatHistory","messages":[{}]}'],
    ['error sans code', '{"type":"error"}'],
    ['error code non chaîne', '{"type":"error","code":4}'],
    ['error ref mal typé', '{"type":"error","code":"INTERNAL","ref":4}'],
    ['closed sans code', '{"type":"closed"}'],
  ];
  it.each(cases)('%s', (_name, raw) => {
    expect(parseServerMessage(raw)).toBeNull();
  });

  const badViews: readonly [string, Record<string, unknown>][] = [
    ['you absent', { you: null }],
    ['you.role inconnu', { you: { id: 'p1', role: 'DRAGON', alive: true, roleState: {} } }],
    ['you.alive mal typé', { you: { id: 'p1', role: 'FOOL', alive: 1, roleState: {} } }],
    ['round mal typé', { round: 'un' }],
    ['phase inconnue', { phase: 'aube' }],
    ['yourTurn mal typé', { yourTurn: 'oui' }],
    ['players non tableau', { players: {} }],
    ['joueur invalide', { players: [{ id: 'p1', alive: true, role: 'DRAGON', camp: null }] }],
    ['joueur non objet', { players: [3] }],
    ['camp invalide', { players: [{ id: 'p1', alive: true, role: null, camp: 'x' }] }],
    ['camp absent', { players: [{ id: 'p1', alive: true, role: null }] }],
    ['camp avec rôle invalide', { players: [{ id: 'p1', alive: true, role: 'X', camp: null }] }],
    ['vainqueur de fin inconnu', { events: [{ kind: 'gameOver', winner: 'dragon' }] }],
    ['events non tableau', { events: null }],
    ['événement inconnu', { events: [{ kind: 'inconnu' }] }],
    ['événement non objet', { events: [3] }],
    ['death mal formé', { events: [{ kind: 'death', player: 'p1', role: 'FOOL', cause: 'x' }] }],
    ['phaseStarted mal formé', { events: [{ kind: 'phaseStarted', phase: 'ended', round: 1 }] }],
    ['inspection mal formé', { events: [{ kind: 'inspection', target: 'p1', camp: 'x' }] }],
    ['linked mal formé', { events: [{ kind: 'linked', players: ['p1'] }] }],
    ['linked non tableau', { events: [{ kind: 'linked', players: 'p1' }] }],
    ['bonded mal formé', { events: [{ kind: 'bonded', partner: 'p1', partnerRole: 'X' }] }],
    ['glimpse mal formé', { events: [{ kind: 'glimpse' }] }],
    ['wolvesChoice mal formé', { events: [{ kind: 'wolvesChoice', target: 3 }] }],
    ['gameOver mal formé', { events: [{ kind: 'gameOver', winner: 'x' }] }],
    ['revived mal formé', { events: [{ kind: 'revived' }] }],
    ['fortune mal formé', { events: [{ kind: 'fortune', power: 'DRAGON' }] }],
    ['attackSurvived mal formé', { events: [{ kind: 'attackSurvived', player: 3 }] }],
    ['composition non tableau', { events: [{ kind: 'composition', roles: 'FOOL' }] }],
    ['composition rôle inconnu', { events: [{ kind: 'composition', roles: ['FOOL', 'X'] }] }],
    [
      'verdict just mal typé',
      { events: [{ kind: 'verdict', player: 'p1', just: 1, wolfVote: true }] },
    ],
    ['verdict sans just', { events: [{ kind: 'verdict', player: 'p1', wolfVote: true }] }],
    [
      'verdict wolfVote mal typé',
      { events: [{ kind: 'verdict', player: 'p1', just: true, wolfVote: 1 }] },
    ],
    ['verdict sans joueur', { events: [{ kind: 'verdict', just: true, wolfVote: true }] }],
    ['roleRevealed rôle inconnu', { events: [{ kind: 'roleRevealed', player: 'p1', role: 'X' }] }],
    ['roleRevealed sans joueur', { events: [{ kind: 'roleRevealed', role: 'FOOL' }] }],
    ['converted mal formé', { events: [{ kind: 'converted', camp: 'x' }] }],
    ['converted camp inconnu', { events: [{ kind: 'converted', camp: 'lovers' }] }],
    ['sentenceLifted mal formé', { events: [{ kind: 'sentenceLifted' }] }],
    ['sentenceLifted joueur nul', { events: [{ kind: 'sentenceLifted', player: null }] }],
    ['winner inconnu', { winner: 'tous' }],
    ['pendingDeathAction mal typé', { pendingDeathAction: 3 }],
    ['attacks mal typé', { attacks: [1] }],
    ['votes mal typés', { votes: { p1: 3 } }],
    ['votes non objet', { votes: [] }],
    ['allyChoices mal typés', { allyChoices: { p1: { targets: 'x', options: [] } } }],
    ['allyChoices non objet', { allyChoices: 'x' }],
  ];
  it.each(badViews)('vue : %s', (_name, patch) => {
    const message = { type: 'state', view: { ...view, ...patch }, deadline: null, now: 1 };
    expect(parse(message)).toBeNull();
  });
});

describe('parseServerMessage : vues réelles du moteur', () => {
  const rng = () => 0.5;
  const created = createGameWithRoles(ROLE_IDS.map((role, i) => ({ id: 'p' + String(i), role })));
  if (!created.ok) throw new Error(created.code);

  const assertParses = (state: GameState): number => {
    for (const { id } of state.players) {
      const view = viewFor(state, id);
      expect(view).not.toBeNull();
      const wire = JSON.parse(JSON.stringify(view)) as unknown;
      const message = parse({ type: 'state', view: wire, deadline: null, now: 0 });
      expect(message).toEqual({ type: 'state', view: wire, deadline: null, now: 0 });
    }
    return state.players.length;
  };

  it('accepte la vue initiale de chacun des 22 arcanes', () => {
    expect(assertParses(created.state)).toBe(ROLE_IDS.length);
  });

  it('accepte les vues tout au long d’une partie avancée par minuteurs', () => {
    let state = created.state;
    let steps = 0;
    for (let step = 0; step < 12; step += 1) {
      const result = apply(state, { type: 'timeout' }, rng);
      if (!result.ok) break;
      state = result.state;
      assertParses(state);
      steps += 1;
    }
    expect(steps).toBeGreaterThan(0);
  });
});
