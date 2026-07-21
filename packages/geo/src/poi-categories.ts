/**
 * CATÉGORIES DE POINTS D'INTÉRÊT
 *
 * Chaque catégorie fait le lien entre un champ de notre modèle (`distSchoolPrimaryM`)
 * et la façon dont OpenStreetMap décrit la même chose (`amenity=school`).
 *
 * Cette table est le SEUL endroit à modifier pour ajouter un point d'intérêt :
 * la requête Overpass et le classement des résultats en sont dérivés
 * automatiquement — impossible d'ajouter une catégorie et d'oublier la requête.
 */

/** Champs de distance alimentés par l'enrichissement OSM. */
export type PoiField =
  | 'distSchoolPrimaryM'
  | 'distSchoolNurseryM'
  | 'distSupermarketM'
  | 'distPharmacyM'
  | 'distParkM'
  | 'distPlaygroundM'
  | 'distBusM'
  | 'distTramM'
  | 'distMetroM'
  | 'distTrainM';

export interface PoiCategory {
  /** Champ de destination dans le modèle de bien. */
  field: PoiField;
  /** Filtre OSM, tel qu'écrit en Overpass QL. Ex: `[amenity=school]` */
  osmFilter: string;
  /**
   * Rayon de recherche en mètres. Choisi par usage réel : on marche jusqu'à
   * l'école ou la boulangerie, on accepte de rouler jusqu'à la gare.
   * Un rayon trop large ralentit Overpass et produit des distances sans intérêt.
   */
  radiusM: number;
  /** Reconnaît un élément OSM appartenant à cette catégorie. */
  matches: (tags: Record<string, string>) => boolean;
}

export const POI_CATEGORIES: readonly PoiCategory[] = [
  {
    field: 'distSchoolPrimaryM',
    osmFilter: '[amenity=school]',
    radiusM: 5000,
    matches: (t) => t.amenity === 'school',
  },
  {
    field: 'distSchoolNurseryM',
    osmFilter: '[amenity=kindergarten]',
    radiusM: 5000,
    matches: (t) => t.amenity === 'kindergarten',
  },
  {
    field: 'distSupermarketM',
    osmFilter: '[shop=supermarket]',
    radiusM: 5000,
    matches: (t) => t.shop === 'supermarket',
  },
  {
    field: 'distPharmacyM',
    osmFilter: '[amenity=pharmacy]',
    radiusM: 5000,
    matches: (t) => t.amenity === 'pharmacy',
  },
  {
    field: 'distParkM',
    osmFilter: '[leisure=park]',
    radiusM: 5000,
    matches: (t) => t.leisure === 'park',
  },
  {
    field: 'distPlaygroundM',
    osmFilter: '[leisure=playground]',
    radiusM: 5000,
    matches: (t) => t.leisure === 'playground',
  },
  {
    field: 'distBusM',
    osmFilter: '[highway=bus_stop]',
    radiusM: 3000,
    matches: (t) => t.highway === 'bus_stop',
  },
  {
    field: 'distTramM',
    osmFilter: '[railway=tram_stop]',
    radiusM: 8000,
    matches: (t) => t.railway === 'tram_stop',
  },
  {
    field: 'distMetroM',
    osmFilter: '[station=subway]',
    radiusM: 8000,
    matches: (t) => t.station === 'subway',
  },
  {
    field: 'distTrainM',
    // `train=yes` écarte les stations de tram/métro, taguées railway=station aussi.
    osmFilter: '[railway=station][train=yes]',
    radiusM: 20000,
    matches: (t) => t.railway === 'station' && t.train === 'yes',
  },
];
