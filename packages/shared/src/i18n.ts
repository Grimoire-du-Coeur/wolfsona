/**
 * Textes des rôles, en français et en anglais. Les noms viennent de ARCANA ; ici, seulement
 * la description en une phrase montrée au joueur, indexée par `RoleDefinition.i18nKey`.
 */
export type Locale = 'fr' | 'en';

export const ROLE_TEXTS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  fr: {
    'role.fool': 'Aucun pouvoir : ta seule arme est ta parole pendant le débat.',
    'role.priestess': "Chaque nuit, tu découvres le camp d'un joueur.",
    'role.empress':
      'Chaque nuit, tu protèges un joueur des attaques de la nuit, jamais le même deux nuits de suite.',
    'role.chariot':
      "La première attaque qui devrait te tuer, d'où qu'elle vienne, échoue en silence ; le vote du village n'en est pas une.",
    'role.strength':
      "Tu survis une seule fois à l'attaque des loups, mais ils sauront que tu leur as résisté.",
    'role.lovers':
      'La première nuit, tu lies deux joueurs : ils se découvrent et meurent ensemble.',
    'role.hermit': 'Pendant le tour des loups, tu peux entrouvrir les yeux et en apercevoir un.',
    'role.death': 'Deux potions, une fois chacune : annuler la mort de la nuit, ou tuer un joueur.',
    'role.tower': 'En mourant, tu abats immédiatement un joueur de ton choix.',
    'role.moon': 'Chaque nuit, les loups se concertent et dévorent une victime.',
    'role.world':
      'Dès le début, tu connais la liste exacte des rôles en jeu, mais pas qui les tient.',
    'role.justice':
      "Quand le village exécute un joueur, tu apprends si la sentence était juste et si un loup l'a votée.",
    'role.emperor': 'Ton vote compte double, mais tout le monde sait dès le début qui tu es.',
    'role.temperance':
      'Une fois dans la partie, pendant le vote, tu peux lever la sentence : le condamné du jour est épargné.',
    'role.sun':
      "Chaque nuit, tu rends un autre joueur insoupçonnable : le vote du lendemain ne peut pas l'éliminer.",
    'role.hierophant':
      "Une fois dans la partie, la nuit, tu convertis un joueur : s'il servait les loups, il gagne désormais avec le village, sans que personne d'autre le sache.",
    'role.hangedMan':
      "Tu ne gagnes que si le village te condamne par son vote : la partie s'arrête alors sur ta seule victoire.",
    'role.devil':
      'Chaque nuit, tu tues seul un joueur ; ni loup ni villageois, tu ne gagnes que si tu es le dernier vivant.',
    'role.star': "En mourant, tu révèles à tous le rôle d'un joueur vivant de ton choix.",
    'role.magician':
      "Chaque nuit, tu désignes un joueur : jusqu'à l'aube, il paraît du camp opposé à qui le sonde ; tu gagnes avec les loups, sans les connaître.",
    'role.fortune':
      'Chaque nuit, tu désignes un autre joueur et la roue décide : le sonder, le protéger des attaques de la nuit, ou le rendre insoupçonnable au vote du lendemain.',
    'role.judgement':
      "Une fois dans la partie, la nuit, tu ramènes un mort à la vie : il se relève à l'aube tel qu'il est tombé.",
  },
  en: {
    'role.fool': 'No power: your only weapon is your voice during the debate.',
    'role.priestess': "Each night, you learn one player's side.",
    'role.empress':
      "Each night, you shield one player from the night's attacks, never the same one twice in a row.",
    'role.chariot':
      'The first attack that should kill you, wherever it comes from, silently fails; the village vote is not an attack.',
    'role.strength': "You survive the wolves' attack once, but they will know you withstood them.",
    'role.lovers':
      'On the first night, you bind two players: they know each other and die together.',
    'role.hermit': "During the wolves' turn, you may peek and glimpse one of them.",
    'role.death': "Two potions, once each: undo the night's death, or kill a player.",
    'role.tower': 'When you die, you immediately take down a player of your choice.',
    'role.moon': 'Each night, the wolves confer and devour a victim.',
    'role.world':
      'From the start, you know the exact list of roles in play, but not who holds them.',
    'role.justice':
      'When the village executes a player, you learn whether the sentence was just and whether a wolf voted for it.',
    'role.emperor': 'Your vote counts twice, but everyone knows who you are from the start.',
    'role.temperance':
      "Once per game, during the vote, you may lift the sentence: the day's condemned is spared.",
    'role.sun':
      "Each night, you put another player above suspicion: the next day's vote cannot eliminate them.",
    'role.hierophant':
      'Once per game, at night, you convert a player: if they served the wolves, they now win with the village, and nobody else knows.',
    'role.hangedMan':
      'You only win if the village condemns you by vote: the game then ends on your sole victory.',
    'role.devil':
      'Each night, you kill a player alone; neither wolf nor villager, you only win if you are the last one alive.',
    'role.star': 'When you die, you reveal to everyone the role of a living player of your choice.',
    'role.magician':
      'Each night, you designate a player: until dawn, they appear to be on the opposite side to anyone who probes them; you win with the wolves, without knowing them.',
    'role.fortune':
      "Each night, you designate another player and the wheel decides: probe them, shield them from the night's attacks, or make them above suspicion at the next day's vote.",
    'role.judgement':
      'Once per game, at night, you bring a dead player back to life: they rise at dawn just as they fell.',
  },
};
