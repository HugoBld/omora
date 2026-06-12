// =============================================================================
// EXEMPLE DE RÉFÉRENCE — Adaptateur SeLoger XML (HORS V1, prévu V1.1)
//
// Ce fichier est une RÉFÉRENCE DU PATTERN adaptateur, pas du code de prod :
// - Les types canoniques vivent dans packages/core/src/types/property.types.ts
// - Le registry vit dans packages/ingestion/src/adapter-registry.ts
// - L'adaptateur prioritaire V1 est wordpress_api (packages/ingestion)
// Il n'est inclus dans aucun tsconfig : il ne compile pas, ne shippe pas.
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

  // Classification
  propertyType: PropertyType;
  transactionType: TransactionType;

  // Prix
  price?: number;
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
 * Interface que tout adaptateur de source doit implémenter.
 * Ajouter une nouvelle source = créer une nouvelle classe qui implémente ça.
 */
export interface SourceAdapter {
  sourceType: SourceType;

  /**
   * Parse et normalise le payload brut vers le modèle Property unifié.
   * Doit être idempotent et ne jamais planter sur des données manquantes.
   */
  normalize(raw: RawPropertyPayload): Omit<
    Property,
    // Ces champs sont calculés APRÈS normalisation (enrichissement géo + IA)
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
    | 'updatedAt'
  >;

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

// ─────────────────────────────────────────────────────────────────
// EXEMPLE — Adaptateur SeLoger XML
// ─────────────────────────────────────────────────────────────────

import crypto from 'crypto';

export class SeLogerXmlAdapter implements SourceAdapter {
  sourceType: SourceType = 'seloger_xml';

  normalize(raw: RawPropertyPayload) {
    const d = raw.rawData as Record<string, any>;

    return {
      sourceId: raw.sourceId,
      agencyId: raw.agencyId,
      externalId: String(d.IdAnnonce ?? d.id),
      externalUrl: d.UrlAnnonce,
      sourceHash: this.computeHash(raw),
      rawPayload: d,

      propertyType: this._mapPropertyType(d.TypeBien),
      transactionType: this._mapTransactionType(d.TypeTransaction),

      price: d.Prix ? parseFloat(d.Prix) : undefined,
      priceCurrency: 'EUR',
      priceIsNegociable: d.PrixNego === '1',
      priceIncludesFees: true,
      agencyFeesPct: d.HonorairesChargeur ? parseFloat(d.HonorairesChargeur) : undefined,

      areaLiving: d.Surface ? parseFloat(d.Surface) : undefined,
      areaLand: d.SurfaceTerrain ? parseFloat(d.SurfaceTerrain) : undefined,
      areaGarden: d.SurfaceJardin ? parseFloat(d.SurfaceJardin) : undefined,

      roomsTotal: d.NbPieces ? parseInt(d.NbPieces) : undefined,
      roomsBedrooms: d.NbChambres ? parseInt(d.NbChambres) : undefined,
      roomsBathrooms: d.NbSDB ? parseInt(d.NbSDB) : undefined,
      floorNumber: d.Etage ? parseInt(d.Etage) : undefined,
      floorTotal: d.NbEtages ? parseInt(d.NbEtages) : undefined,

      addressRaw: [d.Adresse, d.CodePostal, d.Ville].filter(Boolean).join(', '),
      addressStreet: d.Adresse,
      addressCity: d.Ville ?? '',
      addressZipcode: d.CodePostal,
      addressCountryCode: 'FR',
      locationLat: d.Latitude ? parseFloat(d.Latitude) : undefined,
      locationLng: d.Longitude ? parseFloat(d.Longitude) : undefined,
      locationPrecision: d.Latitude ? 'exact' : 'city',

      constructionYear: d.Annee ? parseInt(d.Annee) : undefined,
      condition: undefined,
      orientation: d.Exposition ? [this._mapOrientation(d.Exposition)] : [],
      view: [],

      hasGarden: d.Jardin === '1',
      hasTerrace: d.Terrasse === '1',
      hasBalcony: d.Balcon === '1',
      hasPool: d.Piscine === '1',
      hasGarage: d.Garage === '1',
      hasParking: d.Parking === '1',
      hasCellar: d.Cave === '1',
      hasElevator: d.Ascenseur === '1',
      hasAirConditioning: d.Climatisation === '1',
      hasFireplace: d.Cheminee === '1',
      petsAllowed: d.AnimauxAcceptes === '1' ? true : d.AnimauxAcceptes === '0' ? false : undefined,
      kitchenType: undefined,
      kitchenEquipped: d.CuisineEquipee === '1',
      heatingEnergy: this._mapHeatingEnergy(d.TypeChauffage),
      heatingMode: undefined,

      dpeEnergyClass: this._mapDpe(d.ClasseEnergie) as DpeClass | undefined,
      dpeEnergyValue: d.ValeurConso ? parseFloat(d.ValeurConso) : undefined,
      dpeGesClass: this._mapDpe(d.ClasseGES) as DpeClass | undefined,
      dpeGesValue: d.ValeurGES ? parseFloat(d.ValeurGES) : undefined,
      riskFlood: false,

      isCoproperty: d.Copropriete === '1',
      copropertyCharges: d.ChargesCopro ? parseFloat(d.ChargesCopro) : undefined,
      propertyTaxAnnual: d.TaxeFonciere ? parseFloat(d.TaxeFonciere) : undefined,

      photos: this._mapPhotos(d.Photos),
      title: d.Titre ?? undefined,
      description: d.Description ?? undefined,
      virtualTourUrl: d.VisiteVirtuelle ?? undefined,

      status: d.Statut === 'vendu' ? 'sold' : 'active',
      publishedAt: d.DateCreation ? new Date(d.DateCreation) : undefined,
      mandateType: undefined,
    };
  }

  computeHash(raw: RawPropertyPayload): string {
    return crypto.createHash('md5').update(JSON.stringify(raw.rawData)).digest('hex');
  }

  extractExternalIds(batchPayload: any[]): string[] {
    return batchPayload.map((d) => String(d.IdAnnonce ?? d.id));
  }

  private _mapPropertyType(type: string): PropertyType {
    const map: Record<string, PropertyType> = {
      '1': 'house',
      '2': 'apartment',
      '3': 'land',
      '5': 'commercial',
      '6': 'garage',
      '7': 'office',
    };
    return map[type] ?? 'other';
  }

  private _mapTransactionType(type: string): TransactionType {
    return type === '2' ? 'rental' : 'sale';
  }

  private _mapOrientation(val: string): string {
    const map: Record<string, string> = { S: 'south', N: 'north', E: 'east', O: 'west' };
    return map[val] ?? val;
  }

  private _mapHeatingEnergy(type: string): string | undefined {
    const map: Record<string, string> = {
      Gaz: 'gas',
      Electrique: 'electric',
      Fioul: 'oil',
      Bois: 'wood',
      PAC: 'heat_pump',
    };
    return map[type];
  }

  private _mapDpe(val: string): string | undefined {
    return ['A', 'B', 'C', 'D', 'E', 'F', 'G'].includes(val) ? val : undefined;
  }

  private _mapPhotos(photos: any): PropertyPhoto[] {
    if (!photos || !Array.isArray(photos?.Photo)) return [];
    return photos.Photo.map((p: any, i: number) => ({
      url: p.Url ?? p,
      caption: p.Legende ?? undefined,
      isMain: i === 0,
      order: i + 1,
    }));
  }
}

// ─────────────────────────────────────────────────────────────────
// REGISTRY — Ajouter une source = enregistrer son adaptateur
// ─────────────────────────────────────────────────────────────────

export class SourceAdapterRegistry {
  private adapters = new Map<SourceType, SourceAdapter>();

  register(adapter: SourceAdapter) {
    this.adapters.set(adapter.sourceType, adapter);
  }

  get(sourceType: SourceType): SourceAdapter {
    const adapter = this.adapters.get(sourceType);
    if (!adapter) throw new Error(`No adapter registered for source type: ${sourceType}`);
    return adapter;
  }

  has(sourceType: SourceType): boolean {
    return this.adapters.has(sourceType);
  }

  listRegistered(): SourceType[] {
    return [...this.adapters.keys()];
  }
}

// Singleton — initialisation au démarrage de l'app
export const adapterRegistry = new SourceAdapterRegistry();
adapterRegistry.register(new SeLogerXmlAdapter());
// adapterRegistry.register(new ApimoAdapter());       // à venir
// adapterRegistry.register(new LogicImmoAdapter());   // à venir
// adapterRegistry.register(new WebhookJsonAdapter()); // à venir
