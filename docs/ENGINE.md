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
| `registry.ts` | Les 7 rôles : arcane, camp, priorité nocturne, effectif maximal. Des données. |
| `handlers.ts` | Le pouvoir de chaque rôle : validation et résolution de son action. |
| `compositions.ts` | La composition imposée pour chaque effectif, de 6 à 12. |
| `engine.ts` | Les phases, la cascade des morts, la victoire. Ne connaît aucun rôle par son nom. |
| `view.ts` | `viewFor(state, joueur)` : la seule chose que le serveur envoie au client. |
| `state.ts` | Les types de l'état, des événements et des codes d'erreur. |

## Les actions

| Action | Quand |
|---|---|
| `night` | Un joueur dont c'est l'étape soumet son choix (`targets`, `options`). Il peut changer d'avis tant que l'étape n'est pas résolue. |
| `vote` | Le jour, un vivant vote contre un joueur, ou blanc (`null`). |
| `deathAction` | Un mort dont le pouvoir se déclenche (La Tour) choisit sa cible. |
| `timeout` | Le minuteur du serveur a expiré : la phase se résout avec ce qui a été reçu. |

Une étape ou un vote se résout **dès que tous les joueurs attendus ont agi**, ou au `timeout`.
Le moteur n'a pas de minuteur : c'est le serveur qui décide quand une phase finit.

## Le déroulement

```
nuit : étape par étape, dans l'ordre des priorités
  └─ aube : les morts de la nuit tombent toutes ensemble
       └─ morts en cascade (amoureux) → pouvoirs de mort (La Tour), un par un
            └─ victoire ? sinon → jour
jour : vote
  └─ élimination → cascade → pouvoirs de mort → victoire ? sinon → nuit suivante
```

- **Les morts de la nuit ne tombent qu'à l'aube.** Une victime des loups qui agit plus tard dans
  la nuit (La Papesse) agit encore. La Mort voit donc la victime et peut la sauver.
- **La victoire n'est vérifiée qu'une fois toute la cascade résolue**, tir de La Tour compris.

## Les erreurs

Le moteur renvoie des codes (`NOT_YOUR_TURN`, `INVALID_TARGET`…), jamais de phrases : le
client les traduit.

## Les choix faits là où les documents se taisent

À valider. Chacun tient en une ligne de code et peut changer sans toucher au reste.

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

## Ajouter un arcane

1. Ajouter son identifiant à `RoleId` et son entrée dans `ROLES` (`registry.ts`).
2. Écrire son gestionnaire dans `handlers.ts` : `night` s'il agit la nuit, `onDeath` s'il agit
   en mourant, `initialState` s'il a des ressources à suivre.
3. Ajouter sa description FR et EN dans `i18n.ts`.
4. Écrire ses tests, en particulier ses combinaisons avec les autres rôles.

`engine.ts` ne doit pas changer. S'il le faut, c'est que le moteur manque d'un point
d'extension : à discuter avant d'écrire le `if`.

## Le salon et le serveur

Ce qui précède est le moteur (`@wolfsona/shared`). Le salon (`packages/server/src/core/room.ts`) est
la couche qui lui parle : arrivées, hôte, chat, minuteurs, expiration. Là encore, les documents
se taisent sur beaucoup de points ; voici ce qui est **réellement implémenté**. À valider par le
mainteneur : chaque choix est isolé et peut changer sans toucher au reste (le détail numéroté est
dans le commentaire en tête de `room.ts`).

| Situation | Choix actuel |
|---|---|
| Durées par défaut | Étape de nuit 45 s, jour 240 s, pouvoir de mort 30 s. Réglables par `NIGHT_STEP_SECONDS`, `DAY_SECONDS`, `DEATH_ACTION_SECONDS` (1 s à 24 h) |
| Code de salon | 5 caractères parmi `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (sans I, L, O, 0, 1). Saisie insensible à la casse et aux espaces autour |
| Pseudo | Normalisé (NFC), espaces réduits, caractères de contrôle retirés, 1 à 20 points de code, unique sans tenir compte de la casse. Ordre des refus à l'arrivée : partie déjà commencée, salon plein, pseudo invalide, pseudo pris |
| Effectif | 6 à 12 joueurs (bornes du moteur) |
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
| Bornes du chat | Historique : les 200 derniers messages (canaux mêlés). Message : 500 points de code après nettoyage ; au-delà de 2000 (brut), le protocole refuse avant tout traitement |
| Bornes du protocole | Message brut 4096 octets au plus ; 32 connexions ouvertes au plus par salon |
| Expirations | Salon d'attente sans connexion depuis 15 min ; partie terminée depuis 30 min ; âge maximal 24 h dans tous les cas. Une partie en cours sans connexion n'expire qu'à 24 h. À l'expiration, chaque connecté reçoit `closed ROOM_EXPIRED` |
| `playAgain` | Hôte seulement, partie terminée seulement. Mêmes membres (déconnectés compris) et même code ; la partie repart du salon d'attente. **Tout le chat est vidé** : on ne conserve ni messages de loups, ni messages de morts |
| Minuteur | Une seule échéance par phase ; au `timeout`, une seule résolution, puis l'échéance est réarmée même si le moteur échoue (pas de boucle chaude) |
| Échéance visible | Une étape de nuit n'est communiquée qu'au joueur dont c'est le tour ; publique le jour et pendant les pouvoirs de mort ; aucune en fin de partie |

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

### Questions ouvertes

- Aucune ambiguïté de règle n'a été rencontrée en écrivant le client ; rien n'est tranché ici à
  la place du moteur. Si le comportement du serveur change pour l'un des quatre points
  ci-dessus (par exemple le chat des morts en fin de partie), le client devra être aligné : il
  recopie ces règles, il ne les déduit pas.
