Conception produit : [docs/DESIGN.md](docs/DESIGN.md) · Système visuel : DESIGN.md (à la racine, écrit plus tard, une fois le monde construit).

# Product

<!-- impeccable:product-schema 1 -->

Aucun entretien n'a été possible pour ce fichier (lot sans interlocuteur). Chaque fait qui ne
vient pas d'un document du dépôt est étiqueté **INFÉRÉ** : à confirmer par le mainteneur.
Les autres faits sont tirés de `README.md`, `docs/DESIGN.md`, `docs/ARCANES.md`,
`docs/ASSETS.md` et `CONTRIBUTING.md`.

## Platform

web

## Stack

delegated : Vite + TypeScript + Preact (déjà posés dans `packages/client`). Les règles vivent
dans `packages/shared`, le serveur dans `packages/server` ; le client n'affiche que ce que le
serveur lui envoie.

## Users

- Public visé : tout le monde, c'est un produit public et non un outil privé
  (`docs/DESIGN.md`). Un joueur arrive par un lien et joue en moins de trente secondes.
- Scène d'usage **INFÉRÉ** : une soirée entre amis, six à douze personnes, la plupart sur
  téléphone, souvent en vocal sur un autre outil (`README.md` : « vocal bienvenu », Discord à
  côté). Le chat intégré sert aux parties entre inconnus et de filet quand le vocal manque.
- Deux profils **INFÉRÉ** : l'hôte, qui crée la salle et lance la partie ; les invités, qui
  arrivent avec un code ou un lien, un pseudo et rien d'autre.
- Le tout-venant ne connaît pas forcément le tarot : le jeu doit se comprendre sans lui.

## Product Purpose

Un Loup-Garou jouable dans le navigateur, en temps réel, à 6 à 12 joueurs, dont chaque rôle
est un Arcane Majeur du tarot. Réussite v1 (`docs/DESIGN.md`) : une partie à 7 joueurs va du
début à la fin, avec un débat vivant, sans qu'une déconnexion la ruine et sans qu'on puisse
tricher en ouvrant les outils de développement.

## Positioning

Les règles du Loup-Garou, éprouvées, avec les noms du tarot : Cupidon devient Les Amoureux,
le Chasseur devient La Tour. La correspondance entre pouvoir et arcane est le fond du projet,
pas une couche de peinture (`README.md`). Vingt-deux arcanes existent, sept portent un rôle
aujourd'hui, quinze sont la feuille de route.

## Operating Context

- Une partie alterne nuit et jour. La nuit, les rôles agissent chacun leur tour, sous minuteur ;
  le jour, on débat et on vote. Les minuteurs sont tenus par le serveur, jamais par le client.
- Le serveur est autoritaire : le client ne reçoit que la vue de son joueur (`viewFor`). Il ne
  connaît jamais le rôle des autres, sauf ce que les règles lui révèlent (morts, alliés, liens).
- Une partie vit sur le serveur : fermer l'onglet et revenir, ou changer de téléphone, reprend
  la partie (reconnexion par jeton).
- Entrer : pseudo plus code de salle (5 caractères). Un salon compte 6 à 12 joueurs.
- Les camps sont village, loups et solo (le couple mixte des Amoureux gagne seul).
- Trois canaux de chat : public, loups, morts. Le salon a un hôte qui peut exclure.

## Capabilities and Constraints

- Sans inscription : un compte est optionnel et ne sert qu'aux statistiques.
- Jouer en moins de trente secondes depuis l'arrivée.
- Français et anglais dès le départ. Toute chaîne vue par un joueur existe dans les deux
  langues, messages d'erreur compris ; le serveur n'envoie que des codes, le client les traduit.
- Mobile d'abord **INFÉRÉ** (scène d'usage sur téléphone) ; le web responsive suffit, pas de
  natif en v1.
- Contraste de niveau WCAG AA au minimum **INFÉRÉ** (aucun niveau n'est écrit dans le dépôt).
- Aucun asset ATLUS / SEGA dans le dépôt ni dans le code livré (`docs/ASSETS.md`, garde-fou
  CI sur `assets/arcanes/`). Le jeu doit rester entièrement jouable sans aucune illustration
  d'arcane : le repli est une carte typographique (chiffre romain, nom, camp).
- Polices : uniquement sous licence libre, auto-hébergées. Aucune requête vers un service
  externe de polices **INFÉRÉ** (vie privée, jeu public sans inscription).
- Vocal, classement, règles de salle personnalisées et modération automatique sont hors v1.
- Non décidé : hébergement (VPS d'origine ou Cloudflare Workers proposé, voir
  `docs/DEPLOY.md`) ; surface exacte des comptes optionnels.

## Brand Commitments

- Nom : Wolfsona. Les noms des arcanes viennent du tarot (domaine public) et se disent en
  français comme en anglais (`ARCANA` dans `packages/shared`).
- Projet de fan, non commercial, sans affiliation avec ATLUS ou SEGA (`README.md`).
- Aucun autre engagement de marque confirmé : pas de logo, pas de voix rédactionnelle fixée.

## Evidence on Hand

- Les sept rôles et leurs règles : `docs/ARCANES.md`, `packages/shared`.
- Aucune illustration d'arcane dans le dépôt, volontairement.
- Aucun témoignage, aucune statistique d'usage, aucun chiffre de partie jouée : rien à
  inventer, rien à afficher comme preuve sociale.

## Product Principles

- L'information cachée ne fuit jamais : l'interface n'affiche que la vue de son joueur.
- Chaque écran de formulaire coûte un joueur : rejoindre doit rester l'affaire d'un pseudo et
  d'un code.
- Une déconnexion n'est pas une défaite : revenir doit être immédiat et sans perte.
- Le lien entre un pouvoir et son arcane doit se lire en jeu, pas seulement dans la doc.
- Le débat est le jeu : rien dans l'interface ne doit ralentir celui qui parle ou qui tape.

## Accessibility & Inclusion

- Niveau cible AA **INFÉRÉ** : texte courant 4,5:1 minimum, grand texte et éléments d'interface
  3:1.
- Aucune information portée par la couleur seule, en particulier le camp, l'état vivant ou mort
  et le vote.
- Cibles tactiles utilisables au pouce (44 px **INFÉRÉ**), navigation au clavier, focus visible.
- Respect de `prefers-reduced-motion`.
- Deux langues dès le départ ; le texte doit pouvoir s'allonger (le français est plus long que
  l'anglais) sans casser les écrans.
