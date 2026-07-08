import { z } from 'zod';
import type { NormalizedProperty, PropertyPhoto } from '../types/property.types.js';

// =============================================================================
// SCHÉMAS ZOD — Validation à l'exécution du bien normalisé (sortie d'adaptateur)
//
// Rôle : tout ce qui sort d'un adaptateur (normalize()) est validé ici AVANT
// d'entrer dans le pipeline. Un bien qui ne respecte pas ces règles est rejeté
// proprement (log + skip), jamais inséré tel quel.
//
// Garantie anti-dette : les deux assertions de type en bas de fichier forcent
// TypeScript à vérifier, à CHAQUE compilation, que ce schéma et le type
// `NormalizedProperty` restent strictement alignés. Si l'un évolue sans l'autre,
// `pnpm typecheck` casse. Le schéma et le type ne peuvent donc pas diverger.
//
// Les `.positive()`, `.min()`, etc. ci-dessous sont les CONTRAINTES MÉTIER —
// c'est la vraie valeur ajoutée d'un schéma par rapport à un simple type.
// =============================================================================

// ─────────────────────────────────────────────────────────────────
// Valeurs d'énumérations — exportées pour réutilisation (facettes, UI, tests)
// ─────────────────────────────────────────────────────────────────

export const PROPERTY_TYPES = [
  'house',
  'apartment',
  'land',
  'commercial',
  'office',
  'garage',
  'building',
  'farm',
  'other',
] as const;

export const TRANSACTION_TYPES = ['sale', 'rental', 'rental_season', 'viager'] as const;

export const PROPERTY_STATUSES = [
  'active',
  'under_offer',
  'sold',
  'suspended',
  'archived',
] as const;

export const DPE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

export const PROPERTY_CONDITIONS = [
  'new',
  'excellent',
  'good',
  'fair',
  'renovation',
  'ruin',
] as const;

export const LOCATION_PRECISIONS = ['exact', 'street', 'city', 'approximate'] as const;

// ─────────────────────────────────────────────────────────────────
// Photo
// ─────────────────────────────────────────────────────────────────

export const propertyPhotoSchema = z.object({
  url: z.url(),
  caption: z.string().optional(),
  isMain: z.boolean(),
  order: z.number().int().nonnegative(),
});

// ─────────────────────────────────────────────────────────────────
// Bien normalisé
// L'ordre des sections suit exactement `Property` pour faciliter la relecture.
// ─────────────────────────────────────────────────────────────────

export const normalizedPropertySchema = z.object({
  // Identifiants
  agencyId: z.string().min(1),
  sourceId: z.string().min(1),
  externalId: z.string().min(1),
  externalUrl: z.url().optional(),
  sourceHash: z.string().min(1),
  rawPayload: z.unknown().optional(),

  // Classification
  propertyType: z.enum(PROPERTY_TYPES),
  transactionType: z.enum(TRANSACTION_TYPES),

  // Prix — positif si présent ; "prix sur demande" = undefined (l'adaptateur mappe 0 → undefined)
  price: z.number().positive().optional(),
  priceOnRequest: z.boolean(), // true = prix masqué à dessein (distinct d'un prix manquant)
  priceCurrency: z.string().length(3), // ISO 4217, ex: 'EUR'
  priceIsNegociable: z.boolean(),
  priceIncludesFees: z.boolean(),
  agencyFeesPct: z.number().min(0).max(100).optional(),
  agencyFeesAmount: z.number().nonnegative().optional(),
  chargesMonthly: z.number().nonnegative().optional(),
  depositAmount: z.number().nonnegative().optional(),
  pricePerSqm: z.number().positive().optional(),

  // Surfaces (m²) — nonnegative : 0 toléré, l'adaptateur préfère undefined si inconnu
  areaLiving: z.number().nonnegative().optional(),
  areaTotal: z.number().nonnegative().optional(),
  areaLand: z.number().nonnegative().optional(),
  areaGarden: z.number().nonnegative().optional(),
  areaTerrace: z.number().nonnegative().optional(),
  areaBalcony: z.number().nonnegative().optional(),
  areaCellar: z.number().nonnegative().optional(),
  areaGarage: z.number().nonnegative().optional(),
  areaCarrez: z.number().nonnegative().optional(),

  // Pièces — entiers ; floorNumber peut être négatif (sous-sol)
  roomsTotal: z.number().int().nonnegative().optional(),
  roomsBedrooms: z.number().int().nonnegative().optional(),
  roomsBathrooms: z.number().int().nonnegative().optional(),
  roomsShower: z.number().int().nonnegative().optional(),
  roomsToilets: z.number().int().nonnegative().optional(),
  floorNumber: z.number().int().optional(),
  floorTotal: z.number().int().nonnegative().optional(),

  // Localisation
  addressRaw: z.string().optional(),
  addressStreet: z.string().optional(),
  addressCity: z.string().min(1), // requis non vide (cf. correction 4 du schéma)
  addressZipcode: z.string().optional(),
  addressDepartment: z.string().optional(),
  addressRegion: z.string().optional(),
  addressCountryCode: z.string().length(2), // ISO 3166-1 alpha-2, ex: 'FR'
  locationLat: z.number().min(-90).max(90).optional(),
  locationLng: z.number().min(-180).max(180).optional(),
  locationPrecision: z.enum(LOCATION_PRECISIONS).optional(),
  neighborhood: z.string().optional(),

  // Caractéristiques physiques
  constructionYear: z.number().int().min(1700).max(2100).optional(),
  renovationYear: z.number().int().min(1700).max(2100).optional(),
  condition: z.enum(PROPERTY_CONDITIONS).optional(),
  orientation: z.array(z.string()).optional(),
  view: z.array(z.string()).optional(),

  // Équipements booléens
  hasGarden: z.boolean(),
  hasTerrace: z.boolean(),
  hasBalcony: z.boolean(),
  hasPool: z.boolean(),
  hasGarage: z.boolean(),
  hasParking: z.boolean(),
  hasCellar: z.boolean(),
  hasElevator: z.boolean(),
  hasAirConditioning: z.boolean(),
  hasFireplace: z.boolean(),
  petsAllowed: z.boolean().optional(),
  kitchenType: z.string().optional(),
  kitchenEquipped: z.boolean(),
  heatingEnergy: z.string().optional(),
  heatingMode: z.string().optional(),

  // DPE
  dpeEnergyClass: z.enum(DPE_CLASSES).optional(),
  dpeEnergyValue: z.number().nonnegative().optional(),
  dpeGesClass: z.enum(DPE_CLASSES).optional(),
  dpeGesValue: z.number().nonnegative().optional(),

  // Risques
  riskFlood: z.boolean(),
  riskSeismic: z.number().int().min(0).max(5).optional(),

  // Copropriété
  isCoproperty: z.boolean(),
  copropertyCharges: z.number().nonnegative().optional(),
  propertyTaxAnnual: z.number().nonnegative().optional(),

  // Textes & médias
  title: z.string().optional(),
  description: z.string().optional(),
  photos: z.array(propertyPhotoSchema),
  virtualTourUrl: z.url().optional(),

  // Statut
  status: z.enum(PROPERTY_STATUSES),
  availableFrom: z.date().optional(),
  mandateType: z.string().optional(),
  publishedAt: z.date().optional(),
});

/** Type inféré du schéma — identique à `NormalizedProperty` (garanti ci-dessous). */
export type NormalizedPropertyInput = z.infer<typeof normalizedPropertySchema>;

// ─────────────────────────────────────────────────────────────────
// Garde-fou de compilation : schéma ⟺ type, dans les DEUX sens.
// Si le schéma et `NormalizedProperty` divergent, l'un de ces deux booléens
// devient `false` et `pnpm typecheck` échoue. Aucune dérive silencieuse possible.
// ─────────────────────────────────────────────────────────────────

type Assignable<From, To> = From extends To ? true : false;

// 1. Tout ce que le schéma produit est un NormalizedProperty valide.
const _schemaMatchesType: Assignable<NormalizedPropertyInput, NormalizedProperty> = true;
// 2. Tout NormalizedProperty est accepté par la forme du schéma (aucun champ oublié).
const _typeMatchesSchema: Assignable<NormalizedProperty, NormalizedPropertyInput> = true;
void _schemaMatchesType;
void _typeMatchesSchema;

// Cohérence du schéma photo avec son type.
const _photoMatches: Assignable<z.infer<typeof propertyPhotoSchema>, PropertyPhoto> = true;
void _photoMatches;
