# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ·
Versions : [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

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

- Création de salons (#11) : `Origin` exigée et débit limité (`429`), Node et Cloudflare ; voir `docs/DEPLOY.md`.
- Connexions anonymes (#11) : au plafond de 32, la plus ancienne non identifiée est évincée.
- Pseudos (#11) : caractères invisibles retirés, doublons détectés (NFKC, casse repliée).
- `CORS_ORIGINS` du `wrangler.toml` (#11) : exemple remplacé par `https://client.invalid`, inoffensif.
- Message d'erreur `SESSION_SECRET` (#11) : même commande de génération que `docs/DEPLOY.md`.

### Modifié

- Hébergement : cible proposée Cloudflare Workers + Durable Objects (plan gratuit), à valider par le
  mainteneur ; Node conservé pour le local et un éventuel VPS. `docs/DEPLOY.md` réécrit,
  `docs/ARCHITECTURE.md` et `.env.example` mis à jour, note de révision dans `docs/DESIGN.md`.
- Outillage `.claude/` ignoré par Prettier et ESLint.
- Script `dev` du serveur : construit `@wolfsona/shared` puis lance `tsx watch` (au lieu de
  `node --watch --experimental-strip-types`).
