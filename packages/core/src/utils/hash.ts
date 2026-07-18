import { createHash } from 'node:crypto';

/**
 * Sérialisation JSON déterministe : les clés d'objets sont triées récursivement.
 * Deux payloads sémantiquement identiques produisent toujours la même chaîne,
 * même si la source renvoie ses champs dans un ordre différent d'un sync à l'autre
 * (fréquent avec les APIs WordPress et les exports XML convertis en JSON).
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

/**
 * Trie récursivement les clés d'un objet.
 * L'ordre des TABLEAUX est préservé volontairement : il porte du sens
 * (ex. l'ordre des photos d'un bien), et le modifier fausserait le hash.
 */
function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, val]) => [key, sortKeysDeep(val)]),
    );
  }
  return value;
}

/**
 * Empreinte MD5 stable d'un payload brut — base du `source_hash` utilisé pour
 * la déduplication à l'ingestion : hash inchangé → zéro retraitement
 * (pas d'appel LLM, pas d'appel géo, pas de réindexation).
 * MD5 est suffisant ici : usage non cryptographique, simple détection de changement.
 */
export function computeSourceHash(rawData: unknown): string {
  return createHash('md5').update(stableStringify(rawData)).digest('hex');
}
