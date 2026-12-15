# 🧪 Partie de test à 7 joueurs

Ce guide prépare et exploite la première vraie partie de la v1 : une partie complète à 7 joueurs,
sur la version déployée (issue [#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16)).
Les choix de règles de [ENGINE.md](ENGINE.md) y sont validés tels quels, puis rediscutés à partir
des retours de la partie.

## Préparer la partie

1. Déployer la version à tester ([DEPLOY.md](DEPLOY.md)) et noter son **commit**.
2. Réunir 7 joueurs, **tous humains** : aucun bot dans une vraie partie (voir plus bas). La partie
   démarre à 6 joueurs au moins, 12 au plus ; 7 donne la composition ci-dessous.
3. Désigner un **observateur** : il remplit la grille. Il peut jouer en même temps ; il n'existe pas
   de mode spectateur (aucune arrivée après le lancement), donc un observateur sans rôle n'a pas sa
   place dans le salon.
4. Un humain crée le salon : c'est l'**hôte**, il lance la partie. Il garde la composition par
   défaut (il n'utilise pas le choix des rôles, `lobby.roles` reste `null`), car l'issue
   [#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16) juge la composition à 7 par
   défaut. La création d'un salon exige que l'origine du client figure dans `CORS_ORIGINS` du
   serveur et elle est limitée en débit (5 par minute et par IP) : voir [DEPLOY.md](DEPLOY.md).
   Les bots ne créent ni ne lancent jamais la partie.

### Régler les durées

Les durées se règlent sur le serveur, par variables d'environnement (de 1 s à 24 h, sinon le
serveur refuse de démarrer) :

| Variable | Défaut | Rôle |
|---|---|---|
| `NIGHT_STEP_SECONDS` | 45 | Une étape de nuit (un rôle après l'autre) |
| `DAY_SECONDS` | 240 | Le jour : débat et vote |
| `DEATH_ACTION_SECONDS` | 30 | Le pouvoir d'un mort (La Tour) |

Pour une partie de test, garder les défauts : c'est justement ce que l'issue demande de juger.

### Bots : en local seulement

**Pas de bots dans les vraies parties**, partie de test comprise : la commande refuse tout
serveur qui n'est pas local (`localhost`, `127.0.0.1`, `[::1]`), et aucune option ne lève ce
refus. Les bots servent à essayer le site seul, sur sa machine, avant la partie.

Un bot est un client WebSocket comme un autre : il rejoint un salon existant (au statut
`lobby`), joue des choix déterministes, écrit dans le chat, reste pour un « rejouer » et quitte
sur Ctrl+C. Il ne crée jamais de salon, ne choisit jamais les rôles et ne lance jamais la partie.
Il joue n'importe lequel des 22 arcanes qui lui est distribué, si l'hôte humain a choisi une
composition. Son `--origin` doit figurer dans `CORS_ORIGINS` du serveur.

```bash
npm run bots --workspace @wolfsona/server -- --url <serveur> --code <code> --count <n>
```

| Option | Défaut | Rôle |
|---|---|---|
| `--url <serveur>` | (requis) | Adresse du serveur, par exemple `http://localhost:3000` |
| `--code <code>` | (requis) | Code du salon à rejoindre |
| `--count <n>` | (requis) | Nombre de bots |
| `--origin <origine>` | `http://localhost:5173` | En-tête `Origin` envoyé ; il doit figurer dans `CORS_ORIGINS` du serveur |
| `--seed <n>` | `1` | Graine des choix : mêmes graines, mêmes choix |
| `--lang fr\|en` | `fr` | Langue des pseudos et des phrases |
| `--delay <ms>` | `1500` | Délai entre deux actions d'un bot |
| `--no-chat` | | Les bots n'écrivent pas dans le chat |
| `--help` | | Affiche l'aide |

Exemple en local, avec un salon créé par un humain (3 humains + 4 bots font 7) :

```bash
npm run dev                      # dans un premier terminal
npm run bots --workspace @wolfsona/server -- --url http://localhost:3000 --code ABCDE --count 4
```

Les bots ne sont pas signalés comme tels aux autres joueurs (voir la ligne « Clients automatiques »
de [ENGINE.md](ENGINE.md)) : prévenir les humains. Le test de bout en bout
`packages/server/src/bots/partie.e2e.test.ts` joue de son côté une partie entière avec 7 bots,
contre le vrai serveur, par de vraies WebSockets ; il tourne avec `npm run check` et en CI. Un
second scénario du même fichier rejoue une partie dont la composition est choisie par l'hôte
(`setRoles`).

## La grille d'observation

Une grille par partie. Copier les blocs ci-dessous dans le commentaire de l'issue.

### Les durées

| Durée | Valeur | Trop long | Bien | Trop court | Remarque |
|---|---|---|---|---|---|
| Étape de nuit | 45 s | [ ] | [ ] | [ ] | |
| Jour | 240 s | [ ] | [ ] | [ ] | |
| Pouvoir de mort | 30 s | [ ] | [ ] | [ ] | |

### La composition à 7

2 Lune (loups), 1 Prêtresse, 1 Mort, 1 Tour, 2 Fous. Pas d'Amoureux ni d'Ermite : ils arrivent à
8 et 9 joueurs. Ces chiffres sont une proposition, non tirée d'un document.

- Équilibrée ? [ ] oui [ ] non, camp qui gagne trop : ........
- Camp vainqueur de la partie : ........ ; durée (nombre de tours) : ........
- Remarque : ........

### Ce qui a été confus à l'écran

| Moment (phase, tour) | Écran | Ce qui était attendu |
|---|---|---|
| | | |

### Les déconnexions et les reprises

| Qui | Quand (phase) | Reprise réussie ? | Remarque |
|---|---|---|---|
| | | [ ] oui [ ] non | |

Rappel : la reprise de session se fait avec le jeton reçu à l'arrivée (valable 24 h). Elle ferme
l'ancienne connexion du joueur.

### Les choix de règles d'ENGINE.md

Cette grille couvre ce qu'une partie à 7 joueurs en composition par défaut permet de juger :
les 12 lignes de base du premier tableau de [ENGINE.md](ENGINE.md) (les lignes sur les 15 arcanes
d'extension et sur le simulateur sont hors de ce test) et les lignes de « Le salon et le
serveur » : 43 lignes en tout. Cocher **Garder** ou **Changer** ; si Changer, dire quoi dans
Remarque.

#### Les choix faits là où les documents se taisent

| Situation | Choix actuel | Garder | Changer | Remarque |
|---|---|---|---|---|
| Fin du vote du jour | Clos dès que tous les vivants ont voté ; idem étape des loups | [ ] | [ ] | |
| Victoire des loups | Quand tous les vivants ont un rôle de loup, pas à la parité | [ ] | [ ] | |
| Égalité au vote du jour | Personne n'est éliminé | [ ] | [ ] | |
| Égalité au vote des loups | Tirage au sort parmi les plus votés ; aucun vote : pas de victime | [ ] | [ ] | |
| Cupidon | Peut se lier lui-même ; s'il ne choisit pas à temps, personne n'est lié | [ ] | [ ] | |
| Les amoureux | Découvrent l'identité et le rôle de l'autre | [ ] | [ ] | |
| La Mort | Peut se sauver elle-même et utiliser ses deux potions la même nuit | [ ] | [ ] | |
| L'Ermite | Aperçoit un loup tiré au sort ; risque d'être repéré non modélisé | [ ] | [ ] | |
| La Tour | Peut ne viser personne ; minuteur expiré : elle ne tire pas | [ ] | [ ] | |
| Fin de partie | Tous morts : `none` ; le couple mixte (selon l'allégeance) gagne s'il est le dernier debout | [ ] | [ ] | |
| Rôles révélés | Le rôle d'un mort est public ; tout est révélé à la fin | [ ] | [ ] | |
| Compositions | Proposées, non tirées d'un document | [ ] | [ ] | |

#### Le salon et le serveur

| Situation | Choix actuel | Garder | Changer | Remarque |
|---|---|---|---|---|
| Durées par défaut | Nuit 45 s, jour 240 s, pouvoir de mort 30 s | [ ] | [ ] | |
| Code de salon | 5 caractères sans I, L, O, 0, 1 ; saisie insensible à la casse | [ ] | [ ] | |
| Pseudo | 1 à 20 points de code, caractères de format retirés, unique en NFKC sans tenir compte de la casse | [ ] | [ ] | |
| Effectif | 6 à 12 joueurs, bornes annoncées dans `lobby` (`minPlayers` / `maxPlayers`) | [ ] | [ ] | |
| Hôte | Le premier arrivé ; remplacé par le plus ancien connecté au salon d'attente ou en fin de partie | [ ] | [ ] | |
| Pouvoirs de l'hôte | Lancer, choisir la composition (`setRoles`), exclure, relancer ; rien d'autre | [ ] | [ ] | |
| Composition choisie par l'hôte | Publique dans `lobby.roles`, validée, conservée jusqu'à `setRoles` avec `null` | [ ] | [ ] | |
| Lancement | Seuls les joueurs connectés sont distribués | [ ] | [ ] | |
| Arrivée après le lancement | Impossible, pas de spectateurs ; reprise permise pour un membre | [ ] | [ ] | |
| Déconnecté en partie | Reste dans la partie ; le `timeout` résout sans son choix | [ ] | [ ] | |
| Départ volontaire (`leave`) | Retiré au salon d'attente ; en partie, simple déconnexion | [ ] | [ ] | |
| Jeton qui remplace | La reprise ferme l'ancienne connexion (`SESSION_REPLACED`) | [ ] | [ ] | |
| Durée du jeton | 24 h, renouvelé après la moitié, lié à un salon | [ ] | [ ] | |
| Chat `public` | Ouvert hors nuit ; seuls les vivants écrivent (tous en fin de partie) | [ ] | [ ] | |
| Chat `wolves` | Loups vivants, pendant toute la nuit | [ ] | [ ] | |
| Chat `dead` | Les morts entre eux, jamais transmis à un vivant | [ ] | [ ] | |
| Destinataires | Figés à l'envoi ; historique filtré sur cette liste | [ ] | [ ] | |
| Texte du chat | Nettoyé comme le pseudo ; emoji composés conservés | [ ] | [ ] | |
| Bornes du chat | 200 derniers messages ; 500 points de code par message | [ ] | [ ] | |
| Bornes du protocole | 4096 octets par message ; 32 connexions par salon, la plus ancienne non identifiée évincée au plafond | [ ] | [ ] | |
| Création de salon | `Origin` autorisée exigée ; 5 par minute et par IP, 12 par minute au total | [ ] | [ ] | |
| Expirations | Attente 15 min, fin 30 min, 24 h au plus ; partie en cours : 24 h | [ ] | [ ] | |
| `playAgain` | Hôte seulement, partie terminée ; même code ; tout le chat est vidé | [ ] | [ ] | |
| Minuteur | Une échéance par phase ; une résolution par `timeout` | [ ] | [ ] | |
| Échéance visible | Nuit : au joueur dont c'est le tour ; jour et pouvoirs de mort : publique | [ ] | [ ] | |
| Reprise de session | Ordre à la reprise : `welcome`, `lobby`, `state`, `chatHistory` | [ ] | [ ] | |
| Choix renvoyés | Vote ou choix de nuit modifiable tant que l'étape n'est pas close | [ ] | [ ] | |
| Chat `dead` en fin de partie | Reste ouvert aux morts | [ ] | [ ] | |
| Réveil après hibernation / stockage (Cloudflare) | Connexions reconstruites au réveil ; stockage illisible : `500`, rien d'écrasé, lecture retentée | [ ] | [ ] | |
| Reprise dans un salon expiré | La connexion reçoit `closed ROOM_EXPIRED` seul, sans `welcome` ni jeton | [ ] | [ ] | |
| Clients automatiques (bots) | Un bot ne crée pas de salon, ne choisit pas les rôles, ne lance pas la partie ; non signalé comme bot | [ ] | [ ] | Faut-il un marqueur visible ? |

## Remonter les retours

- **Un commentaire par partie** dans l'issue
  [#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16), avec la grille copiée et remplie,
  la **date**, la **version** (commit déployé) et le **nombre de joueurs**.
- **Une issue séparée par bug** (comportement attendu, comportement observé, moment de la partie),
  à lier depuis le commentaire.
- Les choix de règles à changer se discutent dans l'issue #16, ligne par ligne.
