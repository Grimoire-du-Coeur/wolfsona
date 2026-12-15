// Stratégie déterministe d'un bot : à partir de SA vue (PlayerView) et d'une graine, produit
// l'action à envoyer au serveur, ou `null` s'il n'a rien à faire.
//
// Contrat (bot.ts s'y fie) :
//   turnKey(view): string | null
//     Identifie « le tour » courant : `${round}:${phase}` (+ `:${mort en attente}` en
//     deathTriggers). `null` si ce n'est pas au bot de jouer ou si la partie est finie. Deux vues
//     successives de même clé = même tour : le bot ne doit répondre qu'une fois par clé.
//   decide(view, seed, index): ClientAction | null
//     Renvoie directement un `ClientAction` du protocole (packages/server/src/protocol), que
//     bot.ts emballe tel quel dans `{ type: 'action', action }` :
//       - jour          : { kind: 'vote', target: PlayerId | null }   (null = vote blanc)
//       - jour (pouvoir): { kind: 'day', targets, options? }   (voir dayPower)
//       - nuit          : { kind: 'night', targets, options? }
//       - deathTriggers : { kind: 'deathAction', targets }
//     `null` si turnKey est null, ou si le rôle n'a rien à faire (`null` la nuit : rôles sans
//     étape de nuit). Les 22 rôles du registre sont couverts.
//   dayPower(view, seed, index): ClientAction | null
//     Pouvoir exercé pendant le vote du jour (action `day`) : seule Tempérance déclare `annul`,
//     une fois par partie. À jouer en plus de `decide` (le vote), avec son propre tirage.
//
// Déterminisme : le générateur dérive de (seed, index, turnKey) par un hachage FNV-1a, donc la
// décision ne dépend ni de l'ordre d'arrivée des messages ni d'un état caché. Pas d'horloge, pas
// de hasard global.
//
// Ce fichier tourne sous tsx sans shared/dist : `@wolfsona/shared` n'y est importé qu'en type.
import type { PlayerId, PlayerView, Rng } from '@wolfsona/shared';
import type { ClientAction } from '../protocol/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';

/** Part des votes blancs, le jour. */
const BLANK_VOTE_RATE = 0.15;
/** Chances de tenter « peek » pour L'Ermite. */
const PEEK_RATE = 0.7;
/** Chances que La Mort sauve la victime des loups (si elle le peut). */
const SAVE_RATE = 0.5;
/** Chances que La Mort empoisonne (si elle le peut). */
const POISON_RATE = 0.15;
/** Chances que La Tour ne tire sur personne. */
const TOWER_PASS_RATE = 0.2;
/** Chances que Le Hiérophante tente une conversion (si elle n'est pas épuisée). */
const CONVERT_RATE = 0.5;
/** Chances que Le Jugement tente une résurrection (si elle n'est pas épuisée). */
const REVIVE_RATE = 0.7;
/** Chances que Tempérance déclare l'annulation du vote, un jour donné. */
const ANNUL_RATE = 0.3;

/** FNV-1a 32 bits sur les unités UTF-16 de la chaîne. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Identifiant du tour courant, ou `null` si ce n'est pas au bot de jouer. */
export function turnKey(view: PlayerView): string | null {
  if (!view.yourTurn || view.phase === 'ended') return null;
  const base = `${String(view.round)}:${view.phase}`;
  if (view.phase === 'deathTriggers') return `${base}:${view.pendingDeathAction ?? 'none'}`;
  return base;
}

/** Choisit un élément (liste non vide) ; `undefined` si la liste est vide. */
function choose<T>(rng: Rng, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

function night(targets: readonly PlayerId[], options?: readonly string[]): ClientAction {
  return options === undefined ? { kind: 'night', targets } : { kind: 'night', targets, options };
}

function lastTarget(view: PlayerView, key: string): string | null {
  const value = view.you.roleState[key];
  return typeof value === 'string' ? value : null;
}

/** Un joueur de `pool` hors `banned` ; cibles vides s'il n'y en a aucun. */
function one(rng: Rng, pool: PlayerView['players'], banned: string | null = null): ClientAction {
  const target = choose(
    rng,
    pool.filter((p) => p.id !== banned),
  );
  return night(target === undefined ? [] : [target.id]);
}

/**
 * Pouvoir de jour : Tempérance déclare `annul` (une fois par partie, au plus une fois par jour).
 * Tirage indépendant de celui du vote, donc `decide` n'en est pas modifié.
 */
export function dayPower(view: PlayerView, seed: number, index: number): ClientAction | null {
  const key = turnKey(view);
  if (key === null || view.phase !== 'day' || view.you.role !== 'TEMPERANCE') return null;
  const state = view.you.roleState;
  if (state['annulUsed'] === true || state['annulRound'] === view.round) return null;
  const rng = seededRng(fnv1a(`${String(seed)}|${String(index)}|${key}|day`));
  if (rng() >= ANNUL_RATE) return null;
  return { kind: 'day', targets: [], options: ['annul'] };
}

export function decide(view: PlayerView, seed: number, index: number): ClientAction | null {
  const key = turnKey(view);
  if (key === null) return null;
  const rng = seededRng(fnv1a(`${String(seed)}|${String(index)}|${key}`));
  const others = view.players.filter((p) => p.alive && p.id !== view.you.id);

  switch (view.phase) {
    case 'day': {
      if (rng() < BLANK_VOTE_RATE) return { kind: 'vote', target: null };
      return { kind: 'vote', target: choose(rng, others)?.id ?? null };
    }
    case 'deathTriggers': {
      // La Tour et L'Étoile ont un pouvoir de mort ; elles peuvent ne viser personne.
      const target = rng() < TOWER_PASS_RATE ? undefined : choose(rng, others)?.id;
      return { kind: 'deathAction', targets: target === undefined ? [] : [target] };
    }
    case 'night':
      return nightAction(view, others, rng);
    case 'ended':
      return null;
    default: {
      const unreachable: never = view.phase;
      return unreachable;
    }
  }
}

function aliveAll(view: PlayerView): PlayerView['players'] {
  return view.players.filter((p) => p.alive);
}

function nightAction(
  view: PlayerView,
  others: PlayerView['players'],
  rng: Rng,
): ClientAction | null {
  const role = view.you.role;
  switch (role) {
    case 'MOON': {
      // Jamais de choix vide s'il existe une proie ; jamais un autre loup.
      const prey = choose(
        rng,
        others.filter((p) => p.role !== 'MOON'),
      );
      return night(prey === undefined ? [] : [prey.id]);
    }
    case 'PRIESTESS':
    case 'FORTUNE':
    case 'DEVIL':
      return one(rng, others);
    case 'SUN':
      return one(rng, others, lastTarget(view, 'lit'));
    case 'EMPRESS':
      return one(rng, aliveAll(view), lastTarget(view, 'lastProtected'));
    case 'MAGICIAN':
      return one(rng, aliveAll(view), lastTarget(view, 'lastVeiled'));
    case 'HIEROPHANT': {
      // Les deux tirages sont toujours consommés (déterminisme indépendant de l'état).
      const want = rng() < CONVERT_RATE;
      const pick = one(rng, others);
      return want && view.you.roleState['conversionUsed'] !== true ? pick : night([]);
    }
    case 'JUDGEMENT': {
      const want = rng() < REVIVE_RATE;
      const dead = view.players.filter((p) => !p.alive && p.id !== view.you.id);
      const pick = one(rng, dead);
      return want && view.you.roleState['revivalUsed'] !== true ? pick : night([]);
    }
    case 'HERMIT':
      return night([], rng() < PEEK_RATE ? ['peek'] : []);
    case 'LOVERS': {
      // Deux vivants distincts, soi compris.
      const alive = view.players.filter((p) => p.alive);
      const first = choose(rng, alive);
      const second = choose(
        rng,
        alive.filter((p) => p.id !== first?.id),
      );
      return night(first === undefined || second === undefined ? [] : [first.id, second.id]);
    }
    case 'DEATH': {
      const canSave = (view.attacks?.length ?? 0) > 0 && view.you.roleState['healUsed'] !== true;
      const canPoison = view.you.roleState['poisonUsed'] !== true;
      // Les deux tirages sont toujours consommés : la décision d'une potion ne dépend pas de l'autre.
      const wantSave = rng() < SAVE_RATE;
      const wantPoison = rng() < POISON_RATE;
      const victim = choose(rng, others);
      const poison = canPoison && wantPoison && victim !== undefined ? [victim.id] : [];
      return night(poison, canSave && wantSave ? ['save'] : []);
    }
    case 'FOOL':
    case 'EMPEROR':
    case 'CHARIOT':
    case 'JUSTICE':
    case 'STRENGTH':
    case 'HANGED_MAN':
    case 'TEMPERANCE':
    case 'TOWER':
    case 'STAR':
    case 'WORLD':
      return null;
    default: {
      const unreachable: never = role;
      return unreachable;
    }
  }
}
