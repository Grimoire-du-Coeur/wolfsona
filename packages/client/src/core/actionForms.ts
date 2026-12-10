// Table de PRÉSENTATION des formulaires d'action : combien de cibles, quelles options, passer
// ou non. Elle ne décide de rien : le serveur valide chaque action (vérifié contre
// packages/shared/src/handlers.ts). Le client se contente de proposer.
import type { ClientAction } from '@wolfsona/protocol';
import type { PlayerId, PlayerView, RoleId } from '@wolfsona/shared';

/** Options d'action de nuit connues du client (`options` de `NightChoice`). */
export type ActionOption = 'peek' | 'save';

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
}

export interface RoleForms {
  /** Action de nuit, `null` si le rôle n'agit pas la nuit. */
  readonly night: ActionForm | null;
  /** Pouvoir de mort (La Tour), `null` sinon. */
  readonly death: ActionForm | null;
}

const NONE: RoleForms = { night: null, death: null };

export const ROLE_FORMS: Readonly<Record<RoleId, RoleForms>> = {
  FOOL: NONE,
  PRIESTESS: {
    night: {
      minTargets: 1,
      maxTargets: 1,
      options: [],
      allowSelf: false,
      canPass: false,
      excludeSameRole: false,
    },
    death: null,
  },
  LOVERS: {
    night: {
      minTargets: 2,
      maxTargets: 2,
      options: [],
      allowSelf: true,
      canPass: false,
      excludeSameRole: false,
    },
    death: null,
  },
  HERMIT: {
    night: {
      minTargets: 0,
      maxTargets: 0,
      options: ['peek'],
      allowSelf: false,
      canPass: true,
      excludeSameRole: false,
    },
    death: null,
  },
  DEATH: {
    night: {
      minTargets: 0,
      maxTargets: 1,
      options: ['save'],
      allowSelf: false,
      canPass: true,
      excludeSameRole: false,
    },
    death: null,
  },
  MOON: {
    night: {
      minTargets: 0,
      maxTargets: 1,
      options: [],
      allowSelf: false,
      canPass: true,
      excludeSameRole: true,
    },
    death: null,
  },
  TOWER: {
    night: null,
    death: {
      minTargets: 0,
      maxTargets: 1,
      options: [],
      allowSelf: false,
      canPass: true,
      excludeSameRole: false,
    },
  },
};

/** Le vote du jour : une cible ou `null` (vote blanc, le « passer » du vote). */
export const VOTE_FORM: ActionForm = {
  minTargets: 0,
  maxTargets: 1,
  options: [],
  allowSelf: false,
  canPass: true,
  excludeSameRole: false,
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
 * C1 : candidats = joueurs vivants, soi exclu sauf indication, et sans les joueurs du même rôle
 * si le formulaire le demande. Le serveur valide le reste.
 */
export function candidates(view: PlayerView, form: ActionForm): readonly PlayerId[] {
  return view.players
    .filter((p) => p.alive && (form.allowSelf || p.id !== view.you.id))
    .filter((p) => !(form.excludeSameRole && p.role !== null && p.role === view.you.role))
    .map((p) => p.id);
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
