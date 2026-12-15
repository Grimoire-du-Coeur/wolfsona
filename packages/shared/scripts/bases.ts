import { ROLES, ROLE_IDS, compositionFor, type RoleId } from '@wolfsona/shared';

/** Bornes de l'outil : plus larges que MIN/MAX_PLAYERS du moteur (6 à 12). */
export const MIN_SIM_PLAYERS = 5;
export const MAX_SIM_PLAYERS = 18;

/**
 * Chaque rôle du registre une fois (22). Cette liste fait 22 joueurs : elle dépasse
 * MAX_SIM_PLAYERS et ne sert qu'aux tests, qui la jouent avec `createGameWithRoles` (le moteur
 * n'impose aucun effectif). Pour la simuler avec l'outil, voir `ALL_ARCANA_SPLIT`.
 */
export const ALL_ARCANA_ROLES: readonly RoleId[] = [...ROLE_IDS];

/**
 * Les 22 arcanes couverts par deux compositions de 18 joueurs au plus : les 11 premiers
 * rôles du registre (plus La Lune pour avoir un loup), puis les 11 derniers (La Lune y est).
 * La Lune (maxCount illimité) figure donc dans les deux ; chaque autre rôle une seule fois.
 */
export const ALL_ARCANA_SPLIT: readonly (readonly RoleId[])[] = [
  [...ROLE_IDS.slice(0, 11), 'MOON'],
  ROLE_IDS.slice(11),
];

/**
 * Rôles spéciaux de la base extrapolée, ceux de la composition à 12 du moteur (hors loups et
 * Mat), dans l'ordre.
 */
const EXTRA_SPECIALS: readonly RoleId[] = ['PRIESTESS', 'DEATH', 'TOWER', 'LOVERS', 'HERMIT'];

/**
 * Composition par défaut d'un effectif : celle du moteur (6 à 12) ou extrapolée.
 *
 * Base EXTRAPOLÉE (5 et 13 à 18) : proposition de l'outil, jamais écrite dans
 * `compositions.ts`, hors MIN/MAX_PLAYERS du moteur. Règle : un loup (La Lune) pour quatre
 * joueurs, arrondi à l'entier le plus proche, les demis vers le haut (round(n / 4) : 5 -> 1,
 * 13 -> 3, 14 -> 4, 15 -> 4, 16 -> 4, 17 -> 4, 18 -> 5), les mêmes rôles spéciaux qu'à 12
 * joueurs, complétés par des Mats. À 5 joueurs, seuls La Papesse et La Mort restent
 * (1 Lune, Papesse, Mort, 2 Mats). Cette règle redonne le nombre de loups du moteur de 6 à 12.
 */
export function defaultCompositionFor(players: number): {
  roles: RoleId[];
  source: 'engine' | 'extrapolated';
} {
  const engine = compositionFor(players);
  if (engine !== null) return { roles: engine, source: 'engine' };
  if (!Number.isInteger(players) || players < MIN_SIM_PLAYERS || players > MAX_SIM_PLAYERS) {
    throw new RangeError(`Effectif hors de ${String(MIN_SIM_PLAYERS)}-${String(MAX_SIM_PLAYERS)}`);
  }
  const wolves = Math.round(players / 4);
  const specials = players === 5 ? EXTRA_SPECIALS.slice(0, 2) : EXTRA_SPECIALS;
  const roles: RoleId[] = [...Array.from({ length: wolves }, (): RoleId => 'MOON'), ...specials];
  while (roles.length < players) roles.push('FOOL');
  return { roles, source: 'extrapolated' };
}

function isRoleId(name: string): name is RoleId {
  return (ROLE_IDS as readonly string[]).includes(name);
}

/** Lit une composition écrite (ex. « MOON:2,DEATH,FOOL:3 »), insensible à la casse. */
export function parseRoles(
  spec: string,
): { ok: true; roles: RoleId[] } | { ok: false; error: string } {
  const roles: RoleId[] = [];
  const items = spec.split(',').map((s) => s.trim());
  for (const item of items) {
    if (item === '') {
      return { ok: false, error: `Composition invalide « ${spec} » : élément vide.` };
    }
    const [rawName = '', rawCount, ...rest] = item.split(':').map((s) => s.trim());
    const name = rawName.toUpperCase();
    if (!isRoleId(name)) {
      return {
        ok: false,
        error: `Rôle inconnu « ${rawName} ». Rôles connus : ${ROLE_IDS.join(', ')}.`,
      };
    }
    let count = 1;
    if (rawCount !== undefined || rest.length > 0) {
      if (rawCount === undefined || rest.length > 0 || !/^\d+$/.test(rawCount)) {
        return {
          ok: false,
          error: `Nombre invalide dans « ${item} » : attendu ROLE:n, n entier ≥ 1.`,
        };
      }
      count = Number(rawCount);
      if (count < 1 || count > 99) {
        return {
          ok: false,
          error: `Nombre invalide dans « ${item} » : n doit être entre 1 et 99.`,
        };
      }
    }
    for (let i = 0; i < count; i++) roles.push(name);
  }
  return { ok: true, roles };
}

/** `null` si la composition convient à l'effectif, sinon le message d'erreur. */
export function validateComposition(roles: readonly RoleId[], players: number): string | null {
  if (!Number.isInteger(players) || players < MIN_SIM_PLAYERS || players > MAX_SIM_PLAYERS) {
    return `L'effectif doit être compris entre ${String(MIN_SIM_PLAYERS)} et ${String(MAX_SIM_PLAYERS)} joueurs (reçu : ${String(players)}).`;
  }
  if (roles.length !== players) {
    return `La composition compte ${String(roles.length)} rôles pour ${String(players)} joueurs : les deux doivent être égaux.`;
  }
  for (const id of ROLE_IDS) {
    const max = ROLES[id].maxCount;
    const count = roles.filter((r) => r === id).length;
    if (max !== null && count > max) {
      return `Le rôle ${id} apparaît ${String(count)} fois, maximum ${String(max)}.`;
    }
  }
  if (!roles.some((r) => ROLES[r].camp === 'wolves' && ROLES[r].follower !== true)) {
    return 'La composition doit contenir au moins un loup (par exemple MOON).';
  }
  return null;
}

/** Texte lisible d'une composition (ex. « MOON:2, DEATH, FOOL:3 »), dans l'ordre du registre. */
export function formatRoles(roles: readonly RoleId[]): string {
  return ROLE_IDS.flatMap((id) => {
    const count = roles.filter((r) => r === id).length;
    if (count === 0) return [];
    return [count === 1 ? id : `${id}:${String(count)}`];
  }).join(', ');
}
