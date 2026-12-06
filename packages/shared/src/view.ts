import { HANDLERS } from './handlers.js';
import { ROLES, type RoleId } from './registry.js';
import type { Camp } from './roles.js';
import {
  allegianceOf,
  at,
  findPlayer,
  type GameEvent,
  type GameState,
  type NightChoice,
  type Phase,
  type PlayerId,
  type Winner,
} from './state.js';

export interface PlayerSummary {
  readonly id: PlayerId;
  readonly alive: boolean;
  /** `null` tant que ce joueur n'a pas le droit de connaître ce rôle. */
  readonly role: RoleId | null;
  /**
   * Allégeance du joueur : connue de lui seul et de tous quand la partie est finie, `null`
   * sinon (un converti l'est en secret, même mort, allié ou amoureux).
   */
  readonly camp: Camp | null;
}

/**
 * Tout ce qu'un joueur a le droit de savoir — et rien de plus.
 *
 * Le serveur n'envoie au client QUE cet objet. Tout ce qui y figure est lisible par le joueur
 * dans les outils de développement : un champ ajouté ici est une information révélée.
 */
export interface PlayerView {
  readonly you: {
    readonly id: PlayerId;
    readonly role: RoleId;
    readonly alive: boolean;
    readonly roleState: Readonly<Record<string, unknown>>;
  };
  readonly round: number;
  readonly phase: Phase['kind'];
  /** Le joueur est attendu pour agir (étape de son rôle, vote, tir de La Tour). */
  readonly yourTurn: boolean;
  readonly players: readonly PlayerSummary[];
  /** Les votes du jour : publics. */
  readonly votes: Readonly<Record<PlayerId, PlayerId | null>> | null;
  /** Les victimes déjà désignées cette nuit, pour un rôle qui a le droit de les voir. */
  readonly attacks: readonly PlayerId[] | null;
  /** Les choix en cours de ses alliés (les loups se concertent). */
  readonly allyChoices: Readonly<Record<PlayerId, NightChoice>> | null;
  /** Le mort qui doit utiliser son pouvoir : public, tout le monde le voit tomber. */
  readonly pendingDeathAction: PlayerId | null;
  readonly winner: Winner | null;
  readonly events: readonly GameEvent[];
}

/** La projection de l'état pour un joueur. `null` si ce joueur n'est pas dans la partie. */
export function viewFor(state: GameState, playerId: PlayerId): PlayerView | null {
  const me = findPlayer(state, playerId);
  if (me === undefined) return null;
  const phase = state.phase;
  const ended = phase.kind === 'ended';
  const knowsAllies = ROLES[me.role].knowsAllies;
  const isAlly = (role: RoleId) => knowsAllies && role === me.role;
  const partners = new Set(
    state.bonds
      .filter((b) => b.players.includes(me.id))
      .flatMap((b) => b.players)
      .filter((id) => id !== me.id),
  );

  // Rôles révélés par un événement visible de ce joueur (même filtre que le journal) : une
  // révélation explicite, ou une mort (information déjà publique : le rôle d'un mort puis
  // ressuscité reste affiché).
  const visibleLog = state.log.filter((e) => e.visibleTo === 'all' || e.visibleTo.includes(me.id));
  const revealed = new Set(
    visibleLog.flatMap((e) =>
      e.event.kind === 'roleRevealed' || e.event.kind === 'death' ? [e.event.player] : [],
    ),
  );

  const players = state.players.map((p) => ({
    id: p.id,
    alive: p.alive,
    role:
      ended ||
      !p.alive ||
      p.id === me.id ||
      partners.has(p.id) ||
      revealed.has(p.id) ||
      isAlly(p.role)
        ? p.role
        : null,
    camp: ended || p.id === me.id ? allegianceOf(p) : null,
  }));

  let yourTurn = false;
  let votes: PlayerView['votes'] = null;
  let attacks: PlayerView['attacks'] = null;
  let allyChoices: PlayerView['allyChoices'] = null;
  let pendingDeathAction: PlayerId | null = null;

  switch (phase.kind) {
    case 'night': {
      const role = at(phase.order, phase.step);
      if (me.alive && me.role === role) {
        yourTurn = true;
        if (HANDLERS[role].night?.seesAttacks === true) {
          attacks = [...new Set(phase.attacks.map((a) => a.target))];
        }
        if (knowsAllies) {
          allyChoices = Object.fromEntries(
            Object.entries(phase.submissions).filter(([id]) => id !== me.id),
          );
        }
      }
      break;
    }
    case 'day':
      yourTurn = me.alive;
      votes = phase.votes;
      break;
    case 'deathTriggers':
      pendingDeathAction = phase.queue[0] ?? null;
      yourTurn = pendingDeathAction === me.id;
      break;
    case 'ended':
      break;
  }

  return {
    you: { id: me.id, role: me.role, alive: me.alive, roleState: me.roleState },
    round: state.round,
    phase: phase.kind,
    yourTurn,
    players,
    votes,
    attacks,
    allyChoices,
    pendingDeathAction,
    winner: phase.kind === 'ended' ? phase.winner : null,
    events: visibleLog.map((e) => e.event),
  };
}
