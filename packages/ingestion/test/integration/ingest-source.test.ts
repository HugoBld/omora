import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import type { SourceAdapter } from '@immo/core';
import { createDbClient, migrate, withTenant, type DbClient } from '@immo/db';
import { WordPressApiAdapter } from '../../src/adapters/wordpress/wordpress.adapter.js';
import { fetchWordPressPages } from '../../src/sources/wordpress/wordpress.client.js';
import { ingestSource } from '../../src/pipeline/ingest-source.js';
import { silentLogger } from '../../src/logger.js';
import { SimulatedEnricher } from '../../src/enrichment/simulated-enricher.js';

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../../infrastructure/migrations', import.meta.url),
);

const AGENCY = '11111111-1111-1111-1111-111111111111';
const SOURCE = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SITE = 'https://site-de-test.example';

/** Construit un item WordPress minimal mais réaliste. */
function wpItem(id: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    slug: `annonce-${id}`,
    status: 'publish',
    modified: '2026-07-01T10:00:00',
    link: `${SITE}/achats/annonce-${id}/`,
    title: { rendered: title },
    content: { rendered: '<p>Description du bien.</p>' },
    class_list: ['type-achats', 'categories-achats-maison'],
    acf: [],
    ...extra,
  };
}

// Jeu de données servi par l'API mockée : 2 biens valides + 1 sans ville exploitable.
let catalogue = [
  wpItem(101, 'Maison à BORDEAUX (33000)'),
  wpItem(102, 'Appartement à MÉRIGNAC (33700)'),
  wpItem(103, 'Bien sans localisation exploitable'),
];

/** API WordPress simulée : pagination réelle (2 biens par page) + en-têtes WP. */
const server = setupServer(
  http.get(`${SITE}/wp-json/wp/v2/achats`, ({ request }) => {
    const url = new URL(request.url);
    const perPage = Number(url.searchParams.get('per_page') ?? '100');
    const page = Number(url.searchParams.get('page') ?? '1');
    const slice = catalogue.slice((page - 1) * perPage, page * perPage);
    return HttpResponse.json(slice, {
      headers: {
        'X-WP-Total': String(catalogue.length),
        'X-WP-TotalPages': String(Math.max(1, Math.ceil(catalogue.length / perPage))),
      },
    });
  }),
);

const adapter = new WordPressApiAdapter({
  transactionType: 'sale',
  propertyTypeClassPrefix: 'categories-achats-',
});

describe('ingestSource — WordPress → Postgres de bout en bout', () => {
  let container: StartedPostgreSqlContainer;
  let sql: DbClient;

  beforeAll(async () => {
    server.listen({
      // Testcontainers dialogue avec le démon Docker en HTTP local : on le laisse
      // passer. Tout autre appel non déclaré échoue — garde-fou garantissant
      // qu'aucun test ne contacte un vrai site WordPress.
      onUnhandledRequest(request, print) {
        if (new URL(request.url).hostname === 'localhost') return;
        print.error();
      },
    });
    container = await new PostgreSqlContainer('postgis/postgis:16-3.4').start();
    sql = createDbClient(container.getConnectionUri());
    await migrate(sql, MIGRATIONS_DIR);

    await sql`
      INSERT INTO agencies (id, name, slug, api_key, api_key_hash)
      VALUES (${AGENCY}, 'Agence Test', 'agence-test', 'key', 'hash')
    `;
    await sql`
      INSERT INTO ingestion_sources (id, agency_id, name, source_type)
      VALUES (${SOURCE}, ${AGENCY}, 'WP achats', 'wordpress_api')
    `;
  }, 120_000);

  afterEach(() => server.resetHandlers());

  afterAll(async () => {
    server.close();
    await sql?.end({ timeout: 5 });
    await container?.stop();
  });

  /** Lance un sync complet avec pagination à 2 biens par page. */
  function sync() {
    return ingestSource({
      sql,
      agencyId: AGENCY,
      sourceId: SOURCE,
      adapter,
      pages: fetchWordPressPages({ baseUrl: SITE, postType: 'achats', perPage: 2 }),
      logger: silentLogger,
    });
  }

  it('premier sync : ingère les biens valides, écarte l’invalide, suit la pagination', async () => {
    const summary = await sync();

    expect(summary.totalReceived).toBe(3); // 2 pages parcourues
    expect(summary.totalCreated).toBe(2);
    expect(summary.totalErrors).toBe(1); // le bien sans ville
    expect(summary.errors[0]?.reason).toContain('addressCity');

    const rows = await withTenant(
      sql,
      AGENCY,
      (tx) => tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM properties
    `,
    );
    expect(rows[0]?.n).toBe(2);
  });

  it('second sync sans changement : tout est ignoré (gate source_hash)', async () => {
    const summary = await sync();

    expect(summary.totalCreated).toBe(0);
    expect(summary.totalUpdated).toBe(0);
    expect(summary.totalSkipped).toBe(2); // les 2 biens valides, non retraités
    expect(summary.totalErrors).toBe(1); // l'invalide reste invalide
  });

  it('bien modifié à la source : mis à jour, les autres restent ignorés', async () => {
    catalogue = [
      wpItem(101, 'Maison rénovée à BORDEAUX (33000)', { modified: '2026-07-15T09:00:00' }),
      wpItem(102, 'Appartement à MÉRIGNAC (33700)'),
      wpItem(103, 'Bien sans localisation exploitable'),
    ];

    const summary = await sync();

    expect(summary.totalUpdated).toBe(1);
    expect(summary.totalSkipped).toBe(1);

    const rows = await withTenant(
      sql,
      AGENCY,
      (tx) => tx<{ title: string }[]>`
      SELECT title FROM properties WHERE external_id = '101'
    `,
    );
    expect(rows[0]?.title).toContain('rénovée');
  });

  it('les biens sont écrits dans le bon tenant, avec leurs données normalisées', async () => {
    const rows = await withTenant(
      sql,
      AGENCY,
      (tx) => tx<
        { external_id: string; address_city: string; property_type: string; agency_id: string }[]
      >`
      SELECT external_id, address_city, property_type, agency_id
      FROM properties ORDER BY external_id
    `,
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]?.address_city).toBe('BORDEAUX');
    expect(rows[0]?.property_type).toBe('house');
    expect(rows[0]?.agency_id).toBe(AGENCY);
  });

  it('une API en erreur fait échouer le sync explicitement (pas de silence)', async () => {
    server.use(
      http.get(`${SITE}/wp-json/wp/v2/achats`, () => new HttpResponse(null, { status: 500 })),
    );

    await expect(sync()).rejects.toThrow(/500/);
  });

  it('un bien qui lève une erreur inattendue est compté en erreur, sans stopper le sync', async () => {
    catalogue = [wpItem(201, 'Maison à LYON (69001)'), wpItem(202, 'Maison à LYON (69002)')];

    // Adaptateur qui délègue au vrai, mais plante sur un bien précis :
    // simule une erreur imprévue (au-delà de la simple donnée invalide).
    const boomAdapter: SourceAdapter = {
      sourceType: 'wordpress_api',
      extractExternalIds: (batch) => adapter.extractExternalIds?.(batch) ?? [],
      normalize: (raw) => adapter.normalize(raw),
      computeHash: (raw) => {
        if (raw.externalId === '201') throw new Error('panne simulée sur le bien 201');
        return adapter.computeHash(raw);
      },
    };

    const summary = await ingestSource({
      sql,
      agencyId: AGENCY,
      sourceId: SOURCE,
      adapter: boomAdapter,
      pages: fetchWordPressPages({ baseUrl: SITE, postType: 'achats', perPage: 10 }),
      logger: silentLogger,
    });

    // Le bien 201 échoue, mais le 202 est ingéré : une panne isolée ne propage pas.
    expect(summary.errors.some((e) => e.reason.includes('panne simulée'))).toBe(true);
    expect(summary.totalCreated).toBeGreaterThanOrEqual(1);
  });

  it('avec un enricher : les biens créés sont enrichis, un bien inchangé ne l’est pas deux fois', async () => {
    catalogue = [wpItem(301, 'Maison à TALENCE (33400)')];
    const enricher = new SimulatedEnricher();

    const run = () =>
      ingestSource({
        sql,
        agencyId: AGENCY,
        sourceId: SOURCE,
        adapter,
        pages: fetchWordPressPages({ baseUrl: SITE, postType: 'achats', perPage: 10 }),
        enricher,
        logger: silentLogger,
      });

    const first = await run();
    expect(first.totalCreated).toBe(1);

    const [enriched] = await withTenant(
      sql,
      AGENCY,
      (tx) => tx<
        {
          tags_lifestyle: string[] | null;
          clear_sky_pct_year: string | null;
          geo_enriched_at: Date;
        }[]
      >`
      SELECT tags_lifestyle, clear_sky_pct_year, geo_enriched_at
      FROM properties WHERE external_id = '301'
    `,
    );
    expect(enriched?.tags_lifestyle?.length ?? 0).toBeGreaterThan(0);
    expect(enriched?.clear_sky_pct_year).not.toBeNull();
    const enrichedAt = enriched?.geo_enriched_at.getTime();

    // Second sync sans changement → gate source_hash → aucun ré-enrichissement.
    const second = await run();
    expect(second.totalSkipped).toBe(1);

    const [again] = await withTenant(
      sql,
      AGENCY,
      (tx) => tx<{ geo_enriched_at: Date }[]>`
      SELECT geo_enriched_at FROM properties WHERE external_id = '301'
    `,
    );
    expect(again?.geo_enriched_at.getTime()).toBe(enrichedAt);
  });
});
