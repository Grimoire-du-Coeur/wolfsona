// Table de PRÉSENTATION des formulaires d'action : combien de cibles, quelles options, passer
// ou non. Elle ne décide de rien : le serveur valide chaque action (vérifié contre
// packages/shared/src/handlers.ts). Le client se contente de proposer.
import type { ClientAction } from '@wolfsona/protocol';
import type { PlayerId, PlayerView, RoleId } from '@wolfsona/shared';

/** Options d'action connues du client (`options` de `NightChoice`). */
export type ActionOption = 'peek' | 'save' | 'annul';

export interface ActionForm {
  readonly minTargets: number;
  readonly maxTargets: number;
  readonly options: readonly ActionOption[];
  /** Les candidats peuvent inclure le joueur lui-même (Les Amoureux). */
  readonly allowSelf: boolean;
  /** « Passer » = `targets: []`, `options: []`. */
  readonly canPass: boolean;
  /** Retire des candidats les joueurs du même rôle que soi (reflet du refus INVALID_TARGET du moteur). */
  readonly excludeSameRole: boolean;
  /** Les candidats sont les vivants (`alive`) ou les morts (`dead`, Le Jugement). */
  readonly pool: 'alive' | 'dead';
  /** Clé de `roleState` dont la valeur est la cible interdite cette nuit (reprise refusée). */
  readonly repeatKey?: string;
  /** Clé de `roleState` qui, à `true`, épuise le ciblage. */
  readonly spentKey?: string;
  /** Clé de `roleState` qui, à `true`, épuise chaque option. */
  readonly optionSpentKeys?: Partial<Record<ActionOption, string>>;
}

export interface RoleForms {
  /** Action de nuit, `null` si le rôle n'agit pas la nuit. */
  readonly night: ActionForm | null;
  /** Pouvoir de mort (La Tour, L'Étoile), `null` sinon. */
  readonly death: ActionForm | null;
  /** Pouvoir de jour (Tempérance), `null` sinon. */
  readonly day: ActionForm | null;
}

const NONE: RoleForms = { night: null, death: null, day: null };

/** Fabrique un formulaire : une cible facultative sur un vivant, sauf indication. */
function form(
  min: number,
  max: number,
  extra: Partial<Omit<ActionForm, 'minTargets' | 'maxTargets' | 'canPass'>> = {},
): ActionForm {
  return {
    minTargets: min,
    maxTargets: max,
    options: [],
    allowSelf: false,
    canPass: min === 0,
    excludeSameRole: false,
    pool: 'alive',
    ...extra,
  };
}

const night = (f: ActionForm): RoleForms => ({ ...NONE, night: f });
const death = (f: ActionForm): RoleForms => ({ ...NONE, death: f });

export const ROLE_FORMS: Readonly<Record<RoleId, RoleForms>> = {
  FOOL: NONE,
  MAGICIAN: night(form(0, 1, { allowSelf: true, repeatKey: 'lastVeiled' })),
  PRIESTESS: night(form(1, 1)),
  EMPRESS: night(form(0, 1, { allowSelf: true, repeatKey: 'lastProtected' })),
  EMPEROR: NONE,
  HIEROPHANT: night(form(0, 1, { spentKey: 'conversionUsed' })),
  LOVERS: night(form(2, 2, { allowSelf: true })),
  CHARIOT: NONE,
  JUSTICE: NONE,
  HERMIT: night(form(0, 0, { options: ['peek'] })),
  FORTUNE: night(form(0, 1)),
  STRENGTH: NONE,
  HANGED_MAN: NONE,
  DEATH: night(
    form(0, 1, {
      options: ['save'],
      spentKey: 'poisonUsed',
      optionSpentKeys: { save: 'healUsed' },
    }),
  ),
  TEMPERANCE: {
    ...NONE,
    day: form(0, 0, { options: ['annul'], optionSpentKeys: { annul: 'annulUsed' } }),
  },
  DEVIL: night(form(0, 1)),
  TOWER: death(form(0, 1)),
  STAR: death(form(0, 1)),
  MOON: night(form(0, 1, { excludeSameRole: true })),
  SUN: night(form(0, 1, { repeatKey: 'lit' })),
  JUDGEMENT: night(form(0, 1, { pool: 'dead', spentKey: 'revivalUsed' })),
  WORLD: NONE,
};

/** Le vote du jour : une cible ou `null` (vote blanc, le « passer » du vote). */
export const VOTE_FORM: ActionForm = {
  minTargets: 0,
  maxTargets: 1,
  options: [],
  allowSelf: false,
  canPass: true,
  excludeSameRole: false,
  pool: 'alive',
};

export type PromptKind = 'night' | 'vote' | 'deathAction';

export interface ActionPrompt {
  readonly kind: PromptKind;
  readonly form: ActionForm;
}

/** Le formulaire à afficher maintenant, ou `null` (pas ton tour, rôle sans pouvoir). */
export function currentPrompt(view: PlayerView): ActionPrompt | null {
  if (!view.yourTurn) return null;
  const forms = ROLE_FORMS[view.you.role];
  switch (view.phase) {
    case 'night':
      return forms.night === null ? null : { kind: 'night', form: forms.night };
    case 'day':
      return { kind: 'vote', form: VOTE_FORM };
    case 'deathTriggers':
      return forms.death === null ? null : { kind: 'deathAction', form: forms.death };
    case 'ended':
      return null;
  }
}

/**
 * C1 : candidats = vivants (ou morts pour `pool: 'dead'`), soi exclu sauf indication, et sans les
 * joueurs du même rôle si le formulaire le demande. Le serveur valide le reste.
 */
export function candidates(view: PlayerView, form: ActionForm): readonly PlayerId[] {
  const wantAlive = form.pool === 'alive';
  return view.players
    .filter((p) => p.alive === wantAlive && (form.allowSelf || p.id !== view.you.id))
    .filter((p) => !(form.excludeSameRole && p.role !== null && p.role === view.you.role))
    .map((p) => p.id);
}

/** La cible interdite cette nuit (reprise refusée), lue dans le `roleState` du joueur. */
export function blockedTarget(view: PlayerView, form: ActionForm): PlayerId | null {
  if (form.repeatKey === undefined) return null;
  const value = view.you.roleState[form.repeatKey];
  return typeof value === 'string' ? value : null;
}

/** Le ciblage du formulaire est-il épuisé ? (présentation ; le serveur reste juge) */
export function isSpent(view: PlayerView, form: ActionForm): boolean {
  return form.spentKey !== undefined && view.you.roleState[form.spentKey] === true;
}

/** Cette option est-elle épuisée ? (présentation ; le serveur reste juge) */
export function isOptionSpent(view: PlayerView, form: ActionForm, option: ActionOption): boolean {
  const key = form.optionSpentKeys?.[option];
  return key !== undefined && view.you.roleState[key] === true;
}

/** Le pouvoir de jour du rôle, s'il est vivant et que c'est le jour. */
export function dayPower(view: PlayerView): ActionForm | null {
  if (view.phase !== 'day' || !view.you.alive) return null;
  return ROLE_FORMS[view.you.role].day;
}

/** Action de jour à envoyer, construite depuis la donnée du rôle ; `null` sans pouvoir de jour. */
export function dayAction(view: PlayerView): ClientAction | null {
  const form = dayPower(view);
  if (form === null) return null;
  return { kind: 'day', targets: [], options: [...form.options] };
}

/** C3 : passer = aucune cible, aucune option. */
export function passAction(kind: PromptKind): ClientAction {
  return kind === 'vote' ? { kind: 'vote', target: null } : buildAction(kind, [], []);
}

export function buildAction(
  kind: PromptKind,
  targets: readonly PlayerId[],
  options: readonly ActionOption[] = [],
): ClientAction {
  switch (kind) {
    case 'night':
      return { kind: 'night', targets, options };
    case 'deathAction':
      return { kind: 'deathAction', targets };
    case 'vote':
      return { kind: 'vote', target: targets[0] ?? null };
  }
}

/** Le nombre de cibles choisies convient-il au formulaire ? (confort d'interface seulement) */
export function isSelectionComplete(form: ActionForm, selected: number): boolean {
  return selected >= form.minTargets && selected <= form.maxTargets;
}
