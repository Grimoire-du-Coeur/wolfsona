# Surface : accueil

Mode : **Persuade** (page d'entrée d'un produit public ; les actions de travail, créer et rejoindre, sont DANS le premier écran).
Cible : `packages/client` route `/` (et `/?code=XXXXX` pour un lien d'invitation). Mobile d'abord, 360 px à 1440 px.
Seed : `seed: none (pinned)` (voir FORM). Faits INFÉRÉ marqués comme tels ; aucun entretien n'a eu lieu.

## Audience, tâche, contraintes

- Qui : un invité qui reçoit un lien dans un groupe de messagerie, ou un hôte qui veut lancer une soirée. Téléphone en main, souvent en vocal à côté (INFÉRÉ).
- Tâche : créer une salle ou rejoindre avec un code, avec un pseudo, en moins de trente secondes. Aucune inscription.
- Ce qu'il doit croire : « c'est du Loup-Garou, je le connais, et c'est beau ». Ce qu'il doit faire : taper un pseudo, créer ou rejoindre.
- Preuve disponible : les sept arcanes réels et leur camp (`ARCANA`, `ROLES`). Aucune statistique, aucun avis : n'en afficher aucun.
- Contraintes : FR et EN (bascule dans l'en-tête, langue du navigateur par défaut), contraste AA, aucun asset ATLUS, jouable sans illustration, `prefers-reduced-motion` respecté.

## Stratégie de couleur (avant les couleurs)

**Drenched sur l'accueil** : un rouge vif tient le champ de la page, à l'échelle de la page entière, pas un accent. Noir et blanc papier découpent ce champ en aplats. Le rouge est un champ ; les camps ont leurs propres teintes, distinctes du rouge.

Scène physique (INFÉRÉ) : sept amis, un salon le soir, des téléphones tenus à bout de bras, une lampe et un écran de télé pour seule lumière ; la nuit du jeu s'y déroule dans le noir, le débat du jour à lumière rallumée. D'où : **nuit = fond noir** (un écran clair éblouirait une pièce sombre et trahirait les visages), **jour = fond clair papier** (la pièce est éclairée). L'accueil, lui, est vu avant le jeu, dans l'entrée de la soirée : il prend le champ rouge, qui ne sert pas de thème de jeu.

### Valeurs et ratios visés (WCAG 2.x, calculés)

| Rôle | Valeur | Contre | Ratio |
|---|---|---|---|
| Texte blanc papier sur champ rouge | #F7F3EA | #C0101A | 5,69 (AA texte) |
| Noir sur blanc papier | #0C0A0B | #F7F3EA | 17,82 |
| Blanc papier sur noir (bouton primaire sur le champ rouge) | #F7F3EA | #0C0A0B | 17,82 |
| Bord du bouton noir contre le champ rouge (non texte) | #0C0A0B | #C0101A | 3,13 (AA composant, mini 3) |
| Rouge texte sur papier (lien, erreur) | #C0101A | #F7F3EA | 5,69 |
| Texte secondaire sur noir | #B9B2A6 | #0C0A0B | 9,38 |
| Texte secondaire sur papier | #4A433C | #F7F3EA | 8,78 |
| Camp village (étiquette, bord) sur noir / papier | #4CC3DE / #0B6178 | #0C0A0B / #F7F3EA | 9,56 / 6,33 |
| Camp loups sur noir / papier | #B58CFF / #5B2AB8 | #0C0A0B / #F7F3EA | 7,67 / 7,68 |
| Camp solo sur noir / papier | #FFC93C / #7A5200 | #0C0A0B / #F7F3EA | 12,85 / 6,25 |

Interdits : texte noir sur le champ rouge (3,13 : échec), blanc sur #E8232B (4,03 : échec). Le texte secondaire ne se pose jamais sur le rouge (#B9B2A6 sur #C0101A = 3,00 : échec) ; il reste blanc papier. Les camps ne se posent jamais directement sur le champ rouge : ils vivent sur des cartes blanches ou noires.

Camps jamais portés par la couleur seule : chaque camp a un **libellé** (« Village », « Loups », « Solo ») et un **motif** de trame fait en CSS/SVG : village = points demi-ton, loups = hachures diagonales, solo = croisillons. Le libellé reste visible à toute taille.

## Polices (voir `packages/client/package.json`)

- Voix d'affichage 1 : **Dela Gothic One** 400 (`@fontsource/dela-gothic-one` 5.3.1, licence OFL-1.1) : titres en collage, un mot par bande découpée.
- Voix d'affichage 2 : **Cinzel** 900 (`@fontsource/cinzel` 5.3.1, OFL-1.1) : chiffres romains géants et noms d'arcanes, capitales d'inscription de carte (pas un serif de livre).
- Texte de jeu : pile système (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`), chiffres tabulaires pour les codes et compteurs.
- Imports : sous-ensembles `latin` et `latin-ext` seulement, jamais de CDN. Affichage ≤ 6rem, tracking ≥ -0,04em, mesure du texte 65 à 75ch.

## Interdits propres à ce monde

Aucun asset, personnage, lettrage, icône, tracé ou capture de Persona ou d'ATLUS ; aucune imitation de leur logo ni de leurs menus ; aucun symbole chargé (pas de rayons convergents en soleil levant). Pas d'ombre dure décalée (`4px 4px 0`) : la profondeur vient de la superposition d'aplats et de la coupe, avec au besoin une ombre décalée et floutée. Pas de kicker au-dessus des titres, pas de numéros de section, pas de cartes icône + titre + texte en grille.

## Direction contract

THESIS: La page est une main de tarot abattue sur une table rouge. Elle refuse la page d'accueil de jeu en ligne (bannière, capture, bouton centré) : le chiffre romain géant et la coupe en biais font le titre, et le formulaire est la carte du dessus.

OWN-WORLD: Champ rouge #C0101A à pleine page, aplats noir encre et blanc papier découpés en biais, trame demi-ton et hachures faites main en SVG/CSS, chiffres romains Cinzel 900 géants rognés par le bord, titres en bandes collées Dela Gothic One, dos de carte (hachures croisées) en motif. Reconnaissable sans contenu : un champ rouge tranché de diagonales noires et blanches avec un XVIII colossal.

STORY: Le visiteur comprend « Loup-Garou, mais chaque rôle est une carte de tarot », croit que ça se joue tout de suite sans compte, et tape son pseudo puis crée ou rejoint. Sous le pli, les sept arcanes se déroulent comme une main de cartes avec leur camp écrit.

FIRST VIEWPORT: Mobile 390 x 844. Haut : en-tête minimal (nom Wolfsona, bascule FR/EN). Titre en deux bandes collées (blanche sur noir, noire sur blanc) légèrement inclinées. Un « XVIII » géant rogné dérive derrière, en rouge plus sombre décoratif. Milieu et bas : un panneau noir coupé en biais contient champ pseudo, bouton primaire « Créer une partie », champ code 5 caractères et bouton « Rejoindre ». Tout est au-dessus du pli. Bureau 1440 : titre à gauche sur deux tiers, panneau noir à droite, dos de carte incliné derrière.

FORM: seed: none (pinned) : la DA est épinglée par le brief utilisateur, « une DA proche de Persona 5 » avec les pistes « rouge vif / noir / blanc à fort contraste, aplats et formes découpées en biais, typographie collage ». L'épingle fixe le monde, pas sa version attendue : le langage propre de Wolfsona vient du tarot (chiffres romains géants, dos de carte, coupe en biais comme une carte qu'on abat, trames demi-ton et hachures). Pas de tirage ni de page de décision.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Décisions ouvertes

- L'épingle nomme le monde (rouge, noir, blanc, biais, collage) ; la première vue est définie ici, par ce brief, et non par le brief utilisateur : à confirmer par le mainteneur.
- Message d'invitation par lien (`/?code=`) : préremplir le code et ne demander que le pseudo.
- Comptes optionnels : aucune entrée sur cette surface tant que non décidés.
- Mouvement : un seul moment, l'abattage de la carte du formulaire au chargement (≤ 500 ms), coupé sous `prefers-reduced-motion`.
- Ce contrat ne doit jamais être recopié dans le code livré (source, DOM, commentaires, métadonnées, fichiers servis).
