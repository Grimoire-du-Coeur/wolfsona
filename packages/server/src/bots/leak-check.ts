import type { RoleId } from '@wolfsona/shared';

/**
 * Vérificateur de fuite d'information : il rejoue les trames brutes reçues par chaque bot et
 * signale tout ce qu'un joueur n'aurait pas dû savoir. La vérité sur les rôles vient des bots
 * eux-mêmes (leur `you.role`), jamais du serveur.
 */

export interface BotTrace {
  readonly playerId: string;
  readonly token: string;
  /** Le rôle que ce bot a lu dans son propre `you.role` (`null` s'il ne l'a jamais reçu). */
  readonly role: RoleId | null;
  /** Trames brutes reçues, dans l'ordre (avant et après une éventuelle reprise). */
  readonly frames: readonly string[];
}

export interface LeakCheckOptions {
  /** Ce rôle connaît-il ses alliés ? Par défaut, seul MOON. */
  readonly knowsAllies?: (role: RoleId) => boolean;
}

type Rec = Readonly<Record<string, unknown>>;

function rec(value: unknown): Rec | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : [];
}

const defaultKnowsAllies = (role: RoleId): boolean => role === 'MOON';

export function findLeaks(bots: readonly BotTrace[], opts: LeakCheckOptions = {}): string[] {
  const knowsAllies = opts.knowsAllies ?? defaultKnowsAllies;
  const truth = new Map<string, RoleId>();
  for (const bot of bots) if (bot.role !== null) truth.set(bot.playerId, bot.role);

  const leaks: string[] = [];
  // Liens `bonded` reçus : viewer -> partenaires annoncés (pour la vérification de réciprocité).
  const bondsSeen = new Map<string, Set<string>>();
  const bondFrames: { bot: string; frame: number; partner: string }[] = [];

  for (const bot of bots) {
    const report = (frame: number, message: string) =>
      leaks.push(`Bot ${bot.playerId}, trame ${String(frame)} : ${message}`);
    const myRole = bot.role;
    const wolf = myRole !== null && knowsAllies(myRole);
    const partners = new Set<string>();
    const seenEvents = new Set<string>();
    let alive = true;
    bondsSeen.set(bot.playerId, partners);

    bot.frames.forEach((raw, i) => {
      for (const other of bots) {
        if (other.playerId !== bot.playerId && other.token !== '' && raw.includes(other.token)) {
          report(i, `contient le jeton du bot ${other.playerId} (jeton d'autrui)`);
        }
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        report(i, 'trame non JSON');
        return;
      }
      const msg = rec(parsed);
      if (msg === null) {
        report(i, "trame JSON qui n'est pas un objet");
        return;
      }

      if (msg['type'] === 'chat') {
        checkChat(rec(msg['message']));
      } else if (msg['type'] === 'chatHistory') {
        for (const m of list(msg['messages'])) checkChat(rec(m), true);
      } else if (msg['type'] === 'state') {
        checkState(msg);
      }

      function checkChat(m: Rec | null, history = false): void {
        if (m === null) return;
        const where = history ? ' (historique)' : '';
        if (m['channel'] === 'wolves' && !wolf) {
          report(i, `message du canal loups reçu par un non-loup${where}`);
        }
        if (m['channel'] === 'dead' && alive) {
          report(i, `message du canal morts reçu par un joueur vivant${where}`);
        }
      }

      function checkState(s: Rec): void {
        const view = rec(s['view']);
        if (view === null) return;
        const you = rec(view['you']);
        if (you !== null) {
          if (you['id'] !== bot.playerId) report(i, 'la vue appartient à un autre joueur (you.id)');
          if (myRole !== null && you['role'] !== myRole) {
            report(i, `you.role (${String(you['role'])}) diffère du rôle du bot (${myRole})`);
          }
          if (typeof you['alive'] === 'boolean') alive = you['alive'];
        }
        const ended = view['phase'] === 'ended';
        const yourTurn = view['yourTurn'] === true;

        for (const raw of list(view['events'])) {
          const e = rec(raw);
          if (e === null) continue;
          const key = JSON.stringify(e);
          if (seenEvents.has(key)) continue;
          seenEvents.add(key);
          checkEvent(e);
        }

        for (const raw of list(view['players'])) {
          const p = rec(raw);
          if (p === null || typeof p['id'] !== 'string' || p['role'] === null) continue;
          const id = p['id'];
          const shown = p['role'] as RoleId;
          const real = truth.get(id);
          if (real !== undefined && real !== shown) {
            report(i, `rôle révélé faux pour ${id} : ${shown} au lieu de ${real}`);
          }
          const admitted =
            id === bot.playerId ||
            p['alive'] === false ||
            ended ||
            partners.has(id) ||
            (wolf && shown === myRole);
          if (!admitted) {
            report(i, `rôle de ${id} (${shown}) révélé alors qu'il est vivant et inconnu`);
          }
        }

        if (view['allyChoices'] !== null && view['allyChoices'] !== undefined && !wolf) {
          report(i, 'allyChoices non nul chez un non-loup');
        }
        if (view['attacks'] !== null && view['attacks'] !== undefined) {
          if (myRole !== 'DEATH') report(i, "attacks non nul chez un joueur qui n'est pas La Mort");
          else if (!yourTurn) report(i, 'attacks non nul hors du tour de La Mort');
        }
        const deadline = s['deadline'];
        if (view['phase'] === 'night' && !yourTurn && deadline !== null && deadline !== undefined) {
          report(i, "deadline non nulle la nuit alors que ce n'est pas son tour");
        }
      }

      function checkEvent(e: Rec): void {
        const kind = e['kind'];
        switch (kind) {
          case 'inspection':
            if (myRole !== 'PRIESTESS') report(i, 'événement inspection chez un non-Prêtresse');
            break;
          case 'linked':
            if (myRole !== 'LOVERS') report(i, 'événement linked chez un non-Cupidon (LOVERS)');
            break;
          case 'glimpse':
            if (myRole !== 'HERMIT') report(i, 'événement glimpse chez un non-Ermite');
            break;
          case 'wolvesChoice':
            if (!wolf) report(i, 'événement wolvesChoice chez un non-loup');
            break;
          case 'bonded': {
            const partner = e['partner'];
            if (typeof partner !== 'string') break;
            partners.add(partner);
            bondFrames.push({ bot: bot.playerId, frame: i, partner });
            const real = truth.get(partner);
            if (real !== undefined && e['partnerRole'] !== real) {
              report(
                i,
                `bonded annonce un rôle faux pour ${partner} : ${String(e['partnerRole'])}`,
              );
            }
            break;
          }
          case 'death': {
            const dead = e['player'];
            const real = typeof dead === 'string' ? truth.get(dead) : undefined;
            if (real !== undefined && e['role'] !== real) {
              report(i, `death annonce un rôle faux pour ${String(dead)} : ${String(e['role'])}`);
            }
            break;
          }
          default:
            break;
        }
      }
    });
  }

  // Un lien est réciproque : si A apprend que B est son partenaire, B doit l'apprendre de A.
  for (const b of bondFrames) {
    const other = bondsSeen.get(b.partner);
    if (other !== undefined && !other.has(b.bot)) {
      leaks.push(
        `Bot ${b.bot}, trame ${String(b.frame)} : bonded avec ${b.partner}, qui n'a reçu aucun lien en retour`,
      );
    }
  }
  return leaks;
}
