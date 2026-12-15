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
- Déploiement : workflow `.github/workflows/deploy.yml` déclenché par un tag `v*` (ou à la main),
  smoke test `npm run smoke --workspace @wolfsona/server`, et dans `docs/DEPLOY.md` les sections
  « Premier déploiement », « Vérifications manuelles » et « Retour arrière ».
- Le client web joue les 22 arcanes : formulaires d'action par rôle (nuit, pouvoir de mort,
  pouvoir de jour de Tempérance envoyé par l'action `day`), Le Jugement cible un joueur mort, les
  17 événements de la vue, camp d'allégeance et conversion, fins solitaires (Le Pendu, Le Diable)
  et vote pondéré (L'Empereur). Choix de présentation à valider dans `docs/ENGINE.md`, section
  « Ce que le client ne décide pas ».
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
- Partie de test : test de bout en bout à 7 bots (`packages/server/src/bots/partie.e2e.test.ts`,
  vraies WebSockets contre le vrai serveur, contrôle de fuite d'information, reprise de session),
  script `npm run bots --workspace @wolfsona/server` pour essayer le site en local (tout serveur
  non local est refusé : pas de bots dans les vraies parties), et guide
  `docs/PLAYTEST.md` (préparation, grille d'observation, retours dans l'issue #16).
  Les bots savent jouer les 22 arcanes (composition choisie par l'hôte avec `setRoles`, action de
  jour de la Tempérance comprise).
- Relais de l'action de jour par le serveur (`action` `{ kind: 'day' }`, pouvoir de Tempérance) et
  choix des rôles par l'hôte au salon d'attente (message `setRoles`, champ `lobby.roles` toujours
  présent et trié dans l'ordre du registre, composition par défaut conservée quand `roles` vaut
  `null`). La liste choisie est persistée dans l'instantané du Durable Object. Choix de règles à
  valider par le mainteneur : voir docs/ENGINE.md et docs/ARCHITECTURE.md.
- Simulateur d'équilibrage (`packages/shared/scripts/`, outil de développement : `npm run simulate`
  et `npm run campaign` dans `@wolfsona/shared`) : des robots, qui ne décident que depuis `viewFor`,
  jouent des milliers de parties à graine pour mesurer le taux de victoire par camp et l'effet de
  chaque rôle. Rapport `docs/EQUILIBRAGE.md` : méthode, limites, réponse à l'issue #16 (composition à 7),
  effet de chaque arcane par effectif et propositions de compositions de 5 à 18 joueurs,
  sans changement de `compositions.ts` ni du moteur. Choix de l'outil à valider dans `docs/ENGINE.md`.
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
- Serveur temps réel (`@wolfsona/server`) : salons, arrivées par pseudo et code, hôte, chat à trois
  canaux (public, loups, morts), minuteurs de phase, jetons de reprise de session, expiration des
  salons. Choix de règles validés pour la v1 dans `docs/ENGINE.md`.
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

- Le salon annonce dans `lobby` les effectifs (`minPlayers` / `maxPlayers`) de sa config au lieu
  des bornes du moteur (#13).
- `build:worker` et `dev:worker` construisent `@wolfsona/shared` avant `wrangler` (#13).
- `docs/ARCHITECTURE.md` précise ce qu'un mort lit du chat des loups (#13).
- Création de salons (#11) : `Origin` exigée et débit limité (`429`), Node et Cloudflare ; voir `docs/DEPLOY.md`.
- Connexions anonymes (#11) : au plafond de 32, la plus ancienne non identifiée est évincée.
- Pseudos (#11) : caractères invisibles retirés, doublons détectés (NFKC, casse repliée).
- `CORS_ORIGINS` du `wrangler.toml` (#11) : exemple remplacé par `https://client.invalid`, inoffensif.
- Message d'erreur `SESSION_SECRET` (#11) : même commande de génération que `docs/DEPLOY.md`.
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
- Hébergement : Cloudflare Workers + Durable Objects (plan gratuit) retenu à la place du VPS, client
  sur Cloudflare Pages ; Node conservé pour le local et en repli. `docs/DEPLOY.md` réécrit,
  `docs/ARCHITECTURE.md` et `.env.example` mis à jour, révision consignée dans `docs/DESIGN.md`.
- Interface : Preact + Vite retenu pour `packages/client` (décision du mainteneur du 14/12/2026). Les décisions v1 annonçaient Svelte 5 ; Preact est conservé parce que le client était déjà construit et testé avec.
- Flux de branches : `develop` intègre le travail, `main` ne reçoit que des versions (voir
  `CONTRIBUTING.md`).
- Client aligné sur le protocole de `develop` : `lobby.roles` et les bornes de la config (`minPlayers` / `maxPlayers`) lus, `RATE_LIMITED` / `FORBIDDEN` traduits, les 22 arcanes, leurs événements et les deux nouveaux vainqueurs (Le Pendu, Le Diable) affichés, pouvoirs à cible unique des nouveaux arcanes proposés. Limites connues : Le Jugement est réduit à passer, le pouvoir de jour de la Tempérance, l'affichage de l'allégeance et des conversions et l'éditeur de rôles (`setRoles`) arrivent avec #30 et #34.
- Outillage `.claude/` ignoré par Prettier et ESLint.
- Script `dev` du serveur : construit `@wolfsona/shared` puis lance `tsx watch` (au lieu de
  `node --watch --experimental-strip-types`).

### Corrigé

- Durable Object (#12) : après une hibernation, le `lobby` est rediffusé quand l'hôte ou la liste a
  changé ; l'armement du réveil est retenté trois fois puis rejoué par la plateforme via `alarm()` ;
  une panne de lecture du stockage n'est plus prise pour un salon expiré (500 `INTERNAL`, rien
  d'écrasé) ; une reprise dans un salon expiré ne reçoit plus de `welcome` ; l'attachement d'une
  socket fermée par le serveur est vidé ; l'auto-réponse ping/pong n'est plus posée par le
  constructeur d'un salon inconnu.
