import {
  computeSourceHash,
  type NormalizedProperty,
  type PropertyPhoto,
  type PropertyStatus,
  type PropertyType,
  type RawPropertyPayload,
  type SourceAdapter,
  type SourceType,
} from '@immo/core';
import { DEFAULT_PROPERTY_TYPE_MAP, type WordPressSourceConfig } from './config.js';
import { extractMappedFields } from './field-mapping.js';

/** Forme partielle d'un item WP REST (seuls les champs qu'on lit sont typés). */
interface WpItem {
  id?: number;
  slug?: string;
  status?: string;
  modified?: string;
  link?: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
  excerpt?: { rendered?: string };
  class_list?: unknown[];
  featured_media?: number;
  meta?: unknown;
  acf?: unknown;
  _embedded?: { 'wp:featuredmedia'?: { source_url?: string; alt_text?: string }[] };
}

/**
 * Adaptateur WordPress REST API (source prioritaire V1).
 *
 * Configurable par source (WordPressSourceConfig) — un même code lit des sites
 * très différents. Cette première version (E1) extrait ce qui est TOUJOURS
 * disponible : transaction, type de bien, ville/CP, titre, description, photos.
 * Les champs structurés (prix, surface, pièces) via field_mapping arrivent en E2.
 */
export class WordPressApiAdapter implements SourceAdapter {
  readonly sourceType: SourceType = 'wordpress_api';

  constructor(private readonly config: WordPressSourceConfig) {}

  normalize(raw: RawPropertyPayload): NormalizedProperty {
    const d = raw.rawData as WpItem;
    const title = d.title?.rendered ?? '';
    const { city, zipcode } = parseCityAndZip(title);

    // Champs structurés (prix, surface, pièces…) lus depuis acf/meta via la config.
    // Ils sont fusionnés PAR-DESSUS les valeurs déduites : une donnée explicitement
    // mappée l'emporte toujours sur une heuristique (ex. ville du titre).
    const mapped = extractMappedFields(this.structuredSource(d), this.config.fieldMapping ?? {});

    const base: NormalizedProperty = {
      agencyId: raw.agencyId,
      sourceId: raw.sourceId,
      externalId: raw.externalId || this.externalId(d),
      externalUrl: d.link,
      sourceHash: this.computeHash(raw),
      rawPayload: d,

      propertyType: this.propertyType(d, title),
      transactionType: this.config.transactionType,

      // Prix & co : valeurs par défaut, écrasées par le field_mapping si configuré.
      priceOnRequest: false,
      priceCurrency: 'EUR',
      priceIsNegociable: false,
      priceIncludesFees: true,

      addressCity: city,
      addressZipcode: zipcode,
      addressDepartment: zipcode ? zipcode.slice(0, 2) : undefined,
      addressCountryCode: this.config.countryCode ?? 'FR',

      // Équipements : inconnus depuis l'API standard → false par défaut.
      hasGarden: false,
      hasTerrace: false,
      hasBalcony: false,
      hasPool: false,
      hasGarage: false,
      hasParking: false,
      hasCellar: false,
      hasElevator: false,
      hasAirConditioning: false,
      hasFireplace: false,
      kitchenEquipped: false,
      riskFlood: false,
      isCoproperty: false,

      title: title || undefined,
      description: stripHtml(d.content?.rendered ?? d.excerpt?.rendered ?? '') || undefined,
      photos: this.photos(d),

      status: mapStatus(d.status),
    };

    return { ...base, ...mapped };
  }

  /** Objet portant les champs personnalisés du site ({} si non exposés à l'API). */
  private structuredSource(d: WpItem): Record<string, unknown> {
    const source = this.config.metaSource === 'meta' ? d.meta : d.acf;
    // `acf: []` (tableau vide) = champs non exposés → aucun mapping, sans erreur.
    return source && typeof source === 'object' && !Array.isArray(source)
      ? (source as Record<string, unknown>)
      : {};
  }

  computeHash(raw: RawPropertyPayload): string {
    const d = raw.rawData as WpItem;
    // Sous-ensemble significatif : change quand le contenu du bien change.
    return computeSourceHash({
      modified: d.modified,
      title: d.title?.rendered,
      content: d.content?.rendered,
      meta: d.meta,
      acf: d.acf,
    });
  }

  extractExternalIds(batchPayload: unknown): string[] {
    if (!Array.isArray(batchPayload)) return [];
    return batchPayload.map((item) => this.externalId(item as WpItem));
  }

  private externalId(d: WpItem): string {
    if (this.config.externalIdFrom === 'slug' && d.slug) return d.slug;
    return String(d.id ?? d.slug ?? '');
  }

  private propertyType(d: WpItem, title: string): PropertyType {
    const map = { ...DEFAULT_PROPERTY_TYPE_MAP, ...this.config.propertyTypeMap };

    // 1. Taxonomie (class_list) — le plus fiable.
    const prefix = this.config.propertyTypeClassPrefix;
    if (prefix && Array.isArray(d.class_list)) {
      const entry = d.class_list.find(
        (c): c is string => typeof c === 'string' && c.startsWith(prefix),
      );
      const term = entry?.slice(prefix.length);
      if (term && map[term]) return map[term];
    }

    // 2. Repli : premier mot du titre (« Maison à… », « Studio à… »).
    const firstWord = title.trim().split(/\s+/)[0]?.toLowerCase();
    if (firstWord && map[firstWord]) return map[firstWord];

    return this.config.defaultPropertyType ?? 'other';
  }

  private photos(d: WpItem): PropertyPhoto[] {
    const media = d._embedded?.['wp:featuredmedia']?.[0];
    if (!media?.source_url) return [];
    return [{ url: media.source_url, caption: media.alt_text, isMain: true, order: 0 }];
  }
}

// ─────────────────────────────────────────────────────────────────
// Helpers purs (testables isolément)
// ─────────────────────────────────────────────────────────────────

/** Extrait ville + code postal d'un titre « Maison à JAUDRAIS (28250) ». */
const CITY_ZIP_RE = /(?:^|\s)à\s+(.+?)\s*\((\d{5})\)\s*$/i;

export function parseCityAndZip(title: string): { city: string; zipcode?: string } {
  const match = CITY_ZIP_RE.exec(title);
  if (match?.[1] && match[2]) {
    return { city: match[1].trim(), zipcode: match[2] };
  }
  return { city: '' };
}

/** Retire les balises HTML et normalise les espaces d'un texte WordPress. */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ') // balises complètes
    .replace(/<[^>]*$/g, ' ') // balise incomplète en fin (contenu tronqué)
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '’')
    .replace(/&hellip;/g, '…')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapStatus(wpStatus: string | undefined): PropertyStatus {
  switch (wpStatus) {
    case 'publish':
      return 'active';
    case 'trash':
      return 'archived';
    default:
      return 'suspended'; // draft, pending, private…
  }
}
