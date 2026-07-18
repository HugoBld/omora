import type { NormalizedProperty } from '@immo/core';

/**
 * MAPPING DES CHAMPS STRUCTURÉS
 *
 * WordPress stocke les caractéristiques d'un bien dans des champs personnalisés
 * (`acf` ou `meta`), dont les NOMS varient d'un site à l'autre. La config d'une
 * source déclare la correspondance « notre champ → leur clé », et ce module lit
 * puis CONVERTIT la valeur au bon type.
 *
 * La conversion est indispensable : WordPress renvoie presque tout en chaînes
 * ("350000", "1", "oui"), parfois enveloppées dans un tableau (["350000"]).
 */

type Kind =
  | 'positiveNumber'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'string'
  | 'dpeClass'
  | 'stringArray';

/** Champs mappables, avec le type attendu pour chacun. */
const FIELD_KINDS = {
  // Prix & montants (positifs : 0 ou négatif = donnée absente)
  price: 'positiveNumber',
  agencyFeesAmount: 'positiveNumber',
  chargesMonthly: 'positiveNumber',
  depositAmount: 'positiveNumber',
  propertyTaxAnnual: 'positiveNumber',
  copropertyCharges: 'positiveNumber',
  agencyFeesPct: 'number',

  // Surfaces (m²)
  areaLiving: 'positiveNumber',
  areaTotal: 'positiveNumber',
  areaLand: 'positiveNumber',
  areaGarden: 'positiveNumber',
  areaTerrace: 'positiveNumber',
  areaBalcony: 'positiveNumber',
  areaCellar: 'positiveNumber',
  areaGarage: 'positiveNumber',
  areaCarrez: 'positiveNumber',

  // Pièces & niveaux (entiers ; floorNumber peut être négatif = sous-sol)
  roomsTotal: 'integer',
  roomsBedrooms: 'integer',
  roomsBathrooms: 'integer',
  roomsShower: 'integer',
  roomsToilets: 'integer',
  floorNumber: 'integer',
  floorTotal: 'integer',
  constructionYear: 'integer',
  renovationYear: 'integer',
  riskSeismic: 'integer',

  // Géo
  locationLat: 'number',
  locationLng: 'number',

  // DPE
  dpeEnergyClass: 'dpeClass',
  dpeGesClass: 'dpeClass',
  dpeEnergyValue: 'positiveNumber',
  dpeGesValue: 'positiveNumber',

  // Booléens
  priceOnRequest: 'boolean',
  priceIsNegociable: 'boolean',
  priceIncludesFees: 'boolean',
  hasGarden: 'boolean',
  hasTerrace: 'boolean',
  hasBalcony: 'boolean',
  hasPool: 'boolean',
  hasGarage: 'boolean',
  hasParking: 'boolean',
  hasCellar: 'boolean',
  hasElevator: 'boolean',
  hasAirConditioning: 'boolean',
  hasFireplace: 'boolean',
  kitchenEquipped: 'boolean',
  isCoproperty: 'boolean',
  riskFlood: 'boolean',
  petsAllowed: 'boolean',

  // Textes
  addressStreet: 'string',
  addressCity: 'string',
  addressZipcode: 'string',
  addressDepartment: 'string',
  addressRegion: 'string',
  neighborhood: 'string',
  title: 'string',
  description: 'string',
  kitchenType: 'string',
  heatingEnergy: 'string',
  heatingMode: 'string',
  mandateType: 'string',
  virtualTourUrl: 'string',
  externalUrl: 'string',

  // Listes
  orientation: 'stringArray',
  view: 'stringArray',
} as const satisfies Partial<Record<keyof NormalizedProperty, Kind>>;

/** Champ de notre modèle pouvant être alimenté par un champ WordPress. */
export type MappableField = keyof typeof FIELD_KINDS;

/** Correspondance « notre champ → clé WordPress » (supporte les chemins `a.b`). */
export type FieldMapping = Partial<Record<MappableField, string>>;

/**
 * Lit les champs mappés depuis la source structurée et les convertit.
 * Un champ absent ou inconvertible est simplement omis (jamais d'erreur) —
 * le pipeline ne doit jamais planter sur une donnée sale.
 */
export function extractMappedFields(
  source: Record<string, unknown>,
  mapping: FieldMapping,
): Partial<NormalizedProperty> {
  const out: Partial<NormalizedProperty> = {};

  for (const [field, key] of Object.entries(mapping)) {
    if (!key) continue;
    const value = coerce(unwrap(getByPath(source, key)), FIELD_KINDS[field as MappableField]);
    // Écriture dynamique : sûre car `coerce` produit exactement le type déclaré
    // pour ce champ dans FIELD_KINDS.
    if (value !== undefined) (out as Record<string, unknown>)[field] = value;
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────
// Lecture & conversion
// ─────────────────────────────────────────────────────────────────

/** Résout une clé simple ou un chemin pointé (`geo.lat`) — les champs ACF groupés sont fréquents. */
function getByPath(source: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return source[path];
  return path.split('.').reduce<unknown>((acc, segment) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[segment];
    return undefined;
  }, source);
}

/** WordPress enveloppe souvent les meta dans un tableau à un élément : ["350000"]. */
function unwrap(value: unknown): unknown {
  return Array.isArray(value) && value.length === 1 ? value[0] : value;
}

/**
 * Convertit une valeur brute vers le type attendu du champ.
 * Retourne `undefined` si la valeur est absente, vide ou inconvertible : le champ
 * est alors simplement omis, jamais rempli avec une valeur douteuse.
 */
function coerce(value: unknown, kind: Kind): unknown {
  if (value === null || value === undefined || value === '') return undefined;

  switch (kind) {
    case 'positiveNumber': {
      const n = toNumber(value);
      return n !== undefined && n > 0 ? n : undefined;
    }
    case 'number':
      return toNumber(value);
    case 'integer': {
      const n = toNumber(value);
      return n === undefined ? undefined : Math.round(n);
    }
    case 'boolean':
      return toBoolean(value);
    case 'string':
      return toText(value);
    case 'dpeClass': {
      const letter = toText(value)?.toUpperCase();
      return letter && /^[A-G]$/.test(letter) ? letter : undefined;
    }
    case 'stringArray':
      return toStringArray(value);
  }
}

/** Accepte 350000, "350000", "350 000 €", "1 234,56" (formats FR et EN). */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;

  let cleaned = value.replace(/[^\d,.-]/g, ''); // retire espaces, €, m², lettres
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    // Les deux présents : le dernier est le séparateur décimal, l'autre les milliers.
    const decimalAt = Math.max(lastComma, lastDot);
    cleaned = cleaned.slice(0, decimalAt).replace(/[,.]/g, '') + '.' + cleaned.slice(decimalAt + 1);
  } else if (lastComma !== -1) {
    cleaned = cleaned.replace(',', '.');
  }

  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'oui', 'on', 'y']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'non', 'off', 'n']);

/**
 * Interprète les nombreuses écritures d'un booléen en base WordPress
 * ("1"/"0", "oui"/"non", "yes"/"no", true/false, 1/0).
 * Une valeur non reconnue donne `undefined` (et non `false`) : « on ne sait pas »
 * ne doit pas être confondu avec « non ».
 */
function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value !== 'string') return undefined;

  const v = value.trim().toLowerCase();
  if (TRUE_VALUES.has(v)) return true;
  if (FALSE_VALUES.has(v)) return false;
  return undefined;
}

/**
 * Normalise une valeur en texte non vide (les nombres et booléens sont acceptés,
 * certains champs WordPress étant typés de façon incohérente).
 * Une chaîne vide ou blanche donne `undefined` : champ absent plutôt que vide.
 */
function toText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/** Accepte un vrai tableau ou une chaîne séparée par virgules / points-virgules. */
function toStringArray(value: unknown): string[] | undefined {
  const items = Array.isArray(value)
    ? value.map((v) => toText(v))
    : toText(value)
        ?.split(/[,;]/)
        .map((s) => s.trim());

  const cleaned = items?.filter((s): s is string => Boolean(s));
  return cleaned?.length ? cleaned : undefined;
}
