import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { NormalizedProperty } from '@immo/core';
import { createDbClient, type DbClient } from '../../src/client.js';
import { migrate } from '../../src/migrate.js';
import { withTenant } from '../../src/tenant.js';
import {
  getExistingHashes,
  getPropertyById,
  updateEnrichment,
  upsertProperty,
} from '../../src/properties.repo.js';

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../../infrastructure/migrations', import.meta.url),
);

const AGENCY_A = '11111111-1111-1111-1111-111111111111';
const AGENCY_B = '22222222-2222-2222-2222-222222222222';
const SOURCE_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SOURCE_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

/** Bien normalisé minimal valide ; on n'altère que le champ testé via overrides. */
function makeProperty(overrides: Partial<NormalizedProperty> = {}): NormalizedProperty {
  return {
    agencyId: AGENCY_A,
    sourceId: SOURCE_A,
    externalId: 'ext-1',
    sourceHash: 'hash-v1',
    propertyType: 'house',
    transactionType: 'sale',
    price: 350000,
    priceOnRequest: false,
    priceCurrency: 'EUR',
    priceIsNegociable: false,
    priceIncludesFees: true,
    addressCity: 'Bordeaux',
    addressCountryCode: 'FR',
    hasGarden: true,
    hasTerrace: false,
    hasBalcony: false,
    hasPool: false,
    hasGarage: false,
    hasParking: false,
    hasCellar: false,
    hasElevator: false,
    hasAirConditioning: false,
    hasFireplace: false,
    kitchenEquipped: true,
    riskFlood: false,
    isCoproperty: false,
    photos: [],
    status: 'active',
    ...overrides,
  };
}

describe('properties.repo — upsert, source_hash, isolation (vrai Postgres sous RLS)', () => {
  let container: StartedPostgreSqlContainer;
  let sql: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgis/postgis:16-3.4').start();
    sql = createDbClient(container.getConnectionUri());
    await migrate(sql, MIGRATIONS_DIR);

    // Seed des tenants en tant que propriétaire (non soumis au RLS).
    await sql`
      INSERT INTO agencies (id, name, slug, api_key, api_key_hash) VALUES
        (${AGENCY_A}, 'Agence A', 'agence-a', 'key-a', 'hash-a'),
        (${AGENCY_B}, 'Agence B', 'agence-b', 'key-b', 'hash-b')
    `;
    await sql`
      INSERT INTO ingestion_sources (id, agency_id, name, source_type) VALUES
        (${SOURCE_A}, ${AGENCY_A}, 'src A', 'manual'),
        (${SOURCE_B}, ${AGENCY_B}, 'src B', 'manual')
    `;
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
    await container?.stop();
  });

  it('upsert d’un bien neuf → created, présent en base', async () => {
    const res = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-new' })),
    );
    expect(res.status).toBe('created');

    if (res.status === 'created') {
      const row = await getPropertyById(sql, res.id);
      expect(row?.external_id).toBe('ext-new');
      expect(Number(row?.price)).toBe(350000);
    }
  });

  it('ré-upsert du même bien (hash identique) → unchanged, updated_at inchangé', async () => {
    const first = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-stable', sourceHash: 'h1' })),
    );
    expect(first.status).toBe('created');

    const [before] = await sql<{ updated_at: Date }[]>`
      SELECT updated_at FROM properties WHERE source_id = ${SOURCE_A} AND external_id = 'ext-stable'
    `;

    const second = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-stable', sourceHash: 'h1' })),
    );
    expect(second.status).toBe('unchanged');

    const [after] = await sql<{ updated_at: Date }[]>`
      SELECT updated_at FROM properties WHERE source_id = ${SOURCE_A} AND external_id = 'ext-stable'
    `;
    expect(after?.updated_at.getTime()).toBe(before?.updated_at.getTime());
  });

  it('ré-upsert avec données modifiées (hash différent) → updated', async () => {
    await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-chg', sourceHash: 'h1', price: 300000 })),
    );
    const res = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-chg', sourceHash: 'h2', price: 320000 })),
    );
    expect(res.status).toBe('updated');

    if (res.status === 'updated') {
      const row = await getPropertyById(sql, res.id);
      expect(Number(row?.price)).toBe(320000);
    }
  });

  it('getExistingHashes retourne les hash connus d’un lot', async () => {
    await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-h1', sourceHash: 'aaa' })),
    );
    await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-h2', sourceHash: 'bbb' })),
    );

    const hashes = await withTenant(sql, AGENCY_A, (tx) =>
      getExistingHashes(tx, SOURCE_A, ['ext-h1', 'ext-h2', 'ext-absent']),
    );
    expect(hashes.get('ext-h1')).toBe('aaa');
    expect(hashes.get('ext-h2')).toBe('bbb');
    expect(hashes.has('ext-absent')).toBe(false);
  });

  it('getExistingHashes retourne une Map vide pour un lot vide (évite un IN () invalide)', async () => {
    const hashes = await withTenant(sql, AGENCY_A, (tx) => getExistingHashes(tx, SOURCE_A, []));
    expect(hashes.size).toBe(0);
  });

  it('updateEnrichment écrit les colonnes enrichies (géo + IA) et horodate', async () => {
    const created = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(tx, makeProperty({ externalId: 'ext-enr' })),
    );
    expect(created.status).toBe('created');
    if (created.status !== 'created') return;

    await withTenant(sql, AGENCY_A, (tx) =>
      updateEnrichment(tx, created.id, {
        distSchoolPrimaryM: 320,
        clearSkyPctYear: 47.5,
        riskFlood: true,
        riskSeismic: 2,
        tagsLifestyle: ['famille', 'jardin'],
        buyerProfiles: ['family'],
        aiLifestyleMatch: { famille: 0.9 },
      }),
    );

    const [row] = await sql<
      {
        dist_school_primary_m: number | null;
        clear_sky_pct_year: string | null;
        risk_flood: boolean;
        tags_lifestyle: string[] | null;
        ai_lifestyle_match: unknown;
        geo_enriched_at: Date | null;
        ai_enriched_at: Date | null;
      }[]
    >`
      SELECT dist_school_primary_m, clear_sky_pct_year, risk_flood, tags_lifestyle,
             ai_lifestyle_match, geo_enriched_at, ai_enriched_at
      FROM properties WHERE id = ${created.id}
    `;
    expect(row?.dist_school_primary_m).toBe(320);
    expect(Number(row?.clear_sky_pct_year)).toBe(47.5);
    expect(row?.risk_flood).toBe(true);
    expect(row?.tags_lifestyle).toEqual(['famille', 'jardin']);
    expect(row?.ai_lifestyle_match).toEqual({ famille: 0.9 });
    expect(row?.geo_enriched_at).not.toBeNull();
    expect(row?.ai_enriched_at).not.toBeNull();
  });

  it('isolation : l’agence A ne peut pas écrire un bien de l’agence B (RLS WITH CHECK)', async () => {
    await expect(
      withTenant(sql, AGENCY_A, (tx) =>
        upsertProperty(
          tx,
          makeProperty({ agencyId: AGENCY_B, sourceId: SOURCE_B, externalId: 'ext-hack' }),
        ),
      ),
    ).rejects.toThrow();
  });

  it('round-trip « prix sur demande » (price NULL + priceOnRequest true)', async () => {
    const res = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(
        tx,
        makeProperty({ externalId: 'ext-por', price: undefined, priceOnRequest: true }),
      ),
    );
    expect(res.status).toBe('created');
    if (res.status === 'created') {
      const row = await getPropertyById(sql, res.id);
      expect(row?.price).toBeNull();
      expect(row?.price_on_request).toBe(true);
    }
  });

  it('round-trip géo : lat/lng écrits → location PostGIS dérivée par trigger', async () => {
    const res = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(
        tx,
        makeProperty({ externalId: 'ext-geo', locationLat: 44.8378, locationLng: -0.5792 }),
      ),
    );
    expect(res.status).toBe('created');
    if (res.status === 'created') {
      const row = await getPropertyById(sql, res.id);
      expect(row?.location_wkt).toContain('44.8378');
      expect(row?.location_wkt).toContain('-0.5792');
    }
  });

  it('round-trip JSONB/array : photos et orientation relus correctement', async () => {
    const res = await withTenant(sql, AGENCY_A, (tx) =>
      upsertProperty(
        tx,
        makeProperty({
          externalId: 'ext-media',
          orientation: ['south', 'east'],
          photos: [{ url: 'https://cdn.example.com/1.jpg', isMain: true, order: 0 }],
        }),
      ),
    );
    expect(res.status).toBe('created');
    if (res.status === 'created') {
      const row = await getPropertyById(sql, res.id);
      expect(row?.orientation).toEqual(['south', 'east']);
      const photos = row?.photos as { url: string }[];
      expect(photos[0]?.url).toBe('https://cdn.example.com/1.jpg');
    }
  });
});
