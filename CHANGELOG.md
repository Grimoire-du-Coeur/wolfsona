# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ·
Versions : [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Déploiement : workflow `.github/workflows/deploy.yml` déclenché par un tag `v*` (ou à la main),
  smoke test `npm run smoke --workspace @wolfsona/server`, et dans `docs/DEPLOY.md` les sections
  « Premier déploiement », « Vérifications manuelles » et « Retour arrière ».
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
