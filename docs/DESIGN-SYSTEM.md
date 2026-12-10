# 🎨 Système de design

Ce document décrit le **système visuel du client web** (`packages/client`) : palette, thèmes,
typographie, motifs, composants, mouvement. La conception du produit (vision, public, parti
pris) est dans [DESIGN.md](DESIGN.md) ; le fond du produit et ses contraintes sont dans
[`PRODUCT.md`](../PRODUCT.md). Les valeurs ci-dessous sont celles de
`packages/client/src/ui/styles/tokens.css` : en cas d'écart, **le fichier de jetons fait foi**
et ce document est à corriger.

## Principes

- **Une table de tarot, pas un tableau de bord.** L'accueil est une main de cartes abattue sur un
  champ rouge ; l'écran de partie est un outil de table lisible d'un coup d'oeil dans le noir.
- **Le monde n'est que typographie, palette, densité et un geste** : « la carte abattue », une
  coupe en biais de 420 ms à chaque changement de phase.
- **Rien n'est porté par la couleur seule** : camp, vivant ou mort, vote.
- **Le jeu reste jouable sans illustration** : voir « Repli sans illustrations ».
- Inspiration seulement : rien n'est repris de *Persona* ni d'ATLUS (voir « Interdits »).

## Palette

Tous les jetons sont des variables CSS déclarées dans `tokens.css`.

| Jeton | Valeur | Usage |
|---|---|---|
| `--ink` | `#0c0a0b` | Fond de la nuit, texte du jour |
| `--paper` | `#f7f3ea` | Fond du jour, texte de la nuit |
| `--paper-2` | `#e9e2d2` | Panneaux du jour |
| `--night-panel` | `#1a1618` | Panneaux de la nuit |
| `--red` | `#c0101a` | Champ de l'accueil, bouton primaire, rouge texte du jour |
| `--red-deep` | `#9c0d15` | Dos de carte, aplats sombres |
| `--red-press` | `#a50d16` | Bouton primaire pressé |
| `--red-hot` | `#e8232b` | Rouge de forme (bord, bandeau) : jamais un fond de texte |
| `--red-on-night` | `#ff4a52` | Rouge texte sur fond noir |
| `--muted-night` | `#b9b2a6` | Texte secondaire de la nuit |
| `--muted-day` | `#4a433c` | Texte secondaire du jour |

Camps, en deux variantes selon le fond :

| Camp | Nuit (sur fond sombre) | Jour (sur fond clair) |
|---|---|---|
| Village | `--village-night` `#4cc3de` | `--village-day` `#0b6178` |
| Loups | `--wolves-night` `#b58cff` | `--wolves-day` `#5b2ab8` |
| Solo | `--solo-night` `#ffc93c` | `--solo-day` `#7a5200` |

### Ratios de contraste

Cible : **WCAG 2.x niveau AA** (4,5:1 pour le texte, 3:1 pour le grand texte et les éléments
d'interface). Ratios calculés sur les valeurs ci-dessus.

| Rôle | Valeur | Contre | Ratio |
|---|---|---|---|
| Nuit : texte | `#f7f3ea` | `#0c0a0b` / `#1a1618` | 17,82 / 16,18 |
| Nuit : texte secondaire | `#b9b2a6` | `#0c0a0b` / `#1a1618` | 9,38 / 8,52 |
| Nuit : rouge texte | `#ff4a52` | `#0c0a0b` / `#1a1618` | 5,97 / 5,42 |
| Nuit : rouge de forme (non texte) | `#e8232b` | `#0c0a0b` | 4,42 (minimum 3) |
| Jour : texte | `#0c0a0b` | `#f7f3ea` / `#e9e2d2` | 17,82 / 15,30 |
| Jour : texte secondaire | `#4a433c` | `#f7f3ea` / `#e9e2d2` | 8,78 / 7,54 |
| Jour : rouge texte, erreur | `#c0101a` | `#f7f3ea` / `#e9e2d2` | 5,69 / 4,89 |
| Bouton primaire : papier sur rouge | `#f7f3ea` | `#c0101a` | 5,69 |
| Bord du bouton noir sur le champ rouge (non texte) | `#0c0a0b` | `#c0101a` | 3,13 (minimum 3) |
| Village nuit / jour | `#4cc3de` / `#0b6178` | `#0c0a0b` / `#f7f3ea` | 9,56 / 6,33 |
| Loups nuit / jour | `#b58cff` / `#5b2ab8` | `#0c0a0b` / `#f7f3ea` | 7,67 / 7,68 |
| Solo nuit / jour | `#ffc93c` / `#7a5200` | `#0c0a0b` / `#f7f3ea` | 12,85 / 6,25 |
| Camp sur panneau du jour (`#e9e2d2`) : village / loups / solo | | | 5,43 / 6,59 / 5,36 |
| Ligne de contrôle (`--line`) nuit : `#8a8278` sur `#0c0a0b` / `#1a1618` | | | 5,21 / 4,73 |
| Ligne de contrôle (`--line`) jour : `#6b645c` sur `#f7f3ea` / `#e9e2d2` | | | 5,26 / 4,52 |

Combinaisons **interdites**, parce qu'elles échouent :

- texte noir sur le champ rouge `#c0101a` (3,13) ;
- texte papier sur `#e8232b` (4,03) ;
- texte secondaire `#b9b2a6` sur le rouge (3,00) : sur le rouge, le texte reste papier ;
- un camp posé directement sur le champ rouge : les camps vivent sur des cartes noires ou
  papier ;
- `#ff4a52` comme fond sous du texte.

**Focus** : double anneau de 2 px (encre et papier, `--focus-outer` et `--focus-inner`), d'au
moins 3:1 de chaque côté. Cibles tactiles de 44 px au moins (`--tap: 2.75rem`).

## Thèmes nuit et jour

Deux thèmes sémantiques, appliqués par une classe : `.theme-night` (aussi la valeur par défaut
de `:root`) et `.theme-day`. Les composants n'utilisent **jamais** les couleurs brutes mais les
jetons sémantiques :

| Jeton sémantique | Nuit | Jour |
|---|---|---|
| `--bg` | `--ink` | `--paper` |
| `--fg` | `--paper` | `--ink` |
| `--fg-2` | `--muted-night` | `--muted-day` |
| `--panel` | `--night-panel` | `--paper-2` |
| `--accent-text` | `--red-on-night` | `--red` |
| `--village`, `--wolves`, `--solo` | variantes `-night` | variantes `-day` |
| `--line`, `--hairline` | `#8a8278`, `#3d3639` | `#6b645c`, `#c9c0ad` |

**Pourquoi.** Une partie se joue à la lumière d'un écran de téléphone, souvent salon éteint pour
la nuit du jeu : un écran clair éblouirait et trahirait les visages. La nuit est donc noire ; au
jour, la pièce se rallume et le fond devient papier. Le thème suit la phase de la vue
(`themeOf`, dans `core/gameView.ts`) : aucune règle n'est lue côté présentation, seulement la
phase que le serveur a déjà annoncée.

L'accueil n'est ni nuit ni jour : il prend un **champ rouge** pleine page, découpé en aplats noir
et papier. Le rouge est un champ à l'accueil et un simple accent (action, danger, vote) ailleurs.

## Typographie

| Voix | Police | Usage | Où la trouver |
|---|---|---|---|
| Collage | **Dela Gothic One** 400 (`--font-collage`) | Titres en bandes de l'accueil, nom de phase du bandeau | `@fontsource/dela-gothic-one` |
| Inscription | **Cinzel** 900 (`--font-inscription`) | Chiffres romains, noms d'arcanes, code de salle | `@fontsource/cinzel` |
| Texte | Pile système (`--font-body`) | Tout le reste : texte, contrôles, chat | aucune, déjà sur l'appareil |

- **Licences.** Dela Gothic One et Cinzel sont sous **SIL Open Font License 1.1 (OFL)** : usage,
  redistribution et empaquetage libres, y compris commerciaux, à condition de ne pas vendre la
  police seule et de ne pas réutiliser son nom réservé pour une version modifiée. Les versions
  sont fixées dans `packages/client/package.json` (5.3.1). Les polices sont **auto-hébergées**
  par le build : aucune requête vers un service externe de polices (vie privée, jeu public sans
  inscription).
- **Sous-ensembles** `latin` et `latin-ext` seulement (`ui/styles/fonts.css`), pour couvrir le
  français et l'anglais sans alourdir la page.
- Les deux voix d'affichage sont **rares** : jamais dans les contrôles ni dans les libellés de
  données. Un bouton, un champ, un onglet restent en police système.
- Échelle fixe en rem (rapport environ 1,2) : `--fs-sm` 0,875 · `--fs-base` 1 · `--fs-md` 1,125 ·
  `--fs-lg` 1,4 · `--fs-xl` 1,9, plus deux tailles fluides pour l'affichage (`--fs-collage`,
  `--fs-code`, plafonnées à 6 rem). Mesure du texte : 68 caractères (`--measure`).
- Chiffres **tabulaires** pour le compte à rebours et le code de salle.
- Le français est plus long que l'anglais : aucun écran ne doit casser quand un texte s'allonge.

## Motifs de camp : jamais la couleur seule

Chaque camp porte, en plus de sa couleur, **un libellé écrit** (« Village », « Loups », « Solo »)
et **un motif** de trame fait en CSS pur (`ui/styles/patterns.css`) :

| Camp | Motif |
|---|---|
| Village | Points demi-ton |
| Loups | Hachures diagonales |
| Solo | Croisillons |

Le motif redouble le libellé, il ne le remplace pas : le libellé reste visible à toute taille.
Les autres états suivent la même règle :

- **mort** : le mot « Mort », des hachures grises et le nom barré ;
- **vote** : le nom de la cible est écrit, pas seulement surligné ;
- **connecté ou non, hôte** : un mot, jamais une simple pastille.

Le **dos de carte** (`.cardback`) est un fond `--red-deep` à hachures croisées et bord papier.

## Composants

Les composants vivent dans `packages/client/src/ui/`. Navigation et contrôles restent ceux du
web (boutons, onglets, champs, listes) : aucun contrôle inventé.

| Composant | Rôle |
|---|---|
| `Button`, `Field` | Boutons (primaire rouge, secondaire noir ou papier) et champs, 44 px minimum |
| `Header`, `LocaleSwitch` | En-tête, bascule FR/EN |
| `ArcanaCard` | Carte d'arcane : chiffre romain, nom, camp, trame ; image en surcouche si elle existe |
| `PhaseBar`, `Countdown` | Bandeau de phase sticky ; compte à rebours en chiffres tabulaires, annoncé aux seuils seulement |
| `PhaseTransition` | « La carte abattue » : coupe en biais à chaque changement de phase |
| `RoleReveal`, `RoleCard`, `RoleChip` | Révélation du rôle, carte du rôle, étiquette de rôle |
| `ActionPanel` | Zone d'action : invite, cibles, options, passer, valider ; désactivée avec raison écrite hors tour |
| `PlayerList`, `EventLog` | Liste des joueurs (vivant ou mort, connecté, hôte, vote), journal des événements de la vue |
| `Chat`, `Tabs` | Chat à canaux (public, loups, morts), onglets standard |
| `ConnectionBanner`, `ConnectionIndicator`, `ErrorBanner`, `SendNotice` | États de connexion, erreurs traduites, accusé d'envoi |
| `Announcer` | Région `aria-live` pour annoncer les changements de phase aux lecteurs d'écran |

Les écrans sont `Home`, `Lobby`, `Game`, `End` et `Closed` (`ui/screens/`). Sur mobile, le bandeau
est sticky, la zone d'action vient en premier, puis une barre d'onglets standard (Joueurs,
Journal, Chat) ; à partir de 1024 px, trois colonnes (joueurs, action, journal et chat).

## Mouvement

- **Un seul geste signature** : « la carte abattue », 420 ms (`--dur-deal`, courbe `--ease-out`),
  au chargement de l'accueil et à chaque changement de phase.
- Transitions et gestes durent **500 ms au plus**, sauf l'indicateur de reconnexion (le point de
  l'en-tête) qui pulse en boucle (1,1 s, `pulse` dans `components.css`) et qui est coupé sous
  `prefers-reduced-motion: reduce`. Les micro-états
  (survol, pression) restent à `--dur-fast`, 120 ms.
- **`prefers-reduced-motion: reduce`** : `base.css` coupe toutes les animations et transitions
  (`animation: none`, `transition: none`, `scroll-behavior: auto`). Le changement de phase est
  alors **instantané**, sans mouvement, et la coupe reste décorative : elle ne porte aucune
  information et ne capte aucun clic. Le changement de phase est annoncé en texte par
  `Announcer`.
- Aucune information ne passe par l'animation seule.

## Interdits

- **Rien d'ATLUS ni de *Persona*** : ni asset, ni personnage, ni lettrage, ni icône, ni tracé, ni
  capture, ni imitation de logo ou de menus. *Persona* est une **inspiration** (rouge vif, noir,
  blanc, coupes en biais, typographie collage), pas une source. Les illustrations d'arcanes
  sous licence ne sont jamais dans le dépôt (voir [ASSETS.md](ASSETS.md)).
- Aucun symbole chargé (pas de rayons convergents en soleil levant).
- Pas d'ombre dure décalée : la profondeur vient de la superposition d'aplats et de la coupe.
- Pas de kicker au-dessus des titres, pas de numéros de section, pas de grille de cartes
  « icône + titre + texte ».
- Pas de menu en costume, pas de modale quand un panneau en ligne suffit.
- Aucune police ni ressource servie depuis un CDN.
- Aucune chaîne en dur dans l'interface : tout texte vu par un joueur existe en FR et en EN
  (`core/i18n/`).

## Repli sans illustrations

Les illustrations d'arcanes sont sous licence tierce et **ne sont pas dans le dépôt**
([ASSETS.md](ASSETS.md)). Le client doit donc être entièrement jouable sans elles :

- `ArcanaCard` rend **toujours** le repli typographique (chiffre romain en Cinzel, nom de
  l'arcane, camp écrit, trame de camp). L'image est sondée (`Image`, événement `onload`) et
  **superposée seulement si elle a chargé** ; sans image, ou si elle échoue, rien ne change.
- Au build, le plugin `vite-plugin-arcanes.ts` copie les `.webp` de `assets/arcanes/` vers
  `dist/arcanes/` s'il y en a, sans erreur si le dossier ne contient que son README. En
  développement, un middleware les sert sous `/arcanes/`.
- Un contenu informatif n'est jamais porté par l'image : nom, camp et description sont du texte.
