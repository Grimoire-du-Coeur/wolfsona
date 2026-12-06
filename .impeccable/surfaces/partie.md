# Surface : partie (salon + partie)

Mode : **Operate** (le joueur est dans une tâche : attendre au salon, agir la nuit, débattre et voter le jour). Coquille d'abord ; le monde n'apporte que la typo, la palette, la densité et UN geste signature.
Cible : `packages/client` routes salon et partie (`/salle/:code`). Mobile d'abord, 360 px à 1440 px.
Seed : `seed: none (pinned)` (voir FORM). Faits INFÉRÉ marqués comme tels.

## Audience, tâche, états

- Qui : un joueur de la soirée, téléphone en main, parfois en vocal à côté (INFÉRÉ). Il lit peu, agit vite, tape pendant le débat.
- Tâche : voir la phase et le temps restant ; agir à son tour (cible, option, passer) ; voter ; lire le journal ; discuter ; voir qui vit.
- États à couvrir : salon (liste, code à partager, hôte qui lance, minimum 6, maximum 12), nuit en attente de son tour, nuit avec action, jour avec vote, mort (spectateur, chat des morts), pouvoir de mort (La Tour), fin de partie, déconnecté et reprise, erreur (code traduit FR/EN), chargement, liste vide.
- Contraintes : le client n'affiche que `viewFor` du joueur ; aucune information cachée ; FR/EN ; AA ; cibles tactiles 44 px ; `prefers-reduced-motion`.

## Coquille (la structure, indépendante du monde)

1. **Bandeau de phase** (haut, fixe) : nom de la phase (Nuit / Jour / Pouvoir de mort / Fin), numéro de tour, **compte à rebours** (chiffres tabulaires, annoncé en `aria-live="polite"` aux seuils seulement, pas chaque seconde ; absent sans échéance : la nuit hors de son tour, la fin).
2. **Zone d'action** (centre, première sur mobile) : l'invite de l'étape, le sélecteur de cibles (boutons ou radios standards), les options, « Passer », « Valider ». Désactivée avec raison écrite quand ce n'est pas son tour.
3. **Liste des joueurs** : pseudo, vivant ou mort (mot écrit), connecté ou non, hôte, vote courant le jour. Rôle visible seulement si les règles le révèlent.
4. **Journal** : événements de la vue (phase, morts avec cause, inspection, lien, fin).
5. **Chat** : onglets Public / Loups / Morts selon les droits, saisie, historique.

Desktop (≥ 1024) : liste à gauche, action au centre, journal et chat à droite, bandeau en haut. Mobile : bandeau sticky, action en premier, puis barre d'onglets standard (Joueurs, Journal, Chat) en bas. Navigation et contrôles standards du web : boutons, onglets, champs, listes ; aucun contrôle inventé.

## Stratégie de couleur (avant les couleurs)

**Restrained avec champs fonctionnels** : le noir (nuit) ou le papier (jour) tient le fond, le rouge est un accent qui dit « action, danger, vote », jamais une teinte d'ambiance ; trois teintes de camp, distinctes du rouge.

Scène physique (INFÉRÉ) : un canapé, la lumière éteinte pour la nuit du jeu, seul l'écran éclaire les visages ; au jour, la pièce se rallume et le débat se tient à lumière normale. D'où : **nuit = fond noir** (pas d'éblouissement, pas de visages blancs dans le noir), **jour = fond clair papier**. Transition nuit/jour ≤ 500 ms, coupée (changement instantané) sous `prefers-reduced-motion`.

### Valeurs et ratios visés (WCAG 2.x, calculés)

| Rôle | Valeur | Contre | Ratio |
|---|---|---|---|
| Nuit : texte | #F7F3EA | #0C0A0B | 17,82 |
| Nuit : texte sur panneau | #F7F3EA | #1A1618 | 16,18 |
| Nuit : texte secondaire (sur fond / panneau) | #B9B2A6 | #0C0A0B / #1A1618 | 9,38 / 8,52 |
| Nuit : rouge texte et liens | #FF4A52 | #0C0A0B / #1A1618 | 5,97 / 5,42 |
| Nuit : rouge forme, bord, bandeau (non texte) | #E8232B | #0C0A0B | 4,42 (mini 3) |
| Jour : texte (fond / panneau #E9E2D2) | #0C0A0B | #F7F3EA / #E9E2D2 | 17,82 / 15,30 |
| Jour : texte secondaire (fond / panneau) | #4A433C | #F7F3EA / #E9E2D2 | 8,78 / 7,54 |
| Jour : rouge texte, liens, erreur (fond / panneau) | #C0101A | #F7F3EA / #E9E2D2 | 5,69 / 4,89 |
| Bouton primaire : blanc papier sur rouge | #F7F3EA | #C0101A | 5,69 |
| Camp village nuit / jour | #4CC3DE / #0B6178 | #0C0A0B / #E9E2D2 | 9,56 / 5,43 |
| Camp loups nuit / jour | #B58CFF / #5B2AB8 | #0C0A0B / #E9E2D2 | 7,67 / 6,59 |
| Camp solo nuit / jour | #FFC93C / #7A5200 | #0C0A0B / #E9E2D2 | 12,85 / 5,36 |

Interdits : noir sur #C0101A (3,13), blanc sur #E8232B (4,03), #FF4A52 comme fond de texte. Focus : double anneau (encre + papier) de 2 px, au moins 3:1 des deux côtés.

Camps et états jamais portés par la couleur seule : libellé écrit (« Village », « Loups », « Solo ») et motif (village = points demi-ton, loups = hachures diagonales, solo = croisillons) ; mort = mot « Mort » + hachures grises + nom barré ; vote = nom de la cible écrit.

## Polices (voir `packages/client/package.json`)

- Texte de jeu et contrôles : pile système (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`), échelle fixe en rem (rapport 1,125 à 1,2), chiffres tabulaires pour le compte à rebours.
- Voix d'affichage (rares, jamais dans les contrôles ni les libellés de données) : **Cinzel** 900 (`@fontsource/cinzel` 5.3.1, OFL-1.1) pour le chiffre romain et le nom d'arcane de la carte ; **Dela Gothic One** (`@fontsource/dela-gothic-one` 5.3.1, OFL-1.1) pour le nom de phase du bandeau seulement.
- Sous-ensembles `latin` et `latin-ext`, aucun CDN.

## Interdits propres à ce monde

Aucun asset, personnage, lettrage, icône, tracé ou capture de Persona ou d'ATLUS ; aucune imitation de leurs menus ; aucun symbole chargé (pas de rayons en soleil levant). Pas de menu en costume : liste, onglets, boutons restent ceux du web. Pas d'ombre dure décalée. Pas de modale quand un panneau en ligne suffit. Pas de kicker, pas de cartes icône + titre + texte.

## Direction contract

THESIS: L'écran de partie est un outil de table propre, lisible d'un coup d'œil dans le noir, dont l'unique cérémonie est une carte qu'on abat. Il refuse le tableau de bord de jeu surchargé de décor : le monde n'est que typo, palette, densité et un geste.

OWN-WORLD: Nuit noire #0C0A0B et jour papier #F7F3EA, rouge vif d'action, trois camps à libellé et à trame, capitales Cinzel pour la carte, Dela Gothic One pour le nom de phase, texte système dense. Reconnaissable sans contenu : un bandeau de phase tranché en biais au bord droit et des cartes de tarot à chiffre romain.

STORY: Le joueur sait en un regard quelle phase, combien de temps, ce qu'il doit faire et qui vit ; il agit en deux touches ; chaque changement de phase le ressent comme une carte abattue, jamais comme une page qui saute.

FIRST VIEWPORT: Mobile 390 x 844 en nuit : bandeau de phase (Nuit, tour, compte à rebours) en haut ; juste dessous l'invite et les boutons de cibles de la zone d'action, à portée de pouce ; barre d'onglets Joueurs / Journal / Chat en bas. Bureau : trois colonnes (joueurs, action, journal et chat). Au salon : code énorme en Cinzel, bouton copier, liste, bouton « Lancer » pour l'hôte.

FORM: seed: none (pinned) : « une DA proche de Persona 5 », « rouge vif / noir / blanc à fort contraste, aplats et formes découpées en biais, typographie collage ». Geste signature unique, nommé **La carte abattue** : à chaque changement de phase et à chaque révélation de rôle ou de mort, une carte d'arcane (chiffre romain, nom, camp écrit) s'abat avec une coupe en biais qui change le fond, en 420 ms ; sous `prefers-reduced-motion`, bascule instantanée sans mouvement.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Décisions ouvertes

- Rendu de la carte sans illustration : repli typographique (chiffre, nom, camp, trame) obligatoire ; art original éventuel plus tard, avec provenance.
- Nom de phase en Dela Gothic One dans le bandeau : à retirer si la lisibilité mobile en français échoue.
- Chat des loups et des morts : onglet visible seulement avec le droit.
- Ce contrat ne doit jamais être recopié dans le code livré (source, DOM, commentaires, métadonnées, fichiers servis).
