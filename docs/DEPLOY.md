# 🚀 Déploiement

> **Cible retenue le 06/12/2026 : Cloudflare Workers + Durable Objects (plan gratuit) pour le
> serveur, Cloudflare Pages pour le client.** Node reste supporté pour le développement local et
> comme repli sur un VPS. La décision d'origine (VPS) et sa révision sont consignées dans
> [DESIGN.md](DESIGN.md).

## Pourquoi cette cible

Contexte : budget nul, charge faible (quelques dizaines de joueurs simultanés par mois).

- **Vercel est écarté.** Une fonction a une durée maximale, qui coupe les WebSockets, et les
  instances ne partagent aucune mémoire : un salon, qui est un état partagé en temps réel, n'y
  tient pas.
- **Cloudflare Durable Objects** : un salon = un objet, avec son stockage SQLite et ses
  WebSockets. L'API d'hibernation permet de ne pas garder l'objet en mémoire entre deux
  messages, et l'état est persisté : un redémarrage n'interrompt pas la partie.
- **Un VPS** reste possible en repli (section B) : le coeur du salon est le même dans les deux
  cas ([ARCHITECTURE.md](ARCHITECTURE.md)).

Le client web (`packages/client`) est un site statique : il s'héberge à part, sur **Cloudflare
Pages** (section « Le client web sur Cloudflare Pages » plus bas). Son adresse doit figurer dans
`CORS_ORIGINS` côté serveur
(premier déploiement : [#15](https://github.com/Grimoire-du-Coeur/wolfsona/issues/15)).

---

## A. Cloudflare gratuit, pas à pas

Prérequis : Node ≥ 22 (voir [`.nvmrc`](../.nvmrc)). Wrangler 4.171.0 (fixé dans
`packages/server/package.json`) déclare `node >=22.12.0` dans son champ `engines` (registre npm,
<https://registry.npmjs.org/wrangler/latest>, consulté le 2026-12-06) : préférer Node 22.12 ou
plus récent.

1. **Créer un compte** Cloudflare (gratuit) sur <https://dash.cloudflare.com/sign-up>.
2. **Installer et se connecter** :

   ```bash
   npm ci
   npx wrangler login        # ouvre le navigateur ; à lancer depuis packages/server ou la racine
   ```

3. **Générer un `SESSION_SECRET`** (32 caractères minimum ; ce secret signe les jetons de
   reprise de session) :

   ```bash
   node -e "console.log(crypto.randomBytes(32).toString('base64url'))"
   ```

   Le poser comme secret Cloudflare (jamais dans le dépôt ni dans `wrangler.toml`), depuis
   `packages/server` :

   ```bash
   cd packages/server
   npx wrangler secret put SESSION_SECRET     # colle la valeur à l'invite
   ```

4. **Régler `CORS_ORIGINS`** dans `packages/server/wrangler.toml`, section `[vars]`. Ces
   origines exactes sont les seules autorisées à ouvrir une WebSocket **et à créer un salon**.
   La valeur du dépôt (`https://client.invalid`) est volontairement inutilisable : tant qu'elle
   reste, toute WebSocket et toute création de salon répond `403`. Marche à suivre :
   1. déployer le client (hors périmètre, voir plus haut) et relever son origine exacte :
      schéma, hôte et port éventuel, **sans chemin ni barre finale** (`https://jeu.example.org`) ;
   2. la mettre dans `CORS_ORIGINS` ; plusieurs origines se séparent par des virgules (par exemple
      le domaine et une adresse d'aperçu) ;
   3. redéployer le Worker (étape 5) ;
   4. vérifier (étape 6) : `201` avec l'en-tête `Origin`, `403` sans.

   En production, `*` est refusé et le Worker répond 500 si la variable est invalide (la valeur
   fautive n'est jamais écrite dans les journaux, seulement son nom). Les durées de phase
   (`NIGHT_STEP_SECONDS`, `DAY_SECONDS`, `DEATH_ACTION_SECONDS`) se règlent au même endroit.
5. **Déployer** (depuis la racine) :

   ```bash
   npm run deploy --workspace @wolfsona/server
   ```

   Le script construit d'abord `@wolfsona/shared`, puis lance `wrangler deploy`. La migration
   `new_sqlite_classes` de `wrangler.toml` crée la classe `RoomDurableObject` avec le stockage
   SQLite.
6. **Vérifier** : `curl https://<votre-worker>.workers.dev/health` doit répondre
   `{"ok":true}`. L'adresse exacte est affichée en fin de déploiement. Une création de salon se
   teste par `curl -X POST https://<votre-worker>.workers.dev/rooms -H "Origin: <origine du client>"`
   (réponse `201` avec `{"code":"..."}`) ; la même commande sans `Origin` doit répondre `403`.
7. **Surveiller** dans le tableau de bord Cloudflare (<https://dash.cloudflare.com/>) : la
   section _Workers & Pages_, puis le Worker `wolfsona-server`. Les onglets d'usage (requêtes,
   durée) et de journaux en temps réel s'y trouvent ; en ligne de commande, `npx wrangler tail`
   affiche les journaux. L'emplacement exact des onglets et la commande `wrangler tail` sont
   **à vérifier** : ils ne sont pas couverts par la recherche documentaire du 2026-12-06.

Un essai à blanc existe, sans compte ni déploiement : `npm run build:worker --workspace @wolfsona/server`
(`wrangler deploy --dry-run`, qui construit d'abord `@wolfsona/shared` lui-même). En local,
`npm run dev:worker --workspace @wolfsona/server` (idem) après avoir copié
`packages/server/.dev.vars.example` en `.dev.vars` (ignoré par git).

### Les limites du plan gratuit

Toutes les valeurs ci-dessous viennent de la documentation officielle de Cloudflare, consultée le
**2026-12-06**. Elles peuvent changer : revérifier avant de s'y fier.

| Limite | Valeur | Source |
|---|---|---|
| Requêtes Worker | 100 000 par jour, remise à zéro à minuit UTC ; au-delà, erreur 1027 | <https://developers.cloudflare.com/workers/platform/limits/> |
| Temps CPU par requête (Worker) | 10 ms | idem |
| Sous-requêtes par requête | 50 | idem |
| Taille du Worker | 64 MiB non compressés (pas de limite sur la taille compressée) | idem |
| Mémoire | 128 MB par isolat | idem |
| Durable Objects : stockage | SQLite obligatoire (seul disponible sur le plan gratuit) | <https://developers.cloudflare.com/durable-objects/platform/pricing/> et <https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/> |
| Durable Objects : requêtes | 100 000 par jour | <https://developers.cloudflare.com/durable-objects/platform/pricing/> |
| Durable Objects : durée | 13 000 Go·s par jour | idem |
| Durable Objects : lignes SQLite lues | 5 millions par jour | idem |
| Durable Objects : lignes SQLite écrites | 100 000 par jour (suppressions comptées ; chaque `setAlarm()` compte pour une ligne) | idem |
| Durable Objects : stockage total | 5 Go (la page ne précise pas si c'est par compte ou par espace de noms) | idem et <https://developers.cloudflare.com/durable-objects/platform/limits/> |
| Messages WebSocket entrants | comptés en requêtes au ratio 20 pour 1 (100 messages = 5 requêtes) ; l'ouverture d'une connexion = 1 requête ; messages sortants et pings protocolaires entrants gratuits | <https://developers.cloudflare.com/durable-objects/platform/pricing/> |
| Taille d'un message WebSocket reçu | 32 MiB (le protocole de Wolfsona le borne à 4096 octets) | <https://developers.cloudflare.com/durable-objects/platform/limits/> |
| Réinitialisation des quotas Durable Objects | quotidienne, à 00:00 UTC | <https://developers.cloudflare.com/durable-objects/platform/pricing/> |

Incohérence relevée dans la documentation : la FAQ de la page des limites des Durable Objects
parle de « 1 GB on the Free plan » pour l'épuisement du stockage, alors que le tableau indique
5 Go. Sans conséquence ici (un salon pèse quelques kilo-octets, supprimés à l'expiration), mais
**à vérifier** si le stockage devenait un sujet.

#### Quand un quota est atteint

- **Worker** : les requêtes suivantes échouent avec l'erreur 1027 jusqu'à la remise à zéro à
  minuit UTC (<https://developers.cloudflare.com/workers/platform/limits/>, 2026-12-06).
- **Durable Objects** : les opérations de ce type échouent avec une erreur
  (<https://developers.cloudflare.com/durable-objects/platform/pricing/>, 2026-12-06). La page ne
  dit pas si les autres types d'opérations sont affectés : **à vérifier**.
- Dans les deux cas, dans l'état actuel du code, le joueur voit un échec (connexion refusée, ou
  message `error` avec le code `INTERNAL`). Il n'y a pas de dégradation gracieuse prévue.
- Stockage plein : `SQLITE_FULL` ; lectures et suppressions restent possibles
  (<https://developers.cloudflare.com/durable-objects/platform/limits/>, 2026-12-06).

Ordre de grandeur pour ce projet : les messages WebSocket entrants comptent 1 requête pour 20, et
chaque changement d'état d'un salon écrit un instantané (une ligne SQLite), tout comme chaque
réarmement d'alarme. Le quota d'écritures (100 000 lignes par jour) est donc le premier à
surveiller. **Aucune mesure sur de vraies parties n'a été faite : à vérifier en jouant.**

#### Limites de création de salons

`POST /rooms` exige une `Origin` autorisée (`403 FORBIDDEN` sinon) et est limité à **5 créations
par minute et par IP**, et **12 par minute au total** (`429 RATE_LIMITED`, en-tête `Retry-After`).

Arithmétique (estimation, **aucune mesure réelle**) : un salon jamais rejoint coûte environ 3 à 4
écritures SQLite (instantané, alarme, suppression à l'expiration). 12 par minute font 17 280
salons par jour au pire, soit environ 52 000 à 69 000 écritures, sous le quota de 100 000 par
jour du plan gratuit. Une IP plafonne à 7 200 salons par jour. Sous Node, 5 par minute × 15 min
de vie d'un salon d'attente vide font 75 salons vivants par IP, très loin de `MAX_ROOMS` (5000).

- **Binding `ratelimits`** (`CREATE_LIMITER` dans `wrangler.toml`, 5 par 60 s) : approximatif,
  propre à chaque emplacement Cloudflare, cohérence éventuelle. Le `namespace_id` est un entier
  choisi par le compte. La page déconseille l'IP comme clé ; c'est accepté faute d'une meilleure
  identité, d'où une limite large. Disponibilité sur le plan gratuit **à vérifier**. Le bloc se
  retire sans casser le Worker. Source :
  <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>, consultée le
  2026-12-06.
- **Limiteur en mémoire**, propre à chaque isolat : il porte la limite par IP et le plafond de
  12 par minute, et reste actif sans le binding.
- **Pas de limite globale stricte** : un Durable Object compteur coûterait une écriture par
  création, soit ce qu'on cherche à économiser.

### Ce qui se passe à un déploiement

- Depuis le 2026-10-30, les mises à jour de code des Durable Objects sont **différées** par
  défaut : un objet actif peut garder son ancien code jusqu'à 300 s (`max_delay`, réglable de 0 à
  86 400 s) en attendant d'hiberner ; l'option `--durable-objects-code-update-mode immediate`
  force la mise à jour. Avec l'API d'hibernation, les WebSockets restent connectées quand
  l'objet adopte le nouveau code après une hibernation ; une mise à jour forcée (ou le délai
  atteint) **coupe** les WebSockets de l'instance active
  (<https://developers.cloudflare.com/changelog/post/2026-10-30-durable-objects-deferred-code-updates/>
  et <https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/>,
  2026-12-06).
- Un déploiement peut donc couper les connexions, **mais la partie n'est pas perdue** : l'état du
  salon est un instantané JSON dans le stockage SQLite du Durable Object, rechargé au réveil
  (`restore`), et le réveil de phase est une alarme. Les clients se reconnectent avec leur jeton
  (message `resume`) et reçoivent la vue filtrée de la phase en cours.
- **À vérifier** : la documentation consultée ne dit pas si l'alarme survit à un déploiement, ni
  quel code de fermeture est envoyé aux WebSockets coupées, ni si `webSocketClose` est appelé à
  ce moment. À éprouver avec un déploiement réel avant de promettre l'absence d'interruption. À
  chaque réveil, l'objet recharge l'instantané et réarme l'alarme si besoin.
- Prévenir les joueurs reste une bonne pratique, mais n'est plus indispensable.

### Points à vérifier avant la mise en production

| Point | État de la documentation consultée (2026-12-06) |
|---|---|
| Réponse automatique `ping` → `pong` (`setWebSocketAutoResponse`), utilisée par le Durable Object | non trouvée dans la documentation récupérée ; à confirmer dans la version de Wrangler utilisée |
| `webSocketError` (utilisé par le Durable Object) | non trouvé dans la documentation récupérée |
| Absence du drapeau `nodejs_compat` (le coeur n'utilise que des API Web standard : WebCrypto, `TextEncoder`, `btoa`) | la documentation indique seulement que pour une `compatibility_date` postérieure ou égale au 2026-08-04, les API intégrées sont disponibles sans configuration supplémentaire ; la liste exacte des API Web n'est pas confirmée |
| Exigence d'une migration sur le plan gratuit | non trouvée (la migration `new_sqlite_classes` est de toute façon déclarée) |
| Facturation des alarmes (hors `setAlarm`, une ligne écrite) | non trouvée |
| Emplacement des onglets d'usage et de journaux du tableau de bord | non vérifié |

### Le client web sur Cloudflare Pages

Le client est un site statique produit par Vite (Preact) : pas de serveur à faire tourner. Les
réglages de Cloudflare Pages ci-dessous sont ceux que le dépôt impose ; les noms exacts des
champs du tableau de bord et la commande `wrangler pages deploy` sont **à vérifier** : ils ne
sont pas couverts par la recherche documentaire du 2026-12-06.

| Réglage | Valeur |
|---|---|
| Dépôt, dossier racine | La **racine du dépôt** (pas `packages/client`) : le client lit les sources de `packages/shared` et de `packages/server/src/protocol` par alias |
| Commande de build | `npm ci && npm run build --workspace @wolfsona/client` (`npm run build` à la racine construit aussi le serveur, inutile ici) |
| Dossier de sortie | `packages/client/dist` |
| Version de Node | 22.12 ou plus récent (variable d'environnement `NODE_VERSION`, voir [`.nvmrc`](../.nvmrc)) |
| `VITE_SERVER_URL` | Adresse **publique** du serveur, schéma compris, sans barre finale, par exemple `https://wolfsona-server.<compte>.workers.dev` |

Points d'attention :

- **`VITE_SERVER_URL` est figée au build.** Vite l'inscrit dans le JavaScript produit : la
  changer demande de **reconstruire** le client, pas seulement de redémarrer quoi que ce soit.
  La WebSocket en est dérivée (`https` donne `wss`). Sans la variable, le build vise
  `http://localhost:3000`, ce qui ne marchera jamais en production. Ce n'est pas un secret :
  n'y mettre que l'adresse publique.
- **`CORS_ORIGINS` côté serveur** (Worker ou Node) doit contenir l'**origine exacte** du client,
  schéma et hôte compris (`https://wolfsona.pages.dev`, ou le domaine personnalisé), sans barre
  finale et sans `*`. Sinon la WebSocket reçoit un `403`, et la création de salon (`POST /rooms`)
  est refusée aussi (`403 FORBIDDEN` sans en-têtes CORS) : le navigateur ne peut pas lire cette
  réponse, donc le client affiche « serveur injoignable ». Chaque adresse qui sert le client
  (domaine par défaut, domaine personnalisé, et chaque URL d'aperçu de branche si on veut jouer
  dessus) est une origine distincte à lister. Un changement de `CORS_ORIGINS` demande un
  redéploiement du serveur.
- **Illustrations sous licence.** `assets/arcanes/` est ignoré par git : un build lancé par
  Cloudflare Pages depuis le dépôt **n'a donc aucune illustration** et le jeu tourne avec son
  repli typographique, ce qui est le comportement attendu. Pour les servir, le mainteneur
  construit **sur sa machine**, avec les `.webp` déposés dans `assets/arcanes/` : le plugin
  `vite-plugin-arcanes.ts` les copie alors dans `packages/client/dist/arcanes/` **au build
  seulement**, puis il pousse ce dossier (`npx wrangler pages deploy packages/client/dist`).
  Elles ne sont jamais commitées (voir [ASSETS.md](ASSETS.md)).
- **Repli SPA.** Le client n'a qu'une page : `/`, avec `?code=XXXXX` pour un lien d'invitation.
  Aucune route ne passe par le chemin, donc aucune règle de réécriture n'est nécessaire.
  Cloudflare Pages sert `index.html` pour une adresse inconnue tant qu'il n'y a pas de
  `404.html` (à vérifier) ; si l'on ajoute un jour des routes par chemin, ajouter un fichier
  `_redirects` avec `/* /index.html 200` dans le dossier de sortie.
- **Essai à blanc local** : `npm run build --workspace @wolfsona/client` puis
  `npm run preview --workspace @wolfsona/client` (port 4173, à ajouter à `CORS_ORIGINS` pour le
  tester contre un serveur local).

---

## B. Node : en local et sur un VPS

Le même coeur de salon tourne sous Node (`packages/server/src/node`, WebSockets via `ws`).
**Un redémarrage du processus Node perd toutes les parties en cours** : elles vivent en mémoire.
Prévenir les joueurs, ou attendre un creux.

### En local

```bash
npm install
cp .env.example .env      # puis ajuster si besoin
npm run dev               # lance le serveur et le client web (scripts/dev.mjs)
```

Hors production, un `SESSION_SECRET` absent est remplacé par un secret aléatoire propre au
processus (avertissement au démarrage) : les jetons de reprise ne survivent alors pas à un
redémarrage. Le serveur écoute sur `PORT` (3000 par défaut).

### Sur un VPS

Ce qu'il faut sur la machine :

- Node ≥ 22 (voir [`.nvmrc`](../.nvmrc))
- Un reverse proxy terminant le TLS et **sachant relayer les WebSockets**
- (PostgreSQL n'est pas utilisé aujourd'hui : `DATABASE_URL` est réservée à une étape ultérieure,
  comptes et historique.)

```bash
npm ci
npm run build
cp .env.example .env    # puis remplir : NODE_ENV=production, CORS_ORIGINS, SESSION_SECRET
npm start --workspace @wolfsona/server
```

Variables (voir [`.env.example`](../.env.example)) :

| Variable | Rôle | Défaut |
|---|---|---|
| `NODE_ENV` | `development`, `production` ou `test`. En production, les contrôles ci-dessous sont stricts | `development` |
| `PORT` | Port d'écoute | `3000` |
| `CORS_ORIGINS` | Origines autorisées, séparées par des virgules, comparaison exacte. **Obligatoire en production**, `*` refusé | `http://localhost:5173` hors production |
| `TRUST_PROXY` | `true` : l'IP du client est lue dans `X-Real-IP` pour limiter la création de salons. À mettre à `true` derrière le Nginx ci-dessous, qui pose déjà cet en-tête. Sans lui derrière un proxy, tous les clients partagent un seul seau (sûr par défaut) ; à ne pas activer sans proxy, l'en-tête étant alors falsifiable | `false` |
| `SESSION_SECRET` | Secret de signature des jetons. **Obligatoire en production**, 32 caractères minimum, la valeur d'exemple de `.env.example` est refusée | aléatoire par processus hors production |
| `NIGHT_STEP_SECONDS` | Durée d'une étape de nuit, en secondes | `45` |
| `DAY_SECONDS` | Durée du jour, en secondes | `240` |
| `DEATH_ACTION_SECONDS` | Durée laissée à un mort pour son pouvoir, en secondes | `30` |

Une valeur invalide arrête le démarrage avec un message qui nomme la variable fautive (jamais sa
valeur). `SESSION_SECRET` en production :

```bash
node -e "console.log(crypto.randomBytes(32).toString('base64url'))"
```

### Le piège du reverse proxy

C'est l'erreur la plus courante : une configuration Nginx par défaut coupe les WebSockets.
Les deux lignes qui comptent :

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;      # ← indispensable
    proxy_set_header Connection "upgrade";       # ← indispensable
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 3600s;                    # une partie dure longtemps sans trafic
}
```

Sans `proxy_read_timeout` généreux, les joueurs sont déconnectés pendant les phases calmes.

---

## Routes HTTP et WebSocket

Identiques sur Node et sur Cloudflare :

| Route | Rôle |
|---|---|
| `GET /health` | `200 {"ok":true}` |
| `POST /rooms` | Crée un salon : `201 {"code":"..."}` ; `403 {"code":"FORBIDDEN"}` sans `Origin` autorisée ; `429 {"code":"RATE_LIMITED"}` avec `Retry-After` au-delà des limites ; `503 {"code":"INTERNAL"}` en cas de panne |
| `GET /rooms/:code` | Informations publiques : `code`, `status`, `players` (nombre) ; `404 {"code":"ROOM_NOT_FOUND"}` |
| `GET /rooms/:code/ws` (Upgrade WebSocket) | Le jeu. L'en-tête `Origin` doit figurer dans `CORS_ORIGINS`, sinon `403` |

Pour jouer la première partie de test sur la version déployée, voir [PLAYTEST.md](PLAYTEST.md).
Les bots (`npm run bots`) ne s'y joignent pas : ils refusent tout serveur qui n'est pas local.

## Assets

Déposer les cartes dans `assets/arcanes/` sur la machine qui construit le client, **avant** le
build : elles sont copiées dans `packages/client/dist/arcanes/` (voir « Le client web sur
Cloudflare Pages »). Elles ne sont jamais dans le dépôt — voir [ASSETS.md](ASSETS.md). Sans
elles, le jeu tourne avec son repli typographique.
