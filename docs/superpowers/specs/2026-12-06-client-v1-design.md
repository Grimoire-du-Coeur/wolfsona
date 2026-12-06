# Conception — le client v1 (`@wolfsona/client`)

> 06/12/2026 · Issue [#14](https://github.com/Grimoire-du-Coeur/wolfsona/issues/14) · Milestone
> « v1 jouable ». Ce document dit **quoi** construire et **pourquoi**. Le découpage en tâches
> viendra dans un plan d'implémentation séparé.

## 1. L'intention

Le moteur (`shared`) et le serveur temps réel (`server`) existent ; il manque l'écran. Le critère
de la v1 ([DESIGN.md](../../DESIGN.md)) ne peut être atteint sans lui : **une partie à 7 se
déroule du début à la fin**, avec un débat vivant, sans qu'une déconnexion ne la ruine et sans
qu'un joueur puisse tricher en ouvrant les outils de développement.

Un joueur arrive par un lien et joue **en moins de trente secondes** : pas de compte, un pseudo,
un code. L'ambiance visuelle est le point fort annoncé du projet, mais la v1 doit être complète
**sans aucune illustration** (repli typographique, voir [ASSETS.md](../../ASSETS.md)).

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**

- Le parcours complet : accueil → salon d'attente → révélation du rôle → nuits et jours → pouvoir
  de mort → fin de partie → « rejouer ».
- Les sept rôles jouables, chacun avec son action de nuit ou de mort.
- Le chat à trois canaux (public, loups, morts).
- La reprise de session : fermer l'onglet, changer de réseau ou de téléphone, revenir à sa place.
- Tout texte vu par un joueur en **français et en anglais**, codes d'erreur compris.
- Utilisable d'abord **sur téléphone** ; sur grand écran, le chat passe dans une colonne.

**Non-objectifs (v1)** : comptes et statistiques, spectateurs, règles personnalisées, sons,
animations élaborées, illustrations d'arcanes, application installable ou hors ligne,
modération du chat (hors signalement manuel, qui n'est pas non plus dans ce lot).

**Anti-objectifs** — ce qui serait un échec même si « ça marche » :

- Un client qui **calcule une règle** ou **déduit une information cachée**. Il affiche la vue
  reçue et envoie des intentions ; le serveur valide tout.
- Une branche par rôle dans l'interface (`if (role === 'DEATH')`). Le principe « un rôle est une
  donnée » vaut aussi côté client : ajouter un arcane ne doit pas obliger à toucher aux écrans.
- Une chaîne en dur, dans une seule langue.
- Un écran injouable sans les illustrations.

## 3. Contraintes et constats

Tirés du code actuel (`develop` après la PR #10) :

- **Le protocole est complet côté serveur** (`packages/server/src/protocol/messages.ts`) :
  `welcome`, `lobby`, `state`, `chat`, `chatHistory`, `error`, `closed` ; le client envoie `join`,
  `resume`, `start`, `action`, `chat`, `leave`, `kick`, `playAgain`. Routes HTTP : `POST /rooms`
  → `201 { code }`, `GET /rooms/:code` → infos publiques, WebSocket sur `/rooms/:code/ws`.
- **Ces types vivent dans `server`**, alors que l'architecture n'autorise qu'une dépendance par
  paquet (`client → shared`). Le client ne doit pas importer `server`.
- **La forme de l'action de chaque rôle n'existe que dans la logique de validation**
  (`handlers.ts`) : La Papesse vise 1 joueur, Les Amoureux 2 joueurs distincts, L'Ermite n'a qu'une
  option `peek`, La Mort une option `save` et au plus 1 cible, La Tour 0 ou 1 cible en mourant.
  Rien de déclaratif que le client puisse lire.
- **La vue ne dit pas qui agit la nuit** : un joueur dont ce n'est pas le tour reçoit
  `yourTurn: false` et `deadline: null`. C'est voulu ; l'écran d'attente de nuit doit être le
  même pour tout le monde.
- **Les pseudos ne sont pas dans la vue** : `view.players` ne porte que des identifiants ; les
  noms viennent du message `lobby`. Le client fusionne les deux.
- Les noms d'arcanes FR/EN (`ARCANA`) et les descriptions de rôles (`ROLE_TEXTS`) sont déjà dans
  `shared`. Les événements (`GameEvent`) et les codes d'erreur sont des codes à traduire.
- En local, `CORS_ORIGINS` autorise déjà `http://localhost:5173` (port par défaut de Vite) ; le
  serveur Node écoute sur `3000`.
- Hébergement décidé : client statique sur **Cloudflare Pages**, serveur sur Workers.

## 4. Les approches envisagées

La base technique est décidée : **Svelte 5 + Vite + TypeScript**. Restait la forme de
l'application :

| Approche | Pour | Contre |
|---|---|---|
| **A. Application Svelte simple, un seul état piloté par les messages du serveur** (retenue) | Le jeu est une machine à états côté serveur : l'écran se déduit de l'état reçu, sans routeur. Peu de concepts, statique, facile à tester | Il faut gérer soi-même l'URL d'invitation (une seule forme : `/<CODE>`) |
| B. SvelteKit avec l'adaptateur statique | Routage et conventions fournis | Rendu serveur, chargeurs et routes inutiles ici ; plus de concepts pour les contributeurs |
| C. A + une bibliothèque de composants | Composants prêts | L'identité visuelle est le point fort du projet ; une bibliothèque générique la dilue et alourdit le bundle |

**Retenue : A**, choix de Claude (l'utilisateur a délégué le comment) : c'est la plus simple qui
couvre le besoin, et elle colle au modèle « le serveur décide, le client affiche ».

## 5. La conception

### 5.1 Deux prérequis dans `shared`

1. **Le protocole déménage dans `shared`.** Les types de messages (`messages.ts`) et les listes
   de codes d'erreur (`errors.ts`, partie déclarative) passent dans `@wolfsona/shared`
   (exportés par exemple sous `protocol`). Ce ne sont que des types et des constantes : aucune
   dépendance, aucun réseau, la contrainte de `shared` tient. `server` les importe de là. Le
   contrat entre client et serveur devient vérifié par le compilateur des deux côtés.
2. **La forme de l'action devient une donnée du rôle.** Chaque rôle déclare dans le registre ce
   que son action attend, par exemple :

   ```ts
   nightAction?: { targets: { min: number; max: number; distinct?: boolean }; options?: readonly ActionOption[] };
   deathAction?: { targets: { min: number; max: number } };
   // ActionOption : un identifiant ('save', 'peek') et, si l'option se consomme,
   // la clé de `roleState` qui dit qu'elle est épuisée ('healUsed').
   ```

   Le client construit l'écran d'action à partir de ces données, et un test dans `shared`
   vérifie que chaque gestionnaire accepte ce que son rôle déclare. `engine.ts` ne change pas ;
   les gestionnaires restent la seule autorité.

### 5.2 Le client

```
packages/client/src/
  main.ts                ← monte l'application
  App.svelte             ← choisit l'écran d'après l'état
  net/connection.ts      ← WebSocket, reconnexion, file d'envoi
  net/api.ts             ← POST /rooms, GET /rooms/:code
  state/session.ts       ← jeton de reprise (localStorage, par code de salon), langue
  state/game.svelte.ts   ← l'état unique, mis à jour par une fonction pure
  i18n/fr.ts, en.ts      ← dictionnaires typés ; `t(clé, paramètres)`
  screens/               ← Home, Lobby, RoleReveal, Night, Day, DeathAction, End
  components/            ← PlayerList (sélection de cibles), Timer, Chat, EventLog, ArcanaCard
```

- **Un seul état**, alimenté par une fonction pure `applyServerMessage(état, message)` : session
  (code, identifiant, jeton), salon (`lobby`), vue (`state.view`), échéance, chat, dernière
  erreur. C'est la partie la plus testée.
- **L'écran se déduit de l'état** : pas de session → Accueil ; `lobby.status === 'lobby'` →
  Salon ; partie en cours → selon `view.phase` (et une révélation du rôle au premier `state`) ;
  `ended` → Fin.
- **L'URL d'invitation** est `/<CODE>` : le code est prérempli, il ne reste que le pseudo.
  Cloudflare Pages renvoie `index.html` pour toute adresse (`_redirects`).
- **Reprise** : le jeton reçu dans `welcome` est gardé par code de salon. Au chargement, s'il
  existe, le client envoie `resume` ; sur `BAD_TOKEN` ou `ROOM_EXPIRED`, il l'oublie et revient
  au formulaire. Une connexion perdue se rétablit seule (délai croissant, plafonné), avec un
  bandeau « reconnexion… ». Un `closed SESSION_REPLACED` n'est pas retenté : l'autre onglet a
  repris la main.
- **Le minuteur** affiche `deadline` corrigé du décalage d'horloge (`now` du serveur) ; rien
  quand `deadline` est `null`.
- **L'action de nuit est générique** : `yourTurn` + la déclaration du rôle (5.1) disent combien
  de cibles choisir et quelles options proposer ; `view.attacks` (victimes visibles par La Mort)
  et `view.allyChoices` (choix des autres loups) s'affichent quand ils sont présents. Le joueur
  peut changer d'avis tant que l'étape n'est pas close ; chaque changement renvoie l'action.
- **Le chat** montre les canaux que le joueur peut lire. L'état ouvert ou fermé du champ de
  saisie est une indication d'affichage ; le serveur reste seul juge (`CHAT_CLOSED`,
  `CHAT_FORBIDDEN` sont traduits et affichés).
- **Le journal** traduit `view.events` (morts et causes, résultats d'inspection, liens des
  amoureux, coup d'œil de L'Ermite…) en phrases.
- **i18n maison, minimale** : deux dictionnaires dont TypeScript vérifie qu'ils ont les mêmes
  clés ; les codes d'erreur sont indexés par le type union du protocole, donc un code non traduit
  ne compile pas. Langue tirée du navigateur, modifiable, mémorisée.

### 5.3 L'apparence (proposition par défaut)

Téléphone d'abord, une colonne ; à partir d'environ 900 px, le chat passe à droite. Thème sombre
« nuit » (bleu nuit, or) qui s'éclaircit le jour, pour que la phase se lise d'un coup d'œil.
Les cartes sont **typographiques** : chiffre romain, nom de l'arcane, phrase du rôle. Si une
illustration existe sous `/assets/arcanes/<ID>`, elle s'affiche ; sinon, rien ne manque. Cibles
tactiles d'au moins 44 px, contrastes suffisants. Pas de bibliothèque de composants ; une police
de titre libre (OFL) auto-hébergée au plus.

### 5.4 Outillage et qualité

- `vite` + `@sveltejs/vite-plugin-svelte` ; `svelte-check` branché dans `npm run typecheck` ;
  ESLint (`eslint-plugin-svelte`) et Prettier (`prettier-plugin-svelte`) ; le client entre dans
  `npm run check` et donc dans la CI.
- Vitest pour la logique (état, i18n, minuteur, construction des actions), avec un seuil de
  couverture sur `state/` et `i18n/` comme pour le serveur.
- Un test de bout en bout (Playwright) qui lance le serveur Node et joue une partie à 7 avec
  7 navigateurs, du salon à la fin : c'est le critère de la v1, automatisé.
- Adresse du serveur fournie au build (`VITE_SERVER_URL`), `http://localhost:3000` par défaut.

### 5.5 Livraison

En PR successives vers `develop`, chacune testée et de moins de ~600 lignes hors lockfile :

1. `shared` : protocole déplacé, actions déclarées par rôle (+ test de cohérence).
2. Socle du client : Vite, Svelte, outillage, CI, i18n, connexion, état.
3. Accueil et salon d'attente (créer, rejoindre, reprendre, exclure, lancer).
4. Partie : révélation, nuit, jour et vote, pouvoir de mort, minuteur, journal.
5. Chat et fin de partie (« rejouer »).
6. Apparence (thème jour/nuit, cartes, grand écran) et test de bout en bout.

## 6. Ce qui est laissé à la personne qui construit

- Le nom exact des champs de la déclaration d'action (5.1), tant qu'elle couvre les sept rôles.
- Le détail de la reconnexion (délais, nombre d'essais).
- Le découpage fin des composants et le style CSS (variables CSS, pas de framework CSS).
- Le choix de la police de titre.

## 7. Décisions de Claude, à vérifier

- Approche A (pas de SvelteKit, pas de bibliothèque de composants).
- Déplacer le protocole dans `shared`, et déclarer la forme des actions dans le registre.
- Téléphone d'abord, chat en colonne sur grand écran.
- Thème sombre nuit / clair jour, cartes typographiques.
- Un test Playwright à 7 joueurs comme preuve du critère v1.
