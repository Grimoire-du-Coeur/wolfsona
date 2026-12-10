/**
 * Robots du simulateur d'équilibrage : une stratégie par rôle, calculée à partir de la seule
 * `PlayerView` (jamais de `GameState`) et du `Rng` reçu. `null` = abstention (le pilote enverra
 * `timeout`). Toute action renvoyée est valide pour le moteur dans l'état visible ; au moindre
 * doute, `null`.
 *
 * Savoir d'un robot : « su loup » = inspecté « wolves » (Papesse, Roue), aperçu (Ermite) ou rôle
 * visible de camp loups ; « su village » = inspecté autre que « wolves » ou rôle visible de camp
 * village ; « allié » = meute visible (Lune) et amoureux lié (`bonded`).
 *
 * Heuristiques (une ligne par rôle, recopiées dans docs/EQUILIBRAGE.md) :
 * - Vote (tous rôles) : suspects = vivants hors soi, alliés, su village ; vote le su loup s'il y
 *   en a un, sinon un suspect au hasard ; sans suspect, null. Les loups votent hors meute.
 * - FOOL (Le Mat) : aucun pouvoir, vote seulement.
 * - MAGICIAN (Bateleur) : masque un vivant (soi compris) au hasard, jamais le même deux nuits.
 * - PRIESTESS (Papesse) : sonde un vivant non encore sondé (mémoire et journal), sinon n'importe lequel.
 * - EMPRESS (Impératrice) : protège un vivant (soi compris) au hasard, jamais le même deux nuits.
 * - EMPEROR (Empereur) : aucun pouvoir actif, vote seulement (sa voix pèse 2).
 * - HIEROPHANT (Pape) : convertit, tant que son pouvoir est intact, un su loup, sinon un vivant non su village.
 * - LOVERS (Amoureux) : première nuit, lie deux vivants au hasard (soi compris).
 * - CHARIOT (Chariot) : passif, vote seulement.
 * - JUSTICE (Justice) : passif, vote seulement. Limite : le verdict n'est pas exploité (les
 *   bulletins ne sont plus visibles après le vote, donc « un loup a voté » ne désigne personne).
 * - HERMIT (Ermite) : utilise toujours « peek » ; le loup aperçu devient su loup.
 * - FORTUNE (Roue) : désigne un vivant autre qu'elle au hasard ; sondages obtenus => su loup.
 * - STRENGTH (Force) : passif, vote seulement.
 * - HANGED_MAN (Pendu) : vote comme un villageois. Limite : ne cherche pas à se faire pendre.
 * - DEATH (Mort) : sauve la première victime visible si la potion est intacte ; sinon empoisonne
 *   un su loup (poison intact) ; sinon s'abstient.
 * - TEMPERANCE (Tempérance) : déclare l'annulation si elle ou un su village mène dans les
 *   bulletins visibles (poids : Empereur 2), sinon avec la probabilité fixe 0,1 ; une fois par jour.
 * - DEVIL (Diable) : tue un vivant autre que lui au hasard.
 * - TOWER (Tour) : à sa mort tire sur un su loup, sinon un suspect, sinon s'abstient.
 * - STAR (Étoile) : à sa mort révèle un vivant dont le rôle est inconnu, sinon s'abstient.
 * - MOON (Lune) : les loups visent au hasard un vivant hors meute (chacun soumet ; le moteur tranche).
 * - SUN (Soleil) : rend insoupçonnable un vivant autre que lui au hasard, jamais le même deux nuits.
 * - JUDGEMENT (Jugement) : ressuscite un mort de rôle visible de camp village dès qu'il y en a un.
 * - WORLD (Monde) : passif, vote seulement.
 */
import {
  campOf,
  pick,
  shuffle,
  ROLE_IDS,
  type Action,
  type PlayerView,
  type Rng,
  type RoleId,
} from '@wolfsona/shared';
import type { Bot, BotMemory } from './types.js';

/** Probabilité d'annulation de Tempérance quand rien de visible ne l'y pousse. */
export const TEMPERANCE_BASE_PROBABILITY = 0.1;

interface Knowledge {
  readonly wolves: ReadonlySet<string>;
  readonly village: ReadonlySet<string>;
  readonly allies: ReadonlySet<string>;
}

/** Ce que la vue permet de savoir sur les autres joueurs. */
function knowledge(view: PlayerView): Knowledge {
  const me = view.you.id;
  const wolves = new Set<string>();
  const village = new Set<string>();
  const allies = new Set<string>();
  for (const e of view.events) {
    if (e.kind === 'inspection') (e.camp === 'wolves' ? wolves : village).add(e.target);
    else if (e.kind === 'glimpse') wolves.add(e.player);
    else if (e.kind === 'bonded') allies.add(e.partner);
  }
  const packRole = view.you.role === 'MOON';
  for (const p of view.players) {
    if (p.id === me || p.role === null) continue;
    if (packRole && p.role === view.you.role) allies.add(p.id);
    else if (campOf(p.role) === 'wolves') wolves.add(p.id);
    else if (campOf(p.role) === 'village') village.add(p.id);
  }
  // Un joueur à la fois su loup et su village (masque du Bateleur) : le doute profite au village.
  for (const id of village) wolves.delete(id);
  for (const id of allies) {
    wolves.delete(id);
    village.delete(id);
  }
  return { wolves, village, allies };
}

function othersAlive(view: PlayerView): string[] {
  return view.players.filter((p) => p.alive && p.id !== view.you.id).map((p) => p.id);
}

function suspects(view: PlayerView, k: Knowledge): string[] {
  const packRole = view.you.role === 'MOON';
  return othersAlive(view).filter((id) => !k.allies.has(id) && (packRole || !k.village.has(id)));
}

function vote(view: PlayerView, rng: Rng): Action | null {
  if (view.phase !== 'day' || !view.you.alive) return null;
  const k = knowledge(view);
  const sus = suspects(view, k);
  const known = view.you.role === 'MOON' ? [] : sus.filter((id) => k.wolves.has(id));
  const target = pick(rng, known.length > 0 ? known : sus);
  if (target === undefined) return null;
  return { type: 'vote', playerId: view.you.id, target };
}

function nightAction(
  view: PlayerView,
  targets: readonly string[],
  options?: readonly string[],
): Action {
  return options === undefined
    ? { type: 'night', playerId: view.you.id, targets }
    : { type: 'night', playerId: view.you.id, targets, options };
}

function stateString(view: PlayerView, key: string): string | null {
  const v = view.you.roleState[key];
  return typeof v === 'string' ? v : null;
}

/** Une cible au hasard parmi `candidates` hors celle de l'interdiction « pas deux nuits de suite ». */
function pickExcept(rng: Rng, candidates: readonly string[], banned: string | null): string | null {
  return (
    pick(
      rng,
      candidates.filter((id) => id !== banned),
    ) ?? null
  );
}

function soloTarget(
  view: PlayerView,
  rng: Rng,
  banned: string | null,
  self: boolean,
): Action | null {
  const pool = self ? [view.you.id, ...othersAlive(view)] : othersAlive(view);
  const target = pickExcept(rng, pool, banned);
  return target === null ? null : nightAction(view, [target]);
}

function priestess(view: PlayerView, rng: Rng, memory: BotMemory): Action | null {
  const probed = new Set<string>(
    view.events.flatMap((e) => (e.kind === 'inspection' ? [e.target] : [])),
  );
  const mem = memory.get('probed');
  if (mem instanceof Set) for (const id of mem as Set<string>) probed.add(id);
  const others = othersAlive(view);
  const target =
    pick(
      rng,
      others.filter((id) => !probed.has(id)),
    ) ?? pick(rng, others);
  if (target === undefined) return null;
  probed.add(target);
  memory.set('probed', probed);
  return nightAction(view, [target]);
}

function death(view: PlayerView, rng: Rng): Action | null {
  const rs = view.you.roleState;
  const save = rs['healUsed'] !== true && view.attacks !== null && view.attacks.length > 0;
  const k = knowledge(view);
  const poison =
    rs['poisonUsed'] !== true
      ? pick(
          rng,
          othersAlive(view).filter((id) => k.wolves.has(id)),
        )
      : undefined;
  if (!save && poison === undefined) return null;
  return nightAction(view, poison === undefined ? [] : [poison], save ? ['save'] : []);
}

function lovers(view: PlayerView, rng: Rng): Action | null {
  if (view.round !== 1) return null;
  const alive = view.players.filter((p) => p.alive).map((p) => p.id);
  if (alive.length < 2) return null;
  const [a, b] = shuffle(rng, alive);
  return a === undefined || b === undefined ? null : nightAction(view, [a, b]);
}

function pope(view: PlayerView, rng: Rng): Action | null {
  if (view.you.roleState['conversionUsed'] === true) return null;
  const k = knowledge(view);
  const others = othersAlive(view);
  const known = others.filter((id) => k.wolves.has(id));
  const pool = known.length > 0 ? known : others.filter((id) => !k.village.has(id));
  const target = pick(rng, pool);
  return target === undefined ? null : nightAction(view, [target]);
}

function judgement(view: PlayerView, rng: Rng): Action | null {
  if (view.you.roleState['revivalUsed'] === true) return null;
  const dead = view.players
    .filter(
      (p) => !p.alive && p.id !== view.you.id && p.role !== null && campOf(p.role) === 'village',
    )
    .map((p) => p.id);
  const target = pick(rng, dead);
  return target === undefined ? null : nightAction(view, [target]);
}

function night(view: PlayerView, rng: Rng, memory: BotMemory): Action | null {
  if (view.phase !== 'night' || !view.yourTurn || !view.you.alive) return null;
  const rs = (key: string) => stateString(view, key);
  switch (view.you.role) {
    case 'MOON': {
      const k = knowledge(view);
      const pool = othersAlive(view).filter((id) => !k.allies.has(id));
      const target = pick(rng, pool);
      return target === undefined ? null : nightAction(view, [target]);
    }
    case 'MAGICIAN':
      return soloTarget(view, rng, rs('lastVeiled'), true);
    case 'PRIESTESS':
      return priestess(view, rng, memory);
    case 'EMPRESS':
      return soloTarget(view, rng, rs('lastProtected'), true);
    case 'HIEROPHANT':
      return pope(view, rng);
    case 'LOVERS':
      return lovers(view, rng);
    case 'HERMIT':
      return nightAction(view, [], ['peek']);
    case 'FORTUNE':
      return soloTarget(view, rng, null, false);
    case 'DEATH':
      return death(view, rng);
    case 'DEVIL':
      return soloTarget(view, rng, null, false);
    case 'SUN':
      return soloTarget(view, rng, rs('lit'), false);
    case 'JUDGEMENT':
      return judgement(view, rng);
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
  }
}

/** Poids d'un bulletin : l'Empereur (rôle visible) compte double. */
function weightOf(view: PlayerView, voter: string): number {
  return view.players.find((p) => p.id === voter)?.role === 'EMPEROR' ? 2 : 1;
}

function temperance(view: PlayerView, rng: Rng): Action | null {
  if (view.phase !== 'day' || !view.you.alive) return null;
  const rs = view.you.roleState;
  if (rs['annulUsed'] === true || rs['annulRound'] === view.round) return null;
  const tally = new Map<string, number>();
  for (const [voter, target] of Object.entries(view.votes ?? {})) {
    if (target !== null) tally.set(target, (tally.get(target) ?? 0) + weightOf(view, voter));
  }
  const best = Math.max(0, ...tally.values());
  const leaders = [...tally].filter(([, n]) => n === best && best > 0).map(([id]) => id);
  const k = knowledge(view);
  const [leader] = leaders;
  const threatened =
    leaders.length === 1 &&
    leader !== undefined &&
    (leader === view.you.id || k.village.has(leader));
  if (!threatened && rng() >= TEMPERANCE_BASE_PROBABILITY) return null;
  return { type: 'day', playerId: view.you.id, targets: [], options: ['annul'] };
}

function deathAction(view: PlayerView, rng: Rng): Action | null {
  if (view.phase !== 'deathTriggers' || view.pendingDeathAction !== view.you.id) return null;
  const k = knowledge(view);
  const others = othersAlive(view);
  let target: string | undefined;
  if (view.you.role === 'TOWER') {
    const known = others.filter((id) => k.wolves.has(id));
    target = pick(rng, known.length > 0 ? known : suspects(view, k));
  } else if (view.you.role === 'STAR') {
    const hidden = new Set(view.players.filter((p) => p.role === null).map((p) => p.id));
    target = pick(
      rng,
      others.filter((id) => hidden.has(id)),
    );
  }
  return target === undefined
    ? null
    : { type: 'deathAction', playerId: view.you.id, targets: [target] };
}

function botOf(role: RoleId): Bot {
  return (view, kind, rng, memory) => {
    if (view.you.role !== role) return null;
    switch (kind) {
      case 'vote':
        return vote(view, rng);
      case 'night':
        return night(view, rng, memory);
      case 'day':
        return role === 'TEMPERANCE' ? temperance(view, rng) : null;
      case 'deathAction':
        return deathAction(view, rng);
    }
  };
}

/** Un robot par rôle. */
export const BOTS: Readonly<Record<RoleId, Bot>> = Object.fromEntries(
  ROLE_IDS.map((role) => [role, botOf(role)]),
) as Record<RoleId, Bot>;

/** Le robot du rôle donné. */
export function botFor(role: RoleId): Bot {
  return BOTS[role];
}
