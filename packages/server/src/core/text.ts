// Nettoyage de texte saisi par un joueur et comparaison d'objets JSON.

/**
 * Normalise (NFC), ramène toute suite d'espaces (retours à la ligne et tabulations compris) à un
 * seul espace, retire les autres caractères de contrôle, puis coupe les bords.
 */
export function cleanText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/\p{Cc}/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/** Longueur en points de code (un emoji compte pour un), et non en unités UTF-16. */
export function textLength(text: string): number {
  return Array.from(text).length;
}

/** Clé de comparaison des pseudos : insensible à la casse. */
export function nameKey(name: string): string {
  return name.toLowerCase();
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
