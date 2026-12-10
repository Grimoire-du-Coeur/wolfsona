# 🧪 Partie de test à 7 joueurs

Ce guide prépare et exploite la première vraie partie de la v1 : une partie complète à 7 joueurs,
sur la version déployée (issue [#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16)).
Les choix de règles de [ENGINE.md](ENGINE.md) y sont validés tels quels, puis rediscutés à partir
des retours de la partie.

## Préparer la partie

1. Déployer la version à tester ([DEPLOY.md](DEPLOY.md)) et noter son **commit**.
2. Réunir 7 joueurs : des humains, complétés au besoin par des bots (voir plus bas). La partie
   démarre à 6 joueurs au moins, 12 au plus ; 7 donne la composition ci-dessous.
3. Désigner un **observateur** : il remplit la grille. Il peut jouer en même temps ; il n'existe pas
   de mode spectateur (aucune arrivée après le lancement), donc un observateur sans rôle n'a pas sa
   place dans le salon.
4. Un humain crée le salon : c'est l'**hôte**, il lance la partie. Les bots ne la lancent jamais.

### Régler les durées

Les durées se règlent sur le serveur, par variables d'environnement (de 1 s à 24 h, sinon le
serveur refuse de démarrer) :

| Variable | Défaut | Rôle |
|---|---|---|
| `NIGHT_STEP_SECONDS` | 45 | Une étape de nuit (un rôle après l'autre) |
| `DAY_SECONDS` | 240 | Le jour : débat et vote |
| `DEATH_ACTION_SECONDS` | 30 | Le pouvoir d'un mort (La Tour) |

Pour une partie de test, garder les défauts : c'est justement ce que l'issue demande de juger.

### Compléter avec des bots

Un bot est un client WebSocket comme un autre : il rejoint un salon existant (au statut
`lobby`), joue des choix déterministes, écrit dans le chat, reste pour un « rejouer » et quitte
sur Ctrl+C. Il ne lance jamais la partie.

> **Avertissement.** Ne jamais lancer les bots contre le serveur de production sans l'accord du
> mainteneur : ils occupent des places, des connexions et du quota Cloudflare.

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
| `--serveur-distant-autorise` | | Obligatoire pour tout hôte autre que `localhost`, `127.0.0.1`, `[::1]` |
| `--help` | | Affiche l'aide |

Exemple en local, avec un salon créé par un humain (3 humains + 4 bots font 7) :

```bash
npm run dev                      # dans un premier terminal
npm run bots --workspace @wolfsona/server -- --url http://localhost:3000 --code ABCDE --count 4
```

Les bots ne sont pas signalés comme tels aux autres joueurs (voir la ligne « Clients automatiques »
de [ENGINE.md](ENGINE.md)) : prévenir les humains. Le test de bout en bout
`packages/server/src/bots/partie.e2e.test.ts` joue de son côté une partie entière avec 7 bots,
contre le vrai serveur, par de vraies WebSockets ; il tourne avec `npm run check` et en CI.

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

Une ligne par ligne des deux tableaux de [ENGINE.md](ENGINE.md) (12 + 26 = 38 lignes). Cocher
**Garder** ou **Changer** ; si Changer, dire quoi dans Remarque.

#### Les choix faits là où les documents se taisent

| Situation | Choix actuel | Garder | Changer | Remarque |
|---|---|---|---|---|
| Fin du vote du jour | Clos dès que tous les vivants ont voté ; idem étape des loups | [ ] | [ ] | |
| Victoire des loups | Quand il ne reste que des loups, pas à la parité | [ ] | [ ] | |
| Égalité au vote du jour | Personne n'est éliminé | [ ] | [ ] | |
| Égalité au vote des loups | Tirage au sort parmi les plus votés ; aucun vote : pas de victime | [ ] | [ ] | |
| Cupidon | Peut se lier lui-même ; s'il ne choisit pas à temps, personne n'est lié | [ ] | [ ] | |
| Les amoureux | Découvrent l'identité et le rôle de l'autre | [ ] | [ ] | |
| La Mort | Peut se sauver elle-même et utiliser ses deux potions la même nuit | [ ] | [ ] | |
| L'Ermite | Aperçoit un loup tiré au sort ; risque d'être repéré non modélisé | [ ] | [ ] | |
| La Tour | Peut ne viser personne ; minuteur expiré : elle ne tire pas | [ ] | [ ] | |
| Fin de partie | Tous morts : `none` ; le couple mixte gagne s'il est le dernier debout | [ ] | [ ] | |
| Rôles révélés | Le rôle d'un mort est public ; tout est révélé à la fin | [ ] | [ ] | |
| Compositions | Proposées, non tirées d'un document | [ ] | [ ] | |

#### Le salon et le serveur

| Situation | Choix actuel | Garder | Changer | Remarque |
|---|---|---|---|---|
| Durées par défaut | Nuit 45 s, jour 240 s, pouvoir de mort 30 s | [ ] | [ ] | |
| Code de salon | 5 caractères sans I, L, O, 0, 1 ; saisie insensible à la casse | [ ] | [ ] | |
| Pseudo | 1 à 20 points de code, normalisé, unique sans tenir compte de la casse | [ ] | [ ] | |
| Effectif | 6 à 12 joueurs | [ ] | [ ] | |
| Hôte | Le premier arrivé ; remplacé par le plus ancien connecté au salon d'attente ou en fin de partie | [ ] | [ ] | |
| Pouvoirs de l'hôte | Lancer, exclure au salon d'attente, relancer ; rien d'autre | [ ] | [ ] | |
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
| Bornes du chat | 200 derniers messages ; 500 points de code par message | [ ] | [ ] | |
| Bornes du protocole | 4096 octets par message ; 32 connexions par salon | [ ] | [ ] | |
| Expirations | Attente 15 min, fin 30 min, 24 h au plus ; partie en cours : 24 h | [ ] | [ ] | |
| `playAgain` | Hôte seulement, partie terminée ; même code ; tout le chat est vidé | [ ] | [ ] | |
| Minuteur | Une échéance par phase ; une résolution par `timeout` | [ ] | [ ] | |
| Échéance visible | Nuit : au joueur dont c'est le tour ; jour et pouvoirs de mort : publique | [ ] | [ ] | |
| Reprise de session | Ordre à la reprise : `welcome`, `lobby`, `state`, `chatHistory` | [ ] | [ ] | |
| Choix renvoyés | Vote ou choix de nuit modifiable tant que l'étape n'est pas close | [ ] | [ ] | |
| Chat `dead` en fin de partie | Reste ouvert aux morts | [ ] | [ ] | |
| Clients automatiques (bots) | Un bot est un joueur comme un autre, non signalé comme bot | [ ] | [ ] | Faut-il un marqueur visible ? |

## Remonter les retours

- **Un commentaire par partie** dans l'issue
  [#16](https://github.com/Grimoire-du-Coeur/wolfsona/issues/16), avec la grille copiée et remplie,
  la **date**, la **version** (commit déployé), le **nombre d'humains** et le **nombre de bots**.
- **Une issue séparée par bug** (comportement attendu, comportement observé, moment de la partie),
  à lier depuis le commentaire.
- Les choix de règles à changer se discutent dans l'issue #16, ligne par ligne.
