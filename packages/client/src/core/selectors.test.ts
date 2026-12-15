import { describe, expect, it } from 'vitest';
import type { RoleId } from '@wolfsona/shared';
import { defaultComposition } from './composition.js';
import { makeChat, makeLobby, makeView, stateWith, viewAs } from './fixtures.js';
import {
  alivePlayers,
  announcedComposition,
  canSend,
  canStart,
  chatChannels,
  chatOf,
  compositionGap,
  connectedCount,
  connectionNotice,
  deadPlayers,
  defaultChannel,
  hasUnsentDraft,
  isHost,
  missingPlayers,
  playerName,
  publicRoles,
  remainingMs,
  revealedRole,
  startBlock,
} from './selectors.js';
import type { LobbyInfo } from './store.js';

const session = { code: 'ABCDE', playerId: 'p1', token: 't' };

describe('lectures simples', () => {
  it('playerName ne lit que le lobby', () => {
    const lobby = makeLobby();
    expect(playerName(lobby, 'p2')).toBe('Bob');
    expect(playerName(lobby, 'zz')).toBeNull();
    expect(playerName(null, 'p2')).toBeNull();
  });

  it('vivants, morts et rôles révélés', () => {
    const view = makeView();
    expect(alivePlayers(view).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(deadPlayers(view).map((p) => p.id)).toEqual(['p3']);
    expect(revealedRole(view, 'p3')).toBe('MOON');
    expect(revealedRole(view, 'p2')).toBeNull();
    expect(revealedRole(view, 'zz')).toBeNull();
  });

  it('isHost compare la session à l’hôte du lobby', () => {
    expect(isHost(stateWith({ session, lobby: makeLobby() }))).toBe(true);
    expect(isHost(stateWith({ session, lobby: makeLobby({ hostId: 'p2' }) }))).toBe(false);
    expect(isHost(stateWith({ lobby: makeLobby() }))).toBe(false);
    expect(isHost(stateWith({ session }))).toBe(false);
  });
});

describe('remainingMs', () => {
  it('corrige l’horloge locale par le décalage et borne à 0', () => {
    const s = stateWith({ deadline: 10_000, clockOffset: 500 });
    expect(remainingMs(s, 4000)).toBe(5500);
    expect(remainingMs(s, 20_000)).toBe(0);
  });

  it('pas d’échéance : pas de minuteur', () => {
    expect(remainingMs(stateWith({ deadline: null }), 0)).toBeNull();
  });
});

describe('chat (C5)', () => {
  const channels = (state: Parameters<typeof chatChannels>[0]) =>
    chatChannels(state).map((c) => `${c.channel}:${c.canWrite ? 'w' : 'r'}`);

  it('au salon : public seulement, ouvert', () => {
    expect(channels(stateWith({}))).toEqual(['public:w']);
    expect(defaultChannel(null)).toBe('public');
  });

  it('de jour, un vivant écrit en public', () => {
    const state = stateWith({ view: makeView({ phase: 'day' }) });
    expect(channels(state)).toEqual(['public:w']);
    expect(defaultChannel(state.view)).toBe('public');
  });

  it('la nuit, un villageois ne peut pas écrire en public', () => {
    const state = stateWith({ view: makeView({ phase: 'night' }) });
    expect(channels(state)).toEqual(['public:r']);
  });

  it('la nuit, un loup vivant a le canal des loups par défaut', () => {
    const view = viewAs('MOON', { phase: 'night' });
    const state = stateWith({ view });
    expect(channels(state)).toEqual(['public:r', 'wolves:w']);
    expect(defaultChannel(view)).toBe('wolves');
  });

  it('le Bateleur et le Diable n’ont pas le chat des loups', () => {
    for (const role of ['MAGICIAN', 'DEVIL'] as const) {
      const view = viewAs(role, { phase: 'night' });
      expect(channels(stateWith({ view }))).toEqual(['public:r']);
      expect(defaultChannel(view)).toBe('public');
    }
  });

  it('un mort a le canal des morts, pas le public', () => {
    const view = makeView({
      phase: 'day',
      you: { id: 'p1', role: 'FOOL', alive: false, roleState: {} },
    });
    expect(channels(stateWith({ view }))).toEqual(['public:r', 'dead:w']);
    expect(defaultChannel(view)).toBe('dead');
  });

  it('en fin de partie, tout le monde écrit en public et les morts gardent leur canal', () => {
    const view = makeView({
      phase: 'ended',
      you: { id: 'p1', role: 'MOON', alive: false, roleState: {} },
    });
    expect(channels(stateWith({ view }))).toEqual(['public:w', 'dead:w']);
    expect(defaultChannel(view)).toBe('public');
  });

  it('un canal non proposé mais avec des messages apparaît en lecture seule', () => {
    const state = stateWith({
      view: makeView({ phase: 'day' }),
      chat: [makeChat('a', { channel: 'wolves' }), makeChat('b', { channel: 'dead' })],
    });
    expect(channels(state)).toEqual(['public:w', 'wolves:r', 'dead:r']);
    expect(chatOf(state, 'wolves').map((m) => m.id)).toEqual(['a']);
  });
});

describe('publicRoles', () => {
  it('rôles révélés et morts', () => {
    const view = makeView({
      events: [
        { kind: 'roleRevealed', player: 'p2', role: 'EMPEROR' },
        { kind: 'death', player: 'p3', role: 'MOON', cause: 'vote' },
        { kind: 'glimpse', player: 'p1' },
      ],
    });
    expect([...publicRoles(view)]).toEqual(['p2', 'p3']);
    expect(publicRoles(makeView()).size).toBe(0);
  });
});

describe('canStart (C6)', () => {
  const players = (connected: number, total = connected): LobbyInfo['players'] =>
    Array.from({ length: total }, (_, i) => ({
      id: `p${String(i + 1)}`,
      name: `J${String(i + 1)}`,
      connected: i < connected,
      isHost: i === 0,
    }));
  const lobby = (connected: number, total?: number, extra: Partial<LobbyInfo> = {}) =>
    stateWith({ session, lobby: makeLobby({ players: players(connected, total), ...extra }) });

  it('actif pour l’hôte entre min et max joueurs connectés', () => {
    expect(canStart(lobby(6))).toBe(true);
    expect(canStart(lobby(12))).toBe(true);
  });

  it('inactif sous le minimum, même avec des déconnectés', () => {
    expect(canStart(lobby(5))).toBe(false);
    expect(canStart(lobby(5, 8))).toBe(false);
  });

  it('inactif au-dessus du maximum', () => {
    expect(canStart(lobby(13))).toBe(false);
  });

  it('inactif pour un invité, hors salon d’attente ou sans lobby', () => {
    expect(canStart(lobby(7, 7, { hostId: 'p2' }))).toBe(false);
    expect(canStart(lobby(7, 7, { status: 'playing' }))).toBe(false);
    expect(canStart(stateWith({ session }))).toBe(false);
  });
});

describe('composition et blocages du lancement', () => {
  const lobbyOf = (
    connected: number,
    extra: Partial<LobbyInfo> = {},
    draft: RoleId[] | null = null,
  ) =>
    stateWith({
      session,
      rolesDraft: draft,
      lobby: makeLobby({
        players: Array.from({ length: connected }, (_, i) => ({
          id: `p${String(i + 1)}`,
          name: `J${String(i + 1)}`,
          connected: true,
          isHost: i === 0,
        })),
        ...extra,
      }),
    });
  const seven: RoleId[] = ['FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'FOOL', 'MOON'];

  it('connectedCount ignore les déconnectés', () => {
    expect(connectedCount(stateWith({}))).toBe(0);
    expect(connectedCount(stateWith({ lobby: makeLobby() }))).toBe(2);
  });

  it('annonce chosen, default ou none, triée', () => {
    expect(announcedComposition(stateWith({}))).toEqual({ source: 'none', roles: [] });
    expect(announcedComposition(lobbyOf(5))).toEqual({ source: 'none', roles: [] });
    expect(announcedComposition(lobbyOf(13))).toEqual({ source: 'none', roles: [] });
    expect(announcedComposition(lobbyOf(6, { roles: ['MOON'] }))).toEqual({
      source: 'chosen',
      roles: ['MOON'],
    });
    const def = announcedComposition(lobbyOf(8));
    expect(def.source).toBe('default');
    expect(def.roles).toEqual(defaultComposition(8));
    expect(def.roles).toHaveLength(8);
  });

  it('compositionGap : liste choisie moins connectés, null sans liste', () => {
    expect(compositionGap(lobbyOf(6))).toBeNull();
    expect(compositionGap(stateWith({}))).toBeNull();
    expect(compositionGap(lobbyOf(6, { roles: seven }))).toBe(1);
    expect(compositionGap(lobbyOf(8, { roles: seven }))).toBe(-1);
  });

  it('liste de 7 et 6 connectés : rolesMismatch, Lancer inactif', () => {
    const state = lobbyOf(6, { roles: seven });
    expect(startBlock(state)).toBe('rolesMismatch');
    expect(canStart(state)).toBe(false);
  });

  it('chaque raison de blocage, puis aucune', () => {
    expect(startBlock(stateWith({}))).toBeNull();
    expect(startBlock(lobbyOf(5))).toBe('notEnough');
    expect(startBlock(lobbyOf(13))).toBe('tooMany');
    expect(startBlock(lobbyOf(7, { roles: ['FOOL'] }))).toBe('rolesMismatch');
    expect(startBlock(lobbyOf(6, {}, ['FOOL']))).toBe('unsentDraft');
    expect(startBlock(lobbyOf(7, { roles: seven }))).toBeNull();
    expect(canStart(lobbyOf(7, { roles: seven }))).toBe(true);
    expect(canStart(lobbyOf(6, {}, ['FOOL']))).toBe(false);
  });

  it('ordre de priorité des refus', () => {
    expect(startBlock(lobbyOf(5, { roles: seven }, ['FOOL']))).toBe('notEnough');
    expect(startBlock(lobbyOf(13, { roles: seven }, ['FOOL']))).toBe('tooMany');
    expect(startBlock(lobbyOf(6, { roles: seven }, ['FOOL']))).toBe('rolesMismatch');
    expect(startBlock(lobbyOf(7, { roles: seven }, ['FOOL']))).toBe('unsentDraft');
  });

  it('hasUnsentDraft compare au brouillon trié et à la composition affichée', () => {
    expect(hasUnsentDraft(lobbyOf(6))).toBe(false);
    expect(hasUnsentDraft(stateWith({ rolesDraft: [] }))).toBe(false);
    expect(hasUnsentDraft(stateWith({ rolesDraft: ['FOOL'] }))).toBe(true);
    const def = [...announcedComposition(lobbyOf(8)).roles].reverse();
    expect(hasUnsentDraft(lobbyOf(8, {}, def))).toBe(false);
    expect(hasUnsentDraft(lobbyOf(8, {}, [...def, 'FOOL']))).toBe(true);
    expect(hasUnsentDraft(lobbyOf(7, { roles: seven }, [...seven].reverse()))).toBe(false);
    expect(hasUnsentDraft(lobbyOf(7, { roles: seven }, ['FOOL']))).toBe(true);
    expect(hasUnsentDraft(lobbyOf(7, { roles: seven }, [...seven.slice(0, 6), 'FOOL']))).toBe(true);
  });
});

describe('missingPlayers', () => {
  const players = (connected: number, total = connected): LobbyInfo['players'] =>
    Array.from({ length: total }, (_, i) => ({
      id: `p${String(i + 1)}`,
      name: `J${String(i + 1)}`,
      connected: i < connected,
      isHost: i === 0,
    }));
  const lobby = (connected: number, total?: number) =>
    stateWith({ session, lobby: makeLobby({ players: players(connected, total) }) });

  it('salon incomplet : le nombre de joueurs manquants', () => {
    expect(missingPlayers(lobby(4))).toBe(2);
    expect(missingPlayers(lobby(0))).toBe(6);
  });

  it('salon complet ou au-delà : 0', () => {
    expect(missingPlayers(lobby(6))).toBe(0);
    expect(missingPlayers(lobby(9))).toBe(0);
  });

  it('les joueurs déconnectés ne comptent pas', () => {
    expect(missingPlayers(lobby(4, 8))).toBe(2);
    expect(missingPlayers(lobby(6, 8))).toBe(0);
  });

  it('hors salon : 0', () => {
    expect(missingPlayers(stateWith({ session }))).toBe(0);
  });
});

describe('connexion', () => {
  it('connectionNotice : null sans session ou connecté', () => {
    expect(connectionNotice(stateWith({ connection: 'offline' }))).toBeNull();
    expect(connectionNotice(stateWith({ session, connection: 'connected' }))).toBeNull();
  });
  it('connectionNotice : reconnexion et hors ligne', () => {
    expect(connectionNotice(stateWith({ session, connection: 'reconnecting' }))).toBe(
      'reconnecting',
    );
    expect(connectionNotice(stateWith({ session, connection: 'offline' }))).toBe('offline');
  });
  it('canSend : session identifiée ET connectée', () => {
    expect(canSend(stateWith({ session, connection: 'connected' }))).toBe(true);
    expect(canSend(stateWith({ session, connection: 'reconnecting' }))).toBe(false);
    expect(canSend(stateWith({ session, connection: 'offline' }))).toBe(false);
    expect(canSend(stateWith({ connection: 'connected' }))).toBe(false);
  });
});
