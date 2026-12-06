// Nettoyage de texte saisi par un joueur et comparaison d'objets JSON.

/** Blancs trompeurs : rendus vides mais hors de `\s` (braille vide, remplisseurs hangul). */
const DECEPTIVE_BLANKS = /[\u2800\u3164\u115F\u1160\uFFA0]/gu;
/** Caractères de format (Cf), sauf ZWNJ (U+200C) et ZWJ (U+200D), nécessaires aux emoji composés. */
const FORMAT_EXCEPT_JOINERS = /(?![\u200C\u200D])\p{Cf}/gu;
const JOINERS = /[\u200C\u200D]/gu;

/**
 * Nettoie un texte saisi (chat) : normalise (NFC), compte `\s` et les blancs trompeurs (U+2800,
 * remplisseurs hangul) comme des espaces, retire les contrôles (Cc) et les caractères de format
 * (Cf : bidi, étiquettes, largeur nulle…) sauf ZWJ/ZWNJ, ramène les suites d'espaces à un seul puis
 * coupe les bords. Un texte réduit à des ZWJ/ZWNJ et des espaces donne ''.
 */
export function cleanText(input: string): string {
  const text = input
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(DECEPTIVE_BLANKS, ' ')
    .replace(/\p{Cc}/gu, '')
    .replace(FORMAT_EXCEPT_JOINERS, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return text.replace(JOINERS, '').trim() === '' ? '' : text;
}

/**
 * Nettoie un pseudo : comme `cleanText`, puis retire aussi ZWJ/ZWNJ (un emoji composé par ZWJ se
 * décompose). Plus aucun caractère de format ne subsiste, donc pas de pseudo invisible ni de faux
 * doublon « Alice\u200B ».
 */
export function cleanName(input: string): string {
  return cleanText(input).replace(JOINERS, '').replace(/ {2,}/g, ' ').trim();
}

/** Longueur en points de code (un emoji compte pour un), et non en unités UTF-16. */
export function textLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Clé de comparaison des pseudos (unicité). JS n'a pas de repli de casse Unicode : on l'approche par
 * NFKC puis majuscules puis minuscules, ce qui couvre ß/SS, ſ, le sigma final, la pleine chasse et
 * les ligatures. Elle ignore aussi les caractères « ignorables par défaut » (sélecteurs de variante,
 * U+034F, U+17B4…) : « Alice\uFE0F » vaut « Alice ». Les homoglyphes entre écritures (« а » cyrillique / « a » latin) ne sont PAS traités.
 */
export function nameKey(name: string): string {
  return name
    .normalize('NFKC')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '');
}

/** JSON dont les clés d'objet sont triées : deux valeurs égales donnent la même chaîne. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`);
  return `{${entries.join(',')}}`;
}
