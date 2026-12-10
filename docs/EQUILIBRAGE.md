# Équilibrage : campagne de simulation

> Ce document **propose** : il ne change aucune règle. `compositions.ts` reste intact, au
> mainteneur de décider. Tous les chiffres viennent de `npm run campaign` ou de `npm run simulate`, rejouables à
> l'identique (graine 1, 2000 parties par ligne).

Il répond à l'issue **#16, « La composition à 7 : équilibrée ? »**, et cherche à quel effectif
chaque arcane « casse » (critère 4 de [ARCANES.md](ARCANES.md#comment-un-rôle-est-retenu)). L'outil
est décrit dans [ENGINE.md](ENGINE.md#simulateur-déquilibrage).

## Méthode

### Le moteur réel, sans réseau

Le simulateur (`packages/shared/scripts/`, outil de développement, hors bundle) appelle le vrai
moteur de `packages/shared` : `createGameWithRoles`, `apply`, `viewFor`. Pas de salon, pas de
serveur, pas de WebSocket. Un pilote lit `GameState` pour savoir **qui doit agir** (étape de nuit,
vote, tir de La Tour) ; chaque robot ne reçoit que `viewFor(state, joueur)`, comme un navigateur.
Un robot qui s'abstient laisse le pilote envoyer `timeout` pour son étape.

### Les robots

Une stratégie par rôle, calculée depuis la seule vue du joueur. Savoir d'un robot : « su loup » =
inspecté « wolves » (Papesse, Roue), aperçu (Ermite) ou rôle visible de camp loups ; « su village »
= inspecté autre que « wolves » ou rôle visible de camp village ; « allié » = meute visible (Lune)
et amoureux lié.

| Rôle | Heuristique |
|---|---|
| Vote (tous) | Suspects = vivants hors soi, alliés et su village. Vote le su loup s'il y en a un, sinon un suspect au hasard ; sans suspect, blanc. Les loups votent hors meute. |
| Le Mat (0) | Aucun pouvoir, vote seulement. |
| Le Bateleur (I) | Masque un vivant (soi compris) au hasard, jamais le même deux nuits. |
| La Papesse (II) | Sonde un vivant non encore sondé, sinon n'importe lequel. |
| L'Impératrice (III) | Protège un vivant (soi compris) au hasard, jamais le même deux nuits. |
| L'Empereur (IV) | Aucun pouvoir actif, vote seulement (sa voix pèse 2). |
| Le Pape (V) | Convertit, tant que son pouvoir est intact, un su loup, sinon un vivant non su village. |
| Les Amoureux (VI) | La première nuit, lient deux vivants au hasard (soi compris). |
| Le Chariot (VII) | Passif, vote seulement. |
| La Justice (VIII) | Passif, vote seulement. Le verdict n'est pas exploité : les bulletins ne sont plus visibles après le vote. |
| L'Ermite (IX) | Utilise toujours « peek » ; le loup aperçu devient su loup. |
| La Roue de Fortune (X) | Désigne un vivant autre qu'elle au hasard ; les sondages obtenus donnent des su loup. |
| La Force (XI) | Passif, vote seulement. |
| Le Pendu (XII) | Vote comme un villageois : il ne cherche pas à se faire pendre. |
| La Mort (XIII) | Sauve la première victime visible si la potion est intacte ; sinon empoisonne un su loup (poison intact) ; sinon s'abstient. |
| Tempérance (XIV) | Déclare l'annulation si elle ou un su village mène dans les bulletins visibles (Empereur pèse 2), sinon avec la probabilité fixe 0,1 ; une fois par jour. |
| Le Diable (XV) | Tue un vivant autre que lui au hasard. |
| La Tour (XVI) | À sa mort tire sur un su loup, sinon un suspect, sinon s'abstient. |
| L'Étoile (XVII) | À sa mort révèle un vivant dont le rôle est inconnu, sinon s'abstient. |
| La Lune (XVIII) | Les loups visent au hasard un vivant hors meute (chacun soumet ; le moteur tranche). |
| Le Soleil (XIX) | Rend insoupçonnable un vivant autre que lui au hasard, jamais le même deux nuits. |
| Le Jugement (XX) | Ressuscite un mort de rôle visible de camp village dès qu'il y en a un. |
| Le Monde (XXI) | Passif, vote seulement. |

(Source : l'en-tête de `packages/shared/scripts/bots.ts`.)

### Graines et intervalles

- **Graine globale, graine par partie.** `--seed S` est la graine de la série. La partie d'indice
  `i` reçoit `gameSeed(S, i)` (un mélange entier 32 bits, finaliseur de murmur3), qui alimente un
  générateur mulberry32 : mélange des rôles entre les sièges, ordre des bulletins, choix des robots
  et tirages du moteur. Même composition, même graine : mêmes parties, au bit près. La partie `i`
  se rejoue seule (`--replay i`).
- **Intervalle de Wilson à 95 %** (`z = 1,96`) sur chaque proportion (taux de victoire d'un camp).
- **Comparaison appariée avec un Mat.** Pour mesurer un arcane, on joue la composition avec lui, puis
  la **même** composition où il est remplacé par un Mat, avec les mêmes graines de partie. L'écart
  est la moyenne des différences, partie par partie, de « le village gagne » (avec moins sans), avec
  un intervalle à 95 % de la moyenne. L'appariement est partiel : changer la composition change le
  tirage des sièges, donc seules les graines sont communes.
- **Plafonds.** 50 manches ou 5000 actions par partie ; au-delà, la partie est « bloquée » et
  comptée comme anomalie. Aucune ne l'a été.

### Ce qu'on appelle « casser »

Un arcane **casse** à un effectif si l'une de ces conditions tient :

1. **écart** : l'écart apparié dépasse 10 points en valeur absolue **et** son intervalle exclut 0 ;
2. **taux** : le taux de victoire du village (avec l'arcane) sort de [40 % ; 60 %] ;
3. **inutilisé** : le pouvoir d'un arcane actif n'est jamais utilisé (0 action soumise sur la série).

La condition 2 mesure la **composition**, pas l'arcane : si la base est déjà hors bande, toutes les
cellules le sont. C'est le cas ici (voir « Ce qui casse »). La lecture utile est donc la condition 1.

### Commandes exactes

Tout se lance depuis la racine du dépôt :

```bash
# Tout le rapport brut (tableaux 1 à 3), en environ une minute
npm run campaign --workspace @wolfsona/shared -- --games 2000 --seed 1

# Une ligne : un effectif, une composition (l'ordre des rôles compte pour les sièges)
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2

# Un effet apparié : la composition AVEC l'arcane est donnée, le Mat prend sa place pour la base
npm run simulate --workspace @wolfsona/shared -- --players 6 --games 500 --seed 1 --roles MOON:2,PRIESTESS,DEATH,EMPEROR,FOOL --compare EMPEROR

# Rejouer une partie et lire sa trace
npm run simulate --workspace @wolfsona/shared -- --players 7 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2 --replay 12
```

Les tableaux 1 et 2 de la campagne sont joués à 2000 parties par ligne, l'effet apparié (tableau
d'effet) à 500 par série, le quart, pour tenir en une minute.

## Limites

**Des robots ne jouent pas comme des humains : ces chiffres sont un repère, pas une vérité.**

- **Pas de débat, pas de mensonge, pas de partage d'information.** Un robot ne dit rien. Une
  inspection de La Papesse, un aperçu de L'Ermite, un lien des Amoureux restent dans sa tête (sa
  mémoire) et ne parviennent à personne. Les rôles d'information et de vote (Papesse, Ermite,
  Justice, Monde, Empereur...) sont donc **sous-évalués**, et le **village est désavantagé** :
  c'est lui qui vit de la parole. Les loups, eux, n'ont pas besoin de parler.
- **Les chiffres absolus sont trop bas pour le village.** Les écarts entre compositions et
  entre arcanes sont plus fiables que les taux. Viser [40 % ; 60 %] face à des robots, c'est
  probablement viser un peu **trop** pour le village face à des humains.
- **Le Pendu ne joue pas sa victoire.** Il vote comme un villageois et ne cherche pas à se faire
  condamner : son effet est nul par construction.
- **Tempérance joue à règle fixe** (elle annule si elle mène, sinon une chance sur dix), sans lire la table.
- **Ni La Justice ni Le Monde n'agissent sur leur information** : la première ne lit pas son
  verdict, le second ignore la composition. Leur écart est exactement 0.
- **Les effectifs 5 et 13 à 18 sont hors moteur** : le moteur sait les jouer (`createGameWithRoles`
  n'impose aucun effectif) mais `MIN_PLAYERS` et `MAX_PLAYERS` valent 6 et 12. Leur base est
  une extrapolation de l'outil.
- **Une seule graine** (1) : un résultat au bord d'une bande peut basculer avec une autre graine.
- **Les cumuls** (Chariot et Force, Soleil et Tempérance, Roue avec Papesse, Impératrice et Soleil)
  ne sont jamais isolés par un écart apparié : seules les propositions les contiennent.

## Compositions par défaut

### 6 à 12 joueurs (composition du moteur)

| Joueurs | Composition | % village | IC village (95 %) | % loups | % autres | Manches moy. |
| --- | --- | --- | --- | --- | --- | --- |
| 6 | FOOL:2, PRIESTESS, DEATH, MOON:2 | 10,8 % | [9,6 % ; 12,3 %] | 89,1 % | 0,0 % | 3,34 |
| 7 | FOOL:2, PRIESTESS, DEATH, TOWER, MOON:2 | 20,9 % | [19,2 % ; 22,8 %] | 74,1 % | 5,0 % | 3,68 |
| 8 | FOOL:2, PRIESTESS, LOVERS, DEATH, TOWER, MOON:2 | 24,5 % | [22,7 % ; 26,4 %] | 60,2 % | 15,3 % | 3,82 |
| 9 | FOOL:2, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:2 | 39,7 % | [37,6 % ; 41,9 %] | 46,1 % | 14,2 % | 4,17 |
| 10 | FOOL:2, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:3 | 15,2 % | [13,7 % ; 16,8 %] | 79,1 % | 5,7 % | 4,71 |
| 11 | FOOL:3, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:3 | 19,1 % | [17,5 % ; 20,9 %] | 75,0 % | 5,9 % | 5,33 |
| 12 | FOOL:4, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:3 | 20,0 % | [18,3 % ; 21,8 %] | 74,7 % | 5,4 % | 5,93 |

```bash
npm run simulate --workspace @wolfsona/shared -- --players 6 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 8 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,LOVERS,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 9 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 10 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 11 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:3
npm run simulate --workspace @wolfsona/shared -- --players 12 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:4
```

### 5 et 13 à 18 joueurs (base extrapolée, **hors moteur**)

Règle de l'outil, jamais écrite dans `compositions.ts` : environ un loup pour quatre joueurs
(`round(n / 4)`), les rôles spéciaux de la composition à 12 (La Papesse, La Mort, La Tour, Les
Amoureux, L'Ermite), le reste en Mats. À 5 : un loup, La Papesse, La Mort, deux Mats.

| Joueurs | Composition | % village | IC village (95 %) | % loups | % autres | Manches moy. |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | FOOL:2, PRIESTESS, DEATH, MOON | 49,8 % | [47,6 % ; 51,9 %] | 50,2 % | 0,0 % | 2,67 |
| 13 | FOOL:5, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:3 | 22,1 % | [20,3 % ; 24,0 %] | 73,4 % | 4,5 % | 6,45 |
| 14 | FOOL:5, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:4 | 8,4 % | [7,3 % ; 9,7 %] | 89,9 % | 1,7 % | 6,71 |
| 15 | FOOL:6, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:4 | 8,6 % | [7,4 % ; 9,9 %] | 89,6 % | 1,9 % | 7,35 |
| 16 | FOOL:7, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:4 | 11,8 % | [10,5 % ; 13,3 %] | 86,7 % | 1,5 % | 7,92 |
| 17 | FOOL:8, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:4 | 11,0 % | [9,7 % ; 12,4 %] | 87,3 % | 1,7 % | 8,57 |
| 18 | FOOL:8, PRIESTESS, LOVERS, HERMIT, DEATH, TOWER, MOON:5 | 3,5 % | [2,8 % ; 4,4 %] | 95,7 % | 0,8 % | 8,65 |

```bash
npm run simulate --workspace @wolfsona/shared -- --players 5 --games 2000 --seed 1 --roles MOON,PRIESTESS,DEATH,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 13 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:5
npm run simulate --workspace @wolfsona/shared -- --players 14 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:5
npm run simulate --workspace @wolfsona/shared -- --players 15 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:6
npm run simulate --workspace @wolfsona/shared -- --players 16 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:7
npm run simulate --workspace @wolfsona/shared -- --players 17 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:8
npm run simulate --workspace @wolfsona/shared -- --players 18 --games 2000 --seed 1 --roles MOON:5,PRIESTESS,DEATH,TOWER,LOVERS,HERMIT,FOOL:8
```

Toutes les lignes : 0 partie non terminée, 0 anomalie.

## Réponse à l'issue #16 : la composition à 7 est-elle équilibrée ?

**Non, dans l'outil : le village y gagne 20,9 % des parties** (IC 95 % [19,2 % ; 22,8 %], 2000
parties, graine 1), les loups 74,1 %, et 5,0 % des parties n'ont aucun survivant. C'est à environ
19 points sous le bas de la bande [40 % ; 60 %] : le verdict est **hors bande, en faveur des loups**.

```bash
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,TOWER,FOOL:2
```

**Ce que ça vaut.** Peu, en valeur absolue : les robots ne débattent pas, ne partagent rien, et
laissent la Papesse seule avec ses inspections (voir « Limites »). Le 7 n'est d'ailleurs pas le pire
de la série : le 6 donne 10,8 % au village, le 10 donne 15,2 %. Ce qui tient : la composition à 7 ne
fait pas mieux que ses voisines, et deux Lunes sur sept joueurs, avec seulement La Papesse, La Mort et La Tour
pour les contrer, ne laissent presque rien au village. La Papesse sonde 2,57 fois par partie, La Mort
agit une fois, La Tour tire 0,94 fois : les pouvoirs servent, mais ne suffisent pas. Seul le 9 (39,7 %,
IC [37,6 % ; 41,9 %]) frôle la bande. À jouer avec des humains pour trancher, comme le dit
`compositions.ts` (« à valider en jouant »).

Piste (proposition, non appliquée) : à 7, la composition proposée plus bas (47,0 %) remplace La Tour par
Le Jugement et un Mat par L'Ermite.

## Effet de chaque arcane, par effectif

Chaque cellule : écart du taux de victoire du village, en points, avec l'arcane moins sans (un Mat à
sa place), puis son intervalle à 95 %. **En gras** : l'écart casse (plus de 10 points, intervalle sans
0). La base est la composition par défaut de l'effectif, où l'arcane remplace un Mat (6, 8, 10, 12 : composition du moteur ;
15 et 18 : base extrapolée, hors moteur). Le Mat est le rôle de remplacement, donc sans ligne.
Sa valeur à la table : il n'a aucun pouvoir.

| Arcane | 6 joueurs | 8 joueurs | 10 joueurs | 12 joueurs | 15 joueurs | 18 joueurs |
| --- | --- | --- | --- | --- | --- | --- |
| Le Bateleur (I) | -4,4 [-7,7 ; -1,1] | -0,2 [-5,4 ; +5,0] | -1,0 [-5,1 ; +3,1] | +1,8 [-3,1 ; +6,7] | 0,0 [-2,9 ; +2,9] | +1,4 [-0,6 ; +3,4] |
| La Papesse (II) | +6,6 [+3,6 ; +9,6] | +3,2 [-1,7 ; +8,1] | +3,0 [-1,0 ; +7,0] | +5,0 [+0,5 ; +9,5] | +2,2 [-0,7 ; +5,1] | +1,2 [-0,3 ; +2,7] |
| L'Impératrice (III) | +3,6 [-0,5 ; +7,7] | +4,2 [-0,9 ; +9,3] | +3,6 [-0,7 ; +7,9] | +3,2 [-1,8 ; +8,2] | +0,4 [-2,6 ; +3,4] | +3,0 [+0,7 ; +5,3] |
| L'Empereur (IV) | **+18,0 [+13,6 ; +22,4]** | **+22,4 [+17,3 ; +27,5]** | **+13,2 [+8,6 ; +17,8]** | **+14,2 [+9,3 ; +19,1]** | **+11,8 [+8,0 ; +15,6]** | +5,8 [+3,2 ; +8,4] |
| Le Pape (V) | +5,6 [+1,4 ; +9,8] | **+14,0 [+8,5 ; +19,5]** | +4,0 [-0,4 ; +8,4] | +5,6 [+0,5 ; +10,7] | +5,0 [+1,5 ; +8,5] | +1,6 [-0,2 ; +3,4] |
| Les Amoureux (VI) | +1,4 [-2,4 ; +5,2] | +3,6 [-1,2 ; +8,4] | +0,6 [-3,8 ; +5,0] | +1,4 [-3,4 ; +6,2] | -1,6 [-4,9 ; +1,7] | -0,4 [-2,2 ; +1,4] |
| Le Chariot (VII) | +3,6 [+1,2 ; +6,0] | +4,4 [+1,6 ; +7,2] | +1,8 [-0,6 ; +4,2] | +2,4 [-0,9 ; +5,7] | +1,2 [-1,3 ; +3,7] | +2,6 [+0,9 ; +4,3] |
| La Justice (VIII) | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] |
| L'Ermite (IX) | **+15,4 [+10,7 ; +20,1]** | **+12,6 [+7,4 ; +17,8]** | +5,8 [+2,1 ; +9,5] | +5,0 [+0,5 ; +9,5] | +1,6 [-1,3 ; +4,5] | +1,2 [-0,3 ; +2,7] |
| La Roue de Fortune (X) | +0,4 [-3,4 ; +4,2] | +2,6 [-2,6 ; +7,8] | +5,0 [+0,4 ; +9,6] | +6,8 [+1,7 ; +11,9] | +4,8 [+1,3 ; +8,3] | +2,6 [+0,6 ; +4,6] |
| La Force (XI) | +3,6 [+1,2 ; +6,0] | +4,2 [+1,7 ; +6,7] | +1,6 [-0,7 ; +3,9] | +2,0 [-1,1 ; +5,1] | +1,2 [-1,2 ; +3,6] | +2,4 [+0,7 ; +4,1] |
| Le Pendu (XII) | 0,0 [0,0 ; 0,0] | -2,6 [-4,0 ; -1,2] | -1,4 [-2,4 ; -0,4] | -2,2 [-3,5 ; -0,9] | -1,2 [-2,2 ; -0,2] | -0,8 [-1,6 ; -0,0] |
| La Mort (XIII) | +3,6 [+0,2 ; +7,0] | +4,0 [-0,8 ; +8,8] | +1,6 [-2,6 ; +5,8] | +3,2 [-1,5 ; +7,9] | +2,2 [-0,8 ; +5,2] | -0,8 [-2,7 ; +1,1] |
| Tempérance (XIV) | 0,0 [-3,7 ; +3,7] | +3,0 [-2,1 ; +8,1] | -0,4 [-4,6 ; +3,8] | +0,6 [-4,1 ; +5,3] | +0,6 [-2,4 ; +3,6] | +1,8 [-0,3 ; +3,9] |
| Le Diable (XV) | +3,6 [-0,4 ; +7,6] | +3,8 [-1,5 ; +9,1] | +6,0 [+1,4 ; +10,6] | +1,2 [-3,7 ; +6,1] | +6,8 [+3,0 ; +10,6] | +8,0 [+5,0 ; +11,0] |
| La Tour (XVI) | +8,4 [+5,4 ; +11,4] | +5,8 [+2,3 ; +9,3] | +5,0 [+2,3 ; +7,7] | +3,8 [+0,2 ; +7,4] | +2,6 [+0,2 ; +5,0] | 0,0 [-1,2 ; +1,2] |
| L'Étoile (XVII) | +8,2 [+5,5 ; +10,9] | +8,2 [+4,6 ; +11,8] | +7,6 [+4,5 ; +10,7] | +7,6 [+3,8 ; +11,4] | +6,6 [+3,3 ; +9,9] | +4,6 [+2,3 ; +6,9] |
| La Lune (XVIII) | **-37,0 [-41,9 ; -32,1]** | **-34,2 [-39,9 ; -28,5]** | **-26,4 [-31,5 ; -21,3]** | **-27,0 [-32,2 ; -21,8]** | **-19,6 [-24,1 ; -15,1]** | -8,8 [-11,8 ; -5,8] |
| Le Soleil (XIX) | -4,8 [-8,0 ; -1,6] | -1,8 [-6,8 ; +3,2] | +0,4 [-3,6 ; +4,4] | +0,4 [-4,5 ; +5,3] | +0,8 [-2,3 ; +3,9] | +1,4 [-0,6 ; +3,4] |
| Le Jugement (XX) | +9,0 [+6,0 ; +12,0] | **+13,2 [+8,9 ; +17,5]** | **+11,8 [+7,9 ; +15,7]** | **+11,4 [+6,8 ; +16,0]** | +9,0 [+5,6 ; +12,4] | +3,2 [+1,0 ; +5,4] |
| Le Monde (XXI) | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] | 0,0 [0,0 ; 0,0] |

Lecture : un écart positif aide le village, un écart négatif aide les loups. La Lune est la meute :
« avec La Lune » contre « avec un Mat », l'écart est négatif par définition.
Un 0,0 avec intervalle nul (Justice, Monde) veut dire que les robots n'exploitent pas l'arcane,
pas que l'arcane est neutre.

### Ce qui casse, par effectif

| Effectif | Taux village de la base (tableau 1) | Cellules hors [40 % ; 60 %] (« taux ») | Rôles qui cassent par l'écart (« écart » ou « inutilisé ») |
| --- | --- | --- | --- |
| 6 | 10,8 % | 21 sur 21 | L'Empereur (IV), L'Ermite (IX) ; La Lune (attendu : elle est le camp adverse) |
| 8 | 24,5 % | 20 sur 21 | L'Empereur (IV), Le Pape (V), L'Ermite (IX), Le Jugement (XX) ; La Lune (attendu : elle est le camp adverse) |
| 10 | 15,2 % | 21 sur 21 | L'Empereur (IV), Le Jugement (XX) ; La Lune (attendu : elle est le camp adverse) |
| 12 | 20,0 % | 21 sur 21 | L'Empereur (IV), Le Jugement (XX) ; La Lune (attendu : elle est le camp adverse) |
| 15 | 8,6 % | 21 sur 21 | L'Empereur (IV) ; La Lune (attendu : elle est le camp adverse) |
| 18 | 3,5 % | 21 sur 21 | aucun |

La condition « taux » est vraie pour presque toutes les cellules, parce que la base elle-même est
hors bande (voir le tableau 1) : elle ne distingue pas les arcanes. Le critère qui sépare les arcanes est l'écart.

**Rôles qui cassent, par effectif (écart apparié supérieur à 10 points, intervalle sans 0) :**

| Effectif | Rôles qui cassent |
|---|---|
| 6 | L'Empereur (+18,0), L'Ermite (+15,4) |
| 8 | L'Empereur (+22,4), Le Pape (+14,0), Le Jugement (+13,2), L'Ermite (+12,6) |
| 10 | L'Empereur (+13,2), Le Jugement (+11,8) |
| 12 | L'Empereur (+14,2), Le Jugement (+11,4) |
| 15 | L'Empereur (+11,8) |
| 18 | aucun (L'Empereur +5,8 est le plus fort) |

Aucun arcane n'est « inutilisé » (0 action) à aucun des six effectifs. Au sens strict de la
définition (condition « taux » incluse), **tous** les arcanes cassent à 6, 10, 12, 15 et 18 joueurs, et tous sauf
L'Empereur à 8, puisque la base y est hors bande.

Les autres arcanes aident le village de quelques points (La Tour, L'Étoile, La Papesse, jusqu'à
+8 points) sans franchir les 10. Seuls le Bateleur (-4,4 à 6) et le Soleil (-4,8 à 6) font perdre le
village, de façon significative et modérée ; Le Pendu perd 1 à 3 points, ce qui reflète son
camp solitaire, pas sa force.

## Confrontation aux mentions « Casse » de ARCANES.md

Pour chaque arcane, ce que dit [ARCANES.md](ARCANES.md) et ce que mesure la campagne. « Accord » :
la mesure va dans le sens de la mention. « Désaccord » : elle la contredit. « Non mesurable » :
l'outil ne peut pas la tester (limites de robots, ou cumul absent des bases).

| Arcane | Mention | Mesure | Verdict |
|---|---|---|---|
| Le Bateleur (I) | Casse sans Papesse ni Roue, et sous 9 joueurs | -4,4 [-7,7 ; -1,1] à 6, aucun effet net à 8 (-0,2) et au-delà | Accord partiel : seul le 6 est pénalisé. « Sans Papesse ni Roue » n'est pas mesuré (les bases ont une Papesse). |
| L'Impératrice (III) | Casse sous 8 joueurs | +3,6 [-0,5 ; +7,7] à 6, +4,2 à 8 | Désaccord : aucun effet net à 6. |
| L'Empereur (IV) | Casse sous 8 joueurs, et sans protecteur | +18,0 à 6, **+22,4 à 8**, +13,2 à 10, +14,2 à 12, +11,8 à 15, +5,8 à 18 | Accord à 6 ; **désaccord** au-dessus : il casse jusqu'à 15. Les robots ne se parlent pas, et sa voix double départage les égalités. |
| Le Pape (V) | Casse sous 10 joueurs, ou sous 3 loups | +5,6 à 6, **+14,0 à 8**, +4,0 à 10 | Accord à 8 (2 loups). À 6, +5,6 : sous le seuil. Les bases à 10 et plus ont 3 loups ou plus. |
| Le Chariot (VII) | Casse sous 8 joueurs | +3,6 [+1,2 ; +6,0] à 6 | Désaccord : effet réel, mais modeste. |
| La Justice (VIII) | Casse sous 8 joueurs | 0,0 partout | Non mesurable : le robot ne lit pas son verdict. |
| L'Ermite (IX) | Pas de mention | **+15,4 à 6, +12,6 à 8**, +5,8 à 10 | Désaccord : il casse sous 10 joueurs et mériterait une mention « Casse ». |
| La Roue de Fortune (X) | Casse sous 8 joueurs, et avec Papesse, Impératrice et Soleil | +0,4 à 6, +5,0 à 10, +6,8 à 12 | Désaccord sous 8 (rien). Cumul : non mesuré. |
| La Force (XI) | Casse sous 8 joueurs | +3,6 [+1,2 ; +6,0] à 6 | Désaccord : effet réel, modeste. |
| Le Pendu (XII) | Casse sous 8 joueurs, ou avec Soleil et Tempérance | 0,0 à 6, -2,6 à 8 | Non mesurable : le robot ne joue pas sa victoire. |
| La Mort (XIII) | Pas de mention | +3,6 [+0,2 ; +7,0] à 6, +4,0 à 8 | Accord : elle ne casse nulle part. |
| Tempérance (XIV) | Casse sous 8 joueurs, et avec le Soleil sous 10 | 0,0 à 6, +3,0 à 8 | Non concluant : aucun effet net. Cumul absent des bases. |
| Le Diable (XV) | Casse sous 9 joueurs, ou sans loups | +3,6 à 6, +3,8 à 8, +8,0 à 18 | Désaccord : pas de casse sous 9. Il aide même le village (il tue au hasard, loups compris). « Sans loups » : non mesuré. |
| La Tour (XVI) | Pas de mention | +8,4 à 6, 0,0 à 18 | Accord : sans casse. Elle pèse de moins en moins avec l'effectif. |
| L'Étoile (XVII) | Casse sous 8 joueurs, ou avec un seul loup | +8,2 [+5,5 ; +10,9] à 6 | Proche : +8 points, sous le seuil de 10. Un seul loup : non mesuré. |
| La Lune (XVIII) | Pas de mention | -37,0 à 6, -8,8 à 18 | Accord : c'est le camp adverse ; son poids baisse avec l'effectif. |
| Le Soleil (XIX) | Casse sous 8 joueurs et à 3-4 survivants | -4,8 [-8,0 ; -1,6] à 6 | Accord partiel : il favorise les loups à 6. |
| Le Jugement (XX) | Casse sous 8 joueurs et tant que le chat des morts est lisible | +9,0 à 6, **+13,2 à 8, +11,8 à 10, +11,4 à 12**, +9,0 à 15 | **Désaccord** : le robot ressuscite sans hésiter, et il casse **au-dessus** de 8. Le chat des morts n'est pas simulé. |
| Le Monde (XXI) | Casse si la composition est publique, et sous 8 joueurs | 0,0 partout | Accord (vide) : les compositions par défaut sont publiques, et le robot n'exploite rien. |
| Les Amoureux (VI), La Papesse (II) | Pas de mention | Amoureux +1,4 à +3,6 (non net) ; Papesse +6,6 à 6, +5,0 à 12 | Accord : pas de casse. |

> Ne pas cumuler Le Chariot et La Force avec L'Impératrice sous 10 joueurs (ARCANES.md) : le cumul
> n'existe dans aucune base. La proposition à 8 joueurs porte L'Impératrice et Le Chariot (48,1 %).
> Celle à 16 porte les trois (44,7 %), au-dessus de 10.

## Propositions de compositions

**Ces compositions sont des propositions : elles ne sont appliquées nulle part.** `compositions.ts`
reste au mainteneur. Les effectifs 5 et 13 à 18 supposeraient en plus de changer `MIN_PLAYERS` et
`MAX_PLAYERS` (6 et 12), et d'ajouter les compositions : décision du mainteneur.

Elles ont été réglées pour viser un taux de victoire du village dans [40 % ; 60 %] **face à ces
robots**, et couvrent ensemble les 22 arcanes. Une seule composition par effectif, de 5 à 18 joueurs.
Chaque ligne tient la bande, intervalle de confiance compris (au plus bas : 42,5 % à 16 joueurs).

| Joueurs | Thème | Composition proposée | % village | IC village (95 %) | % loups | % autres |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | base : un loup, Papesse, Mort | FOOL:2, PRIESTESS, DEATH, MOON | 49,8 % | [47,6 % ; 51,9 %] | 50,2 % | 0,0 % |
| 6 | Amoureux | FOOL:2, PRIESTESS, LOVERS, DEATH, MOON | 45,8 % | [43,6 % ; 47,9 %] | 31,4 % | 22,9 % |
| 7 | information : Ermite, Jugement | FOOL, PRIESTESS, HERMIT, DEATH, MOON:2, JUDGEMENT | 47,0 % | [44,9 % ; 49,2 %] | 52,9 % | 0,0 % |
| 8 | protection : Impératrice, Chariot | PRIESTESS, EMPRESS, CHARIOT, HERMIT, DEATH, TOWER, MOON:2 | 48,1 % | [46,0 % ; 50,3 %] | 48,3 % | 3,5 % |
| 9 | information : Justice, Monde, Étoile | PRIESTESS, JUSTICE, HERMIT, DEATH, TOWER, STAR, MOON:2, WORLD | 51,5 % | [49,3 % ; 53,7 %] | 42,9 % | 5,6 % |
| 10 | vote : Empereur, Tempérance, Soleil | FOOL, PRIESTESS, EMPEROR, HERMIT, DEATH, TEMPERANCE, TOWER, MOON:2, SUN | 49,6 % | [47,5 % ; 51,8 %] | 46,6 % | 3,8 % |
| 11 | camps solitaires : Diable, Pendu | FOOL, PRIESTESS, HERMIT, HANGED_MAN, DEATH, DEVIL, TOWER, STAR, MOON:2, JUDGEMENT | 51,3 % | [49,1 % ; 53,5 %] | 17,1 % | 31,6 % |
| 12 | destin : Étoile, Jugement, Roue | FOOL, PRIESTESS, LOVERS, HERMIT, FORTUNE, DEATH, TOWER, STAR, MOON:3, JUDGEMENT | 45,8 % | [43,6 % ; 48,0 %] | 47,3 % | 7,0 % |
| 13 | protection : Chariot, Force | FOOL:2, PRIESTESS, CHARIOT, HERMIT, STRENGTH, DEATH, TOWER, STAR, MOON:3, JUDGEMENT | 49,1 % | [47,0 % ; 51,3 %] | 49,8 % | 1,1 % |
| 14 | vote : Bateleur, Empereur, Pape, Impératrice | FOOL:2, MAGICIAN, PRIESTESS, EMPRESS, EMPEROR, HIEROPHANT, HERMIT, DEATH, TOWER, STAR, MOON:3 | 46,0 % | [43,8 % ; 48,2 %] | 52,3 % | 1,7 % |
| 15 | camp solitaire : Diable | FOOL:3, PRIESTESS, EMPRESS, LOVERS, HERMIT, DEATH, DEVIL, TOWER, STAR, MOON:3, JUDGEMENT | 47,4 % | [45,2 % ; 49,6 %] | 34,5 % | 18,1 % |
| 16 | protection : Impératrice, Chariot, Force | PRIESTESS, EMPRESS, EMPEROR, LOVERS, CHARIOT, HERMIT, FORTUNE, STRENGTH, DEATH, TOWER, STAR, MOON:4, JUDGEMENT | 44,7 % | [42,5 % ; 46,9 %] | 51,7 % | 3,5 % |
| 17 | mélange : Bateleur, Pape, Soleil | FOOL:2, MAGICIAN, PRIESTESS, EMPRESS, HIEROPHANT, JUSTICE, HERMIT, DEATH, TEMPERANCE, TOWER, STAR, MOON:3, SUN, JUDGEMENT | 46,2 % | [44,0 % ; 48,3 %] | 52,4 % | 1,4 % |
| 18 | mélange : Empereur, Chariot, Force, Roue | FOOL:2, PRIESTESS, EMPRESS, EMPEROR, LOVERS, CHARIOT, HERMIT, FORTUNE, STRENGTH, DEATH, TOWER, STAR, MOON:4, JUDGEMENT | 46,2 % | [44,0 % ; 48,4 %] | 51,0 % | 2,8 % |

Pour les rejouer (graine 1, 2000 parties ; le même résultat, ligne à ligne) :

```bash
npm run simulate --workspace @wolfsona/shared -- --players 5 --games 2000 --seed 1 --roles MOON,PRIESTESS,DEATH,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 6 --games 2000 --seed 1 --roles MOON,PRIESTESS,DEATH,LOVERS,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,HERMIT,DEATH,JUDGEMENT,FOOL
npm run simulate --workspace @wolfsona/shared -- --players 8 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,EMPRESS,CHARIOT,TOWER,HERMIT
npm run simulate --workspace @wolfsona/shared -- --players 9 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,HERMIT,JUSTICE,WORLD,TOWER,STAR
npm run simulate --workspace @wolfsona/shared -- --players 10 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,EMPEROR,TEMPERANCE,SUN,HERMIT,TOWER,FOOL
npm run simulate --workspace @wolfsona/shared -- --players 11 --games 2000 --seed 1 --roles MOON:2,PRIESTESS,DEATH,DEVIL,HANGED_MAN,TOWER,HERMIT,JUDGEMENT,STAR,FOOL
npm run simulate --workspace @wolfsona/shared -- --players 12 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,LOVERS,TOWER,STAR,JUDGEMENT,FORTUNE,HERMIT,FOOL
npm run simulate --workspace @wolfsona/shared -- --players 13 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,CHARIOT,STRENGTH,HERMIT,TOWER,STAR,JUDGEMENT,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 14 --games 2000 --seed 1 --roles MOON:3,MAGICIAN,PRIESTESS,DEATH,EMPEROR,HIEROPHANT,TOWER,HERMIT,STAR,EMPRESS,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 15 --games 2000 --seed 1 --roles MOON:3,PRIESTESS,DEATH,DEVIL,JUDGEMENT,EMPRESS,LOVERS,TOWER,HERMIT,STAR,FOOL:3
npm run simulate --workspace @wolfsona/shared -- --players 16 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,LOVERS,TOWER,STAR,JUDGEMENT,FORTUNE,STRENGTH,HERMIT,EMPEROR,EMPRESS,CHARIOT
npm run simulate --workspace @wolfsona/shared -- --players 17 --games 2000 --seed 1 --roles MOON:3,MAGICIAN,PRIESTESS,DEATH,EMPRESS,HIEROPHANT,HERMIT,JUSTICE,TEMPERANCE,SUN,TOWER,STAR,JUDGEMENT,FOOL:2
npm run simulate --workspace @wolfsona/shared -- --players 18 --games 2000 --seed 1 --roles MOON:4,PRIESTESS,DEATH,EMPEROR,CHARIOT,STRENGTH,STAR,JUDGEMENT,FORTUNE,TOWER,LOVERS,HERMIT,EMPRESS,FOOL:2
```

Couverture : le Mat et les 21 autres arcanes figurent dans au moins une proposition (un test de
`campaign.test.ts` le garantit). Quelques choix à relire :

- **À 7 joueurs**, Le Jugement et L'Ermite : La Papesse seule face à deux Lunes ne suffit pas, et
  ARCANES.md place Le Jugement sous son seuil de 8. La ligne atteint la bande (47,0 %) ; elle ne prouve pas que Le Jugement y soit sain.
- **À 11 joueurs**, le Diable et le Pendu ensemble : 31,6 % des parties finissent autrement (Diable, Pendu ou
  aucun survivant). Le village garde 51,3 % parce que les loups tombent à 17,1 %.
- **À 14 joueurs**, l'Empereur, le Pape et le Bateleur ensemble avec L'Impératrice : le plus riche en pouvoirs
  de vote et de conversion.
- **Le Pendu, Le Monde, La Justice** pèsent peu ici (leur effet mesuré est nul ou négatif) ; ils
  restent pour la couverture et pour un test avec des humains.

## Anomalies et bugs du moteur

**La campagne n'a relevé aucune anomalie** : sur les 28 lignes des tableaux 1 et 3 (14 bases, 14
propositions, 2000 parties chacune, soit 56 000 parties), 0 partie bloquée, 0 non terminée, 0
exception, 0 action refusée. Aucun bug du moteur n'est donc à signaler avec une commande et une graine.
Les séries du tableau d'effet (126 cellules) n'affichent pas leur nombre d'anomalies : leur
absence n'est pas vérifiée ligne à ligne.

Écarts relevés **à la lecture du code**, jamais reproduits en simulation, **non corrigés dans cette
branche** :

- `handlers.ts` (L'Ermite) : le commentaire annonce « pas un loup converti ni le Diable », mais
  `isPackWolf` lit le camp du **rôle** (`campOf`), pas l'allégeance. Un loup converti par Le Pape
  reste visible de L'Ermite. Le code et le commentaire se contredisent ; le moteur ne dit pas lequel a raison.
- `handlers.ts` (Le Pape) : `conversionUsed` est posé dès qu'une cible est choisie, **même si** elle
  est solitaire et n'est pas convertie : le pouvoir est consommé sans effet.
- `handlers.ts` (La Papesse, Les Amoureux) : ni l'une ni les autres ne peuvent s'abstenir par une
  action (cible obligatoire) ; leur étape reste ouverte jusqu'au `timeout`.
- `view.ts` : la vue n'expose pas l'étape de nuit ni les cibles valides ; un client doit les
  déduire. Pas une fuite, une lacune.

## Rejouer ce rapport

```bash
npm run campaign --workspace @wolfsona/shared -- --games 2000 --seed 1
```

Sortie texte identique d'une exécution à l'autre : ni date ni durée. Les tests de l'outil sont dans
`packages/shared/scripts/` (`npm run test` à la racine).
