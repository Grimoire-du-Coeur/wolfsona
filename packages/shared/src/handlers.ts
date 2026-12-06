import { ROLE_IDS, ROLES, campOf, type RoleId } from './registry.js';
import { pick, type Rng } from './rng.js';
import {
  addEvent,
  alivePlayers,
  allegianceOf,
  findPlayer,
  updatePlayer,
  type Attack,
  type DeathReport,
  type ErrorCode,
  type GameState,
  type Hit,
  type NightChoice,
  type Player,
  type PlayerId,
  type Winner,
} from './state.js';

/** L'état de la nuit en cours, tel qu'un gestionnaire le voit et le transforme. */
export interface NightContext {
  readonly state: GameState;
  readonly attacks: readonly Attack[];
  /** Les joueurs protégés des attaques de la nuit : l'aube écarte les coups qui les visent. */
  readonly protections: readonly PlayerId[];
}

export interface NightHandler {
  /** Vérifie un choix au moment où le joueur le soumet. */
  validate(ctx: NightContext, actor: Player, choice: NightChoice): ErrorCode | null;
  /** Applique les choix (déjà validés) de tous les acteurs de l'étape. */
  resolve(
    ctx: NightContext,
    submissions: ReadonlyMap<PlayerId, NightChoice>,
    rng: Rng,
  ): NightContext;
  /** Pendant son étape, l'acteur voit les attaques déjà décidées cette nuit. */
  readonly seesAttacks?: boolean;
}

/** Un pouvoir qui se déclenche à la mort de son porteur. */
export interface DeathHandler {
  validate(state: GameState, actor: Player, targets: readonly PlayerId[]): ErrorCode | null;
  /** Renvoie le nouvel état et les joueurs à tuer ; le moteur gère la cascade. */
  resolve(
    state: GameState,
    actor: Player,
    targets: readonly PlayerId[],
  ): { readonly state: GameState; readonly kills: readonly PlayerId[] };
}

/**
 * Un pouvoir que son porteur vivant exerce pendant le vote du jour (action `day`). Ni la phase
 * ni les bulletins ne changent : le vote n'est pas clos par ce pouvoir.
 */
export interface DayHandler {
  validate(state: GameState, actor: Player, choice: NightChoice): ErrorCode | null;
  resolve(state: GameState, actor: Player, choice: NightChoice): GameState;
}

export interface RoleHandler {
  readonly initialState?: Readonly<Record<string, unknown>>;
  readonly night?: NightHandler;
  /** Pouvoir de jour (pendant le vote) : voir `DayHandler`. */
  readonly day?: DayHandler;
  /**
   * Interception d'un coup : appelé par `strike` pour CHAQUE joueur de la partie (mort ou vif,
   * cible comprise), dans l'ordre de `state.players`, quand un coup devrait tuer `target`.
   * `holder` est le joueur dont c'est le rôle. Le premier qui renvoie un état écarte le coup (il
   * pose lui-même ses événements) et les suivants ne sont pas consultés ; `null` = pas
   * d'interception. Consulté AVANT `onAttacked` : une résistance innée n'est pas consommée par
   * un coup intercepté. Le chagrin d'amour ne passe jamais par `strike`.
   */
  readonly intercept?: (
    state: GameState,
    holder: Player,
    target: Player,
    hit: Hit,
  ) => GameState | null;
  readonly onDeath?: DeathHandler;
  /**
   * Résistance innée : appelé quand un coup devrait tuer le porteur. Renvoie le nouvel état si
   * l'attaque est encaissée (le porteur survit ; le gestionnaire pose lui-même ses événements
   * privés), `null` sinon.
   */
  readonly onAttacked?: (state: GameState, target: Player, hit: Hit) => GameState | null;
  /**
   * Savoir initial (réutilisable par tout rôle) : appelé une fois par joueur à la création de
   * la partie, avant la première nuit. Le gestionnaire pose ses événements privés.
   */
  readonly onSetup?: (state: GameState, player: Player) => GameState;
  /**
   * Témoin (réutilisable par tout rôle) : appelé pour chaque joueur ENCORE VIVANT quand un
   * AUTRE joueur meurt réellement (jamais pour un coup encaissé par `onAttacked`, jamais pour
   * le mort lui-même). Le gestionnaire pose ses événements privés.
   */
  readonly onWitness?: (state: GameState, witness: Player, death: DeathReport) => GameState;
  /**
   * Victoire propre (réutilisable par tout rôle) : consulté par `checkVictory` pour CHAQUE
   * joueur de la partie, mort ou vif, dans l'ordre de `state.players`, avant toute autre
   * condition de victoire. Le premier résultat non nul l'emporte ; `null` = pas de victoire.
   */
  readonly victory?: (state: GameState, holder: Player) => Winner | null;
}

/** Une cible valide : un joueur vivant, et pas l'acteur lui-même sauf mention contraire. */
function isValidTarget(
  state: GameState,
  actor: Player,
  target: PlayerId,
  allowSelf = false,
): boolean {
  const player = findPlayer(state, target);
  return player !== undefined && player.alive && (allowSelf || player.id !== actor.id);
}

function onlyOptions(choice: NightChoice, allowed: readonly string[]): boolean {
  return choice.options.every((o) => allowed.includes(o));
}

/**
 * II — La Papesse : découvre le camp d'un joueur. Elle lit `appearsAs` (le Pendu paraît du
 * village, le Diable des loups), sinon l'allégeance (une conversion se voit).
 */
const priestess: RoleHandler = {
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      const [target] = choice.targets;
      if (choice.targets.length !== 1 || target === undefined) return 'INVALID_TARGET';
      return isValidTarget(state, actor, target) ? null : 'INVALID_TARGET';
    },
    resolve(ctx, submissions) {
      let state = ctx.state;
      for (const [actorId, choice] of submissions) {
        const target = choice.targets[0];
        const player = target === undefined ? undefined : findPlayer(state, target);
        if (player === undefined) continue;
        state = addEvent(
          state,
          {
            kind: 'inspection',
            target: player.id,
            camp: ROLES[player.role].appearsAs ?? allegianceOf(player),
          },
          [actorId],
        );
      }
      return { ...ctx, state };
    },
  },
};

/**
 * XVIII — La Lune : les loups votent pour une victime.
 * Égalité : tirage au sort parmi les plus votés. Aucun vote : pas de victime.
 */
const moon: RoleHandler = {
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target === undefined) return null;
      if (!isValidTarget(state, actor, target)) return 'INVALID_TARGET';
      return findPlayer(state, target)?.role === actor.role ? 'INVALID_TARGET' : null;
    },
    resolve(ctx, submissions, rng) {
      const tally = new Map<PlayerId, number>();
      for (const choice of submissions.values()) {
        const target = choice.targets[0];
        if (target !== undefined) tally.set(target, (tally.get(target) ?? 0) + 1);
      }
      const max = Math.max(0, ...tally.values());
      const leaders = [...tally].filter(([, n]) => n === max && n > 0).map(([id]) => id);
      const victim = pick(rng, leaders) ?? null;
      const wolves = alivePlayers(ctx.state)
        .filter((p) => p.role === 'MOON')
        .map((p) => p.id);
      const state = addEvent(ctx.state, { kind: 'wolvesChoice', target: victim }, wolves);
      const attacks: Attack[] =
        victim === null ? [...ctx.attacks] : [...ctx.attacks, { target: victim, source: 'MOON' }];
      return { ...ctx, state, attacks };
    },
  },
};

/**
 * IX — L'Ermite : peut entrouvrir les yeux (`options: ['peek']`) et apercevoir un loup tiré
 * au sort.
 * TODO : le risque d'être repéré par les loups (docs/ARCANES.md) n'est pas encore modélisé.
 */
const hermit: RoleHandler = {
  night: {
    validate(_ctx, _actor, choice) {
      if (choice.targets.length > 0) return 'INVALID_TARGET';
      return onlyOptions(choice, ['peek']) ? null : 'INVALID_CHOICE';
    },
    resolve(ctx, submissions, rng) {
      let state = ctx.state;
      // Camp du rôle : il aperçoit la meute, pas un loup converti ni le Diable.
      const wolves = alivePlayers(state).filter((p) => campOf(p.role) === 'wolves');
      for (const [actorId, choice] of submissions) {
        if (!choice.options.includes('peek')) continue;
        const wolf = pick(rng, wolves);
        if (wolf !== undefined) {
          state = addEvent(state, { kind: 'glimpse', player: wolf.id }, [actorId]);
        }
      }
      return { ...ctx, state };
    },
  },
};

/**
 * XIII — La Mort : `options: ['save']` annule l'attaque des loups ; `targets: [id]` empoisonne.
 * Les deux potions peuvent servir la même nuit. La Mort peut se sauver elle-même.
 */
const death: RoleHandler = {
  initialState: { healUsed: false, poisonUsed: false },
  night: {
    seesAttacks: true,
    validate({ state, attacks }, actor, choice) {
      if (!onlyOptions(choice, ['save'])) return 'INVALID_CHOICE';
      if (choice.options.includes('save')) {
        if (actor.roleState['healUsed'] === true) return 'ABILITY_SPENT';
        if (!attacks.some((a) => campOf(a.source) === 'wolves')) return 'INVALID_CHOICE';
      }
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target !== undefined) {
        if (actor.roleState['poisonUsed'] === true) return 'ABILITY_SPENT';
        if (!isValidTarget(state, actor, target)) return 'INVALID_TARGET';
      }
      return null;
    },
    resolve(ctx, submissions) {
      let { state, attacks } = ctx;
      for (const [actorId, choice] of submissions) {
        const save = choice.options.includes('save');
        const target = choice.targets[0];
        if (save) attacks = attacks.filter((a) => campOf(a.source) !== 'wolves');
        if (target !== undefined) attacks = [...attacks, { target, source: 'DEATH' }];
        state = updatePlayer(state, actorId, (p) => ({
          ...p,
          roleState: {
            ...p.roleState,
            healUsed: p.roleState['healUsed'] === true || save,
            poisonUsed: p.roleState['poisonUsed'] === true || target !== undefined,
          },
        }));
      }
      return { ...ctx, state, attacks };
    },
  },
};

/**
 * III — L'Impératrice : protège un joueur (elle-même comprise) des attaques de la nuit, jamais
 * le même deux nuits de suite. Ne pas choisir réinitialise la contrainte.
 */
const empress: RoleHandler = {
  initialState: { lastProtected: null },
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target === undefined) return null;
      if (!isValidTarget(state, actor, target, true)) return 'INVALID_TARGET';
      return actor.roleState['lastProtected'] === target ? 'INVALID_TARGET' : null;
    },
    resolve(ctx, submissions) {
      let { state, protections } = ctx;
      for (const actor of alivePlayers(state).filter((p) => p.role === 'EMPRESS')) {
        const target = submissions.get(actor.id)?.targets[0] ?? null;
        if (target !== null) protections = [...protections, target];
        state = updatePlayer(state, actor.id, (p) => ({
          ...p,
          roleState: { ...p.roleState, lastProtected: target },
        }));
      }
      return { ...ctx, state, protections };
    },
  },
};

/** VII — Le Chariot : la première attaque (hors vote du village) qui l'aurait tué échoue. */
const chariot: RoleHandler = {
  initialState: { shieldUsed: false },
  onAttacked(state, target, hit) {
    if (target.roleState['shieldUsed'] === true || hit.cause === 'vote') return null;
    const next = updatePlayer(state, target.id, (p) => ({
      ...p,
      roleState: { ...p.roleState, shieldUsed: true },
    }));
    return addEvent(next, { kind: 'attackSurvived', player: target.id }, [target.id]);
  },
};

/**
 * XI — La Force : survit une fois à l'attaque des loups ; ceux-ci l'apprennent.
 * Le camp de l'agresseur décide, pas son identifiant de rôle.
 */
const strength: RoleHandler = {
  initialState: { resisted: false },
  onAttacked(state, target, hit) {
    if (target.roleState['resisted'] === true) return null;
    if (hit.source === null || campOf(hit.source) !== 'wolves') return null;
    const next = updatePlayer(state, target.id, (p) => ({
      ...p,
      roleState: { ...p.roleState, resisted: true },
    }));
    // Les loups à prévenir sont ceux de la meute : le camp du rôle, pas l'allégeance.
    const wolves = alivePlayers(next)
      .filter((p) => campOf(p.role) === 'wolves')
      .map((p) => p.id);
    return addEvent(next, { kind: 'attackSurvived', player: target.id }, [target.id, ...wolves]);
  },
};

/**
 * VI — Les Amoureux : lie deux joueurs vivants, distincts. Cupidon peut se lier lui-même.
 * Chaque amoureux découvre l'identité et le rôle de l'autre.
 */
const lovers: RoleHandler = {
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      const [a, b] = choice.targets;
      if (choice.targets.length !== 2 || a === undefined || b === undefined || a === b) {
        return 'INVALID_TARGET';
      }
      return isValidTarget(state, actor, a, true) && isValidTarget(state, actor, b, true)
        ? null
        : 'INVALID_TARGET';
    },
    resolve(ctx, submissions) {
      let state = ctx.state;
      for (const [actorId, choice] of submissions) {
        const [a, b] = choice.targets;
        const pa = a === undefined ? undefined : findPlayer(state, a);
        const pb = b === undefined ? undefined : findPlayer(state, b);
        if (pa === undefined || pb === undefined) continue;
        state = { ...state, bonds: [...state.bonds, { kind: 'love', players: [pa.id, pb.id] }] };
        state = addEvent(state, { kind: 'linked', players: [pa.id, pb.id] }, [actorId]);
        state = addEvent(state, { kind: 'bonded', partner: pb.id, partnerRole: pb.role }, [pa.id]);
        state = addEvent(state, { kind: 'bonded', partner: pa.id, partnerRole: pa.role }, [pb.id]);
      }
      return { ...ctx, state };
    },
  },
};

/** XVI — La Tour : en mourant, abat un joueur (ou personne : `targets: []`). */
const tower: RoleHandler = {
  onDeath: {
    validate(state, actor, targets) {
      if (targets.length > 1) return 'INVALID_TARGET';
      const [target] = targets;
      if (target === undefined) return null;
      return isValidTarget(state, actor, target) ? null : 'INVALID_TARGET';
    },
    resolve(state, _actor, targets) {
      return { state, kills: targets };
    },
  },
};

/**
 * IV — L'Empereur : son rôle est révélé à tous dès le départ (événement public) ; son bulletin
 * pèse double (`voteWeight` dans le registre, lu par le moteur).
 */
const emperor: RoleHandler = {
  onSetup(state, player) {
    return addEvent(state, { kind: 'roleRevealed', player: player.id, role: player.role });
  },
};

/**
 * XIV — Tempérance : une fois dans la partie, pendant le vote du jour, déclare en secret
 * `options: ['annul']` ; si le vote de ce jour condamne quelqu'un, la sentence est levée.
 * Elle peut s'épargner elle-même. Aucun événement à la déclaration.
 */
const temperance: RoleHandler = {
  initialState: { annulUsed: false, annulRound: null },
  day: {
    validate(_state, actor, choice) {
      if (choice.options.length !== 1 || choice.options[0] !== 'annul') return 'INVALID_CHOICE';
      if (choice.targets.length > 0) return 'INVALID_TARGET';
      return actor.roleState['annulUsed'] === true ? 'ABILITY_SPENT' : null;
    },
    resolve(state, actor) {
      return updatePlayer(state, actor.id, (p) => ({
        ...p,
        roleState: { ...p.roleState, annulRound: state.round },
      }));
    },
  },
  intercept(state, holder, target, hit) {
    if (
      !holder.alive ||
      hit.cause !== 'vote' ||
      state.phase.kind !== 'day' ||
      holder.roleState['annulUsed'] === true ||
      holder.roleState['annulRound'] !== state.round
    ) {
      return null;
    }
    const next = updatePlayer(state, holder.id, (p) => ({
      ...p,
      roleState: { ...p.roleState, annulUsed: true },
    }));
    return addEvent(next, { kind: 'sentenceLifted', player: target.id });
  },
};

/**
 * XIX — Le Soleil : chaque nuit, rend un autre joueur insoupçonnable (jamais le même deux nuits
 * de suite) : le vote du jour suivant ne peut pas l'éliminer. La cible n'est pas prévenue.
 * `round` est le même pendant la nuit N et le jour N : le tampon `litRound` suffit.
 */
const sun: RoleHandler = {
  initialState: { lit: null, litRound: null },
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target === undefined) return null;
      if (!isValidTarget(state, actor, target)) return 'INVALID_TARGET';
      return actor.roleState['lit'] === target ? 'INVALID_TARGET' : null;
    },
    resolve(ctx, submissions) {
      let state = ctx.state;
      for (const actor of alivePlayers(state).filter((p) => p.role === 'SUN')) {
        const target = submissions.get(actor.id)?.targets[0] ?? null;
        state = updatePlayer(state, actor.id, (p) => ({
          ...p,
          roleState: { ...p.roleState, lit: target, litRound: state.round },
        }));
      }
      return { ...ctx, state };
    },
  },
  intercept(state, holder, target, hit) {
    if (
      hit.cause !== 'vote' ||
      holder.roleState['lit'] !== target.id ||
      holder.roleState['litRound'] !== state.round
    ) {
      return null;
    }
    return addEvent(state, { kind: 'sentenceLifted', player: target.id });
  },
};

/**
 * XXI — Le Monde : connaît dès le départ la liste exacte des rôles en jeu (doublons compris,
 * dans l'ordre du registre, donc sans indice sur qui les tient).
 */
const world: RoleHandler = {
  onSetup(state, player) {
    const roles = ROLE_IDS.flatMap((id) =>
      state.players.filter((p) => p.role === id).map(() => id),
    );
    return addEvent(state, { kind: 'composition', roles }, [player.id]);
  },
};

/**
 * VIII — La Justice : quand le village exécute un joueur (condamné direct, bulletins connus),
 * elle apprend si la sentence était juste (le condamné n'était pas du village) et si un loup
 * a voté contre lui. Aucun rôle n'est révélé.
 */
const justice: RoleHandler = {
  onWitness(state, witness, death) {
    if (death.cause !== 'vote' || death.votes === null) return state;
    const votes = death.votes;
    // Ce qui juge un camp lit l'allégeance : un loup converti exécuté est une sentence injuste.
    const dead = findPlayer(state, death.player);
    const just =
      dead === undefined ? campOf(death.role) !== 'village' : allegianceOf(dead) !== 'village';
    const wolfVote = Object.entries(votes).some(
      ([voter, target]) => target === death.player && findCampOf(state, voter) === 'wolves',
    );
    return addEvent(state, { kind: 'verdict', player: death.player, just, wolfVote }, [witness.id]);
  },
};

/** Allégeance d'un votant (le vote du Diable, solo, n'est pas un vote de loup). */
function findCampOf(state: GameState, id: PlayerId) {
  const player = findPlayer(state, id);
  return player === undefined ? null : allegianceOf(player);
}

/**
 * XVII — L'Étoile : en mourant, révèle à tous le rôle d'un joueur vivant (ou de personne :
 * `targets: []`, ce qu'est aussi un délai dépassé). Ne tue jamais.
 */
const star: RoleHandler = {
  onDeath: {
    validate(state, actor, targets) {
      if (targets.length > 1) return 'INVALID_TARGET';
      const [target] = targets;
      if (target === undefined) return null;
      return isValidTarget(state, actor, target) ? null : 'INVALID_TARGET';
    },
    resolve(state, _actor, targets) {
      const revealed = targets[0] === undefined ? undefined : findPlayer(state, targets[0]);
      if (revealed === undefined) return { state, kills: [] };
      return {
        state: addEvent(state, { kind: 'roleRevealed', player: revealed.id, role: revealed.role }),
        kills: [],
      };
    },
  },
};

/**
 * V — Le Pape : une fois dans la partie, convertit un joueur. Un joueur qui n'est pas solo
 * prend l'allégeance du Pape ; seul le converti l'apprend (jamais qui l'a converti). Viser un
 * solitaire consomme le pouvoir sans effet. S'abstenir ne le consomme pas. La cible n'est
 * jamais stockée dans `roleState` : `viewFor` l'enverrait au client.
 */
const hierophant: RoleHandler = {
  initialState: { conversionUsed: false },
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target === undefined) return null;
      if (actor.roleState['conversionUsed'] === true) return 'ABILITY_SPENT';
      return isValidTarget(state, actor, target) ? null : 'INVALID_TARGET';
    },
    resolve(ctx, submissions) {
      let state = ctx.state;
      for (const [actorId, choice] of submissions) {
        const targetId = choice.targets[0];
        const pope = findPlayer(state, actorId);
        const target = targetId === undefined ? undefined : findPlayer(state, targetId);
        if (pope === undefined || target === undefined) continue;
        const camp = allegianceOf(pope);
        state = updatePlayer(state, actorId, (p) => ({
          ...p,
          roleState: { ...p.roleState, conversionUsed: true },
        }));
        if (campOf(target.role) === 'solo') continue;
        state = updatePlayer(state, target.id, (p) => ({ ...p, camp }));
        state = addEvent(state, { kind: 'converted', camp }, [target.id]);
      }
      return { ...ctx, state };
    },
  },
};

/**
 * XII — Le Pendu : aucune action. Il gagne seul si le village le condamne par son vote
 * (chagrin, nuit, poison et tir ne comptent pas ; une sentence levée n'est pas une mort).
 */
const hangedMan: RoleHandler = {
  victory(state, holder) {
    const condemned = state.log.some(
      ({ event }) => event.kind === 'death' && event.player === holder.id && event.cause === 'vote',
    );
    return condemned ? 'hangedMan' : null;
  },
};

/**
 * XV — Le Diable : chaque nuit, tue seul un joueur (ou personne). Son attaque a pour source un
 * rôle solo : La Mort ne l'annule pas et La Force ne lui résiste pas (camp de la source), mais
 * L'Impératrice la bloque et Le Chariot l'encaisse. Il ne gagne que s'il est le dernier vivant.
 */
const devil: RoleHandler = {
  night: {
    validate({ state }, actor, choice) {
      if (!onlyOptions(choice, [])) return 'INVALID_CHOICE';
      if (choice.targets.length > 1) return 'INVALID_TARGET';
      const [target] = choice.targets;
      if (target === undefined) return null;
      return isValidTarget(state, actor, target) ? null : 'INVALID_TARGET';
    },
    resolve(ctx, submissions) {
      const targets = [...submissions.values()].flatMap((c) => c.targets.slice(0, 1));
      const attacks: Attack[] = [
        ...ctx.attacks,
        ...targets.map((target): Attack => ({ target, source: 'DEVIL' })),
      ];
      return { ...ctx, attacks };
    },
  },
  victory(state, holder) {
    const alive = alivePlayers(state);
    const sole = holder.alive && alive.length === 1;
    return sole && allegianceOf(holder) === 'solo' ? 'devil' : null;
  },
};

/** Le gestionnaire de chaque rôle. Le Mat n'a aucun pouvoir. */
export const HANDLERS: Readonly<Record<RoleId, RoleHandler>> = {
  FOOL: {},
  PRIESTESS: priestess,
  EMPRESS: empress,
  HIEROPHANT: hierophant,
  EMPEROR: emperor,
  LOVERS: lovers,
  CHARIOT: chariot,
  JUSTICE: justice,
  HERMIT: hermit,
  STRENGTH: strength,
  HANGED_MAN: hangedMan,
  DEATH: death,
  TEMPERANCE: temperance,
  DEVIL: devil,
  TOWER: tower,
  STAR: star,
  MOON: moon,
  SUN: sun,
  WORLD: world,
};
