import type { NormalizedProperty, PropertyEnrichment, PropertyType } from '@immo/core';
import type { Enricher } from './enricher.js';

/**
 * Enrichissement SIMULÉ — valeurs plausibles et DÉTERMINISTES, sans aucun appel
 * externe. Utilisé en V1 pour peupler entièrement les biens et développer la
 * recherche et le chat sur des données réalistes. À remplacer par un
 * `RealEnricher` avant la production (voir docs/A_REVOIR.md).
 *
 * Deux registres se combinent :
 *  - DÉDUIT du bien réel (tags, profils, points forts, qualité, texte
 *    d'embedding) → cohérent avec les caractéristiques, donc utile pour tester
 *    la pertinence de la recherche ;
 *  - TIRÉ d'un générateur pseudo-aléatoire ENSEMENCÉ par l'identité du bien
 *    (distances, météo, risques) → varié d'un bien à l'autre, mais reproductible
 *    (même bien → mêmes valeurs, indispensable pour des tests stables).
 */
export class SimulatedEnricher implements Enricher {
  enrich(property: NormalizedProperty): Promise<PropertyEnrichment> {
    const rand = seededRandom(`${property.sourceId}:${property.externalId}`);
    const tagsLifestyle = deriveTags(property, rand);

    return Promise.resolve({
      // ── Géo : distances (m), bornes selon l'usage réel du POI ──
      distSchoolPrimaryM: intBetween(rand, 150, 2500),
      distSchoolNurseryM: intBetween(rand, 150, 2500),
      distSupermarketM: intBetween(rand, 100, 2000),
      distPharmacyM: intBetween(rand, 100, 1800),
      distParkM: intBetween(rand, 80, 1500),
      distPlaygroundM: intBetween(rand, 80, 1500),
      distBusM: intBetween(rand, 50, 1200),
      distTramM: intBetween(rand, 200, 6000),
      distMetroM: intBetween(rand, 300, 7000),
      distTrainM: intBetween(rand, 500, 15000),

      // ── Géo : environnement ──
      clearSkyPctYear: round1(30 + rand() * 30), // 30-60 %
      walkabilityScore: intBetween(rand, 20, 95),
      noiseLevelDb: intBetween(rand, 35, 68),

      // ── Géo : risques (échelle communale) ──
      riskFlood: chance(rand, 0.2),
      riskSeismic: intBetween(rand, 1, 3),
      riskIndustrial: chance(rand, 0.1),
      riskRadon: intBetween(rand, 1, 3),

      // ── IA : déduit du bien / simulé ──
      tagsLifestyle,
      buyerProfiles: deriveBuyerProfiles(property),
      highlights: deriveHighlights(property),
      embeddingText: buildEmbeddingText(property, tagsLifestyle),
      descriptionQualityScore: scoreDescription(property.description),
      aiEstimatedStyle: pick(rand, STYLES),
      aiRenovationPotential: renovationPotential(property, rand),
      aiLifestyleMatch: {
        famille: round2(rand()),
        investissement: round2(rand()),
        télétravail: round2(rand()),
      },
    });
  }
}

// ─────────────────────────────────────────────────────────────────
// Déduction depuis les caractéristiques réelles du bien
// ─────────────────────────────────────────────────────────────────

const TYPE_LABELS: Record<PropertyType, string> = {
  house: 'Maison',
  apartment: 'Appartement',
  land: 'Terrain',
  commercial: 'Local commercial',
  office: 'Bureau',
  garage: 'Garage',
  building: 'Immeuble',
  farm: 'Propriété',
  other: 'Bien',
};

const STYLES = ['contemporain', 'traditionnel', 'ancien rénové', 'moderne', 'provençal'] as const;
const EXTRA_TAGS = ['calme', 'lumineux', 'proche_école', 'coup_de_coeur', 'vue_dégagée'] as const;

/** Tags lifestyle déduits des équipements + un tag varié ensemencé. */
function deriveTags(p: NormalizedProperty, rand: () => number): string[] {
  const tags = new Set<string>();
  if (p.hasGarden) tags.add('jardin');
  if (p.hasPool) tags.add('piscine');
  if (p.propertyType === 'house') tags.add('famille');
  if ((p.roomsBedrooms ?? 0) >= 3) tags.add('famille');
  if (p.transactionType === 'rental') tags.add('investissement');
  tags.add(pick(rand, EXTRA_TAGS));
  return [...tags];
}

/** Profils acheteurs cibles déduits du type et de la configuration. */
function deriveBuyerProfiles(p: NormalizedProperty): string[] {
  const profiles = new Set<string>();
  if (p.propertyType === 'house' && (p.roomsBedrooms ?? 0) >= 3) profiles.add('family');
  if (p.transactionType === 'rental') profiles.add('investor');
  if (p.propertyType === 'apartment' && (p.roomsBedrooms ?? 0) <= 1) profiles.add('student');
  if (profiles.size === 0) profiles.add('professional');
  return [...profiles];
}

/** Points forts concis (max 5) tirés des attributs présents. */
function deriveHighlights(p: NormalizedProperty): string[] {
  const highlights: string[] = [];
  if (p.hasGarden) highlights.push('Jardin');
  if (p.hasPool) highlights.push('Piscine');
  if (p.hasGarage) highlights.push('Garage');
  if (p.areaLiving) highlights.push(`${Math.round(p.areaLiving)} m² habitables`);
  if ((p.roomsBedrooms ?? 0) > 0) highlights.push(`${p.roomsBedrooms ?? 0} chambre(s)`);
  return highlights.slice(0, 5);
}

/**
 * Texte synthétique destiné à la vectorisation. Ce n'est PAS simulé : c'est une
 * vraie dérivation des champs du bien — exactement le texte qu'on embeddera.
 */
function buildEmbeddingText(p: NormalizedProperty, tags: string[]): string {
  const parts = [
    p.title,
    TYPE_LABELS[p.propertyType],
    p.addressCity,
    p.areaLiving ? `${Math.round(p.areaLiving)} m²` : undefined,
    (p.roomsBedrooms ?? 0) > 0 ? `${p.roomsBedrooms ?? 0} chambres` : undefined,
    tags.join(', '),
    p.description,
  ];
  return parts
    .filter((part): part is string => Boolean(part))
    .join('. ')
    .slice(0, 1500);
}

/** Score de qualité 20-100 corrélé à la richesse du descriptif. */
function scoreDescription(description: string | undefined): number {
  const length = description?.length ?? 0;
  return Math.min(100, 20 + Math.round((length / 800) * 80));
}

/** Potentiel de rénovation : déduit de l'état si connu, sinon ensemencé. */
function renovationPotential(p: NormalizedProperty, rand: () => number): 'low' | 'medium' | 'high' {
  if (p.condition === 'renovation' || p.condition === 'ruin') return 'high';
  if (p.condition === 'new' || p.condition === 'excellent') return 'low';
  return pick(rand, ['low', 'medium', 'high'] as const);
}

// ─────────────────────────────────────────────────────────────────
// Générateur pseudo-aléatoire ensemencé (déterministe)
// ─────────────────────────────────────────────────────────────────

/**
 * PRNG déterministe (mulberry32) ensemencé via un hash FNV-1a de la graine.
 * Même graine → même suite de nombres : deux enrichissements du même bien sont
 * identiques, ce qui rend les tests reproductibles.
 */
function seededRandom(seed: string): () => number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Entier aléatoire dans [min, max] inclus. */
function intBetween(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

/** Vrai avec la probabilité `p`. */
function chance(rand: () => number, p: number): boolean {
  return rand() < p;
}

/** Élément aléatoire d'un tableau non vide. */
function pick<T>(rand: () => number, values: readonly T[]): T {
  return values[Math.floor(rand() * values.length)] as T;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
