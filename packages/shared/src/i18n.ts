/**
 * Textes des rôles, en français et en anglais. Les noms viennent de ARCANA ; ici, seulement
 * la description en une phrase montrée au joueur, indexée par `RoleDefinition.i18nKey`.
 */
export type Locale = 'fr' | 'en';

export const ROLE_TEXTS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  fr: {
    'role.fool': 'Aucun pouvoir : ta seule arme est ta parole pendant le débat.',
    'role.priestess': "Chaque nuit, tu découvres le camp d'un joueur.",
    'role.lovers':
      'La première nuit, tu lies deux joueurs : ils se découvrent et meurent ensemble.',
    'role.hermit': 'Pendant le tour des loups, tu peux entrouvrir les yeux et en apercevoir un.',
    'role.death': 'Deux potions, une fois chacune : annuler la mort de la nuit, ou tuer un joueur.',
    'role.tower': 'En mourant, tu abats immédiatement un joueur de ton choix.',
    'role.moon': 'Chaque nuit, les loups se concertent et dévorent une victime.',
  },
  en: {
    'role.fool': 'No power: your only weapon is your voice during the debate.',
    'role.priestess': "Each night, you learn one player's side.",
    'role.lovers':
      'On the first night, you bind two players: they know each other and die together.',
    'role.hermit': "During the wolves' turn, you may peek and glimpse one of them.",
    'role.death': "Two potions, once each: undo the night's death, or kill a player.",
    'role.tower': 'When you die, you immediately take down a player of your choice.',
    'role.moon': 'Each night, the wolves confer and devour a victim.',
  },
};
