import type { ServerMessage } from '@wolfsona/protocol';
import { describe, expect, it } from 'vitest';
import { lobbyMessage, makeChat, makeView, stateWith } from './fixtures.js';
import { initialState, reduce, type ClientEvent, type ClientState } from './store.js';

const msg = (message: ServerMessage, at = 1000): ClientEvent => ({ type: 'message', message, at });
const run = (state: ClientState, ...events: ClientEvent[]) => events.reduce(reduce, state);

describe('reduce', () => {
  it('rejoue welcome -> lobby -> state -> chat -> chatHistory -> error -> closed', () => {
    const start = initialState('fr');
    const frozen = structuredClone(start);
    let s = reduce(start, msg({ type: 'welcome', playerId: 'p1', token: 'tok', code: 'ABCDE' }));
    expect(s.connection).toBe('connected');
    expect(s.session).toEqual({ code: 'ABCDE', playerId: 'p1', token: 'tok' });

    s = reduce(s, msg(lobbyMessage()));
    expect(s.lobby?.players).toHaveLength(3);
    expect(s.lobby?.hostId).toBe('p1');

    const view = makeView();
    s = reduce(s, msg({ type: 'state', view, deadline: 5000, now: 1500 }, 1000));
    expect(s.view).toBe(view);
    expect(s.deadline).toBe(5000);
    expect(s.clockOffset).toBe(500);

    s = reduce(s, msg({ type: 'chat', message: makeChat('m1') }));
    s = reduce(s, msg({ type: 'chat', message: makeChat('m2') }));
    s = reduce(s, msg({ type: 'chat', message: makeChat('m1') }));
    expect(s.chat.map((m) => m.id)).toEqual(['m1', 'm2']);

    s = reduce(s, msg({ type: 'chatHistory', messages: [makeChat('m9')] }));
    expect(s.chat.map((m) => m.id)).toEqual(['m9']);

    s = reduce(s, msg({ type: 'error', code: 'NOT_YOUR_TURN', ref: 'r1' }));
    expect(s.lastError).toEqual({ code: 'NOT_YOUR_TURN', ref: 'r1' });
    s = reduce(s, msg({ type: 'error', code: 'WRONG_PHASE' }));
    expect(s.lastError).toEqual({ code: 'WRONG_PHASE' });

    s = reduce(s, msg({ type: 'closed', code: 'KICKED' }));
    expect(s.closedCode).toBe('KICKED');
    expect(s.connection).toBe('offline');
    expect(start).toEqual(frozen);
  });

  it('vide le chat quand chatHistory est vide (playAgain)', () => {
    const s = run(stateWith({ chat: [makeChat('a')] }), msg({ type: 'chatHistory', messages: [] }));
    expect(s.chat).toEqual([]);
  });

  it('le lobby retient la composition et les bornes reçues', () => {
    const none = reduce(stateWith({}), msg(lobbyMessage()));
    expect(none.lobby?.roles).toBeNull();
    const custom = lobbyMessage({ roles: ['FOOL', 'MOON'], minPlayers: 4, maxPlayers: 18 });
    const s = reduce(stateWith({}), msg(custom));
    expect(s.lobby?.roles).toEqual(['FOOL', 'MOON']);
    expect(s.lobby?.minPlayers).toBe(4);
    expect(s.lobby?.maxPlayers).toBe(18);
  });

  it('un lobby en attente après une partie remet view à null', () => {
    const playing = stateWith({ view: makeView(), deadline: 9, pendingChoice: null });
    const kept = reduce(playing, msg(lobbyMessage({ status: 'playing' })));
    expect(kept.view).not.toBeNull();
    const reset = reduce(playing, msg(lobbyMessage({ status: 'lobby' })));
    expect(reset.view).toBeNull();
    expect(reset.deadline).toBeNull();
    // Sans vue, le lobby ne touche à rien d'autre.
    expect(reduce(stateWith({}), msg(lobbyMessage())).view).toBeNull();
  });

  it('suit les événements de transport', () => {
    const s = initialState('en');
    expect(reduce(s, { type: 'open' }).connection).toBe('connected');
    expect(reduce(s, { type: 'reconnecting' }).connection).toBe('reconnecting');
    expect(reduce(stateWith({ connection: 'connected' }), { type: 'close' }).connection).toBe(
      'offline',
    );
  });

  it('welcome efface l’erreur et la fermeture précédentes', () => {
    const s = run(
      stateWith({ lastError: { code: 'INTERNAL' }, closedCode: 'INTERNAL' }),
      msg({ type: 'welcome', playerId: 'p1', token: 't', code: 'ABCDE' }),
    );
    expect(s.lastError).toBeNull();
    expect(s.closedCode).toBeNull();
  });

  it('BAD_TOKEN efface la session', () => {
    const s = run(
      stateWith({ session: { code: 'ABCDE', playerId: 'p1', token: 't' } }),
      msg({ type: 'error', code: 'BAD_TOKEN' }),
    );
    expect(s.session).toBeNull();
    expect(s.lastError?.code).toBe('BAD_TOKEN');
  });

  it('retourne au formulaire en gardant la langue et le code', () => {
    const s = reduce(stateWith({ locale: 'en', view: makeView(), chat: [makeChat('a')] }), {
      type: 'toForm',
      code: 'ABCDE',
    });
    expect(s).toEqual({ ...initialState('en'), prefillCode: 'ABCDE' });
    const bad = reduce(stateWith({ lastError: { code: 'BAD_TOKEN' } }), {
      type: 'toForm',
      code: 'X',
    });
    expect(bad.lastError?.code).toBe('BAD_TOKEN');
  });

  it('change la langue et efface l’erreur', () => {
    const s = run(stateWith({ lastError: { code: 'INTERNAL' } }), { type: 'clearError' });
    expect(s.lastError).toBeNull();
    expect(reduce(s, { type: 'setLocale', locale: 'en' }).locale).toBe('en');
  });
});

describe('pendingChoice (C2)', () => {
  const choice = {
    kind: 'night' as const,
    targets: ['p2'],
    options: [],
    ref: 'r1',
    round: 1,
    phase: 'night' as const,
  };
  const sent = (): ClientState => reduce(stateWith({}), { type: 'choiceSent', choice });
  const stateMsg = (overrides: Parameters<typeof makeView>[0]) =>
    msg({ type: 'state', view: makeView(overrides), deadline: null, now: 1 });

  it('survit tant que le tour, la manche et la phase sont les mêmes', () => {
    expect(
      reduce(sent(), stateMsg({ phase: 'night', round: 1, yourTurn: true })).pendingChoice,
    ).toBe(choice);
  });

  it('est effacé quand yourTurn retombe, ou quand manche ou phase changent', () => {
    expect(reduce(sent(), stateMsg({ phase: 'night', yourTurn: false })).pendingChoice).toBeNull();
    expect(reduce(sent(), stateMsg({ phase: 'night', round: 2 })).pendingChoice).toBeNull();
    expect(reduce(sent(), stateMsg({ phase: 'day' })).pendingChoice).toBeNull();
  });

  it('est effacé par l’erreur qui porte son ref, pas par une autre', () => {
    expect(
      reduce(sent(), msg({ type: 'error', code: 'INVALID_TARGET', ref: 'r1' })).pendingChoice,
    ).toBeNull();
    expect(
      reduce(sent(), msg({ type: 'error', code: 'INVALID_TARGET', ref: 'r2' })).pendingChoice,
    ).toBe(choice);
    expect(reduce(sent(), msg({ type: 'error', code: 'INTERNAL' })).pendingChoice).toBe(choice);
  });
});

describe('brouillon de composition', () => {
  const session = { code: 'ABCDE', playerId: 'p1', token: 't' };
  const base = () => stateWith({ session });
  const withLobby = (overrides: Parameters<typeof lobbyMessage>[0] = {}) =>
    run(base(), msg(lobbyMessage(overrides)));
  const drafted = (overrides: Parameters<typeof lobbyMessage>[0] = {}) =>
    reduce(withLobby(overrides), { type: 'draftSet', roles: ['FOOL', 'MOON'] });

  it('démarre à null et recopie roles du lobby', () => {
    expect(initialState().rolesDraft).toBeNull();
    expect(withLobby({ roles: ['FOOL'] }).lobby?.roles).toEqual(['FOOL']);
    expect(withLobby().lobby?.roles).toBeNull();
  });

  it('draftSet pose puis efface le brouillon', () => {
    const state = drafted();
    expect(state.rolesDraft).toEqual(['FOOL', 'MOON']);
    expect(reduce(state, { type: 'draftSet', roles: null }).rolesDraft).toBeNull();
  });

  it('un lobby aux roles identiques garde le brouillon', () => {
    expect(reduce(drafted(), msg(lobbyMessage())).rolesDraft).toEqual(['FOOL', 'MOON']);
    const chosen = drafted({ roles: ['FOOL', 'MOON'] });
    expect(reduce(chosen, msg(lobbyMessage({ roles: ['FOOL', 'MOON'] }))).rolesDraft).toEqual([
      'FOOL',
      'MOON',
    ]);
  });

  it('un lobby aux roles différents efface le brouillon', () => {
    expect(reduce(drafted(), msg(lobbyMessage({ roles: ['FOOL'] }))).rolesDraft).toBeNull();
    const chosen = drafted({ roles: ['FOOL', 'MOON'] });
    const other = lobbyMessage({ roles: ['FOOL', 'MAGICIAN'] });
    expect(reduce(chosen, msg(other)).rolesDraft).toBeNull();
    expect(reduce(chosen, msg(lobbyMessage({ roles: ['FOOL'] }))).rolesDraft).toBeNull();
    expect(reduce(chosen, msg(lobbyMessage({ roles: null }))).rolesDraft).toBeNull();
  });

  it('efface le brouillon quand la partie démarre', () => {
    expect(reduce(drafted(), msg(lobbyMessage({ status: 'playing' }))).rolesDraft).toBeNull();
  });

  it('efface le brouillon quand l’hôte n’est plus soi', () => {
    expect(reduce(drafted(), msg(lobbyMessage({ hostId: 'p2' }))).rolesDraft).toBeNull();
  });

  it('efface le brouillon sur toForm', () => {
    expect(reduce(drafted(), { type: 'toForm', code: null }).rolesDraft).toBeNull();
  });
});
