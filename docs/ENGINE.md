# ⚙️ Le moteur de règles

Ce document décrit **comment** `@wolfsona/shared` applique les règles. Le **pourquoi** est dans
[DESIGN.md](DESIGN.md) et [ARCHITECTURE.md](ARCHITECTURE.md).

## En une phrase

```ts
apply(state, action, rng) → { ok: true, state } | { ok: false, code }
```

Une fonction pure : elle ne modifie jamais l'état reçu, n'a pas d'horloge, et ne tire au sort
qu'avec le générateur qu'on lui passe. Une partie se rejoue à l'identique à partir de sa liste
d'actions et de la graine du générateur.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `registry.ts` | Les 7 rôles : arcane, camp, priorité nocturne, effectif maximal. Des données. |
| `handlers.ts` | Le pouvoir de chaque rôle : validation et résolution de son action. |
| `compositions.ts` | La composition imposée pour chaque effectif, de 6 à 12. |
| `engine.ts` | Les phases, la cascade des morts, la victoire. Ne connaît aucun rôle par son nom. |
| `view.ts` | `viewFor(state, joueur)` : la seule chose que le serveur envoie au client. |
| `state.ts` | Les types de l'état, des événements et des codes d'erreur. |

## Les actions

| Action | Quand |
|---|---|
| `night` | Un joueur dont c'est l'étape soumet son choix (`targets`, `options`). Il peut changer d'avis tant que l'étape n'est pas résolue. |
| `vote` | Le jour, un vivant vote contre un joueur, ou blanc (`null`). |
| `deathAction` | Un mort dont le pouvoir se déclenche (La Tour) choisit sa cible. |
| `timeout` | Le minuteur du serveur a expiré : la phase se résout avec ce qui a été reçu. |

Une étape ou un vote se résout **dès que tous les joueurs attendus ont agi**, ou au `timeout`.
Le moteur n'a pas de minuteur : c'est le serveur qui décide quand une phase finit.

## Le déroulement

```
nuit : étape par étape, dans l'ordre des priorités
  └─ aube : les morts de la nuit tombent toutes ensemble
       └─ morts en cascade (amoureux) → pouvoirs de mort (La Tour), un par un
            └─ victoire ? sinon → jour
jour : vote
  └─ élimination → cascade → pouvoirs de mort → victoire ? sinon → nuit suivante
```

- **Les morts de la nuit ne tombent qu'à l'aube.** Une victime des loups qui agit plus tard dans
  la nuit (La Papesse) agit encore. La Mort voit donc la victime et peut la sauver.
- **La victoire n'est vérifiée qu'une fois toute la cascade résolue**, tir de La Tour compris.

## Les erreurs

Le moteur renvoie des codes (`NOT_YOUR_TURN`, `INVALID_TARGET`…), jamais de phrases : le
client les traduit.

## Les choix faits là où les documents se taisent

À valider. Chacun tient en une ligne de code et peut changer sans toucher au reste.

| Situation | Choix actuel |
|---|---|
| Fin du vote du jour | Dès que tous les vivants ont voté, le vote est clos : plus personne ne peut changer d'avis. Idem pour l'étape des loups. |
| Victoire des loups | Quand il ne reste que des loups, pas dès la parité loups / villageois. |
| Égalité au vote du jour | Personne n'est éliminé. |
| Égalité au vote des loups | Tirage au sort parmi les plus votés. Aucun vote : pas de victime. |
| Cupidon | Peut se lier lui-même. S'il ne choisit pas à temps, personne n'est lié. |
| Les amoureux | Découvrent l'identité **et le rôle** de l'autre. |
| La Mort | Peut se sauver elle-même, et utiliser ses deux potions la même nuit. |
| L'Ermite | `options: ['peek']` : aperçoit un loup tiré au sort. Le risque d'être repéré n'est **pas encore** modélisé. |
| La Tour | Peut ne viser personne. Son minuteur expiré : elle ne tire pas. |
| Fin de partie | Tous morts : `none`. Le couple mixte gagne s'il est le dernier debout. |
| Rôles révélés | Le rôle d'un mort est public. Tout est révélé à la fin. |
| Compositions | Proposées, non tirées d'un document : à éprouver en jouant. |

## Ajouter un arcane

1. Ajouter son identifiant à `RoleId` et son entrée dans `ROLES` (`registry.ts`).
2. Écrire son gestionnaire dans `handlers.ts` : `night` s'il agit la nuit, `onDeath` s'il agit
   en mourant, `initialState` s'il a des ressources à suivre.
3. Ajouter sa description FR et EN dans `i18n.ts`.
4. Écrire ses tests, en particulier ses combinaisons avec les autres rôles.

`engine.ts` ne doit pas changer. S'il le faut, c'est que le moteur manque d'un point
d'extension : à discuter avant d'écrire le `if`.
