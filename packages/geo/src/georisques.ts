import type { LatLng } from './distance.js';

/**
 * CLIENT GÉORISQUES (BRGM / service public)
 *
 * Renseigne les risques naturels et technologiques d'un bien : inondation,
 * sismicité, radon, industriel. Information à la fois réglementaire (elle figure
 * dans l'état des risques remis à l'acheteur) et déterminante à l'achat.
 *
 * ⚠️ Granularité COMMUNALE : Géorisques répond par commune, pas par parcelle.
 * « Cette commune est exposée au risque inondation » ne signifie pas que ce
 * bien précis l'est. À présenter comme un risque du secteur, jamais du bien.
 */

export interface GeorisquesOptions {
  /** Racine de l'API (surchargeable pour les tests). */
  endpoint?: string;
  /** Délai maximal par requête (défaut 5 s). */
  timeoutMs?: number;
}

/** Risques exposés pour la commune du bien. */
export interface NaturalRisks {
  /** Commune exposée au risque inondation. */
  riskFlood: boolean;
  /** Zone de sismicité réglementaire française, de 1 (très faible) à 5 (forte). */
  riskSeismic?: number;
  /** Commune exposée à un risque industriel. */
  riskIndustrial: boolean;
  /** Commune concernée par le radon. */
  riskRadon: boolean;
}

/** Erreur d'appel à Géorisques, avec le code HTTP quand il est connu. */
export class GeorisquesError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GeorisquesError';
  }
}

const DEFAULT_ENDPOINT = 'https://georisques.gouv.fr/api/v1';

interface RisquesResponse {
  data?: { risques_detail?: { num_risque?: string; libelle_risque_long?: string }[] }[];
}

interface ZonageResponse {
  data?: { code_zone?: string }[];
}

/**
 * Récupère les risques de la commune du bien.
 *
 * Deux appels en parallèle : la liste des risques recensés, et la zone de
 * sismicité (que le premier endpoint ne renseigne pas). Si l'un des deux échoue,
 * l'ensemble échoue — l'orchestrateur décidera de continuer sans ces données.
 */
export async function fetchNaturalRisks(
  point: LatLng,
  options: GeorisquesOptions = {},
): Promise<NaturalRisks> {
  const base = (options.endpoint ?? DEFAULT_ENDPOINT).replace(/\/$/, '');
  const timeoutMs = options.timeoutMs ?? 5_000;
  // L'API attend `latlon` dans l'ordre LONGITUDE,LATITUDE — inversion classique.
  const latlon = `${point.lng},${point.lat}`;

  const [risques, zonage] = await Promise.all([
    getJson<RisquesResponse>(`${base}/gaspar/risques?latlon=${latlon}`, timeoutMs),
    getJson<ZonageResponse>(`${base}/zonage_sismique?latlon=${latlon}`, timeoutMs),
  ]);

  const labels = (risques.data?.[0]?.risques_detail ?? []).map((risk) =>
    (risk.libelle_risque_long ?? '').toLowerCase(),
  );

  return {
    riskFlood: labels.some((label) => label.includes('inondation')),
    riskIndustrial: labels.some((label) => label.includes('industriel')),
    riskRadon: labels.some((label) => label.includes('radon')),
    riskSeismic: parseSeismicZone(zonage.data?.[0]?.code_zone),
  };
}

/** Appel JSON avec délai maximal, échouant explicitement sur erreur HTTP. */
async function getJson<T>(url: string, timeoutMs: number): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new GeorisquesError(`Géorisques a répondu ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}

/**
 * Convertit le code de zone sismique en entier 1-5.
 * Toute valeur hors de cette échelle réglementaire est ignorée plutôt que
 * stockée telle quelle : mieux vaut une donnée absente qu'une donnée fausse.
 */
function parseSeismicZone(code: string | undefined): number | undefined {
  const zone = Number.parseInt(code ?? '', 10);
  return Number.isInteger(zone) && zone >= 1 && zone <= 5 ? zone : undefined;
}
