import type { PropertyType, TransactionType } from '@immo/core';
import type { FieldMapping } from './field-mapping.js';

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

  /**
   * Où vivent les champs personnalisés du bien sur ce site (défaut: 'acf').
   * Si l'objet correspondant est absent ou vide (champs non exposés à l'API REST),
   * aucun champ structuré n'est lu — sans erreur.
   */
  metaSource?: 'acf' | 'meta';

  /**
   * Correspondance « notre champ → clé WordPress », ex. `{ price: 'property_price' }`.
   * Les chemins pointés sont supportés pour les champs ACF groupés (`geo.lat`).
   */
  fieldMapping?: FieldMapping;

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
