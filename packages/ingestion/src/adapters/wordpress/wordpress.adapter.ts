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

  /**
   * Traduit un item WordPress brut en bien normalisé.
   *
   * Deux niveaux d'extraction se superposent :
   * 1. **Déduction** depuis l'enveloppe standard WordPress (identique sur tous les
   *    sites) : post type, taxonomies, titre, contenu, image mise en avant.
   * 2. **Mapping explicite** des champs personnalisés (prix, surface, pièces…)
   *    déclarés dans la config — fusionnés PAR-DESSUS, car une donnée
   *    explicitement mappée doit toujours l'emporter sur une heuristique.
   *
   * Ne lève JAMAIS d'exception : un payload incomplet produit un bien partiel avec
   * des valeurs sûres. C'est le pipeline qui décide ensuite, via la validation Zod,
   * si le bien est ingérable ou doit être ignoré avec un avertissement.
   */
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

  /**
   * Empreinte du bien, base du gate anti-retraitement à l'ingestion.
   *
   * On hache un SOUS-ENSEMBLE significatif plutôt que le payload entier : celui-ci
   * contient des champs volatils (yoast, _links, class_list) qui changent sans que
   * le bien ait bougé, ce qui provoquerait des retraitements inutiles (appels LLM
   * et géo). `modified` seul ne suffit pas : certains caches ne le mettent pas à
   * jour — on y ajoute donc le contenu réel.
   */
  computeHash(raw: RawPropertyPayload): string {
    const d = raw.rawData as WpItem;
    return computeSourceHash({
      modified: d.modified,
      title: d.title?.rendered,
      content: d.content?.rendered,
      meta: d.meta,
      acf: d.acf,
    });
  }

  /**
   * Liste les identifiants externes présents dans un lot renvoyé par l'API.
   *
   * Sert à détecter les biens DISPARUS de la source : ceux qui sont en base mais
   * absents de cette liste ont été retirés côté client → à archiver.
   * Renvoie [] si le payload n'est pas un tableau (réponse d'API inattendue).
   */
  extractExternalIds(batchPayload: unknown): string[] {
    if (!Array.isArray(batchPayload)) return [];
    return batchPayload.map((item) => this.externalId(item as WpItem));
  }

  /**
   * Identifiant stable du bien chez la source, clé de déduplication avec
   * `source_id`. Par défaut l'`id` numérique WordPress (immuable) ; `slug` est
   * proposé en option mais change si le client renomme son annonce.
   */
  private externalId(d: WpItem): string {
    if (this.config.externalIdFrom === 'slug' && d.slug) return d.slug;
    return String(d.id ?? d.slug ?? '');
  }

  /**
   * Détermine le type de bien, par ordre de fiabilité décroissante :
   * 1. la taxonomie du site (`class_list`), donnée structurée et donc fiable ;
   * 2. à défaut, le premier mot du titre (« Maison à… ») — heuristique ;
   * 3. sinon le type de repli configuré ('other' par défaut).
   *
   * Le vocabulaire du site (maison, appartement…) est traduit via la table de
   * correspondance, surchargeable par source pour les sites au vocabulaire exotique.
   */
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

  /**
   * Photos du bien depuis l'image mise en avant WordPress.
   *
   * L'API ne renvoie que l'ID de l'image ; son URL n'est présente que si la
   * requête a été faite avec `?_embed` (c'est ce que fait l'orchestrateur).
   * Sans `_embed`, on retourne [] plutôt que d'échouer — les galeries
   * complémentaires (galeries meta) restent à traiter via field_mapping.
   */
  private photos(d: WpItem): PropertyPhoto[] {
    const media = d._embedded?.['wp:featuredmedia']?.[0];
    if (!media?.source_url) return [];
    return [{ url: media.source_url, caption: media.alt_text, isMain: true, order: 0 }];
  }
}

// ─────────────────────────────────────────────────────────────────
// Helpers purs (testables isolément)
// ─────────────────────────────────────────────────────────────────

/**
 * Titre de la forme « Maison à JAUDRAIS (28250) » → ville + code postal.
 *
 * Attention : on utilise `(?:^|\s)` et NON `\b` avant le `à`. En JavaScript, `\b`
 * se base sur [A-Za-z0-9_] (ASCII pur) : il n'y a donc aucune limite de mot entre
 * une espace et un `à` accentué, et la regex ne matcherait jamais.
 */
const CITY_ZIP_RE = /(?:^|\s)à\s+(.+?)\s*\((\d{5})\)\s*$/i;

/**
 * Extrait ville et code postal du titre de l'annonce.
 *
 * Beaucoup de sites n'exposent pas l'adresse en champ structuré mais la placent
 * dans le titre. Heuristique de repli : si un `field_mapping` fournit la ville,
 * c'est lui qui l'emporte. Retourne une ville vide si le format ne correspond
 * pas — le bien sera alors ignoré par le pipeline (une ville est obligatoire).
 */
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

/**
 * Traduit le statut de publication WordPress en statut métier.
 *
 * Par prudence, tout statut non reconnu (draft, pending, private, futur statut
 * d'un plugin…) devient 'suspended' : un bien non explicitement publié ne doit
 * jamais apparaître dans les résultats de recherche.
 */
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
