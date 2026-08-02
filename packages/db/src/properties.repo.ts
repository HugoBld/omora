import postgres from 'postgres';
import type { NormalizedProperty, PropertyEnrichment } from '@immo/core';

// Le repo n'a besoin que de l'interface de REQUÊTE (tagged templates, sql(obj),
// sql.json), commune au client complet et aux transactions — mais ni `Sql` ni
// `TransactionSql` n'est sous-type de l'autre (l'un a END/CLOSE, l'autre
// savepoint/prepare). On accepte donc l'union : en pratique on appelle via
// withTenant (TransactionSql), mais un client `Sql` reste accepté (lectures admin).
type Queryable = postgres.Sql | postgres.TransactionSql;

/** Résultat d'un upsert : ce qui s'est réellement passé en base. */
export type UpsertResult =
  | { status: 'created'; id: string }
  | { status: 'updated'; id: string }
  | { status: 'unchanged' };

/** Sous-ensemble lisible d'un bien (lecture de vérification / usage basique). */
export interface PropertyRowSummary {
  id: string;
  agency_id: string;
  source_id: string;
  external_id: string;
  source_hash: string;
  property_type: string;
  transaction_type: string;
  price: string | null; // NUMERIC → string côté driver
  price_on_request: boolean;
  price_per_sqm: string | null;
  address_city: string;
  status: string;
  location_lat: string | null;
  location_lng: string | null;
  location_wkt: string | null; // ST_AsText(location), ex: 'POINT(-0.5792 44.8378)'
  orientation: string[] | null;
  photos: unknown;
}

/**
 * Traduit un bien normalisé (camelCase) en ligne SQL (snake_case).
 * Colonnes volontairement absentes car dérivées par des triggers :
 *   - price_per_sqm  (trg_price_per_sqm)
 *   - location       (trg_sync_location, depuis location_lat/lng)
 *   - updated_at / first_seen_at / last_seen_at (défauts + triggers)
 * `photos` et `raw_payload` sont écrits en JSONB via sql.json().
 */
function toRow(sql: Queryable, p: NormalizedProperty): Record<string, unknown> {
  return {
    // Identifiants
    agency_id: p.agencyId,
    source_id: p.sourceId,
    external_id: p.externalId,
    external_url: p.externalUrl ?? null,
    source_hash: p.sourceHash,
    raw_payload: p.rawPayload === undefined ? null : sql.json(p.rawPayload as never),

    // Classification
    property_type: p.propertyType,
    transaction_type: p.transactionType,

    // Prix
    price: p.price ?? null,
    price_on_request: p.priceOnRequest,
    price_currency: p.priceCurrency,
    price_is_negociable: p.priceIsNegociable,
    price_includes_fees: p.priceIncludesFees,
    agency_fees_pct: p.agencyFeesPct ?? null,
    agency_fees_amount: p.agencyFeesAmount ?? null,
    charges_monthly: p.chargesMonthly ?? null,
    deposit_amount: p.depositAmount ?? null,

    // Surfaces
    area_living: p.areaLiving ?? null,
    area_total: p.areaTotal ?? null,
    area_land: p.areaLand ?? null,
    area_garden: p.areaGarden ?? null,
    area_terrace: p.areaTerrace ?? null,
    area_balcony: p.areaBalcony ?? null,
    area_cellar: p.areaCellar ?? null,
    area_garage: p.areaGarage ?? null,
    area_carrez: p.areaCarrez ?? null,

    // Pièces
    rooms_total: p.roomsTotal ?? null,
    rooms_bedrooms: p.roomsBedrooms ?? null,
    rooms_bathrooms: p.roomsBathrooms ?? null,
    rooms_shower: p.roomsShower ?? null,
    rooms_toilets: p.roomsToilets ?? null,
    floor_number: p.floorNumber ?? null,
    floor_total: p.floorTotal ?? null,

    // Localisation (location dérivé par trigger depuis lat/lng)
    address_raw: p.addressRaw ?? null,
    address_street: p.addressStreet ?? null,
    address_city: p.addressCity,
    address_zipcode: p.addressZipcode ?? null,
    address_department: p.addressDepartment ?? null,
    address_region: p.addressRegion ?? null,
    address_country_code: p.addressCountryCode,
    location_lat: p.locationLat ?? null,
    location_lng: p.locationLng ?? null,
    location_precision: p.locationPrecision ?? null,
    neighborhood: p.neighborhood ?? null,

    // Caractéristiques physiques
    construction_year: p.constructionYear ?? null,
    renovation_year: p.renovationYear ?? null,
    condition: p.condition ?? null,
    orientation: p.orientation ?? null,
    view: p.view ?? null,

    // Équipements
    has_garden: p.hasGarden,
    has_terrace: p.hasTerrace,
    has_balcony: p.hasBalcony,
    has_pool: p.hasPool,
    has_garage: p.hasGarage,
    has_parking: p.hasParking,
    has_cellar: p.hasCellar,
    has_elevator: p.hasElevator,
    has_air_conditioning: p.hasAirConditioning,
    has_fireplace: p.hasFireplace,
    pets_allowed: p.petsAllowed ?? null,
    kitchen_type: p.kitchenType ?? null,
    kitchen_equipped: p.kitchenEquipped,
    heating_energy: p.heatingEnergy ?? null,
    heating_mode: p.heatingMode ?? null,

    // DPE
    dpe_energy_class: p.dpeEnergyClass ?? null,
    dpe_energy_value: p.dpeEnergyValue ?? null,
    dpe_ges_class: p.dpeGesClass ?? null,
    dpe_ges_value: p.dpeGesValue ?? null,

    // Risques
    risk_flood: p.riskFlood,
    risk_seismic: p.riskSeismic ?? null,

    // Copropriété
    is_coproperty: p.isCoproperty,
    coproperty_charges: p.copropertyCharges ?? null,
    property_tax_annual: p.propertyTaxAnnual ?? null,

    // Textes & médias
    title: p.title ?? null,
    description: p.description ?? null,
    photos: sql.json(p.photos as never),
    virtual_tour_url: p.virtualTourUrl ?? null,

    // Statut
    status: p.status,
    available_from: p.availableFrom ?? null,
    mandate_type: p.mandateType ?? null,
    published_at: p.publishedAt ?? null,
  };
}

/**
 * Insère ou met à jour un bien, identifié par (source_id, external_id).
 *
 * Le gate `source_hash` en une seule requête :
 *   - bien absent            → INSERT                    → 'created'
 *   - présent, hash différent → UPDATE                   → 'updated'
 *   - présent, hash identique → le WHERE bloque l'UPDATE → 'unchanged'
 *
 * `(xmax = 0)` distingue une ligne fraîchement insérée d'une ligne mise à jour.
 * À appeler dans un `withTenant(...)` : l'agence courante doit être fixée.
 */
export async function upsertProperty(sql: Queryable, p: NormalizedProperty): Promise<UpsertResult> {
  const row = toRow(sql, p);
  const updateCols = Object.keys(row).filter((k) => k !== 'source_id' && k !== 'external_id');

  const rows = await sql<{ id: string; inserted: boolean }[]>`
    INSERT INTO properties ${sql(row)}
    ON CONFLICT (source_id, external_id) DO UPDATE
      SET ${sql(row, ...updateCols)}, last_seen_at = now()
      WHERE properties.source_hash IS DISTINCT FROM EXCLUDED.source_hash
    RETURNING id, (xmax = 0) AS inserted
  `;

  const result = rows[0];
  if (!result) return { status: 'unchanged' };
  return { status: result.inserted ? 'created' : 'updated', id: result.id };
}

/**
 * Retourne les `source_hash` déjà connus pour un lot d'`external_id` d'une source.
 * Permet à l'orchestrateur de sauter l'enrichissement coûteux des biens inchangés
 * AVANT de les traiter (l'optimisation à ~95 % des syncs quotidiens).
 */
export async function getExistingHashes(
  sql: Queryable,
  sourceId: string,
  externalIds: string[],
): Promise<Map<string, string>> {
  if (externalIds.length === 0) return new Map();

  const rows = await sql<{ external_id: string; source_hash: string }[]>`
    SELECT external_id, source_hash FROM properties
    WHERE source_id = ${sourceId} AND external_id IN ${sql(externalIds)}
  `;
  return new Map(rows.map((r) => [r.external_id, r.source_hash]));
}

/**
 * Écrit les données d'enrichissement (géo + IA) sur un bien déjà inséré, et
 * horodate `geo_enriched_at`/`ai_enriched_at`.
 *
 * Étape SÉPARÉE de l'upsert : l'enrichissement (potentiellement lent, appels
 * externes) se fait HORS transaction d'écriture ; on ne réécrit que les colonnes
 * concernées, sans toucher aux données source du bien. Seuls les champs fournis
 * sont écrits — une source partielle laisse les autres colonnes intactes.
 * À appeler dans un `withTenant(...)`.
 */
export async function updateEnrichment(
  sql: Queryable,
  id: string,
  enrichment: PropertyEnrichment,
): Promise<void> {
  const row = enrichmentRow(sql, enrichment);

  if (Object.keys(row).length === 0) {
    await sql`
      UPDATE properties SET geo_enriched_at = now(), ai_enriched_at = now() WHERE id = ${id}
    `;
    return;
  }
  await sql`
    UPDATE properties
    SET ${sql(row)}, geo_enriched_at = now(), ai_enriched_at = now()
    WHERE id = ${id}
  `;
}

/** Mappe l'enrichissement (camelCase) vers les colonnes SQL, champs fournis uniquement. */
function enrichmentRow(sql: Queryable, e: PropertyEnrichment): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const set = (col: string, value: unknown): void => {
    if (value !== undefined) row[col] = value;
  };

  set('dist_school_primary_m', e.distSchoolPrimaryM);
  set('dist_school_nursery_m', e.distSchoolNurseryM);
  set('dist_supermarket_m', e.distSupermarketM);
  set('dist_pharmacy_m', e.distPharmacyM);
  set('dist_park_m', e.distParkM);
  set('dist_playground_m', e.distPlaygroundM);
  set('dist_bus_m', e.distBusM);
  set('dist_tram_m', e.distTramM);
  set('dist_metro_m', e.distMetroM);
  set('dist_train_m', e.distTrainM);
  set('clear_sky_pct_year', e.clearSkyPctYear);
  set('walkability_score', e.walkabilityScore);
  set('noise_level_db', e.noiseLevelDb);
  set('risk_flood', e.riskFlood);
  set('risk_seismic', e.riskSeismic);
  set('risk_industrial', e.riskIndustrial);
  set('risk_radon', e.riskRadon);
  set('tags_lifestyle', e.tagsLifestyle);
  set('buyer_profiles', e.buyerProfiles);
  set('highlights', e.highlights);
  set('embedding_text', e.embeddingText);
  set('description_quality_score', e.descriptionQualityScore);
  set('ai_estimated_style', e.aiEstimatedStyle);
  set('ai_renovation_potential', e.aiRenovationPotential);
  set(
    'ai_lifestyle_match',
    e.aiLifestyleMatch === undefined ? undefined : sql.json(e.aiLifestyleMatch),
  );

  return row;
}

/** Lecture d'un bien par id (sous-ensemble de vérification). */
export async function getPropertyById(
  sql: Queryable,
  id: string,
): Promise<PropertyRowSummary | null> {
  const rows = await sql<PropertyRowSummary[]>`
    SELECT id, agency_id, source_id, external_id, source_hash, property_type, transaction_type,
           price, price_on_request, price_per_sqm, address_city, status,
           location_lat, location_lng, ST_AsText(location) AS location_wkt,
           orientation, photos
    FROM properties WHERE id = ${id}
  `;
  return rows[0] ?? null;
}
