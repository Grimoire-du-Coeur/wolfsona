# ⚙️ Le moteur de règles

Ce document décrit **comment** `@wolfsona/shared` applique les règles. Le **pourquoi** est dans
[DESIGN.md](DESIGN.md) et [ARCHITECTURE.md](ARCHITECTURE.md).

## En une phrase

```ts
apply(state, action, rng) → { ok: true, state } | { ok: false, code }
```

Une fonction pure : elle ne modifie jamais l'état reçu, n'a pas d'horloge, et ne tire au sort
qu'avec le générateur qu'on lui passe. Une partie se rejoue à l'identique à partir de sa liste
d'actions et de la graine du générateur.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `registry.ts` | Les 22 rôles : arcane, camp, priorité nocturne, effectif maximal. Des données. |
| `handlers.ts` | Le pouvoir de chaque rôle : validation et résolution de son action. |
| `compositions.ts` | La composition imposée pour chaque effectif, de 6 à 12. |
| `engine.ts` | Les phases, la cascade des morts, la victoire. Ne connaît aucun rôle par son nom. |
| `view.ts` | `viewFor(state, joueur)` : la seule chose que le serveur envoie au client. |
| `state.ts` | Les types de l'état, des événements et des codes d'erreur. |

## Les actions

| Action | Quand |
|---|---|
| `night` | Un joueur dont c'est l'étape soumet son choix (`targets`, `options`). Il peut changer d'avis tant que l'étape n'est pas résolue. |
| `day` | Le jour, pouvoir d'un vivant (Tempérance). Ne clôt pas le vote. Relayée par le serveur (`action` `{ kind: 'day' }`). Refus dans l'ordre : `WRONG_PHASE`, `UNKNOWN_PLAYER`, `PLAYER_DEAD`, `NOT_YOUR_TURN` (rôle sans pouvoir de jour), puis validation du rôle. |
| `vote` | Le jour, un vivant vote contre un joueur, ou blanc (`null`). |
| `deathAction` | Un mort dont le pouvoir se déclenche (La Tour) choisit sa cible. |
| `timeout` | Le minuteur du serveur a expiré : la phase se résout avec ce qui a été reçu. |

Une étape ou un vote se résout **dès que tous les joueurs attendus ont agi**, ou au `timeout`.
Le moteur n'a pas de minuteur : c'est le serveur qui décide quand une phase finit.

## Le déroulement

```
début de partie : onSetup (Le Monde reçoit la composition ; L'Empereur est révélé publiquement)
nuit : étape par étape, dans l'ordre des priorités
  └─ aube : protections, puis résistances, puis morts, toutes ensemble
       └─ morts en cascade (amoureux) → témoins (onWitness) → pouvoirs de mort (La Tour, L'Étoile), un par un
            └─ victoire ? (d'abord les crochets `victory`, puis les camps) sinon → jour
jour : pouvoirs de jour (`day`) et vote pondéré
  └─ coup du vote → interception (Soleil, Tempérance) ? sentence levée : élimination → cascade → pouvoirs de mort → victoire ? sinon → nuit suivante
```

- **Ordre des défenses** : sauvetage de La Mort (déjà appliqué pendant la nuit), puis
  protections (`ctx.protections`, à l'aube), puis interception (`intercept`), puis résistances
  innées (`onAttacked`). Une résistance n'est
  consommée que si l'attaque porte vraiment.
- **Les morts de la nuit ne tombent qu'à l'aube.** Une victime des loups qui agit plus tard dans
  la nuit (La Papesse) agit encore. La Mort voit donc la victime et peut la sauver.
- **La victoire n'est vérifiée qu'une fois toute la cascade résolue**, tir de La Tour compris.
  `checkVictory` consulte d'abord le crochet `victory` de chaque joueur (mort ou vif, dans l'ordre
  des joueurs ; le premier résultat non nul l'emporte), puis : plus aucun vivant (`none`), le couple
  mixte seul debout (`lovers`), le village, les loups.

## Les erreurs

Le moteur renvoie des codes (`NOT_YOUR_TURN`, `INVALID_TARGET`…), jamais de phrases : le
client les traduit.

## Les choix faits là où les documents se taisent

**Validés pour la v1** le 06/12/2026, tels qu'implémentés ; ils seront rediscutés après la
première partie de test à 7 joueurs
([#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16)). Chacun tient en une ligne de
code et peut changer sans toucher au reste.

Aucun choix de règle du moteur ou du salon n'est modifié par la partie de test : chaque ligne sera
rediscutée après elle, avec la grille de [PLAYTEST.md](PLAYTEST.md).

| Situation | Choix actuel |
|---|---|
| Fin du vote du jour | Dès que tous les vivants ont voté, le vote est clos : plus personne ne peut changer d'avis. Idem pour l'étape des loups. |
| Victoire des loups | Quand il reste un hostile (allégeance loups) et que tous les vivants ont un **rôle** de loup, pas dès la parité loups / villageois. |
| Égalité au vote du jour | Personne n'est éliminé. |
| Égalité au vote des loups | Tirage au sort parmi les plus votés. Aucun vote : pas de victime. |
| Cupidon | Peut se lier lui-même. S'il ne choisit pas à temps, personne n'est lié. |
| Les amoureux | Découvrent l'identité **et le rôle** de l'autre. |
| La Mort | Peut se sauver elle-même, et utiliser ses deux potions la même nuit. |
| L'Ermite | `options: ['peek']` : aperçoit un loup tiré au sort. Le risque d'être repéré n'est **pas encore** modélisé. |
| La Tour | Peut ne viser personne. Son minuteur expiré : elle ne tire pas. |
| Fin de partie | Tous morts : `none`. Le couple mixte (mixte selon l'allégeance) gagne s'il est le dernier debout. |
| Rôles révélés | Le rôle d'un mort est public. Tout est révélé à la fin. |
| Compositions | Proposées, non tirées d'un document : à éprouver en jouant. |
| L'Impératrice : auto-protection | Peut se protéger elle-même. |
| L'Impératrice : poison | Bloque aussi le poison de La Mort, pas seulement les loups. |
| L'Impératrice : portée | Les attaques de la nuit seulement : ni vote, ni tir de La Tour, ni chagrin d'amour. |
| L'Impératrice : remise à zéro | Une nuit sans protection remet à zéro l'interdiction de reprendre la même cible. |
| L'Impératrice : priorité | 20 : elle agit avant les loups. |
| L'Impératrice : application | La protection s'applique à l'aube : La Mort voit quand même la victime et peut gaspiller sa potion. |
| L'Impératrice : information | Aucun retour : personne n'apprend si la protection a servi. |
| Le Chariot : « attaque » | Un coup d'un pouvoir (loups, poison, tir de La Tour). Le vote n'en est pas un (la survie publique serait une certitude) ; le chagrin d'amour non plus. |
| Le Chariot : cumul | Loups et poison la même nuit : la première attaque est encaissée, la seconde tue. |
| Le Chariot : discrétion | Seul lui le sait (événement privé `attackSurvived`). |
| La Force : loups | Ne résiste qu'une fois, et seulement à une attaque du camp des loups (jugé par camp de l'agresseur). Poison, tir de La Tour et vote la tuent. |
| La Force : information | Les loups vivants apprennent que leur proie a résisté (`attackSurvived`). |
| Ordre des défenses | Sauvetage de La Mort, puis protection, puis résistance innée. |
| Effectif maximal | 1 pour L'Impératrice, Le Chariot et La Force. |
| Compositions par défaut | Les trois rôles sont disponibles mais absents des compositions par défaut. |
| Le Monde : information | Reçoit avant la nuit 1 un événement privé `composition` : tous les rôles de la partie, doublons et son propre rôle compris, triés dans l'ordre du registre (jamais l'ordre des joueurs). |
| Le Monde : composition | Figée au départ : elle n'est pas mise à jour quand des joueurs meurent. Aucune action. |
| La Justice : verdict | Quand le vote tue directement un joueur et qu'elle est vivante (et n'est pas la condamnée), événement privé `verdict` : sentence juste ou non, et au moins un loup a voté contre lui. Ne nomme personne. |
| La Justice : « juste » | Le condamné n'est pas du camp village, jugé par son allégeance (`allegianceOf`) : un loup converti par Le Pape exécuté est une sentence injuste. `wolfVote` lit aussi l'allégeance des votants. |
| La Justice : portée | Ni chagrin d'amour, ni tir de La Tour, ni vote sans élimination. Le verdict est posé avant la cascade de chagrin. |
| La Justice : pesée des voix | Le rôle des morts étant public, le verdict nu n'apprendrait rien : on y ajoute si un loup a voté (`wolfVote`). |
| L'Étoile : déclenchement | À sa mort, quelle qu'en soit la cause (loups, poison, vote, tir de La Tour, chagrin d'amour). |
| L'Étoile : révélation | Révèle à tous, loups compris, le rôle exact d'un joueur vivant autre qu'elle (événement public `roleRevealed`). Peut s'abstenir ; minuteur expiré : rien. Le rôle révélé reste visible de tous. |
| L'Étoile : ordre et issue | Avec La Tour, l'ordre dans la file est l'ordre des morts. Elle agit même si l'issue de la partie est déjà jouée. |
| Effectif maximal et camp | 1 pour Le Monde, La Justice et L'Étoile ; tous trois du camp village. |
| Compositions par défaut | Le Monde, La Justice et L'Étoile sont disponibles (`createGameWithRoles`) mais absents des compositions par défaut. |
| L'Empereur : camp et effectif | Village, 1 au plus. |
| L'Empereur : publicité | Public pour tous, loups compris, dès avant la nuit 1 (événement public `roleRevealed` posé par `onSetup`). Certitude assumée, payée par le fait d'être la cible évidente des loups. |
| L'Empereur : poids | Bulletin de poids 2 (`voteWeight`). Une égalité pondérée n'élimine personne. |
| L'Empereur : La Justice | Elle voit les bulletins bruts, sans pondération. |
| L'Empereur : mort | Mort, il ne vote plus. |
| Tempérance : forme | Pouvoir de jour réactif (action `day`, `options: ['annul']`). Alternative écartée : une décision de nuit, à l'aveugle. |
| Tempérance : moment | À déclarer avant la clôture : le vote se clôt au dernier bulletin, elle peut donc retenir le sien. |
| Tempérance : déclaration | Secrète (aucun événement) ; l'effet joue à la clôture (dernier bulletin ou `timeout`). |
| Tempérance : annonce | Événement public et anonyme `sentenceLifted`. |
| Tempérance : consommation | Consommée seulement si elle épargne quelqu'un ; la déclaration expire avec le jour. |
| Tempérance : soi-même | Peut s'épargner. |
| Tempérance : sentence levée | Aucune mort : ni Justice, ni Tour, ni Étoile, ni chagrin. |
| Tempérance : portée | Ne couvre que le vote. |
| Le Soleil : cible | Pas lui-même. |
| Le Soleil : répétition | Pas deux nuits de suite ; une nuit sans choix remet à zéro. |
| Le Soleil : information | Immunité secrète. Alternative écartée : une annonce publique à l'aube. |
| Le Soleil : votes | Les votes contre l'immunisé sont acceptés ; s'il est en tête, personne n'est éliminé et `sentenceLifted` est public. |
| Le Soleil : durée | Tient si Le Soleil meurt cette nuit ; ne vaut que pour le jour du même tour. |
| Le Soleil : portée | Ne protège que du vote. |
| Le Soleil : loups | Peut immuniser un loup. |
| Le Soleil : priorité | 60 : après La Papesse, avant La Mort. |
| Soleil + Tempérance | Le premier dans l'ordre des joueurs écarte le coup ; l'autre n'est pas consommé. |
| Effectif maximal et camp | 1 pour L'Empereur, Tempérance et Le Soleil ; tous trois du camp village. |
| Compositions par défaut | L'Empereur, Tempérance et Le Soleil sont disponibles mais absents des compositions par défaut. |
| Gagnants `hangedMan` et `devil` | Deux valeurs de plus pour `Winner` : le Pendu et le Diable gagnent seuls, ni avec le village, ni avec les loups. |
| Le Pendu : victoire | Seulement sur condamnation **directe** par le vote du village (événement `death` de cause `vote`). Vérifiée après la cascade et les pouvoirs de mort ; prioritaire sur toute autre victoire (crochet `victory`, consulté en premier). |
| Le Pendu : sentence levée | Une sentence levée (Tempérance, Soleil) n'est pas une mort : pas de victoire. |
| Le Pendu : amoureux | Amoureux, il gagne seul : si le chagrin emporte son partenaire ou vide la table, `hangedMan` l'emporte quand même. |
| Le Pendu : vivant | Il ne bloque pas la victoire du village (pas de `threat`) ; seule la condition des loups (tous les vivants ont un rôle de loup) est empêchée par sa présence. |
| Le Diable : priorité | 80, après La Mort : au moment où elle choisit, l'attaque du Diable n'existe pas encore. Elle ne la voit pas et son soin ne l'annule pas (il n'annule que les attaques de source loups). |
| Le Diable : défenses | L'Impératrice la bloque ; Le Chariot l'encaisse ; La Force y succombe (la source est solo, pas loups) ; aucune immunité (le Soleil ne couvre que le vote). |
| Le Diable : meute | Camp `solo` : absent de la meute, du tour des loups et du chat des loups, qui ne le connaissent pas et qu'il ne connaît pas. L'Ermite n'aperçoit jamais que de vrais loups. |
| Le Diable : victoire | Dernier vivant seulement. Tant qu'il vit, le village n'a pas gagné (`threat`) ; les loups ne gagnent pas non plus (un vivant sans rôle de loup). Diable et dernier loup : la partie continue ; si les deux meurent ensemble, `none`. |
| Le Diable : amoureux | Un amoureux lié au Diable ne peut gagner que par `lovers` (couple mixte seul debout), jamais avec lui. |
| La Papesse : camps apparents | Elle lit `appearsAs` avant l'allégeance : Le Pendu paraît du village, Le Diable des loups. Un converti montre son nouveau camp. |
| Le Pape : usage | Une fois dans la partie, n'importe quelle nuit. S'abstenir (aucune cible) ne consomme pas le pouvoir. Pouvoir consommé (`conversionUsed`) → `ABILITY_SPENT`. L'effet est définitif, même après la mort du Pape. |
| Le Pape : cibles | Tout autre vivant. Un villageois visé est prévenu comme les autres (il apprend « ton camp est village »). Un solitaire (Pendu, Diable) est inconvertible : le pouvoir est consommé sans effet ni événement. |
| Le Pape : information | Silence envers le Pape : il n'apprend rien (même pas si la cible était inconvertible). Le converti reçoit l'événement privé `converted` et n'apprend que son nouveau camp, jamais l'auteur. |
| Allégeance contre rôle | Ce qui juge un camp lit l'allégeance (`allegianceOf` : victoire, couple mixte, La Justice, Papesse, vote de loup) ; ce qui juge qui agit ou qui attaque lit le **rôle** (`campOf` : meute, chat, La Lune, L'Ermite, source d'une attaque de loups pour La Mort et La Force). |
| Loup converti | Reste dans la meute : il agit et vote avec elle, et compte comme loup pour La Mort et La Force. Mais il gagne avec le village. Le dernier loup converti donne la victoire au village ; un converti seul face aux vrais loups : `wolves` (tous les vivants ont un rôle de loup). Un couple loup converti + villageois n'est plus mixte. |
| `PlayerSummary.camp` | Allégeance d'un joueur, visible de lui seul et de tous en fin de partie (`null` sinon, même mort, allié ou amoureux) : un converti l'est en secret. |
| Effectif maximal et camp | 1 pour Le Pape (village), Le Pendu et Le Diable (solo). |
| Compositions par défaut | Le Pape, Le Pendu et Le Diable sont disponibles mais absents des compositions par défaut. |
| Le Bateleur : camp | Camp loups, mais hors meute (`knowsAllies: false`) : ni vu ni voyant, absent du chat des loups ; les loups peuvent le dévorer. Marqué `follower` : il ne bloque pas la victoire du village, même seul survivant. |
| Le Bateleur : illusion | Inverse le camp apparent de la cible (`Player.disguise`), valable la seule nuit en cours ; prioritaire sur `appearsAs` et sur une conversion. Trompe tout pouvoir d'enquête : La Papesse et la sonde de La Roue. |
| Le Bateleur : cible | Soi-même permis, jamais le même joueur deux nuits de suite (une nuit sans choix remet à zéro). Aucun retour pour lui, la cible ni l'enquêteur. Lui-même paraît du camp des loups. |
| Le Bateleur : La Justice | Son allégeance est loups : son bulletin compte comme un vote de loup (`wolfVote`) et son exécution est une sentence juste. |
| Le Bateleur : priorité | 45 : après le tour des loups, avant La Papesse. |
| La Roue : tirage | À la résolution de la nuit, après le choix d'une cible à l'aveugle : `rng` n'existe pas dans `startNight`. Liste fixe `[PRIESTESS, EMPRESS, SUN]`, tirage uniforme. Pas de tirage sans cible ; jamais elle-même. |
| La Roue : pouvoirs d'origine | Aucune de leurs contraintes (pas d'interdiction de reprendre la même cible). |
| La Roue : information | Elle apprend le pouvoir tiré (événement privé `fortune`), pas s'il a servi. |
| La Roue : durée | Protection et immunité tiennent si elle meurt cette nuit. |
| La Roue : Soleil et Tempérance | Le premier dans l'ordre des joueurs écarte le coup (même `intercept`). |
| La Roue : priorité | 55 : après La Papesse, avant Le Soleil. |
| Le Jugement : moment | Priorité 90, en dernier ; le retour a lieu à l'aube. Le ressuscité n'est ni ciblable ni acteur cette nuit. |
| Le Jugement : cibles | Seuls les morts d'avant cette nuit, tout mort éligible, loup compris. S'abstenir ne consomme pas le pouvoir. |
| Le Jugement : ressuscité | Garde rôle, allégeance (conversion comprise) et ressources dépensées (potions, bouclier du Chariot, résistance de La Force, conversion du Pape). La Tour et L'Étoile se déclenchent de nouveau à une seconde mort. |
| Le Jugement : amoureux | Le lien d'amour reste, mais le partenaire reste mort. |
| Le Jugement : information | Son rôle reste public. Annonce publique et anonyme `revived`. Elle tient si Le Jugement meurt cette nuit. |
| Effectif maximal et camp | 1 pour Le Bateleur (loups, `follower`), La Roue et Le Jugement (village). |
| Compositions par défaut | Le Bateleur, La Roue et Le Jugement sont disponibles mais absents des compositions par défaut. |
| Serveur | L'action `day` est relayée par le serveur (voir « Le salon et le serveur »). |
| Simulateur : débat | Aucun. Les robots ne partagent aucune information privée (ni inspection, ni lien, ni rôle appris). Limite majeure de l'outil : elle désavantage le village. |
| Simulateur : ordre des bulletins | Mélangé à la graine. Les pouvoirs de jour (Tempérance) jouent avant le bulletin de leur porteur. |
| Simulateur : aucun choix valide | Le robot s'abstient : le pilote envoie `timeout` pour son étape. |
| Simulateur : plafonds | 50 manches ou 5000 actions. Au-delà, la partie est « bloquée » et comptée comme anomalie. |
| Simulateur : effectifs hors 6 à 12 | Base extrapolée : environ un loup pour quatre, rôles de la composition à 12 complétés par des Mats ; à 5 : un loup, La Papesse, La Mort, deux Mats. Proposition de l'outil uniquement. |
| Simulateur : effet d'un pouvoir | Écart apparié (mêmes graines) du taux de victoire du village entre la composition avec le rôle et la même composition avec un Mat à sa place. |
| Simulateur : « casse » | Un rôle casse si l'écart dépasse 10 points en valeur absolue avec un intervalle de confiance qui exclut 0, ou si le taux de victoire du village sort de [40 % ; 60 %], ou si le pouvoir n'est jamais utilisé. |
| Simulateur : lecture de « casse » | Les robots désavantagent le village (pas de débat) : la base est presque toujours hors de [40 % ; 60 %], donc la condition de taux est vraie pour presque tous les arcanes. Le critère qui les départage est l'écart apparié. |
| Simulateur : propositions de compositions | Une par effectif de 5 à 18, réglées pour un taux de victoire du village dans [40 % ; 60 %] face aux robots, couvrant les 22 arcanes. Jamais appliquées : `compositions.ts` reste au mainteneur, et 5 ou 13 à 18 supposeraient de changer `MIN_PLAYERS` et `MAX_PLAYERS`. |
| Simulateur : graine et `--roles` | La graine d'une partie est dérivée de (graine, indice de la partie). Format de `--roles` : `ROLE[:n],...` (p. ex. `MOON:2,PRIESTESS`). |

## Simulateur d'équilibrage

Un outil de développement, dans `packages/shared/scripts/` (hors bundle, hors `dist`, hors seuil
de couverture, mais testé), fait jouer des milliers de parties à des robots pour estimer ce que
vaut chaque rôle à chaque effectif. Les robots ne décident que depuis `viewFor`, comme un
joueur.

```bash
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1
npm run campaign --workspace @wolfsona/shared
```

Le rapport est dans [`EQUILIBRAGE.md`](EQUILIBRAGE.md) (méthode, limites, réponse à l'issue #16, effet de chaque arcane par effectif, propositions). L'outil ne modifie ni le moteur ni
`compositions.ts` : il propose, le mainteneur décide. Ses propres choix (pas de débat, plafonds,
définition de « casse »…) sont les lignes « Simulateur » du tableau ci-dessus.

## Ajouter un arcane

1. Ajouter son identifiant à `RoleId` et son entrée dans `ROLES` (`registry.ts`).
2. Écrire son gestionnaire dans `handlers.ts` : `night` s'il agit la nuit, `onDeath` s'il agit
   en mourant, `onAttacked` s'il résiste, `initialState` s'il a des ressources à suivre, `onSetup` s'il agit à la création de la partie,
   `onWitness` s'il réagit à une mort réelle, `day` s'il a un pouvoir de jour, `intercept` s'il
   écarte les coups d'un tiers.
3. Ajouter sa description FR et EN dans `i18n.ts`.
4. Écrire ses tests, en particulier ses combinaisons avec les autres rôles.

- `onAttacked(state, target, hit)` : résistance passive. Appelé quand un coup (`hit` : `cause`
  et `source`, le rôle agresseur ou `null` pour le vote) devrait tuer `target`. Renvoie le nouvel
  état si le coup est encaissé (le gestionnaire pose lui-même ses événements privés, p. ex.
  `attackSurvived`), `null` sinon. Le chagrin d'amour n'y passe jamais.
- `onSetup(state, player)` : appelé à la création de la partie, avant la nuit 1, pour chaque joueur
  qui porte le rôle. Renvoie le nouvel
  état (le gestionnaire pose lui-même ses événements privés, p. ex. `composition`).
- `onWitness(state, witness, death)` : appelé pour chaque vivant témoin d'une mort réelle ; `death`
  est un `DeathReport` (`player`, `role`, `cause`, `votes`). `votes` porte les bulletins du village
  si la cause est le vote, `null` sinon. Renvoie le nouvel état (p. ex. `verdict`).
- `view.ts` dérive la visibilité du rôle des événements `roleRevealed` visibles : un rôle révélé
  publiquement (L'Étoile) devient visible de tous sans toucher au moteur.
- `voteWeight` (registre, déclaratif) : poids du bulletin du rôle au dépouillement du vote (1 par
  défaut). Les témoins reçoivent les bulletins bruts.
- `intercept(state, holder, target, hit)` : un tiers écarte un coup. Consulté par `strike` pour
  chaque joueur, dans l'ordre des joueurs, avant `onAttacked` ; le premier qui renvoie un état
  l'emporte, les suivants ne sont pas consultés, et aucune résistance n'est consommée.
- `day` (`validate`, `resolve`) : pouvoir de jour, exercé par l'action `day` sans nouvelle phase ;
  il ne clôt pas le vote.
- `ctx.protections` : dans `night.resolve`, ajouter un joueur à la liste le met à l'abri des
  attaques de la nuit ; l'aube écarte les coups qui le visent.

- `victory(state, holder)` (gestionnaire) : victoire propre. Consulté par `checkVictory` pour chaque
  joueur de la partie, mort ou vif, dans l'ordre des joueurs, avant toute autre condition ; le
  premier résultat non nul (un `Winner`) l'emporte, `null` = rien. Ajouter un gagnant = une valeur
  de plus dans `Winner`.
- `threat` (registre, déclaratif) : tant qu'un joueur vivant porte ce rôle, le village n'a pas
  gagné, même sans aucun loup (Le Diable).
- `appearsAs` (registre, déclaratif) : le camp que voient les pouvoirs d'enquête au lieu de
  l'allégeance réelle (La Papesse). Le Bateleur le contourne par `Player.disguise`.
- `Player.camp` et `allegianceOf(player)` : `camp` n'existe que pour un joueur converti ; on lit
  toujours `allegianceOf` (camp imposé, sinon camp du rôle), jamais le champ directement : un
  instantané ancien ne l'a pas. Règle : ce qui juge un camp lit l'allégeance, ce qui juge qui
  agit ou qui attaque lit le rôle (`campOf`).
- `follower` (registre, déclaratif) : le rôle sert son camp sans compter parmi les hostiles qui
  empêchent la victoire du village (Le Bateleur).
- `Player.disguise` (`{ camp, round }`) et `apparentCampOf(state, player)` : le camp que montre un
  joueur aux pouvoirs d'enquête. Le masque ne vaut que pour le tour en cours et prime sur
  `appearsAs` et l'allégeance ; les enquêtes lisent `apparentCampOf`. Jamais projeté dans `viewFor`.
- Événements `revived` (public, anonyme : un mort revient) et `fortune` (privé : le pouvoir tiré
  par La Roue). Aides partagées dans `handlers.ts` : `inspect` (apprendre le camp apparent),
  `shelter` (mettre à l'abri des attaques de la nuit), `immunityIntercept` (immunité au vote,
  `lit` / `litRound`) et `isPackWolf` (loup de la meute : rôle loups qui connaît ses alliés).

`engine.ts` ne doit pas changer. S'il le faut, c'est que le moteur manque d'un point
d'extension : à discuter avant d'écrire le `if`. Les lots précédents ont justement ajouté des
extensions génériques, réutilisables sans que le moteur nomme un rôle : `strike` (porte les coups
et consulte `onAttacked`), `protections` (`NightPhase.protections`, lu de façon tolérante dans
un instantané plus ancien), et, pour VIII, XVII et XXI, les crochets `onSetup` et `onWitness`
ainsi que la lecture des événements `roleRevealed` par `view.ts`. Le lot 3 (IV, XIV, XIX) ajoute
`voteWeight`, `intercept` et `day`, eux aussi génériques et réutilisables par les lots suivants.
Le lot 4 (V, XII, XV) ajoute `victory`, `threat`, `appearsAs`, `Player.camp` et `allegianceOf` :
ces extensions sont elles aussi génériques et réutilisables. Le lot 5 (I, X, XX) a clos
l'extension avec `follower`, `Player.disguise` / `apparentCampOf`, les événements `revived` et
`fortune` et les aides `inspect`, `shelter`, `immunityIntercept` et `isPackWolf`.

## Le salon et le serveur

Ce qui précède est le moteur (`@wolfsona/shared`). Le salon (`packages/server/src/core/room.ts`) est
la couche qui lui parle : arrivées, hôte, chat, minuteurs, expiration. Là encore, les documents
se taisent sur beaucoup de points ; voici ce qui est **réellement implémenté**. **Validé pour la
v1** le 06/12/2026, à rediscuter après la première partie de test
([#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16)) : chaque choix est isolé et peut
changer sans toucher au reste (le détail numéroté est dans le commentaire en tête de `room.ts`).

| Situation | Choix actuel |
|---|---|
| Durées par défaut | Étape de nuit 45 s, jour 240 s, pouvoir de mort 30 s. Réglables par `NIGHT_STEP_SECONDS`, `DAY_SECONDS`, `DEATH_ACTION_SECONDS` (1 s à 24 h) |
| Code de salon | 5 caractères parmi `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (sans I, L, O, 0, 1). Saisie insensible à la casse et aux espaces autour |
| Pseudo | Normalisé (NFC), espaces réduits, contrôles et **tous** les caractères de format retirés (un emoji composé par ZWJ s'y décompose) ; U+2800 et les remplisseurs hangul comptent comme des espaces ; 1 à 20 points de code. Unicité en NFKC avec casse repliée approchée (« ß » et « ss » se valent) ; les homoglyphes entre écritures (« а » cyrillique / « a » latin) ne sont pas traités. L'unicité ignore aussi les caractères « ignorables par défaut » (sélecteurs de variante, U+034F) ; un pseudo fait uniquement de tels caractères est refusé (NAME_INVALID). Ordre des refus à l'arrivée : partie déjà commencée, salon plein, pseudo invalide, pseudo pris |
| Effectif | 6 à 12 joueurs (bornes du moteur). Le message `lobby` annonce les bornes de la config du salon (`minPlayers` / `maxPlayers`), celles que le serveur applique à l'arrivée et au lancement ; elles valent par défaut les bornes du moteur et ne sont réglables par aucune variable d'environnement |
| Hôte | Le premier arrivé. Au salon d'attente ou en fin de partie, s'il est absent ou déconnecté, le plus ancien membre connecté le devient, et l'ancien ne le redevient pas à son retour. Pendant la partie, l'hôte ne change pas (il n'a aucun pouvoir) |
| Pouvoirs de l'hôte | Lancer la partie (`start`), choisir la composition (`setRoles`, au salon d'attente), exclure un joueur au salon d'attente (`kick`), relancer une partie (`playAgain`). Rien d'autre |
| Lancement | Seuls les joueurs **connectés** sont distribués ; les déconnectés du salon d'attente sont retirés. Pas assez ou trop de joueurs : refus. Avec des rôles choisis, le nombre de connectés doit égaler le nombre de rôles (`BAD_PLAYER_COUNT` sinon). `compositions.ts` reste la composition par défaut, utilisée quand aucune liste n'est choisie |
| Rôles choisis : publics (à valider par le mainteneur) | La liste choisie est publique dans `lobby.roles`, triée dans l'ordre du registre. Conséquence : Le Monde (XXI), qui connaît la composition exacte, devient redondant en composition choisie. Alternatives : cacher la liste, ou n'afficher que les arcanes sans les quantités |
| Rôles choisis : validation (à valider par le mainteneur) | Effectif entre `minPlayers` et `maxPlayers`, identifiants connus, `maxCount` (moteur), refus si `checkVictory` est non nul à la création. Pas de règle « au moins un loup » qui nomme un camp ; aucun contrôle d'équilibre |
| Rôles choisis : joueurs qui arrivent ou partent (à valider par le mainteneur) | La liste est conservée ; `start` répond `BAD_PLAYER_COUNT` tant que le nombre de connectés diffère. Pas de complétion automatique, pas de retour silencieux au défaut |
| Rôles choisis : appartenance (à valider par le mainteneur) | Le choix appartient au salon : il survit au changement d'hôte, à `kick`/`leave` et à `playAgain`. Seul `setRoles` avec `null` le remet au défaut |
| `setRoles` : quand (à valider par le mainteneur) | Accepté seulement au salon d'attente (`GAME_ALREADY_STARTED` sinon, fin de partie comprise) |
| `lobby.roles` : diffusion (à valider par le mainteneur) | Envoyé aussi pendant et après la partie, toujours trié |
| Rôles choisis : distribution (à valider par le mainteneur) | Mélangée par l'aléatoire injecté, sur les joueurs connectés au `start` |
| Rôles choisis et `createGameFn` (à valider par le mainteneur) | Une liste choisie l'emporte sur `createGameFn` (point d'injection de test) ; sans liste, `createGameFn ?? createGame` |
| Action de jour (à valider par le mainteneur) | Le serveur n'ajoute aucune règle : le moteur juge tout. Elle ne réarme pas le minuteur du jour, ne clôt pas le vote, et n'est visible que de son auteur |
| Codes d'erreur des rôles choisis (à valider par le mainteneur) | Aucun nouveau code. Identifiant inconnu : `INVALID_COMPOSITION` ; message mal formé : `BAD_MESSAGE` |
| Arrivée après le lancement | Impossible : pas d'arrivée en cours de partie, pas de spectateurs. Un joueur déjà membre peut revenir (reprise de session) |
| Déconnecté en partie | Reste dans la partie, vivant ou mort. S'il n'agit pas, le `timeout` résout sa phase sans son choix (vote blanc le jour) |
| Départ volontaire (`leave`) | Au salon d'attente : le joueur est retiré. En partie ou en fin : simple déconnexion |
| Jeton qui remplace | Une reprise de session (`resume`) ferme l'ancienne connexion du joueur (`closed SESSION_REPLACED`) ; il n'y a jamais deux connexions pour un joueur |
| Durée du jeton | 24 h. Renouvelé à la reprise quand plus de la moitié de sa durée est écoulée. Lié à un salon : refusé dans un autre |
| Chat `public` | Ouvert au salon d'attente, le jour, pendant les pouvoirs de mort et en fin de partie ; fermé la nuit. En partie, seuls les vivants écrivent ; en fin de partie tout le monde, morts compris. Tout le monde lit |
| Chat `wolves` | Loups vivants seulement, pendant toute la nuit ; fermé sinon. Tout autre joueur : interdit |
| Chat `dead` | Les morts entre eux, à tout moment de la partie, jamais transmis à un vivant. Un vivant qui y écrit : interdit. Fermé au salon d'attente |
| Destinataires | Figés à l'envoi (tous les membres, connectés ou non) : l'historique envoyé à la reconnexion est filtré sur cette liste, jamais sur l'état courant |
| Texte du chat | Même nettoyage que le pseudo, mais ZWJ/ZWNJ sont conservés (emoji composés) ; contrôles bidi, étiquettes et autres caractères de format retirés |
| Bornes du chat | Historique : les 200 derniers messages (canaux mêlés). Message : 500 points de code après nettoyage ; au-delà de 2000 (brut), le protocole refuse avant tout traitement |
| Création de salon | `POST /rooms` : `Origin` autorisée exigée (`403`), débit limité (`429`). Voir `docs/DEPLOY.md` |
| Bornes du protocole | Message brut 4096 octets au plus ; 32 connexions par salon. Seules les connexions identifiées sont protégées : au plafond, la plus ancienne non identifiée reçoit `closed NOT_AUTHENTICATED` ; `ROOM_FULL` si toutes le sont. Pas de délai d'identification (pas d'alarme) |
| Expirations | Salon d'attente sans connexion depuis 15 min ; partie terminée depuis 30 min ; âge maximal 24 h dans tous les cas. Une partie en cours sans connexion n'expire qu'à 24 h. À l'expiration, chaque connecté reçoit `closed ROOM_EXPIRED` |
| `playAgain` | Hôte seulement, partie terminée seulement. Mêmes membres (déconnectés compris) et même code ; la partie repart du salon d'attente. **Tout le chat est vidé** : on ne conserve ni messages de loups, ni messages de morts |
| Minuteur | Une seule échéance par phase ; au `timeout`, une seule résolution, puis l'échéance est réarmée même si le moteur échoue (pas de boucle chaude) |
| Échéance visible | Une étape de nuit n'est communiquée qu'au joueur dont c'est le tour ; publique le jour et pendant les pouvoirs de mort ; aucune en fin de partie |
| Clients automatiques (bots) | Un bot suit le seul protocole : il doit présenter une `Origin` autorisée (ouverture du WebSocket), ne crée jamais de salon, ne choisit jamais les rôles (`setRoles`) et ne lance jamais la partie. Il joue celui des 22 rôles qui lui est distribué, y compris l'action `day` de Tempérance. Il n'est **pas** signalé comme bot aux autres joueurs. À valider : faut-il un marqueur visible ? |
| Reprise de session | Après `resume`, l'ordre des messages est : `welcome`, `lobby`, `state` (si une partie existe), puis `chatHistory` |
| Choix renvoyés | Un vote du jour ou un choix de nuit peut être renvoyé tant que l'étape n'est pas close : le dernier remplace le précédent |
| Chat `dead` en fin de partie | Reste ouvert aux morts quand la partie est terminée (fermé seulement au salon d'attente) |
| Réveil après hibernation | Les connexions sont reconstruites depuis les attachements des WebSockets, puis réconciliées. Si la liste des joueurs ou l'hôte a changé, `lobby` (et les vues) est rediffusé à tous les connectés ; sans changement, rien n'est envoyé ni réécrit |
| Réveil non armé | Poser l'alarme est retenté 3 fois de suite, sans délai. Si les 3 échouent, le réveil reste non armé : `alarm()` lève alors une exception pour que la plateforme rejoue l'alarme (rejeu automatique avec attente croissante à partir de 2 s, 6 essais au plus : **confirmé par la documentation Cloudflare**) ; hors `alarm()`, il est retenté à l'événement suivant. Aucun minuteur JS. Reste non couvert : un échec hors `alarm()` alors qu'une alarme plus tardive existe, ou un `create` dont les 3 essais échouent, attend le prochain événement |
| Stockage illisible | Panne de lecture ou instantané illisible : `500 INTERNAL`, sockets gardées ouvertes (un message reçoit `error INTERNAL`), rien n'est écrasé ni supprimé, et la lecture est retentée à chaque entrée (requête, message, alarme). Ce n'est pas un salon expiré. Un salon dont l'instantané reste illisible est bloqué jusqu'à intervention humaine |
| Reprise dans un salon expiré | Reprise arrivée avant le passage du minuteur d'expiration : la connexion reçoit `closed ROOM_EXPIRED` seul, ni `welcome` ni jeton, et n'est pas rattachée au joueur |
| Connexion fermée par le serveur | L'attachement (`playerId`) est vidé avant `close` : une socket fermée restée dans `getWebSockets()` ne peut pas être rattachée à son joueur au réveil suivant, quel que soit l'ordre de la liste |

## Ce que le client ne décide pas

Le client web (`packages/client`) **n'introduit aucune règle**. Il affiche la vue
(`viewFor`), le salon et le chat que le serveur lui envoie, et il envoie des intentions ; le
serveur les valide et reste seul juge. Ce qui suit n'est donc pas du moteur : ce sont des
**choix de présentation** qui ressemblent à des règles, listés ici pour qu'on ne les prenne pas
pour telles. Chacun est à valider par le mainteneur.

| Sujet | Choix de présentation |
|---|---|
| L'aube | Ce n'est **pas une phase du moteur** (les phases restent `night`, `day`, `deathTriggers`, `ended`). C'est un récapitulatif **dérivé des événements de la vue** : les morts (`death`) entre le dernier `phaseStarted` de la nuit et celui du jour courant (`nightDeaths`, dans `core/gameView.ts`). Rien n'est calculé de plus que ce que la vue contient |
| Révélation du rôle | Un **écran local** « voici ton arcane », montré à la manche 1 tant que le joueur n'a pas accusé réception. L'accusé est **mémorisé dans le navigateur** (`wolfsona.reveal.<CODE>`, avec l'identifiant du joueur) pour ne pas rejouer la révélation à la reprise de session, et effacé au retour au salon. Il n'a **aucun effet sur le minuteur** : le serveur ne sait rien de cet accusé, la nuit avance même si le joueur n'a pas fermé l'écran |
| Candidats proposés | Les **joueurs vivants**, soi exclu sauf pour le formulaire qui l'autorise (Les Amoureux), et sans les joueurs du même rôle que soi quand le formulaire le demande (loups : aucun allié proposé, reflet du refus `INVALID_TARGET` du moteur). C'est un confort d'affichage : le serveur revalide la cible (`INVALID_TARGET`, `PLAYER_DEAD`, `NOT_YOUR_TURN`...) et son refus est affiché traduit |
| Canaux de chat | Le client **reflète** les règles du chat ci-dessus (public fermé la nuit, loups vivants la nuit, morts entre eux) pour ne proposer et ne griser que ce qui sera accepté ; il affiche aussi en lecture seule tout canal où un message est arrivé. Le **serveur tranche** : un message refusé revient en `CHAT_CLOSED` ou `CHAT_FORBIDDEN` |
| Arcanes de l'extension | Les formulaires d'action sont de la **pure présentation** : le serveur valide chaque action |
| Tempérance | Le panneau du pouvoir de jour est **montré à Tempérance vivante pendant le jour** ; le bouton envoie `action { kind: 'day', options: ['annul'] }`. Il est grisé, raison écrite à l'appui, quand `roleState` dit le pouvoir déclaré pour la manche (`annulRound`) ou dépensé (`annulUsed`). Le client ne mémorise pas la déclaration et ne propose pas de la retirer (le moteur n'offre pas de retrait). Le serveur reste juge (`ABILITY_SPENT`, `NOT_YOUR_TURN`, `PLAYER_DEAD`, `WRONG_PHASE`). À valider par le mainteneur |
| Brouillon de composition | L'hôte compose la partie dans un **brouillon local** (`rolesDraft`) et l'envoie **explicitement** (« Annoncer la composition », message `setRoles`) : aucun envoi par clic sur +/-. Le brouillon est **perdu au rechargement**, et **effacé** si un autre choix arrive (`lobby.roles` change) ou si l'hôte change. « Composition par défaut » envoie `setRoles` avec `null`. À valider par le mainteneur |
| Point de départ du brouillon | La liste choisie (`lobby.roles`) si elle existe, sinon la **composition par défaut** pour le nombre de joueurs connectés, sinon un brouillon **vide**. À valider par le mainteneur |
| Bornes de l'éditeur | Le bouton + est grisé d'après `maxCount` du registre, et le brouillon est **plafonné à `lobby.maxPlayers`** (reflet de `MAX_ROLES` : au-delà, le parseur répondrait `BAD_MESSAGE`). **Aucune autre pré-validation** : le minimum de joueurs et le refus « partie déjà gagnée » (`INVALID_COMPOSITION`) sont laissés au refus du serveur. À valider par le mainteneur |
| Composition par défaut affichée | Quand `lobby.roles` est `null`, le client montre `compositionFor(connectés)`, **triée dans l'ordre du registre** ; **rien hors de 6 à 12** joueurs connectés. Elle **change** quand un joueur arrive ou part. À valider par le mainteneur |
| « Lancer » et l'écart | « Lancer » est **indisponible**, avec les raisons dans l'**ordre du serveur** : pas assez de joueurs, trop de joueurs, écart entre la liste annoncée et le nombre de connectés. Le client **ne comble jamais l'écart** : pas de bot, pas de siège vide, pas de retour silencieux à la composition par défaut. Une vraie partie ne compte que des humains connectés. À valider par le mainteneur |
| Brouillon non annoncé | Un brouillon non annoncé **bloque « Lancer »** côté client. C'est une **garde d'interface, pas une règle** : le serveur lancerait la liste annoncée. À valider par le mainteneur |
| Composition annoncée | Elle est montrée à tous, avec les **quantités**, dans un **onglet « Arcanes »** du salon. Elle n'est **pas réaffichée** en partie ni en fin de partie, bien que `lobby.roles` reste diffusé. À valider par le mainteneur |
| `lobby.roles` invalide | Un `lobby.roles` **absent** ou contenant un **identifiant inconnu** fait **refuser tout le message `lobby`** (comme pour un événement inconnu). À valider par le mainteneur |
| Décompte pondéré | Le décompte des voix applique `voteWeight` du registre, **pour les seuls rôles que la vue révèle** (un votant dont le rôle est caché compte 1). Le serveur reste seul juge du résultat. À valider par le mainteneur |
| Rôle public | Un rôle est public quand la vue contient un `roleRevealed` ou un `death` pour ce joueur (`publicRoles`). Un rôle public n'est **pas un « allié »** : la relation « allié » est réservée aux rôles que la vue révèle sans qu'ils soient publics. À valider par le mainteneur |
| Candidats et pouvoirs épuisés | Pour Le Jugement, les candidats sont les **morts** ; la cible de la veille (Impératrice, Bateleur, Soleil) est désactivée d'après `roleState` ; un pouvoir épuisé (Pape, Jugement, potions de La Mort) est désactivé d'après `roleState`. Simple reflet des refus `INVALID_TARGET` et `ABILITY_SPENT` : le serveur revalide. À valider par le mainteneur |
| Camp affiché | Le camp montré est l'**allégeance** quand la vue la donne (soi, ou tout le monde en fin de partie), sinon le camp du rôle visible ; quand les deux diffèrent, le joueur est marqué « converti ». À valider par le mainteneur |
| Vainqueur solitaire | Le vainqueur `hangedMan` ou `devil` est nommé par le **porteur du rôle** dans la vue finale (`soloWinner`) ; aucun marquage « gagnant » par joueur n'est fait. À valider par le mainteneur |
| L'aube et les retours | Le récapitulatif de l'aube liste aussi les **retours à la vie** (`revived`, `nightRevivals`), pas seulement les morts. À valider par le mainteneur |
| Inspection | L'inspection est phrasée « paraît du camp » (le camp est apparent : Bateleur, `appearsAs`), et la cause d'une mort de nuit reste neutre (`cause.night`). À valider par le mainteneur |
| `attackSurvived` | L'événement est phrasé **différemment pour soi et pour les autres** (la cible et les loups de la meute le reçoivent). À valider par le mainteneur |
| Chat des loups | Il n'est proposé qu'à la **meute** : rôle de camp loups **et** `knowsAllies`, comme `isWolfChannelMember` du serveur. Le Bateleur et Le Diable n'y ont pas accès. À valider par le mainteneur |
| Événement inconnu | Un événement que le parseur ne connaît pas fait **refuser la vue entière** (inchangé). À valider par le mainteneur |

### Questions ouvertes

- Aucune ambiguïté de règle n'a été rencontrée en écrivant le client ; rien n'est tranché ici à
  la place du moteur. Si le comportement du serveur change pour l'un des points
  ci-dessus (par exemple le chat des morts en fin de partie), le client devra être aligné : il
  recopie ces règles, il ne les déduit pas.
