// Pseudos et répliques des bots, en français et en anglais.
// Ces textes sont lus par des humains quand le script complète une table : courts, neutres,
// et jamais un mot sur un rôle. Aucun aléa ici : l'appelant choisit `n`.

export type BotLang = 'fr' | 'en';
export type ChatKind = 'lobby' | 'day' | 'wolves' | 'dead';

const LINES: Readonly<Record<BotLang, Readonly<Record<ChatKind, readonly string[]>>>> = {
  fr: {
    lobby: [
      'Salut tout le monde !',
      'Prêt pour une partie.',
      'Bonne chance à tous.',
      'On attend encore du monde ?',
      'Je suis là, lancez quand vous voulez.',
    ],
    day: [
      "Je ne sais pas trop qui croire pour l'instant.",
      'Quelqu\u2019un a une piste ?',
      'Restons calmes et discutons.',
      "J'écoute vos arguments avant de voter.",
      'Qui veut commencer ?',
      'Ça sent le piège, soyons prudents.',
    ],
    wolves: [
      "On s'accorde vite ?",
      'Je vous laisse choisir.',
      'Discrétion, ne nous faisons pas remarquer.',
      'Pas de précipitation.',
      'Je suis partant.',
    ],
    dead: [
      'Aïe, ça pique.',
      'Bien joué à vous.',
      'Je regarde la suite avec intérêt.',
      'Je ne m’attendais pas à ça.',
      'Bonne chance aux survivants.',
    ],
  },
  en: {
    lobby: [
      'Hi everyone!',
      'Ready for a game.',
      'Good luck, all.',
      'Are we waiting for more people?',
      "I'm here, start whenever you like.",
    ],
    day: [
      'Not sure who to trust right now.',
      'Anyone got a lead?',
      "Let's stay calm and talk.",
      "I'll hear your arguments before voting.",
      'Who wants to start?',
      'Smells like a trap, so let us be careful.',
    ],
    wolves: [
      'Can we agree quickly?',
      "I'll let you pick.",
      "Keep it quiet, let's not stand out.",
      'No rush.',
      "I'm in.",
    ],
    dead: [
      'Ouch, that stings.',
      'Well played, you lot.',
      "I'll watch the rest with interest.",
      "Didn't see that coming.",
      'Good luck to the survivors.',
    ],
  },
};

/** Pseudo d'un bot : « Bot 1 » pour l'index 0, identique dans les deux langues. */
export function botName(_lang: BotLang, index: number): string {
  return `Bot ${String(index + 1)}`;
}

/** Réplique de bot, choisie modulo la taille de la liste ; déterministe. */
export function chatLine(lang: BotLang, kind: ChatKind, n: number): string {
  const list = LINES[lang][kind];
  const i = ((Math.trunc(n) % list.length) + list.length) % list.length;
  return list[i] ?? '';
}

/** Tables brutes, exposées pour les tests. */
export const BOT_LINES = LINES;
