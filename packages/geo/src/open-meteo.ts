import type { LatLng } from './distance.js';

/**
 * CLIENT OPEN-METEO — ensoleillement
 *
 * ⚠️ On n'utilise PAS la variable `sunshine_duration` d'Open-Meteo, malgré son nom
 * attirant. Mesurée sur 4 villes françaises face aux normales Météo-France, elle
 * surestime de 60 à 90 % ET écrase les écarts régionaux : Nice n'y apparaît que
 * 20 % plus ensoleillée que Brest, contre 70 % dans la réalité. Une recherche
 * « je veux du soleil » ne distinguerait plus la Côte d'Azur de la Bretagne.
 *
 * On retient la COUVERTURE NUAGEUSE, qui reproduit exactement l'ordre officiel
 * des villes (Nice > Bordeaux > Lille > Brest) et conserve un écart proche du
 * réel (×1,55 contre ×1,70). On expose l'inverse — le « ciel dégagé » — pour
 * qu'un chiffre élevé signifie intuitivement « plus ensoleillé ».
 *
 * Ce n'est volontairement PAS un nombre d'heures : on ne prétend pas fournir une
 * donnée qu'on n'a pas. Des heures d'insolation exactes viendraient des normales
 * Météo-France, au prix d'un appariement à la station la plus proche.
 */

export interface OpenMeteoOptions {
  /** Instance de l'API archive (surchargeable pour les tests). */
  endpoint?: string;
  /** Année de référence. Par défaut la dernière année civile complète. */
  year?: number;
  /** Délai maximal de la requête (défaut 5 s). */
  timeoutMs?: number;
}

/** Erreur d'appel à Open-Meteo, avec le code HTTP quand il est connu. */
export class OpenMeteoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'OpenMeteoError';
  }
}

const DEFAULT_ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive';

interface ArchiveResponse {
  daily?: { cloud_cover_mean?: (number | null)[] };
  error?: boolean;
  reason?: string;
}

/**
 * Part moyenne de ciel dégagé sur une année, en pourcentage (0-100).
 *
 * 100 = ciel toujours dégagé, 0 = toujours couvert. À titre de repère mesuré :
 * Nice ≈ 56 %, Bordeaux ≈ 45 %, Lille ≈ 38 %, Brest ≈ 36 %.
 *
 * Lève une erreur en cas de panne : la dégradation gracieuse est du ressort de
 * l'orchestrateur d'enrichissement.
 */
export async function fetchClearSkyPercent(
  point: LatLng,
  options: OpenMeteoOptions = {},
): Promise<number> {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const year = options.year ?? lastCompleteYear();

  const url = new URL(endpoint);
  url.searchParams.set('latitude', String(point.lat));
  url.searchParams.set('longitude', String(point.lng));
  url.searchParams.set('start_date', `${year}-01-01`);
  url.searchParams.set('end_date', `${year}-12-31`);
  // Moyenne quotidienne : 365 valeurs au lieu de 8760 en horaire, pour un
  // résultat identique (vérifié) et une réponse dix fois plus légère.
  url.searchParams.set('daily', 'cloud_cover_mean');
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 5_000) });
  if (!response.ok) {
    throw new OpenMeteoError(`Open-Meteo a répondu ${response.status}`, response.status);
  }

  const payload = (await response.json()) as ArchiveResponse;
  if (payload.error) {
    throw new OpenMeteoError(payload.reason ?? 'Open-Meteo a signalé une erreur');
  }

  const values = (payload.daily?.cloud_cover_mean ?? []).filter(
    (value): value is number => typeof value === 'number',
  );
  if (values.length === 0) {
    throw new OpenMeteoError('Aucune donnée de couverture nuageuse pour ce point');
  }

  const meanCloudCover = values.reduce((sum, value) => sum + value, 0) / values.length;
  return round1(100 - meanCloudCover);
}

/**
 * Dernière année civile COMPLÈTE.
 * On évite l'année en cours : une moyenne calculée sur trois mois d'hiver serait
 * trompeuse, et deux biens ingérés à des dates différentes ne seraient pas comparables.
 */
function lastCompleteYear(): number {
  return new Date().getUTCFullYear() - 1;
}

/** Arrondit à une décimale — précision suffisante pour un pourcentage annuel. */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
