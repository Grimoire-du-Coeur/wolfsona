# Contribuer à Wolfsona

Merci de passer par ici. Ce document dit comment travailler sur le projet et ce qui fait
qu'une contribution est acceptée.

## Démarrer

```bash
npm install
cp .env.example .env
npm run dev
```

Avant toute PR :

```bash
npm run check   # format + lint + types + tests
```

La CI lance exactement ces commandes. Si ça passe chez toi, ça passe chez elle.

Si ta PR touche l'équilibre d'un rôle (pouvoir, effectif maximal, composition), lance aussi le
simulateur et joins ses chiffres à la PR :

```bash
npm run simulate --workspace @wolfsona/shared -- --players 7 --games 2000 --seed 1 --compare TOWER
npm run campaign --workspace @wolfsona/shared   # le rapport complet, docs/EQUILIBRAGE.md
```

Voir [`docs/ENGINE.md`](docs/ENGINE.md) pour ses limites (robots sans débat).

## Branches et pull requests

Deux branches durables, protégées : on n'y pousse jamais directement.

| Branche | Ce qu'elle contient | Qui y fusionne |
|---|---|---|
| `develop` | Le travail intégré, prochaine version. **Branche par défaut.** | Toute PR de travail |
| `main` | La dernière version publiée, celle qui est déployée | Uniquement `develop` (ou une branche `hotfix/*`) |

Le cycle d'une contribution :

1. Partir de `develop` à jour : `git switch develop && git pull`.
2. Créer une branche courte, nommée comme le commit qui la résumera : `feat/salon-attente`,
   `fix/vote-egalite`, `docs/arcanes-libres`, `chore/ci`.
3. Ouvrir la PR **vers `develop`** (c'est la cible par défaut).
4. La CI doit passer et **une relecture approuvée** est exigée, y compris pour les mainteneurs.
5. Fusion en **squash** (un commit par PR, au format Conventional Commits) ou en **rebase** si la
   PR a des commits déjà propres et qu'on veut les garder. La branche est supprimée après fusion.

Une **version** est une PR `develop` → `main`, fusionnée par un commit de fusion, puis taguée
(`v0.2.0`…) avec la section correspondante du [CHANGELOG](CHANGELOG.md). Une correction urgente
en production part de `main` sur une branche `hotfix/*`, revient dans `main` par PR, puis
`main` est refusionnée dans `develop`.
Le déploiement d'un tag et le retour arrière sont décrits dans [docs/DEPLOY.md](docs/DEPLOY.md).

Une PR reste petite : moins de ~600 lignes hors fichiers générés (`package-lock.json`). Une
grosse fonctionnalité se découpe en PR successives, chacune testée.

## Les trois règles qui ne se négocient pas

### 1. Le serveur ne révèle jamais une information cachée

Le client ne doit jamais recevoir le rôle d'un autre joueur, ni une action de nuit qui ne le
concerne pas. Afficher ou non est une question d'interface ; **envoyer** est une question de
triche. Tout ce qui arrive au navigateur est lisible par le joueur.

Toute PR qui élargit ce que le serveur envoie doit le justifier explicitement.

### 2. Les règles vivent dans `packages/shared`, et nulle part ailleurs

`shared` est du TypeScript pur : aucune dépendance, aucun réseau, aucun DOM, aucun `Date.now()`
ni `Math.random()` implicite — l'horloge et l'aléatoire sont passés en paramètre.

Une règle écrite dans le serveur est une règle qu'on ne peut pas tester correctement.

### 3. Un rôle est une donnée, pas une branche

Il reste quinze arcanes à ajouter. Si tu écris `if (role === 'PRIESTESS')` dans le moteur,
l'architecture est en train de se perdre. Un rôle = une entrée dans le registre + son
gestionnaire.

## Tests

Le moteur de règles est couvert à 90 % minimum, et la CI le vérifie. Ce n'est pas du zèle :
les bugs d'un Loup-Garou sont des bugs de combinaison, et ils ne se voient qu'en jouant — donc
trop tard.

Les cas qui méritent systématiquement un test :

- Deux rôles qui agissent sur la même cible la même nuit
- Un joueur qui meurt alors qu'il avait une action en attente
- La chaîne La Tour → Les Amoureux (le Chasseur abat un amoureux en mourant)
- Les conditions de victoire au moment exact où le dernier loup meurt

## Proposer un rôle

Il y a [un formulaire dédié](../../issues/new?template=role_proposal.yml). Un rôle est jugé sur :

1. **Son lien à l'arcane.** C'est le critère principal. Un bon pouvoir sur la mauvaise carte est refusé.
2. **Ce qu'il fait au débat.** Un rôle qui donne une certitude tue la discussion, donc le jeu.
3. **Sa clarté.** S'il ne tient pas en une phrase, il ne sera pas compris en jeu.
4. **Ses limites.** À quel effectif devient-il trop fort, ou inutile ?

Les arcanes libres et leurs pistes sont dans [`docs/ARCANES.md`](docs/ARCANES.md).

## Langues

Toute chaîne vue par un joueur passe par l'i18n, en **français et en anglais**. Aucune chaîne
en dur dans l'interface — y compris les messages d'erreur.

## Assets

Ne commite **jamais** d'image sous licence. La CI le refuse automatiquement. Le pourquoi et le
comment sont dans [`docs/ASSETS.md`](docs/ASSETS.md).

## Commits

Convention [Conventional Commits](https://www.conventionalcommits.org/fr/) :

```
feat(roles): ajoute Le Jugement (XX)
fix(night): la Mort pouvait sauver un joueur déjà mort
docs(arcanes): precise l'ordre de resolution
```

## Questions

Ouvre une [discussion](../../discussions). Une question mal posée vaut mieux qu'une PR partie
dans la mauvaise direction.
