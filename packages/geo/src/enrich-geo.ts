import type { LatLng } from './distance.js';
import { fetchNaturalRisks, type GeorisquesOptions } from './georisques.js';
import { fetchClearSkyPercent, type OpenMeteoOptions } from './open-meteo.js';
import { fetchPoiDistances, type OverpassOptions, type PoiDistances } from './overpass.js';

/**
 * ORCHESTRATEUR D'ENRICHISSEMENT GÉO
 *
 * Interroge les trois sources EN PARALLÈLE et assemble ce qui a réussi.
 *
 * C'est ici, et seulement ici, que vit la dégradation gracieuse. Les clients
 * échouent franchement (ils lèvent une erreur) ; l'orchestrateur décide qu'une
 * source indisponible ne doit pas empêcher l'ingestion d'un bien. Une école
 * manquante vaut mieux qu'un bien absent du catalogue.
 *
 * Les échecs sont RETOURNÉS plutôt que journalisés ici : le pipeline appelant
 * dispose du contexte (agence, source, bien) pour produire un log utile, et
 * cette fonction reste sans effet de bord, donc simple à tester.
 */

/** Données géographiques calculées à l'ingestion. */
export interface GeoEnrichment extends PoiDistances {
  /** Part de ciel dégagé sur l'année, en % (100 = toujours dégagé). */
  clearSkyPctYear?: number;
  /** Commune exposée au risque inondation. */
  riskFlood?: boolean;
  /** Zone de sismicité réglementaire, de 1 (très faible) à 5 (forte). */
  riskSeismic?: number;
  /** Commune exposée à un risque industriel. */
  riskIndustrial?: boolean;
  /** Commune concernée par le radon. */
  riskRadon?: boolean;
}

/** Source d'enrichissement indisponible, avec le motif pour diagnostic. */
export interface GeoFailure {
  source: 'overpass' | 'open-meteo' | 'georisques';
  reason: string;
}

export interface GeoEnrichmentResult {
  /** Ce qui a pu être calculé. Vide si les trois sources sont tombées. */
  data: GeoEnrichment;
  /** Sources tombées. Vide si tout s'est bien passé. */
  failures: GeoFailure[];
}

export interface EnrichGeoOptions {
  overpass?: OverpassOptions;
  openMeteo?: OpenMeteoOptions;
  georisques?: GeorisquesOptions;
}

/**
 * Enrichit un point géographique à partir des trois sources.
 *
 * Ne lève JAMAIS d'exception : le résultat contient ce qui a été obtenu et la
 * liste des sources en échec. Les trois appels partent simultanément, la durée
 * totale est donc celle de la source la plus lente, pas leur somme.
 */
export async function enrichGeo(
  point: LatLng,
  options: EnrichGeoOptions = {},
): Promise<GeoEnrichmentResult> {
  const [poi, clearSky, risks] = await Promise.allSettled([
    fetchPoiDistances(point, options.overpass),
    fetchClearSkyPercent(point, options.openMeteo),
    fetchNaturalRisks(point, options.georisques),
  ]);

  const data: GeoEnrichment = {};
  const failures: GeoFailure[] = [];

  if (poi.status === 'fulfilled') Object.assign(data, poi.value);
  else failures.push({ source: 'overpass', reason: describe(poi.reason) });

  if (clearSky.status === 'fulfilled') data.clearSkyPctYear = clearSky.value;
  else failures.push({ source: 'open-meteo', reason: describe(clearSky.reason) });

  if (risks.status === 'fulfilled') Object.assign(data, risks.value);
  else failures.push({ source: 'georisques', reason: describe(risks.reason) });

  return { data, failures };
}

/** Message lisible d'une raison de rejet, quelle qu'en soit la forme. */
function describe(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
