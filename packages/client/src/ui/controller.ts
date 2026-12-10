// Colle de l'interface : relie le magasin, la connexion et l'API HTTP, et expose des actions
// nommées aux composants. Aucune règle de jeu ici : on ouvre, on envoie des intentions, on
// affiche ce que le serveur renvoie.
import type { ChatChannel, ClientAction } from '@wolfsona/protocol';
import { createRoom, getRoom, normalizeCode } from '../core/api.js';
import type { ServerEndpoints } from '../core/config.js';
import { createConnection, readSession, sessionKey } from '../core/connection.js';
import { createStore } from '../core/createStore.js';
import { actionChoice, pendingChoiceOf } from '../core/gameView.js';
import { dayAction, type PromptKind } from '../core/actionForms.js';
import { loadLocale, saveLocale, type ErrorCodeKey, type Locale } from '../core/i18n/i18n.js';
import type {
  ClockPort,
  FetchPort,
  OpenSocketPort,
  SchedulerPort,
  StoragePort,
} from '../core/ports.js';
import { readRevealAck, writeRevealAck } from '../core/reveal.js';
import type { RoleId } from '@wolfsona/shared';
import { codeFromSearch, inviteLink } from '../core/screen.js';
import { initialState, type ClientState } from '../core/store.js';

export const NAME_STORAGE_KEY = 'wolfsona.name';

export interface ControllerDeps {
  readonly endpoints: ServerEndpoints;
  readonly openSocket: OpenSocketPort;
  readonly storage: StoragePort;
  readonly clock: ClockPort;
  readonly scheduler: SchedulerPort;
  readonly fetch: FetchPort;
  readonly navigatorLanguage: string | null;
  readonly origin: string;
  readonly search: string;
  /** Met à jour l'adresse affichée sans recharger la page. */
  readonly setUrl: (url: string) => void;
  /** Reporte la langue sur `<html lang>`. */
  readonly setDocumentLanguage: (locale: Locale) => void;
  /** Copie dans le presse-papiers ; `false` si l'API est absente ou refusée. */
  readonly copyText: (text: string) => Promise<boolean>;
}

export interface Snapshot {
  readonly state: ClientState;
  /** Une ouverture de salle est en cours (création, jonction ou reprise). */
  readonly busy: boolean;
  /** Erreur née avant la connexion (HTTP, saisie) : le serveur n'a pas pu la signaler. */
  readonly localError: ErrorCodeKey | null;
  /** Dernier pseudo saisi, mémorisé. */
  readonly name: string;
}

export interface Controller {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  readonly clock: ClockPort;
  readonly scheduler: SchedulerPort;
  /** Reprise automatique si un jeton existe pour le code de l'adresse. */
  start(): void;
  createRoom(name: string): Promise<void>;
  joinRoom(code: string, name: string): Promise<void>;
  leave(): void;
  backHome(): void;
  reconnect(): void;
  /** Les trois envois suivants renvoient `false` si la connexion n'est pas prête (rien n'est parti). */
  startGame(): boolean;
  kick(playerId: string): boolean;
  /** Envoie la composition (`null` = par défaut) ; `false` hors connexion. */
  setRoles(roles: readonly RoleId[] | null): boolean;
  /** Pose ou efface le brouillon local de composition. */
  editDraft(roles: readonly RoleId[] | null): void;
  /** Déclare le pouvoir de jour ; `false` s'il n'y en a pas ou hors connexion. */
  useDayPower(): boolean;
  /** Envoie une action de jeu ; mémorise le choix (« envoyé, modifiable »). */
  submitAction(kind: PromptKind, action: ClientAction): boolean;
  playAgain(): boolean;
  sendChat(text: string, channel: ChatChannel): boolean;
  /** Le joueur a-t-il déjà accusé réception de son arcane dans cette salle ? */
  isRoleAcknowledged(): boolean;
  /** Mémorise l'accusé (stockage local) : la révélation ne revient pas après une reprise. */
  acknowledgeRole(): void;
  setLocale(locale: Locale): void;
  dismissError(): void;
  copyInvite(code: string): Promise<boolean>;
  inviteLink(code: string): string;
  dispose(): void;
}

export function createController(deps: ControllerDeps): Controller {
  const initialCode = codeFromSearch(deps.search);
  const store = createStore({
    ...initialState(loadLocale(deps.storage, deps.navigatorLanguage)),
    prefillCode: initialCode,
  });
  const listeners = new Set<() => void>();
  const connection = createConnection({
    endpoints: deps.endpoints,
    openSocket: deps.openSocket,
    storage: deps.storage,
    clock: deps.clock,
    scheduler: deps.scheduler,
    dispatch: (event) => {
      store.dispatch(event);
    },
  });

  let busy = false;
  let attempting = false; // première connexion en cours, pas encore identifiée
  let attemptCode: string | null = null; // salle visée par la tentative en cours
  let probing = false; // une vérification HTTP de la salle est en cours
  let localError: ErrorCodeKey | null = null;
  let name = deps.storage.getItem(NAME_STORAGE_KEY) ?? '';
  let urlCode: string | null = null;
  let documentLocale: Locale | null = null;
  let snapshot: Snapshot = { state: store.getState(), busy, localError, name };

  const refresh = (): void => {
    snapshot = { state: store.getState(), busy, localError, name };
    for (const listener of [...listeners]) listener();
  };

  const onStore = (): void => {
    const state = store.getState();
    if (state.locale !== documentLocale) {
      documentLocale = state.locale;
      deps.setDocumentLanguage(state.locale);
    }
    const code = state.session?.code ?? null;
    if (code !== urlCode) {
      urlCode = code;
      deps.setUrl(code === null ? '/' : `/?code=${encodeURIComponent(code)}`);
    }
    if (state.session !== null || state.lastError !== null || state.closedCode !== null) {
      busy = false;
      attempting = false;
    }
    if (attempting && state.session === null && state.connection === 'reconnecting') {
      // Le serveur ne répond pas et personne n'est encore identifié : inutile d'insister en
      // silence, on rend la main au formulaire avec une erreur claire.
      attempting = false;
      busy = false;
      localError = 'NETWORK';
      connection.dispose();
      store.dispatch({ type: 'close' });
      // Le serveur a peut-être redémarré et perdu la salle : le refus WebSocket (404) ne dit rien.
      const lost = attemptCode;
      if (lost !== null) {
        void getRoom({ fetch: deps.fetch, endpoints: deps.endpoints }, lost).then((room) => {
          if (!room.ok && room.code === 'ROOM_NOT_FOUND') {
            deps.storage.removeItem(sessionKey(lost));
            localError = 'ROOM_NOT_FOUND';
            refresh();
          }
        });
      }
      return;
    }
    if (state.session !== null && state.connection === 'reconnecting' && !probing) {
      // Salle disparue (redémarrage du serveur) : la WebSocket n'obtient qu'un 404 sans message
      // `closed`, la reconnexion bouclerait sans fin. Chaque tentative vérifie donc la salle.
      probing = true;
      const lost = state.session.code;
      void getRoom({ fetch: deps.fetch, endpoints: deps.endpoints }, lost).then((room) => {
        probing = false;
        if (
          !room.ok &&
          room.code === 'ROOM_NOT_FOUND' &&
          store.getState().connection === 'reconnecting'
        ) {
          deps.storage.removeItem(sessionKey(lost));
          connection.dispose();
          store.dispatch({
            type: 'message',
            message: { type: 'closed', code: 'ROOM_NOT_FOUND' },
            at: deps.clock(),
          });
        }
      });
    }
    refresh();
  };
  store.subscribe(onStore);
  onStore();

  const begin = (): void => {
    localError = null;
    busy = true;
    store.dispatch({ type: 'clearError' });
    refresh();
  };

  const fail = (code: ErrorCodeKey): void => {
    busy = false;
    attempting = false;
    localError = code;
    refresh();
  };

  const open = (code: string, pseudo: string | null): void => {
    attempting = true;
    attemptCode = normalizeCode(code);
    if (!connection.connect(code, pseudo)) fail('NAME_INVALID');
  };

  const rememberName = (value: string): void => {
    name = value;
    deps.storage.setItem(NAME_STORAGE_KEY, value);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clock: deps.clock,
    scheduler: deps.scheduler,
    start() {
      if (initialCode !== null && readSession(deps.storage, initialCode) !== null) {
        begin();
        open(initialCode, null);
      }
    },
    async createRoom(rawName) {
      const pseudo = rawName.trim();
      rememberName(pseudo);
      if (pseudo === '') {
        fail('NAME_INVALID');
        return;
      }
      begin();
      const result = await createRoom({ fetch: deps.fetch, endpoints: deps.endpoints });
      if (!result.ok) {
        fail(result.code);
        return;
      }
      open(result.code, pseudo);
    },
    async joinRoom(rawCode, rawName) {
      const code = normalizeCode(rawCode);
      const pseudo = rawName.trim();
      rememberName(pseudo);
      if (code === '') {
        fail('ROOM_NOT_FOUND');
        return;
      }
      begin();
      // Un jeton valide reprend la place du joueur : pas besoin de vérifier la salle.
      if (readSession(deps.storage, code) !== null) {
        open(code, pseudo === '' ? null : pseudo);
        return;
      }
      if (pseudo === '') {
        fail('NAME_INVALID');
        return;
      }
      // Sans cette vérification, une salle inconnue ferait boucler la reconnexion sans message.
      const room = await getRoom({ fetch: deps.fetch, endpoints: deps.endpoints }, code);
      if (!room.ok) {
        fail(room.code);
        return;
      }
      if (room.status !== 'lobby') {
        fail('GAME_ALREADY_STARTED');
        return;
      }
      open(code, pseudo);
    },
    leave() {
      connection.leave();
    },
    backHome() {
      connection.dispose();
      store.dispatch({ type: 'toForm', code: null });
    },
    reconnect() {
      const code = store.getState().session?.code;
      if (code !== undefined) {
        store.dispatch({ type: 'clearError' });
        connection.connect(code, null);
      }
    },
    startGame() {
      store.dispatch({ type: 'clearError' });
      return connection.send({ type: 'start' }) !== null;
    },
    kick(playerId) {
      store.dispatch({ type: 'clearError' });
      return connection.send({ type: 'kick', playerId }) !== null;
    },
    setRoles(roles) {
      store.dispatch({ type: 'clearError' });
      const sent = connection.send({ type: 'setRoles', roles }) !== null;
      if (sent && roles === null) store.dispatch({ type: 'draftSet', roles: null });
      return sent;
    },
    editDraft(roles) {
      store.dispatch({ type: 'draftSet', roles });
    },
    useDayPower() {
      const view = store.getState().view;
      const action = view === null ? null : dayAction(view);
      if (action === null) return false;
      // Pas de choiceSent : le vote mémorisé lu par VoteForm ne doit pas être écrasé.
      store.dispatch({ type: 'clearError' });
      return connection.sendAction(action) !== null;
    },
    submitAction(kind, action) {
      const view = store.getState().view;
      if (view === null) return false;
      store.dispatch({ type: 'clearError' });
      const ref = connection.sendAction(action);
      if (ref === null) return false;
      const { targets, options } = actionChoice(action);
      store.dispatch({
        type: 'choiceSent',
        choice: pendingChoiceOf(kind, targets, options, ref, view),
      });
      return true;
    },
    playAgain() {
      store.dispatch({ type: 'clearError' });
      return connection.send({ type: 'playAgain' }) !== null;
    },
    isRoleAcknowledged() {
      const { session } = store.getState();
      return session !== null && readRevealAck(deps.storage, session.code, session.playerId);
    },
    acknowledgeRole() {
      const { session } = store.getState();
      if (session !== null) writeRevealAck(deps.storage, session.code, session.playerId);
    },
    sendChat(text, channel) {
      const trimmed = text.trim();
      if (trimmed === '') return false;
      store.dispatch({ type: 'clearError' });
      return connection.send({ type: 'chat', channel, text: trimmed }) !== null;
    },
    setLocale(locale) {
      saveLocale(deps.storage, locale);
      store.dispatch({ type: 'setLocale', locale });
    },
    dismissError() {
      localError = null;
      store.dispatch({ type: 'clearError' });
      refresh();
    },
    copyInvite: (code) => deps.copyText(inviteLink(deps.origin, code)),
    inviteLink: (code) => inviteLink(deps.origin, code),
    dispose() {
      connection.dispose();
    },
  };
}
