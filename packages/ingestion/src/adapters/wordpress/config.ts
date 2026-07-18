import type { PropertyType, TransactionType } from '@immo/core';

/**
 * Configuration d'une source WordPress (stockée dans ingestion_sources.config).
 * Chaque site WordPress expose ses données différemment : cette config dit à
 * l'adaptateur comment lire CE site précis. Aucun code à changer par site.
 */
export interface WordPressSourceConfig {
  /** Type de transaction des biens de cette source (un post type = une transaction). */
  transactionType: TransactionType;

  /**
   * Préfixe des entrées `class_list` portant le type de bien.
   * Ex: 'categories-achats-' → l'entrée 'categories-achats-maison' donne le terme 'maison'.
   */
  propertyTypeClassPrefix?: string;

  /** Correspondance terme source → type normalisé (fusionnée avec les défauts FR). */
  propertyTypeMap?: Record<string, PropertyType>;

  /** Type de repli si non déterminable (défaut: 'other'). */
  defaultPropertyType?: PropertyType;

  /** Source de l'identifiant externe (défaut: 'id'). */
  externalIdFrom?: 'id' | 'slug';

  /** Code pays ISO des biens (défaut: 'FR'). */
  countryCode?: string;
}

/** Correspondances par défaut des types de biens (FR). Surchargées par la config. */
export const DEFAULT_PROPERTY_TYPE_MAP: Record<string, PropertyType> = {
  maison: 'house',
  villa: 'house',
  appartement: 'apartment',
  studio: 'apartment',
  duplex: 'apartment',
  terrain: 'land',
  immeuble: 'building',
  local: 'commercial',
  commerce: 'commercial',
  bureau: 'office',
  garage: 'garage',
  parking: 'garage',
  ferme: 'farm',
};
