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
| `registry.ts` | Les 16 rôles : arcane, camp, priorité nocturne, effectif maximal. Des données. |
| `handlers.ts` | Le pouvoir de chaque rôle : validation et résolution de son action. |
| `compositions.ts` | La composition imposée pour chaque effectif, de 6 à 12. |
| `engine.ts` | Les phases, la cascade des morts, la victoire. Ne connaît aucun rôle par son nom. |
| `view.ts` | `viewFor(state, joueur)` : la seule chose que le serveur envoie au client. |
| `state.ts` | Les types de l'état, des événements et des codes d'erreur. |

## Les actions

| Action | Quand |
|---|---|
| `night` | Un joueur dont c'est l'étape soumet son choix (`targets`, `options`). Il peut changer d'avis tant que l'étape n'est pas résolue. |
| `day` | Le jour, pouvoir d'un vivant (Tempérance). Ne clôt pas le vote. Refus dans l'ordre : `WRONG_PHASE`, `UNKNOWN_PLAYER`, `PLAYER_DEAD`, `NOT_YOUR_TURN` (rôle sans pouvoir de jour), puis validation du rôle. |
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
            └─ victoire ? sinon → jour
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

## Les erreurs

Le moteur renvoie des codes (`NOT_YOUR_TURN`, `INVALID_TARGET`…), jamais de phrases : le
client les traduit.

## Les choix faits là où les documents se taisent

**Validés pour la v1** le 06/12/2026, tels qu'implémentés ; ils seront rediscutés après la
première partie de test à 7 joueurs
([#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16)). Chacun tient en une ligne de
code et peut changer sans toucher au reste.

| Situation | Choix actuel |
|---|---|
| Fin du vote du jour | Dès que tous les vivants ont voté, le vote est clos : plus personne ne peut changer d'avis. Idem pour l'étape des loups. |
| Victoire des loups | Quand il ne reste que des loups, pas dès la parité loups / villageois. |
| Égalité au vote du jour | Personne n'est éliminé. |
| Égalité au vote des loups | Tirage au sort parmi les plus votés. Aucun vote : pas de victime. |
| Cupidon | Peut se lier lui-même. S'il ne choisit pas à temps, personne n'est lié. |
| Les amoureux | Découvrent l'identité **et le rôle** de l'autre. |
| La Mort | Peut se sauver elle-même, et utiliser ses deux potions la même nuit. |
| L'Ermite | `options: ['peek']` : aperçoit un loup tiré au sort. Le risque d'être repéré n'est **pas encore** modélisé. |
| La Tour | Peut ne viser personne. Son minuteur expiré : elle ne tire pas. |
| Fin de partie | Tous morts : `none`. Le couple mixte gagne s'il est le dernier debout. |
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
| La Justice : « juste » | Le condamné n'est pas du camp village, jugé par le camp de son rôle seul : un couple mixte est ignoré. |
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
| Serveur | L'action `day` n'est pas encore relayée par le serveur. |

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

`engine.ts` ne doit pas changer. S'il le faut, c'est que le moteur manque d'un point
d'extension : à discuter avant d'écrire le `if`. Les lots précédents ont justement ajouté des
extensions génériques, réutilisables sans que le moteur nomme un rôle : `strike` (porte les coups
et consulte `onAttacked`), `protections` (`NightPhase.protections`, lu de façon tolérante dans
un instantané plus ancien), et, pour VIII, XVII et XXI, les crochets `onSetup` et `onWitness`
ainsi que la lecture des événements `roleRevealed` par `view.ts`. Le lot 3 (IV, XIV, XIX) ajoute
`voteWeight`, `intercept` et `day`, eux aussi génériques et réutilisables par les lots suivants.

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
| Pouvoirs de l'hôte | Lancer la partie (`start`), exclure un joueur au salon d'attente (`kick`), relancer une partie (`playAgain`). Rien d'autre |
| Lancement | Seuls les joueurs **connectés** sont distribués ; les déconnectés du salon d'attente sont retirés. Pas assez ou trop de joueurs : refus |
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
| Réveil après hibernation | Les connexions sont reconstruites depuis les attachements des WebSockets, puis réconciliées. Si la liste des joueurs ou l'hôte a changé, `lobby` (et les vues) est rediffusé à tous les connectés ; sans changement, rien n'est envoyé ni réécrit |
| Réveil non armé | Poser l'alarme est retenté 3 fois de suite, sans délai. Si les 3 échouent, le réveil reste non armé : `alarm()` lève alors une exception pour que la plateforme rejoue l'alarme (rejeu automatique avec attente croissante à partir de 2 s, 6 essais au plus : **confirmé par la documentation Cloudflare**) ; hors `alarm()`, il est retenté à l'événement suivant. Aucun minuteur JS. Reste non couvert : un échec hors `alarm()` alors qu'une alarme plus tardive existe, ou un `create` dont les 3 essais échouent, attend le prochain événement |
| Stockage illisible | Panne de lecture ou instantané illisible : `500 INTERNAL`, sockets gardées ouvertes (un message reçoit `error INTERNAL`), rien n'est écrasé ni supprimé, et la lecture est retentée à chaque entrée (requête, message, alarme). Ce n'est pas un salon expiré. Un salon dont l'instantané reste illisible est bloqué jusqu'à intervention humaine |
| Reprise dans un salon expiré | Reprise arrivée avant le passage du minuteur d'expiration : la connexion reçoit `closed ROOM_EXPIRED` seul, ni `welcome` ni jeton, et n'est pas rattachée au joueur |
| Connexion fermée par le serveur | L'attachement (`playerId`) est vidé avant `close` : une socket fermée restée dans `getWebSockets()` ne peut pas être rattachée à son joueur au réveil suivant, quel que soit l'ordre de la liste |
