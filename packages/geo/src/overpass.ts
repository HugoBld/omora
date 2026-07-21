import { haversineMeters, type LatLng } from './distance.js';
import { POI_CATEGORIES, type PoiField } from './poi-categories.js';

/**
 * CLIENT OVERPASS (OpenStreetMap)
 *
 * Répond à « y a-t-il une école près de ce bien ? » — question que l'IA ne devine
 * pas : la distance est calculée ici, à l'ingestion, et stockée en dur. À la
 * recherche, la donnée est déjà là.
 *
 * Ce client ÉCHOUE FRANCHEMENT (il lève une erreur) en cas de panne ou de
 * dépassement de délai. La dégradation gracieuse (« tant pis, on ingère sans les
 * distances ») est la responsabilité de l'orchestrateur d'enrichissement, pas la
 * sienne : un client qui masque ses pannes rend les incidents invisibles.
 */

/** Distances calculées, en mètres. Une catégorie sans résultat est absente. */
export type PoiDistances = Partial<Record<PoiField, number>>;

export interface OverpassOptions {
  /** Instance Overpass (par défaut l'instance publique). */
  endpoint?: string;
  /** Délai maximal de la requête (défaut 5 s, conformément au budget d'ingestion). */
  timeoutMs?: number;
}

/** Erreur d'appel à Overpass, avec le code HTTP quand il est connu. */
export class OverpassError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'OverpassError';
  }
}

const DEFAULT_ENDPOINT = 'https://overpass-api.de/api/interpreter';

/** Élément renvoyé par Overpass : un nœud (lat/lon) ou une zone (center). */
interface OverpassElement {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Calcule la distance au point d'intérêt le plus proche, pour chaque catégorie.
 *
 * UNE SEULE requête couvre toutes les catégories : Overpass est une ressource
 * publique lente et limitée en débit, et faire dix appels par bien rendrait
 * l'objectif de 100 biens/minute inatteignable.
 */
export async function fetchPoiDistances(
  point: LatLng,
  options: OverpassOptions = {},
): Promise<PoiDistances> {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? 5_000;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: buildQuery(point) }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new OverpassError(`Overpass a répondu ${response.status}`, response.status);
  }

  const payload = (await response.json()) as { elements?: OverpassElement[] };
  return computeDistances(point, payload.elements ?? []);
}

/**
 * Construit la requête Overpass QL couvrant toutes les catégories.
 *
 * `nwr` interroge nœuds, chemins ET relations : une école est souvent un polygone
 * (chemin), pas un simple point. `out center tags` renvoie le centroïde de ces
 * polygones ainsi que les tags, indispensables pour reclasser chaque résultat.
 */
export function buildQuery(point: LatLng): string {
  const clauses = POI_CATEGORIES.map(
    (category) =>
      `  nwr(around:${category.radiusM},${point.lat},${point.lng})${category.osmFilter};`,
  ).join('\n');

  return `[out:json][timeout:25];\n(\n${clauses}\n);\nout center tags;`;
}

/**
 * Classe chaque élément OSM dans sa catégorie et retient la distance minimale.
 *
 * Le classement se fait sur les TAGS du résultat, pas sur l'ordre de la requête :
 * Overpass renvoie une liste unique et non ordonnée. Un même élément peut donc
 * légitimement compter pour deux catégories (une gare desservie par le tram).
 */
function computeDistances(point: LatLng, elements: OverpassElement[]): PoiDistances {
  const distances: PoiDistances = {};

  for (const element of elements) {
    const coords = elementCoords(element);
    if (!coords) continue;

    const distance = Math.round(haversineMeters(point, coords));
    for (const category of POI_CATEGORIES) {
      if (!category.matches(element.tags ?? {})) continue;
      const current = distances[category.field];
      if (current === undefined || distance < current) {
        distances[category.field] = distance;
      }
    }
  }

  return distances;
}

/** Coordonnées d'un élément : directes pour un nœud, centroïde pour une zone. */
function elementCoords(element: OverpassElement): LatLng | null {
  if (typeof element.lat === 'number' && typeof element.lon === 'number') {
    return { lat: element.lat, lng: element.lon };
  }
  if (element.center) {
    return { lat: element.center.lat, lng: element.center.lon };
  }
  return null;
}
