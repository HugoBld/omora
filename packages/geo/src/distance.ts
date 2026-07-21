/** Rayon moyen de la Terre en mètres (sphère de référence WGS-84). */
const EARTH_RADIUS_M = 6_371_008.8;

/** Point géographique en degrés décimaux. */
export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Distance À VOL D'OISEAU entre deux points, en mètres (formule de haversine).
 *
 * ⚠️ Ce n'est PAS une distance de trajet. Elle ignore le relief, les routes et
 * les obstacles : en montagne, de l'autre côté d'une rivière ou d'une voie ferrée,
 * 500 m à vol d'oiseau peuvent représenter 30 min de trajet réel. Ne jamais la
 * présenter à l'utilisateur comme un temps de parcours (« à 5 min à pied »).
 *
 * Rôle prévu : **pré-filtrage**. Elle réduit gratuitement des dizaines de points
 * d'intérêt aux 3-5 candidats les plus proches ; un moteur de routage
 * auto-hébergé (Sprint 4) calculera ensuite le temps réel pour ceux-là seulement.
 * On route plusieurs candidats et pas seulement le premier, justement parce que
 * le plus proche à vol d'oiseau n'est pas toujours le plus proche par la route.
 *
 * Pourquoi ce calcul ici plutôt qu'en base : les distances sont établies à
 * l'ingestion depuis les résultats OpenStreetMap, avant même que le bien
 * n'existe en base. PostGIS sert aux requêtes géographiques à la recherche.
 *
 * Précision du modèle sphérique : ~0,5 %, soit ~5 m sur 1 km — négligeable
 * devant l'écart entre distance à vol d'oiseau et distance réelle.
 */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLng = toRadians(b.lng - a.lng);

  const h =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Conversion degrés → radians. */
function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
