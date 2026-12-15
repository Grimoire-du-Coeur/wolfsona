# 🏗️ Architecture

## La règle qui gouverne tout

> **Le client n'apprend jamais ce que son joueur n'a pas le droit de savoir.**

Ce n'est pas une bonne pratique, c'est la condition d'existence du jeu. Tout ce qui est envoyé
au navigateur est lisible par le joueur, quoi qu'on affiche à l'écran. Un rôle envoyé « mais
caché par le CSS » est un rôle révélé.

Conséquence directe : l'état complet d'une partie n'existe **qu'en un seul endroit**, le
serveur. Chaque joueur reçoit une projection filtrée de cet état.

```
            ┌──────────────────────────────┐
            │          server              │
            │  état complet de la partie   │
            │  (qui est quoi, qui a voté)  │
            └───────────┬──────────────────┘
                        │  vue filtrée, une par joueur
         ┌──────────────┼──────────────┐
         ▼              ▼              ▼
     client A       client B       client C
   « tu es La     « tu es Le     « tu es La
     Papesse »      Mat »          Lune »
```

## Les trois paquets

### `@wolfsona/shared`

Les règles, et rien d'autre.

- Zéro dépendance. Zéro import de `node:`. Zéro accès au DOM.
- Pas de date courante, pas d'aléatoire implicite : l'horloge et le générateur aléatoire sont
  **passés en paramètre**. Sans cela, une partie n'est pas reproductible et un test devient
  instable.
- Les fonctions ne mutent pas l'état reçu : elles en renvoient un nouveau.

C'est ce qui permet de rejouer une partie entière à partir de sa liste d'actions — pour
déboguer un litige, ou reconstruire l'état après un incident.

### `@wolfsona/server`

- **Un salon = une partie = une machine à états.** Sur Cloudflare, un salon est **un Durable
  Object**, nommé par son code de salon ; sur Node, c'est un objet en mémoire du processus.
- Reçoit une action, la valide, la passe à `shared`, envoie à chaque joueur sa vue filtrée.
- Tient les minuteurs de phase. **Le serveur décide quand la nuit finit**, jamais le client.
- Expose une API HTTP minimale (`/health`, création et consultation de salon) et une WebSocket
  par salon pour le jeu. Voir [DEPLOY.md](DEPLOY.md) pour les routes.

Il est découpé pour ne dépendre d'aucun hébergeur :

```
packages/server/
  src/protocol/   messages, codes d'erreur, bornes : des types et des constantes, sans runtime
  src/core/       `Room` (le coeur pur) et `RoomHost` (l'hôte) : indépendants de l'hébergeur
  src/node/       adaptateur Node (http + `ws`), salons en mémoire
  worker/         adaptateur Cloudflare (Worker + Durable Object)
```

- **Le coeur `Room`** (`src/core/room.ts`) est un réducteur pur et synchrone :
  `handle(état, événement, dépendances) → { état, effets }`. Ni réseau, ni horloge, ni
  stockage : l'heure arrive dans chaque événement, l'aléatoire est injecté. Son état est du JSON
  pur. Une règle ESLint interdit à `core/` et `protocol/` d'importer Node, `ws` ou Cloudflare,
  d'appeler `Date.now()`, `Math.random()` ou un minuteur.
- **`RoomHost`** (`src/core/host.ts`) relie le coeur au monde par des **ports** : stockage
  (`RoomStorage`), réveil (`Scheduler`), connexions (`Connections`), horloge, aléatoire,
  signature des jetons. Il traite les entrées d'un salon **une par une** (file série), vérifie
  les jetons, exécute les effets et ne sauvegarde que si l'état a changé.
- **Deux adaptateurs** fournissent ces ports : Node (`src/node/server.ts`) et Cloudflare
  (`worker/room-do.ts` pour le Durable Object, `worker/router.ts` pour le Worker qui reçoit les
  requêtes et les route vers le bon salon).
- **État persisté, minuteurs par alarme.** Sur Cloudflare, l'état d'un salon est un instantané
  JSON dans le stockage SQLite du Durable Object, écrit à chaque changement ; le prochain
  réveil (fin de phase ou expiration) est **l'unique alarme** du Durable Object. Aucun
  `setTimeout` : l'objet peut hiberner entre deux messages, son constructeur recharge
  l'instantané et reconstruit les connexions depuis les attachements des WebSockets. Sur Node, le
  stockage est en mémoire et le réveil un `setTimeout` borné.

#### Ce que le serveur envoie au client

Seuls ces messages partent vers le navigateur (`ServerMessage` dans
`packages/server/src/protocol/messages.ts`). Tous sont adressés à **un** joueur : il n'y a pas de
diffusion aveugle. Règle 1 de [CONTRIBUTING.md](../CONTRIBUTING.md) : rien de caché.

| Message | Contenu | Pourquoi il ne révèle rien |
|---|---|---|
| `welcome` | Son identifiant, son jeton de reprise, le code du salon | Ne concerne que le destinataire ; le jeton n'est envoyé qu'à son propriétaire |
| `lobby` | Code, statut, hôte, liste des joueurs (identifiant, pseudo, connecté, hôte), effectifs min et max, `roles` : la composition choisie par l'hôte (`RoleId[]`) ou `null` pour la composition par défaut. Toujours présent, y compris pendant et après la partie | Données publiques du salon. `roles` est une composition **annoncée publiquement avant la partie**, triée dans l'ordre du registre (`ROLE_IDS`) : elle ne dit rien de qui tient quoi. L'affectation reste secrète : elle est mélangée côté serveur par l'aléatoire injecté, et seule `viewFor` part vers chaque joueur |
| `state` | `view` (= `viewFor(état, joueur)`, produite par `shared`), échéance visible, heure du serveur | La vue est la seule projection autorisée. L'échéance d'une étape de nuit n'est donnée qu'au joueur dont c'est le tour (`null` aux autres) : sinon le délai trahirait qui agit |
| `chat` | Un message : canal, auteur, pseudo, texte, heure | Envoyé aux seuls destinataires du canal (public : tous ; loups : loups vivants ; morts : morts), figés à l'envoi |
| `chatHistory` | Les messages déjà reçus par ce joueur | Filtré sur la liste de destinataires figée à l'envoi, jamais sur l'état courant (un loup mort relit les messages de loups reçus de son vivant et n'en reçoit plus ensuite ; un mort qui n'était pas loup n'en lit aucun) |
| `error` | Un code, et la `ref` du message fautif | Un code seul, sans texte ; renvoyé au seul émetteur. Les refus de chat sont contrôlés par permission avant l'état de la phase |
| `closed` | Un code (`SESSION_REPLACED`, `KICKED`, `ROOM_EXPIRED`, `ROOM_FULL`, `ROOM_NOT_FOUND`, `NOT_AUTHENTICATED`) | Un code seul, envoyé juste avant la fermeture de la connexion |

Hors `ServerMessage` : sur Cloudflare, le texte `pong` répond à `ping` sans réveiller le
Durable Object. Les routes HTTP ne renvoient que des informations publiques (`/rooms/:code` :
code, statut, nombre de joueurs) ; jamais de pseudos, de rôles ni d'identifiants. Le garde-fou
est testé (`leak.test.ts`).

#### Ce que le client envoie au serveur

Seuls les messages de `ClientMessage` sont acceptés ; le parseur (`parse.ts`) reconstruit chaque
message champ par champ et refuse le reste avec `BAD_MESSAGE`. Deux messages comptent pour le choix
des rôles et le pouvoir de jour.

| Message | Contenu | Refus (codes renvoyés au seul émetteur, avec sa `ref`) |
|---|---|---|
| `setRoles` | `{ type: 'setRoles', roles: RoleId[] \| null, ref? }`. `null` : retour à la composition par défaut. Au plus `MAX_ROLES` = 12 chaînes, chacune non vide et de `MAX_ROLE_ID_LENGTH` = 32 caractères au plus | `BAD_MESSAGE` (forme ou bornes), `NOT_HOST`, `GAME_ALREADY_STARTED` (hors salon d'attente, y compris en fin de partie avant `playAgain`), `BAD_PLAYER_COUNT` (longueur hors de `[minPlayers, maxPlayers]`), `INVALID_COMPOSITION` (identifiant inconnu, `maxCount` dépassé, ou partie déjà gagnée à la création selon `checkVictory` : aucun hostile ni menace, ou que des loups ; Le Diable seul suffit comme menace) |
| `action` `{ kind: 'day' }` | `{ type: 'action', action: { kind: 'day', targets: [...], options?: [...] }, ref? }`, mêmes bornes que `night` | `GAME_NOT_STARTED`, `NOT_A_PLAYER`, `WRONG_PHASE`, `PLAYER_DEAD`, `NOT_YOUR_TURN` (rôle sans pouvoir de jour), `INVALID_CHOICE` / `INVALID_TARGET`, `ABILITY_SPENT` : le serveur ne juge rien, c'est le moteur |

Au `start`, si l'hôte a choisi des rôles, le nombre de joueurs connectés doit être égal au nombre de
rôles (sinon `BAD_PLAYER_COUNT`) ; les rôles sont alors mélangés par l'aléatoire injecté puis
distribués (`createGameWithRoles`). Aucun nouveau code d'erreur n'est introduit.

#### Note pour le client

1. **Choix des rôles au salon d'attente.** Le formulaire est visible de tous et modifiable par
   l'hôte seul ; il envoie `{ type: 'setRoles', roles: [...RoleId] | null }`. Afficher `lobby.roles`,
   ou la composition par défaut calculée avec `COMPOSITIONS` / `compositionFor` de `shared` quand
   `roles` vaut `null`. Montrer l'écart entre le nombre de rôles et le nombre de connectés, et
   désactiver « Lancer » tant que cet écart n'est pas nul. Griser + d'après
   `ROLES[...].maxCount`, sans valider. Traduire `BAD_PLAYER_COUNT` et `INVALID_COMPOSITION` (codes déjà
   connus).
2. **Pouvoir de jour.** Activer le bouton quand `view.phase === 'day'`, `view.you.alive`,
   `dayPower(view) !== null` (table `ROLE_FORMS` du client, `HANDLERS` reste côté moteur) et que `view.you.roleState` ne le dit pas dépensé
   (Tempérance : `annulUsed`). Envoyer
   `{ type: 'action', action: { kind: 'day', targets: [], options: ['annul'] } }`. Traiter
   `ABILITY_SPENT`, `NOT_YOUR_TURN`, `PLAYER_DEAD` et `WRONG_PHASE`.

#### Codes d'erreur à traduire côté client

Le serveur n'envoie que des codes ; le client les traduit en FR et en EN (toute chaîne vue par
un joueur existe dans les deux langues). Liste tirée de `SERVER_ERROR_CODES` et
`ENGINE_ERROR_CODES` (`packages/server/src/protocol/errors.ts`). `SERVER_ERROR_DOCS`, dans le
même fichier, documente chaque code serveur.

Codes du serveur (`SERVER_ERROR_CODES`) : `BAD_MESSAGE`, `MESSAGE_TOO_LARGE`,
`NOT_AUTHENTICATED`, `ALREADY_AUTHENTICATED`, `BAD_TOKEN`, `ROOM_NOT_FOUND`, `ROOM_FULL`,
`NAME_INVALID`, `NAME_TAKEN`, `NOT_HOST`, `GAME_ALREADY_STARTED`, `GAME_NOT_STARTED`,
`GAME_NOT_ENDED`, `NOT_ENOUGH_PLAYERS`, `TOO_MANY_PLAYERS`, `NOT_A_PLAYER`, `CHAT_CLOSED`,
`CHAT_FORBIDDEN`, `TEXT_INVALID`, `SESSION_REPLACED`, `KICKED`, `ROOM_EXPIRED`, `INTERNAL`.

Codes du moteur, relayés tels quels (`ENGINE_ERROR_CODES`) : `BAD_PLAYER_COUNT`,
`DUPLICATE_PLAYER`, `INVALID_COMPOSITION`, `UNKNOWN_PLAYER`, `PLAYER_DEAD`, `WRONG_PHASE`,
`NOT_YOUR_TURN`, `INVALID_TARGET`, `INVALID_CHOICE`, `ABILITY_SPENT`.

Les routes HTTP utilisent en plus `METHOD_NOT_ALLOWED`, `NOT_FOUND`, `FORBIDDEN` (`POST /rooms`
sans `Origin` autorisée) et `RATE_LIMITED` (429, avec `Retry-After`) (corps JSON `{ "code": ... }`),
à traduire aussi si le client les affiche : il traduit `RATE_LIMITED` (429) et `FORBIDDEN` (403,
lisible seulement si les en-têtes CORS sont présents ; sinon il affiche l'erreur réseau). Côté Cloudflare, le Durable Object répond en interne
`ROOM_EXISTS` et `UPGRADE_REQUIRED` : le Worker ne les relaie pas tels quels au client.

### `@wolfsona/client`

- Affiche l'état reçu, envoie les intentions du joueur.
- Ne contient aucune règle. S'il lui en faut une, c'est le signe qu'on allait lui envoyer
  une information de trop. **Seule `viewFor(état, joueur)` arrive au navigateur** : le client ne
  reconstruit rien, il montre la vue et ce que `lobby` et `chat` lui disent.

**Pile : Vite + Preact + TypeScript.** Décision du mainteneur (14/12/2026) : les décisions v1
annonçaient Svelte 5 ; Preact est conservé parce que le client était déjà construit et testé avec.
Preact tient en quelques kilo-octets, ce qui compte pour un jeu qu'on ouvre depuis un
lien sur téléphone. Le design est décrit dans [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

```
packages/client/src/
  core/   le coeur, sans DOM : protocole, état, connexion, sélecteurs, i18n, ports
  ui/     Preact : écrans, composants, feuilles de style, contrôleur
  main.tsx  point d'entrée : branche les vrais ports du navigateur
```

- **`core/` n'a pas de DOM.** Aucun `window`, `document`, `localStorage`, `fetch`, `WebSocket`
  ni minuteur : tout cela arrive par des **ports injectés** (`core/ports.ts`) : stockage
  (`StoragePort`), socket (`OpenSocketPort`), horloge (`ClockPort`), minuteurs
  (`SchedulerPort`) et `fetch` (`FetchPort`). C'est la même idée que pour `shared` : le coeur
  est testable sans navigateur, avec des faux ports. La couverture est mesurée sur `core/`
  (seuils dans `vitest.config.ts`) ; `ui/` en est exclu.
- **Store-réducteur.** L'état du client (`ClientState`, `core/store.ts`) change par un réducteur
  pur : `(état, événement) → état`, sans mutation, sans horloge ni stockage (l'heure locale
  arrive dans l'événement). Les messages du serveur sont validés (`core/parse.ts`) avant
  d'entrer dans le réducteur.
- **`ui/` ne fait qu'afficher.** Le contrôleur (`ui/controller.ts`) relie le store, la connexion
  et les ports du navigateur ; les composants lisent des sélecteurs (`core/selectors.ts`) et
  appellent des actions du contrôleur. Les formulaires d'action par rôle sont une table de
  données (`core/actionForms.ts`), pas une branche par arcane dans les composants.
- **Formulaires d'action : une table, trois moments.** `ROLE_FORMS` (`core/actionForms.ts`) associe
  à chacun des 22 rôles un `RoleForms` à trois entrées : `night`, `death` (La Tour, L'Étoile) et
  `day` (Tempérance), chacune étant un `ActionForm` ou `null`. Un `ActionForm` est de la donnée :
  nombre de cibles (`minTargets`, `maxTargets`), `options` (`peek`, `save`, `annul`), `allowSelf`,
  `canPass`, `excludeSameRole` (Lune) et `pool` (`alive`, ou `dead` pour Le Jugement). Trois clés
  de `roleState` relient le formulaire à ce que le joueur a déjà dépensé : `repeatKey` (la cible
  de la veille, interdite : Impératrice, Bateleur, Soleil), `spentKey` (le ciblage est épuisé :
  Pape, Jugement, poison de La Mort) et `optionSpentKeys` (chaque option a sa clé : `save` lit
  `healUsed`, `annul` lit `annulUsed`). Six fonctions les lisent : `candidates` (les
  candidats, d'après `pool`, `allowSelf` et `excludeSameRole`), `blockedTarget` (la cible
  interdite), `isSpent` et `isOptionSpent` (pouvoir épuisé), `dayPower` (le pouvoir de jour du
  rôle, s'il est vivant et qu'on est le jour) et `dayAction` (l'action `day` d'un formulaire sans
  cible). Le vote a son propre formulaire, `VOTE_FORM`.
  Aucune branche par arcane dans les composants : un nouveau rôle est une ligne de la table.
- **Sélecteurs d'affichage.** `core/selectors.ts` et `core/gameView.ts` ne calculent aucune règle,
  ils regroupent ce que la vue révèle : `publicRoles` (rôles rendus publics par `roleRevealed`
  ou `death`), `playerRows` (une ligne par joueur : `relation`, `isPublic`, `camp`, `converted`,
  `revived`), `powerStatus` (`ready`, `spent` ou `declared` d'après `roleState`), `ownCamp`
  (l'allégeance de soi, donnée par la vue), `voteTally` (décompte pondéré d'après `voteWeight`
  du registre, pour les seuls rôles que la vue révèle), `soloWinner` (le porteur du rôle qui
  gagne seul), `nightRevivals` (les retours à la vie de l'aube, à côté de `nightDeaths`) et
  `isWolf` (membre du chat des loups : camp loups ET `knowsAllies`).
- **Choix des rôles : store, module pur, sélecteurs, contrôleur.** Le store garde la composition
  annoncée (`LobbyInfo.roles`, `RoleId[]` ou `null`) et le brouillon de l'hôte
  (`ClientState.rolesDraft`, local, modifié par l'événement `draftSet`). `core/composition.ts`
  est un module pur (`sortRoles`, `addRole`, `removeRole`, `defaultComposition`, `draftSeed`, `roleRows`, `campCounts`) ;
  il lit le registre, il ne tranche aucune règle. Les sélecteurs `connectedCount`,
  `announcedComposition`, `compositionGap`, `startBlock`, `hasUnsentDraft` et `canStart` (réécrit)
  décident ce que l'interface montre. Le contrôleur expose `setRoles` (envoi explicite, `null` pour
  la composition par défaut) et `editDraft` (modifie le brouillon sans rien envoyer).
- **`parse.ts` suit le contrat de `shared`.** Le parseur reconnaît les **17 événements** de
  `GameEvent` et les **6 `Winner`** (`village`, `wolves`, `lovers`, `hangedMan`, `devil`,
  `none`, par une table exhaustive : un futur `Winner` ne compile pas tant qu'il n'y figure pas).
  Un événement inconnu fait **refuser la vue entière** plutôt que de montrer un état que le
  client ne comprend pas.
- **La zone d'action est découpée en composants.** `ActionPanel` n'est plus que l'aiguilleur ;
  il délègue à `Dawn` (récapitulatif de l'aube), `TargetForm` (nuit et pouvoir de mort),
  `VoteForm`, `Tally` (décompte), `Hints` (alliés, attaques, choix des loups) et `DayPower`
  (pouvoir de jour : envoie l'action `day` par `controller.submitDayPower`, sans toucher au choix
  mémorisé du vote ; son état vient de `roleState`).
- **Alias `@wolfsona/protocol` et `@wolfsona/shared`.** `vite.config.ts` les résout vers les
  **sources** (`packages/server/src/protocol/index.ts`, `packages/shared/src/index.ts`) : le
  client importe des types et des constantes sans construire le serveur ni `shared`. Le
  protocole est « types et constantes, sans runtime » : rien du serveur n'est embarqué.
- **Reconnexion.** La connexion (`core/connection.ts`) mémorise le jeton de session dans le
  stockage du navigateur (`wolfsona.session.<CODE>`). À l'ouverture de la WebSocket elle envoie
  `resume` si un jeton existe, `join` sinon ; le jeton ne voyage **jamais dans l'URL**. En cas de
  coupure elle reconnecte avec un délai croissant de 0,5 s à 10 s. L'URL garde `?code=` pour
  qu'on puisse fermer l'onglet et revenir.
  Les fermetures définitives (`SESSION_REPLACED`, `KICKED`, `ROOM_EXPIRED`, `ROOM_NOT_FOUND`)
  arrêtent la reconnexion.
- **Sonde de salle.** Si le serveur a redémarré et perdu la salle, la WebSocket n'obtient qu'un
  refus sans message `closed` et la reconnexion bouclerait sans fin. À chaque tentative, le
  contrôleur interroge donc `GET /rooms/:code` : sur `ROOM_NOT_FOUND`, il oublie le jeton et
  affiche l'écran de fin de session. Si personne n'est encore identifié et que le serveur ne
  répond pas, il rend la main au formulaire avec l'erreur `NETWORK`.
- **Adresse du serveur.** `VITE_SERVER_URL` est lue **au build** (`.env` à la racine ou variable
  d'environnement) ; la WebSocket en est dérivée (`http` devient `ws`, `https` devient `wss`).
  Défaut : `http://localhost:3000`. Voir [DEPLOY.md](DEPLOY.md) pour l'hébergement statique.
- **Textes.** Toute chaîne vue par un joueur est dans `core/i18n/` en FR et en EN ; le type de
  `en.ts` est celui de `fr.ts`, donc une clé manquante ne compile pas. Les codes d'erreur du
  serveur y sont tous traduits (table exhaustive).
- **Arcanes de l'extension.** Le client affiche `lobby.roles` dans l'onglet « Arcanes » du salon,
  où l'hôte compose la partie (`setRoles`), et joue les 22 arcanes.
- **Illustrations sous licence.** Servies par un middleware en développement, copiées par le
  build s'il y en a ; sans elles, le repli typographique prend le relais
  ([DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)).

Les choix de présentation qui ressemblent à des règles (aube, révélation du rôle, candidats,
canaux de chat, décompte pondéré, camp affiché, Tempérance) sont listés dans [ENGINE.md](ENGINE.md),
section « Ce que le client ne décide pas ».

## Pourquoi les rôles sont des données

Les **22 arcanes** sont dans le registre. Si chaque rôle était une branche dans le moteur, le
moteur en grossirait de vingt-deux et chaque ajout risquerait de casser les précédents.

Un rôle est donc un objet : son arcane, son camp, sa priorité nocturne, son effectif maximal.
Le moteur lit le registre, trie par priorité, appelle le gestionnaire associé. Ajouter
Le Jugement = une entrée dans le registre + son gestionnaire. Le moteur ne bouge pas.

La priorité nocturne est un **nombre avec des trous** (10, 30, 40, 50, 70) précisément pour
qu'un rôle puisse s'insérer entre deux existants sans renumérotation.

## Reconnexion

Puisque l'état vit côté serveur, la reconnexion n'est pas une fonctionnalité à construire :
c'est une conséquence. Un joueur qui revient reçoit la vue filtrée correspondant à la phase
en cours. Son identité de session tient dans un jeton signé, pas dans la mémoire de l'onglet.

## Ce qui est volontairement simple en v1

- **Un salon vit dans un seul endroit.** Un Durable Object (Cloudflare) ou un processus Node ;
  pas de répartition d'un même salon sur plusieurs machines. Sur Node, passer à plusieurs
  instances demanderait un routage par salon — à faire quand le trafic l'exigera, pas avant.
- **Sur Node, redémarrer le serveur interrompt les parties en cours** : elles vivent en
  mémoire. Assumé. **Ce n'est pas vrai sur Cloudflare** : l'état est persisté dans le stockage
  du Durable Object, les minuteurs reposent sur l'alarme, et les joueurs se reconnectent avec
  leur jeton (voir [DEPLOY.md](DEPLOY.md), section « Ce qui se passe à un déploiement », pour ce
  qui reste à vérifier).
- **Pas de limitation de débit applicative** : à poser côté Cloudflare avant une exposition
  publique.
