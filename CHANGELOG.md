# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ·
Versions : [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Client : l'hôte compose la partie au salon d'attente. Éditeur d'arcanes avec + et -, brouillon
  local envoyé explicitement par « Annoncer la composition » (message `setRoles`), bouton
  « Composition par défaut » (`setRoles` avec `null`), onglet « Arcanes » où tout le monde voit la
  composition annoncée, « Lancer » indisponible tant que le brouillon n'est pas annoncé ou que le
  nombre de rôles diffère de celui des connectés (pas de bot, pas de siège vide). Choix de
  présentation à valider par le mainteneur : voir `docs/ENGINE.md`, section « Ce que le client ne
  décide pas ».
- Client : le pouvoir de jour de Tempérance est actif. Le panneau envoie l'action
  `{ kind: 'day', targets: [], options: ['annul'] }` (`controller.useDayPower()`) sans écraser le
  vote mémorisé ; le bouton est désactivé une fois la déclaration faite. Choix de présentation à
  valider par le mainteneur : voir `docs/ENGINE.md`.
- Le client web joue les 22 arcanes : formulaires d'action par rôle (nuit, pouvoir de mort, pouvoir
  de jour), les 17 événements de la vue, camp d'allégeance et conversion, fins solitaires (Le
  Pendu, Le Diable) et vote pondéré (L'Empereur). Choix de présentation à valider dans
  `docs/ENGINE.md`, section « Ce que le client ne décide pas ».
- Relais de l'action de jour par le serveur (`action` `{ kind: 'day' }`, pouvoir de Tempérance) et
  choix des rôles par l'hôte au salon d'attente (message `setRoles`, champ `lobby.roles` toujours
  présent et trié dans l'ordre du registre, composition par défaut conservée quand `roles` vaut
  `null`). La liste choisie est persistée dans l'instantané du Durable Object. Choix de règles à
  valider par le mainteneur : voir docs/ENGINE.md et docs/ARCHITECTURE.md.
- Trois arcanes (lot 5/5 de l'extension « 15 arcanes restants », qui est ainsi close : 22 arcanes
  sur 22) : I — Le Bateleur, X — La Roue de Fortune, XX — Le Jugement. Hors compositions par
  défaut. Mécanismes génériques : drapeau `follower` (un rôle de loups qui ne bloque pas la
  victoire du village), `Player.disguise` et `apparentCampOf` (illusion d'un tour sur le camp
  apparent). Nouveaux événements : `revived` (public) et `fortune` (privé). Choix de règles à
  valider dans `docs/ENGINE.md`.
- Trois arcanes (lot 4/5 de l'extension « 15 arcanes restants ») : V — Le Pape, XII — Le Pendu,
  XV — Le Diable ; premiers rôles solitaires et première conversion de camp. Hors compositions par
  défaut. Mécanismes génériques : crochet `RoleHandler.victory` (victoire propre, consulté en
  premier par `checkVictory`), `threat` (bloque la victoire du village), `appearsAs` (camp montré
  à La Papesse), allégeance (`Player.camp`, `allegianceOf`) distincte du camp du rôle. Nouveaux
  `Winner` : `hangedMan` et `devil` ; nouvel événement privé `converted` ; `PlayerSummary.camp`
  dans `viewFor`. Les loups gagnent quand tous les vivants ont un rôle de loup. Choix de règles à
  valider dans `docs/ENGINE.md`.
- Trois arcanes (lot 3/5 de l'extension) : IV — L'Empereur, XIV — Tempérance, XIX — Le Soleil ;
  actions sur le vote du jour. Hors compositions par défaut. Trois extensions génériques :
  `voteWeight` (poids du bulletin), `RoleHandler.intercept` (un tiers écarte un coup) et l'action
  `day` (pouvoir de jour) ; nouvel événement public `sentenceLifted`. Choix de règles à valider
  dans `docs/ENGINE.md`.
- Trois arcanes (lot 2/5 de l'extension) : VIII — La Justice, XVII — L'Étoile, XXI — Le Monde ;
  information privée et révélation publique dans le moteur. Hors compositions par défaut. Deux
  crochets génériques, `RoleHandler.onSetup` (création de la partie) et `RoleHandler.onWitness`
  (témoins d'une mort réelle, avec un `DeathReport`) ; `view.ts` dérive la visibilité du rôle des
  événements `roleRevealed`. Choix de règles à valider dans `docs/ENGINE.md`.
- Trois arcanes (lot 1/5 de l'extension) : III — L'Impératrice, VII — Le Chariot, XI — La Force ;
  protections de nuit et résistances passives dans le moteur. Hors compositions par défaut.
- Client web (`@wolfsona/client`, Vite + Preact) : accueil (créer ou rejoindre avec pseudo et code,
  lien d'invitation `/?code=`), salon d'attente, révélation du rôle, nuit, aube et jour, vote,
  pouvoir de mort de La Tour, fin de partie avec relance, chat à trois canaux, reprise de
  session après fermeture de l'onglet, reconnexion automatique, textes et erreurs FR/EN. Le
  coeur (`core/`, sans DOM, ports injectés, store-réducteur) est testé et couvert ; seule la
  vue filtrée `viewFor` y arrive.
- Système de design : jetons, thèmes nuit et jour, polices Dela Gothic One et Cinzel
  auto-hébergées (OFL), motifs de camp (la couleur n'est jamais seule), carte d'arcane avec repli
  typographique sans illustration, mouvement coupé sous `prefers-reduced-motion`. Voir
  `docs/DESIGN-SYSTEM.md`.
- `npm run dev` (`scripts/dev.mjs`) : serveur et client lancés ensemble.
- Documentation : `docs/DESIGN-SYSTEM.md`, section client de `docs/ARCHITECTURE.md`, section
  Cloudflare Pages de `docs/DEPLOY.md`, choix de présentation du client dans `docs/ENGINE.md`.

- Serveur temps réel (`@wolfsona/server`) : salons, arrivées par pseudo et code, hôte, chat à trois
  canaux (public, loups, morts), minuteurs de phase, jetons de reprise de session, expiration des
  salons. Choix de règles à valider dans `docs/ENGINE.md`.
- Protocole client/serveur : messages, codes d'erreur et bornes (`packages/server/src/protocol`) ;
  seule `viewFor(état, joueur)` part vers le navigateur. Liste des messages et des codes dans
  `docs/ARCHITECTURE.md`.
- Adaptateur Node (`ws`) et adaptateur Cloudflare (`packages/server/worker/`) : Worker + Durable
  Object par salon (stockage SQLite, alarme, WebSockets en hibernation), `wrangler.toml`,
  `build:worker` (dry-run) et étape de CI correspondante.
- Tests du serveur (coeur, hôte, protocole, absence de fuite d'information cachée, adaptateurs) et
  seuils de couverture sur `core/` et `protocol/`.
- Mise en place du dépôt : espaces de travail npm, TypeScript strict, ESLint, Prettier, Vitest, CI.
- Les 22 Arcanes Majeurs et le type `RoleDefinition` dans `@wolfsona/shared`.
- Documents de conception : vision, arcanes, architecture, assets, déploiement.
- Registre des 7 rôles de base, leurs descriptions FR/EN et les compositions de 6 à 12 joueurs.
- Moteur de règles pur dans `@wolfsona/shared` : nuit par priorités, vote du jour, morts en
  cascade, pouvoirs de mort, conditions de victoire, et vue filtrée par joueur (`viewFor`).
  Voir `docs/ENGINE.md`.

### Corrigé

- Client : la vue entière était refusée par le parseur dès qu'un nouvel événement apparaissait.
- Client : un rôle public (L'Empereur, la cible de L'Étoile) était affiché à tort comme « allié ».
- Client : le chat des loups était proposé au Bateleur, que le serveur en exclut.

### Modifié

- `docs/DEPLOY.md` : l'hébergement du client n'est plus hors périmètre : Cloudflare Pages,
  `VITE_SERVER_URL` fixée au build, `CORS_ORIGINS` côté serveur, illustrations copiées au build
  seulement.
- `.env.example` : variable `VITE_SERVER_URL` du client.
- Corrections du client : le nombre de joueurs manquant au salon compte les joueurs connectés ;
  les échecs d'envoi (sans connexion) ne sont plus ignorés en silence.

- Hébergement : cible proposée Cloudflare Workers + Durable Objects (plan gratuit), à valider par le
  mainteneur ; Node conservé pour le local et un éventuel VPS. `docs/DEPLOY.md` réécrit,
  `docs/ARCHITECTURE.md` et `.env.example` mis à jour, note de révision dans `docs/DESIGN.md`.
- Outillage `.claude/` ignoré par Prettier et ESLint.
- Script `dev` du serveur : construit `@wolfsona/shared` puis lance `tsx watch` (au lieu de
  `node --watch --experimental-strip-types`).
