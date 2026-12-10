// Chemins de reprise et d'envoi du contrôleur, avec des ports en mémoire (aucun navigateur).
import { describe, expect, it } from 'vitest';
import { sessionKey } from '../core/connection.js';
import { makeView, viewAs } from '../core/fixtures.js';
import type { FetchResponse, SocketHandlers } from '../core/ports.js';
import { screenOf } from '../core/screen.js';
import { createController } from './controller.js';

class FakeSocket {
  sent: Record<string, unknown>[] = [];
  constructor(
    readonly url: string,
    readonly handlers: SocketHandlers,
  ) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {}
  receive(message: unknown): void {
    this.handlers.onMessage(JSON.stringify(message));
  }
}

function setup(options: { search?: string; stored?: Record<string, string>; roomGone?: boolean }) {
  const data = new Map(Object.entries(options.stored ?? {}));
  const sockets: FakeSocket[] = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const urls: string[] = [];
  const controller = createController({
    endpoints: { http: 'http://srv.test', ws: 'ws://srv.test' },
    openSocket: (url, handlers) => {
      const socket = new FakeSocket(url, handlers);
      sockets.push(socket);
      return socket;
    },
    storage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    },
    clock: () => 1000,
    scheduler: {
      schedule: (fn) => {
        const id = nextTimer++;
        timers.set(id, fn);
        return id;
      },
      cancel: (handle) => void timers.delete(handle as number),
    },
    fetch: (): Promise<FetchResponse> =>
      Promise.resolve({
        ok: options.roomGone !== true,
        status: options.roomGone === true ? 404 : 200,
        json: () =>
          Promise.resolve(
            options.roomGone === true
              ? { code: 'ROOM_NOT_FOUND' }
              : { code: 'ABCDE', status: 'lobby', players: 1 },
          ),
      }),
    navigatorLanguage: 'fr-FR',
    origin: 'http://app.test',
    search: options.search ?? '',
    setUrl: (url) => void urls.push(url),
    setDocumentLanguage: () => {},
    copyText: () => Promise.resolve(true),
  });
  const last = (): FakeSocket => {
    const socket = sockets[sockets.length - 1];
    if (socket === undefined) throw new Error('aucune socket');
    return socket;
  };
  return { controller, sockets, data, last, urls, timers };
}

const token = JSON.stringify({ token: 'secret', playerId: 'p1' });
const welcome = { type: 'welcome', playerId: 'p1', token: 'secret2', code: 'ABCDE' };
const lobby = {
  type: 'lobby',
  roles: null,
  code: 'ABCDE',
  status: 'lobby',
  hostId: 'p1',
  players: [{ id: 'p1', name: 'Alice', connected: true, isHost: true }],
  minPlayers: 6,
  maxPlayers: 12,
};

describe('reprise de session', () => {
  it('?code= avec un jeton : envoie resume sans demander de pseudo', () => {
    const t = setup({ search: '?code=abcde', stored: { [sessionKey('ABCDE')]: token } });
    t.controller.start();
    t.last().handlers.onOpen();
    expect(t.last().url).toBe('ws://srv.test/rooms/ABCDE/ws');
    expect(t.last().sent).toEqual([{ type: 'resume', token: 'secret' }]);
  });

  it('?code= sans jeton : rien ne s’ouvre, le code est prérempli', () => {
    const t = setup({ search: '?code=abcde' });
    t.controller.start();
    expect(t.sockets).toHaveLength(0);
    expect(t.controller.getSnapshot().state.prefillCode).toBe('ABCDE');
  });

  it('BAD_TOKEN : retour au formulaire, code prérempli, jeton effacé, raison conservée', () => {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    t.controller.start();
    t.last().handlers.onOpen();
    t.last().receive({ type: 'error', code: 'BAD_TOKEN' });
    const { state } = t.controller.getSnapshot();
    expect(screenOf(state)).toBe('home');
    expect(state.prefillCode).toBe('ABCDE');
    expect(state.lastError?.code).toBe('BAD_TOKEN');
    expect(t.data.has(sessionKey('ABCDE'))).toBe(false);
  });

  it('SESSION_REPLACED : écran fermé, « Se reconnecter » reprend avec le même jeton', () => {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    t.controller.start();
    t.last().handlers.onOpen();
    t.last().receive(welcome);
    t.last().receive({ type: 'closed', code: 'SESSION_REPLACED' });
    expect(screenOf(t.controller.getSnapshot().state)).toBe('closed');
    expect(t.data.has(sessionKey('ABCDE'))).toBe(true);
    t.controller.reconnect();
    t.last().handlers.onOpen();
    expect(t.last().sent).toEqual([{ type: 'resume', token: 'secret2' }]);
    t.last().receive(welcome);
    t.last().receive(lobby);
    expect(screenOf(t.controller.getSnapshot().state)).toBe('lobby');
  });

  it('salle disparue pendant la reconnexion : écran fermé ROOM_NOT_FOUND, jeton effacé', async () => {
    const t = setup({
      search: '?code=ABCDE',
      stored: { [sessionKey('ABCDE')]: token },
      roomGone: true,
    });
    t.controller.start();
    t.last().handlers.onOpen();
    t.last().receive(welcome);
    t.last().receive(lobby);
    t.last().handlers.onClose(1006);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { state } = t.controller.getSnapshot();
    expect(screenOf(state)).toBe('closed');
    expect(state.closedCode).toBe('ROOM_NOT_FOUND');
    expect(t.data.has(sessionKey('ABCDE'))).toBe(false);
  });
});

describe('envois', () => {
  it('start, kick, playAgain et chat renvoient false hors connexion, true une fois connecté', () => {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    expect(t.controller.startGame()).toBe(false);
    expect(t.controller.kick('p2')).toBe(false);
    expect(t.controller.playAgain()).toBe(false);
    expect(t.controller.sendChat('salut', 'public')).toBe(false);
    t.controller.start();
    t.last().handlers.onOpen();
    expect(t.controller.startGame()).toBe(true);
    expect(t.controller.kick('p2')).toBe(true);
    expect(t.controller.playAgain()).toBe(true);
    expect(t.controller.sendChat('salut', 'public')).toBe(true);
    expect(t.controller.sendChat('   ', 'public')).toBe(false);
  });
});

describe('composition et pouvoir de jour', () => {
  const dayView = viewAs('TEMPERANCE', { phase: 'day', round: 1 });

  function connected() {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    t.controller.start();
    t.last().handlers.onOpen();
    t.last().receive(welcome);
    t.last().receive(lobby);
    return t;
  }
  const state = (t: ReturnType<typeof connected>) => t.controller.getSnapshot().state;

  it('setRoles émet {type, roles, ref} ; false hors connexion', () => {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    expect(t.controller.setRoles(['FOOL'])).toBe(false);
    t.controller.start();
    expect(t.controller.setRoles(['FOOL'])).toBe(false);
    t.last().handlers.onOpen();
    expect(t.controller.setRoles(['FOOL', 'MOON'])).toBe(true);
    expect(t.last().sent.at(-1)).toEqual({ type: 'setRoles', roles: ['FOOL', 'MOON'], ref: 'r1' });
  });

  it('setRoles(null) émis vide le brouillon ; un envoi non émis le garde', () => {
    const t = connected();
    t.controller.editDraft(['FOOL']);
    expect(t.controller.setRoles(['FOOL'])).toBe(true);
    expect(state(t).rolesDraft).toEqual(['FOOL']);
    expect(t.controller.setRoles(null)).toBe(true);
    expect(t.last().sent.at(-1)).toMatchObject({ type: 'setRoles', roles: null });
    expect(state(t).rolesDraft).toBeNull();
    t.last().handlers.onClose(1006);
    t.controller.editDraft(['MOON']);
    expect(t.controller.setRoles(null)).toBe(false);
    expect(state(t).rolesDraft).toEqual(['MOON']);
  });

  it('editDraft modifie rolesDraft ; un refus serveur le laisse intact', () => {
    const t = connected();
    t.controller.editDraft(['FOOL', 'MOON']);
    expect(state(t).rolesDraft).toEqual(['FOOL', 'MOON']);
    t.controller.setRoles(['FOOL', 'MOON']);
    t.last().receive({ type: 'error', code: 'BAD_PLAYER_COUNT', ref: 'r1' });
    expect(state(t).lastError?.code).toBe('BAD_PLAYER_COUNT');
    expect(state(t).rolesDraft).toEqual(['FOOL', 'MOON']);
    t.controller.editDraft(null);
    expect(state(t).rolesDraft).toBeNull();
  });

  it('useDayPower : false sans vue ou sans pouvoir, sinon émet l’action de jour', () => {
    const t = connected();
    expect(t.controller.useDayPower()).toBe(false);
    t.last().receive({ type: 'state', view: makeView(), deadline: null, now: 1000 });
    expect(t.controller.useDayPower()).toBe(false);
    t.last().receive({ type: 'state', view: dayView, deadline: null, now: 1000 });
    const before = t.last().sent.length;
    expect(t.controller.useDayPower()).toBe(true);
    expect(t.last().sent.slice(before)).toEqual([
      { type: 'action', action: { kind: 'day', targets: [], options: ['annul'] }, ref: 'r1' },
    ]);
    t.last().handlers.onClose(1006);
    expect(t.controller.useDayPower()).toBe(false);
  });

  it('useDayPower efface l’erreur et laisse le vote mémorisé intact', () => {
    const t = connected();
    t.last().receive({ type: 'state', view: dayView, deadline: null, now: 1000 });
    expect(t.controller.submitAction('vote', { kind: 'vote', target: 'p2' })).toBe(true);
    const choice = state(t).pendingChoice;
    expect(choice?.kind).toBe('vote');
    t.last().receive({ type: 'error', code: 'INTERNAL' });
    expect(t.controller.useDayPower()).toBe(true);
    expect(state(t).pendingChoice).toBe(choice);
    expect(state(t).lastError).toBeNull();
  });
});

describe('accusé de révélation', () => {
  it('est mémorisé pour le joueur de la salle, absent sans session', () => {
    const t = setup({ search: '?code=ABCDE', stored: { [sessionKey('ABCDE')]: token } });
    expect(t.controller.isRoleAcknowledged()).toBe(false);
    t.controller.acknowledgeRole();
    expect(t.controller.isRoleAcknowledged()).toBe(false);
    t.controller.start();
    t.last().handlers.onOpen();
    t.last().receive(welcome);
    expect(t.controller.isRoleAcknowledged()).toBe(false);
    t.controller.acknowledgeRole();
    expect(t.controller.isRoleAcknowledged()).toBe(true);
    // Retour au salon (partie suivante) : l'accusé est effacé.
    t.last().receive(lobby);
    expect(t.controller.isRoleAcknowledged()).toBe(false);
  });
});
