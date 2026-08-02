import type { NormalizedProperty, PropertyEnrichment } from '@immo/core';

/**
 * Contrat d'enrichissement : à partir d'un bien normalisé, produit ses données
 * géo + IA (distances, ensoleillement, risques, tags, profils…).
 *
 * Deux implémentations vivent derrière ce contrat :
 *  - `SimulatedEnricher` : valeurs plausibles déterministes, sans API externe (V1) ;
 *  - `RealEnricher` (à venir) : appellera les clients de packages/geo + packages/ai.
 *
 * Le pipeline dépend de CETTE INTERFACE, jamais d'une implémentation : passer du
 * simulé au réel ne changera pas une ligne de l'orchestrateur (cf. docs/A_REVOIR.md).
 *
 * `enrich` est asynchrone pour accueillir les appels réseau de la version réelle,
 * même quand la version simulée répond de façon synchrone.
 */
export interface Enricher {
  enrich(property: NormalizedProperty): Promise<PropertyEnrichment>;
}
