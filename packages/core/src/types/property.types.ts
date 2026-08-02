// =============================================================================
// TYPES TYPESCRIPT — Modèle de données normalisé
// Contrat partagé par tous les packages. AUCUNE implémentation ici :
// les adaptateurs concrets vivent dans packages/ingestion.
// =============================================================================

// ─────────────────────────────────────────────────────────────────
// Enums
// ─────────────────────────────────────────────────────────────────

export type PropertyType =
  | 'house'
  | 'apartment'
  | 'land'
  | 'commercial'
  | 'office'
  | 'garage'
  | 'building'
  | 'farm'
  | 'other';

export type TransactionType = 'sale' | 'rental' | 'rental_season' | 'viager';

export type PropertyStatus = 'active' | 'under_offer' | 'sold' | 'suspended' | 'archived';

export type DpeClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export type SourceType =
  | 'wordpress_api'
  | 'seloger_xml'
  | 'logic_immo_xml'
  | 'apimo_api'
  | 'hektor_xml'
  | 'ubiflow_xml'
  | 'proprio_api'
  | 'proprio_json'
  | 'proprio_csv'
  | 'webhook'
  | 'manual'
  | 'scraping';

export type LifestyleTag =
  | 'famille'
  | 'chien'
  | 'jardin'
  | 'piscine'
  | 'télétravail'
  | 'lumineux'
  | 'calme'
  | 'proche_école'
  | 'proche_transports'
  | 'vue_dégagée'
  | 'plein_sud'
  | 'investissement'
  | 'coup_de_coeur'
  | 'prestige'
  | 'atypique'
  | 'rénovation'
  | 'neuf'
  | 'colocation';

export type BuyerProfile =
  | 'young_couple'
  | 'family'
  | 'retiree'
  | 'investor'
  | 'student'
  | 'professional'
  | 'expat'
  | 'second_home';

// ─────────────────────────────────────────────────────────────────
// Modèle principal — Property
// ─────────────────────────────────────────────────────────────────

export interface Property {
  // Identifiants
  id: string;
  agencyId: string;
  sourceId: string;
  externalId: string;
  externalUrl?: string;
  sourceHash: string;
  rawPayload?: unknown; // payload brut d'origine, pour debug/replay (cf. raw_payload JSONB)

  // Classification
  propertyType: PropertyType;
  transactionType: TransactionType;

  // Prix
  price?: number;
  priceOnRequest: boolean; // prix délibérément masqué (« Prix sur demande »)
  priceCurrency: string;
  priceIsNegociable: boolean;
  priceIncludesFees: boolean;
  agencyFeesPct?: number;
  agencyFeesAmount?: number;
  chargesMonthly?: number;
  depositAmount?: number;
  pricePerSqm?: number;

  // Surfaces
  areaLiving?: number;
  areaTotal?: number;
  areaLand?: number;
  areaGarden?: number;
  areaTerrace?: number;
  areaBalcony?: number;
  areaCellar?: number;
  areaGarage?: number;
  areaCarrez?: number;

  // Pièces
  roomsTotal?: number;
  roomsBedrooms?: number;
  roomsBathrooms?: number;
  roomsShower?: number;
  roomsToilets?: number;
  floorNumber?: number;
  floorTotal?: number;

  // Localisation
  addressRaw?: string;
  addressStreet?: string;
  addressCity: string;
  addressZipcode?: string;
  addressDepartment?: string;
  addressRegion?: string;
  addressCountryCode: string;
  locationLat?: number;
  locationLng?: number;
  locationPrecision?: 'exact' | 'street' | 'city' | 'approximate';
  neighborhood?: string;

  // Caractéristiques physiques
  constructionYear?: number;
  renovationYear?: number;
  condition?: 'new' | 'excellent' | 'good' | 'fair' | 'renovation' | 'ruin';
  orientation?: string[];
  view?: string[];

  // Équipements booléens
  hasGarden: boolean;
  hasTerrace: boolean;
  hasBalcony: boolean;
  hasPool: boolean;
  hasGarage: boolean;
  hasParking: boolean;
  hasCellar: boolean;
  hasElevator: boolean;
  hasAirConditioning: boolean;
  hasFireplace: boolean;
  petsAllowed?: boolean;
  kitchenType?: string;
  kitchenEquipped: boolean;
  heatingEnergy?: string;
  heatingMode?: string;

  // DPE
  dpeEnergyClass?: DpeClass;
  dpeEnergyValue?: number;
  dpeGesClass?: DpeClass;
  dpeGesValue?: number;

  // Diagnostics risques
  riskFlood: boolean;
  riskSeismic?: number;

  // Copropriété
  isCoproperty: boolean;
  copropertyCharges?: number;
  propertyTaxAnnual?: number;

  // Données géo enrichies
  geoEnrichedAt?: Date;
  distSchoolPrimaryM?: number;
  distSchoolNurseryM?: number;
  distSupermarketM?: number;
  distPharmacyM?: number;
  distParkM?: number;
  distPlaygroundM?: number;
  distBusM?: number;
  distTramM?: number;
  distMetroM?: number;
  distTrainM?: number;
  distCityCenterM?: number;
  distSeaM?: number;
  sunshineHoursYear?: number;
  walkabilityScore?: number;
  noiseLevelDb?: number;

  // Données IA enrichies
  aiEnrichedAt?: Date;
  tagsLifestyle: LifestyleTag[];
  buyerProfiles: BuyerProfile[];
  highlights?: string[];
  embeddingText?: string;
  descriptionQualityScore?: number;
  aiEstimatedStyle?: string;
  aiLifestyleMatch?: Record<string, number>;

  // Textes & médias
  title?: string;
  description?: string;
  photos: PropertyPhoto[];
  virtualTourUrl?: string;

  // Statut
  status: PropertyStatus;
  availableFrom?: Date;
  mandateType?: string;
  publishedAt?: Date;
  firstSeenAt: Date;
  lastSeenAt: Date;
  updatedAt: Date;
}

export interface PropertyPhoto {
  url: string;
  caption?: string;
  isMain: boolean;
  order: number;
}

// ─────────────────────────────────────────────────────────────────
// PATTERN ADAPTATEUR — Chaque source implémente cette interface
// ─────────────────────────────────────────────────────────────────

/**
 * Payload brut tel qu'il arrive de la source.
 * Chaque adaptateur sait comment parser SON format.
 */
export interface RawPropertyPayload {
  sourceType: SourceType;
  sourceId: string;
  agencyId: string;
  externalId: string;
  rawData: unknown; // XML parsé, JSON brut, ligne CSV...
  receivedAt: Date;
}

/**
 * Champs calculés APRÈS normalisation (enrichissement géo + IA) :
 * un adaptateur ne les produit jamais.
 */
export type EnrichedField =
  | 'id'
  | 'geoEnrichedAt'
  | 'aiEnrichedAt'
  | 'tagsLifestyle'
  | 'buyerProfiles'
  | 'highlights'
  | 'embeddingText'
  | 'distSchoolPrimaryM'
  | 'distSchoolNurseryM'
  | 'distSupermarketM'
  | 'distPharmacyM'
  | 'distParkM'
  | 'distPlaygroundM'
  | 'distBusM'
  | 'distTramM'
  | 'distMetroM'
  | 'distTrainM'
  | 'distCityCenterM'
  | 'distSeaM'
  | 'sunshineHoursYear'
  | 'walkabilityScore'
  | 'noiseLevelDb'
  | 'aiEstimatedStyle'
  | 'aiLifestyleMatch'
  | 'descriptionQualityScore'
  | 'firstSeenAt'
  | 'lastSeenAt'
  | 'updatedAt';

/** Sortie d'un adaptateur : un bien normalisé, pas encore enrichi. */
export type NormalizedProperty = Omit<Property, EnrichedField>;

/**
 * Données calculées lors de l'étape d'enrichissement (géo + IA), écrites sur un
 * bien DÉJÀ inséré. Contrat partagé entre le producteur (un `Enricher`, dans
 * packages/ingestion) et l'écrivain en base (packages/db).
 *
 * Tous les champs sont optionnels : une source d'enrichissement peut échouer
 * partiellement (dégradation gracieuse) et ne fournir qu'une partie des données.
 */
export interface PropertyEnrichment {
  // ── Géo : distances aux points d'intérêt (mètres, à vol d'oiseau) ──
  distSchoolPrimaryM?: number;
  distSchoolNurseryM?: number;
  distSupermarketM?: number;
  distPharmacyM?: number;
  distParkM?: number;
  distPlaygroundM?: number;
  distBusM?: number;
  distTramM?: number;
  distMetroM?: number;
  distTrainM?: number;

  // ── Géo : environnement ──
  /** Part de ciel dégagé sur l'année, en % (100 = toujours dégagé). */
  clearSkyPctYear?: number;
  /** Score de marchabilité 0-100. */
  walkabilityScore?: number;
  /** Niveau sonore moyen estimé, en dB. */
  noiseLevelDb?: number;

  // ── Géo : risques (échelle communale) ──
  riskFlood?: boolean;
  /** Zone de sismicité réglementaire, 1 (très faible) à 5 (forte). */
  riskSeismic?: number;
  riskIndustrial?: boolean;
  /** Potentiel radon de la commune, 1 à 3. */
  riskRadon?: number;

  // ── IA : inférences ──
  /** Tags lifestyle (valeurs de LifestyleTag). */
  tagsLifestyle?: string[];
  /** Profils acheteurs cibles (valeurs de BuyerProfile). */
  buyerProfiles?: string[];
  /** Points forts concis pour affichage. */
  highlights?: string[];
  /** Texte synthétique optimisé pour la vectorisation (embedding). */
  embeddingText?: string;
  /** Qualité du descriptif source, 0-100. */
  descriptionQualityScore?: number;
  /** Style architectural estimé (« contemporain », « haussmannien »…). */
  aiEstimatedStyle?: string;
  aiRenovationPotential?: 'low' | 'medium' | 'high';
  /** Scores d'adéquation par profil, ex. { famille: 0.9, télétravail: 0.7 }. */
  aiLifestyleMatch?: Record<string, number>;
}

/**
 * Interface que tout adaptateur de source doit implémenter.
 * Ajouter une nouvelle source = créer une nouvelle classe qui implémente ça.
 */
export interface SourceAdapter {
  sourceType: SourceType;

  /**
   * Parse et normalise le payload brut vers le modèle Property unifié.
   * Doit être idempotent et ne jamais planter sur des données manquantes.
   */
  normalize(raw: RawPropertyPayload): NormalizedProperty;

  /**
   * Calcule un hash stable du payload brut pour la déduplication.
   * Si le hash n'a pas changé, on ne retraite pas le bien.
   */
  computeHash(raw: RawPropertyPayload): string;

  /**
   * Extrait la liste d'IDs externes présents dans un batch.
   * Permet de détecter les biens qui ont disparu de la source (→ archiver).
   */
  extractExternalIds?(batchPayload: unknown): string[];
}
