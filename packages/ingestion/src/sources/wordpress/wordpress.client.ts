/**
 * Client HTTP de l'API REST WordPress.
 *
 * Responsabilité strictement distincte de l'adaptateur : celui-ci TRADUIT un bien,
 * ce client va le CHERCHER. Les séparer permet de tester la traduction sans réseau,
 * et de changer de transport (plugin dédié, webhook) sans toucher à la traduction.
 */

/** Paramètres de récupération d'un post type WordPress. */
export interface WordPressFetchConfig {
  /** Racine du site, sans slash final. Ex: 'https://exemple.fr' */
  baseUrl: string;
  /** Post type des biens. Ex: 'achats', 'property' */
  postType: string;
  /** Biens par page (max 100 côté WordPress). */
  perPage?: number;
  /** Sync incrémental : ne récupère que les biens modifiés après cette date. */
  modifiedAfter?: Date;
  /** Application Passwords (Basic Auth) pour les sites non publics. */
  auth?: { username: string; password: string };
  /** Délai maximal par requête (défaut 15 s). */
  timeoutMs?: number;
  /** Plafond de pages — sécurité anti-boucle et limitation en démo. */
  maxPages?: number;
}

/** Erreur d'appel à l'API WordPress, avec le code HTTP pour diagnostic. */
export class WordPressFetchError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'WordPressFetchError';
  }
}

/**
 * Parcourt les biens page par page.
 *
 * Générateur asynchrone : l'appelant traite une page pendant que la suivante n'est
 * pas encore chargée. Indispensable ici — un site peut avoir des milliers de biens
 * (6 000+ observés en pratique) qu'on ne veut pas charger en mémoire d'un bloc.
 *
 * WordPress indique le nombre total de pages dans l'en-tête `X-WP-TotalPages` ;
 * demander une page au-delà renvoie une erreur, on s'arrête donc à cette limite.
 */
export async function* fetchWordPressPages(
  config: WordPressFetchConfig,
): AsyncGenerator<unknown[]> {
  const perPage = config.perPage ?? 100;
  const timeoutMs = config.timeoutMs ?? 15_000;

  for (let page = 1; ; page += 1) {
    const url = buildUrl(config, page, perPage);
    const response = await fetch(url, {
      headers: buildHeaders(config),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new WordPressFetchError(
        `WordPress a répondu ${response.status} pour ${url}`,
        response.status,
      );
    }

    const items: unknown = await response.json();
    yield Array.isArray(items) ? items : [];

    // L'en-tête est présent dès la première réponse : on connaît le nombre total
    // de pages après un seul appel. `maxPages` le plafonne (sécurité / démo).
    const declaredPages = Number(response.headers.get('X-WP-TotalPages') ?? '1') || 1;
    const lastPage = Math.min(declaredPages, config.maxPages ?? declaredPages);
    if (page >= lastPage) break;
  }
}

/** Construit l'URL d'une page, avec `_embed` (nécessaire pour les photos). */
function buildUrl(config: WordPressFetchConfig, page: number, perPage: number): string {
  const url = new URL(`${config.baseUrl.replace(/\/$/, '')}/wp-json/wp/v2/${config.postType}`);
  url.searchParams.set('per_page', String(perPage));
  url.searchParams.set('page', String(page));
  // `_embed` fait remonter l'image mise en avant dans la même réponse,
  // évitant un appel /media/{id} par bien.
  url.searchParams.set('_embed', '1');
  if (config.modifiedAfter) {
    url.searchParams.set('modified_after', config.modifiedAfter.toISOString());
  }
  return url.toString();
}

/** En-têtes de la requête, avec authentification Basic si configurée. */
function buildHeaders(config: WordPressFetchConfig): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (config.auth) {
    const token = Buffer.from(`${config.auth.username}:${config.auth.password}`).toString('base64');
    headers.Authorization = `Basic ${token}`;
  }
  return headers;
}
