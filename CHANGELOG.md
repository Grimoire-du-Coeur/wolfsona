# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ·
Versions : [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Trois arcanes (lot 2/5 de l'extension) : VIII — La Justice, XVII — L'Étoile, XXI — Le Monde ;
  information privée et révélation publique dans le moteur. Hors compositions par défaut. Deux
  crochets génériques, `RoleHandler.onSetup` (création de la partie) et `RoleHandler.onWitness`
  (témoins d'une mort réelle, avec un `DeathReport`) ; `view.ts` dérive la visibilité du rôle des
  événements `roleRevealed`. Choix de règles à valider dans `docs/ENGINE.md`.
- Trois arcanes (lot 1/5 de l'extension) : III — L'Impératrice, VII — Le Chariot, XI — La Force ;
  protections de nuit et résistances passives dans le moteur. Hors compositions par défaut.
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

- Hébergement : cible proposée Cloudflare Workers + Durable Objects (plan gratuit), à valider par le
  mainteneur ; Node conservé pour le local et un éventuel VPS. `docs/DEPLOY.md` réécrit,
  `docs/ARCHITECTURE.md` et `.env.example` mis à jour, note de révision dans `docs/DESIGN.md`.
- Outillage `.claude/` ignoré par Prettier et ESLint.
- Script `dev` du serveur : construit `@wolfsona/shared` puis lance `tsx watch` (au lieu de
  `node --watch --experimental-strip-types`).
