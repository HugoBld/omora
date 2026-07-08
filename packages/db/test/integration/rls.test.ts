import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import postgres from 'postgres';
import { createDbClient, type DbClient } from '../../src/client.js';
import { migrate } from '../../src/migrate.js';

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../../infrastructure/migrations', import.meta.url),
);

// UUID fixes pour pouvoir référencer les données de seed dans les assertions.
const AGENCY_A = '11111111-1111-1111-1111-111111111111';
const AGENCY_B = '22222222-2222-2222-2222-222222222222';
const SOURCE_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SOURCE_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

describe('Row Level Security — isolation multi-tenant (vrai Postgres)', () => {
  let container: StartedPostgreSqlContainer;
  let sql: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgis/postgis:16-3.4').start();
    sql = createDbClient(container.getConnectionUri());
    await migrate(sql, MIGRATIONS_DIR);

    // Seed en tant que propriétaire (superuser) : non soumis au RLS.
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
    // Bien A SANS prix (régression du trigger) ; bien B AVEC prix.
    await sql`
      INSERT INTO properties
        (agency_id, source_id, external_id, source_hash, property_type, transaction_type, address_city, price)
      VALUES
        (${AGENCY_A}, ${SOURCE_A}, 'ext-a', 'hash-a', 'house', 'sale', 'Bordeaux', NULL),
        (${AGENCY_B}, ${SOURCE_B}, 'ext-b', 'hash-b', 'apartment', 'sale', 'Paris', 500000)
    `;
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
    await container?.stop();
  });

  /**
   * Exécute `run` dans une transaction sous le rôle applicatif `app_tenant`
   * (soumis au RLS), avec l'agence courante fixée localement à la transaction.
   * Passer `agencyId = null` simule une requête sans contexte tenant.
   */
  function asTenant<T>(
    agencyId: string | null,
    run: (tx: postgres.TransactionSql) => Promise<T>,
  ): Promise<T> {
    return sql.begin(async (tx) => {
      await tx`SET LOCAL ROLE app_tenant`;
      if (agencyId !== null) {
        await tx`SELECT set_config('app.current_agency_id', ${agencyId}, true)`;
      }
      return run(tx);
    }) as Promise<T>;
  }

  it('le seed d’un bien SANS prix a réussi (régression trigger track_price_change)', async () => {
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM properties WHERE agency_id = ${AGENCY_A} AND price IS NULL
    `;
    expect(rows[0]?.n).toBe(1);
  });

  it('l’agence A ne voit que ses propres biens', async () => {
    const rows = await asTenant(
      AGENCY_A,
      (tx) => tx<{ agency_id: string }[]>`
      SELECT agency_id FROM properties
    `,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.agency_id).toBe(AGENCY_A);
  });

  it('même en demandant EXPLICITEMENT les biens de B, l’agence A ne voit rien (anti-fuite)', async () => {
    const rows = await asTenant(
      AGENCY_A,
      (tx) => tx`
      SELECT id FROM properties WHERE agency_id = ${AGENCY_B}
    `,
    );
    expect(rows).toHaveLength(0);
  });

  it('l’agence B ne voit que ses propres biens', async () => {
    const rows = await asTenant(
      AGENCY_B,
      (tx) => tx<{ agency_id: string }[]>`
      SELECT agency_id FROM properties
    `,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.agency_id).toBe(AGENCY_B);
  });

  it('sans agence fixée, aucune ligne n’est visible (fail-closed)', async () => {
    const rows = await asTenant(null, (tx) => tx`SELECT id FROM properties`);
    expect(rows).toHaveLength(0);
  });

  it('l’agence A ne peut pas ÉCRIRE un bien dans l’agence B (WITH CHECK)', async () => {
    await expect(
      asTenant(
        AGENCY_A,
        (tx) => tx`
        INSERT INTO properties
          (agency_id, source_id, external_id, source_hash, property_type, transaction_type, address_city)
        VALUES
          (${AGENCY_B}, ${SOURCE_B}, 'ext-hack', 'hash-hack', 'house', 'sale', 'Lyon')
      `,
      ),
    ).rejects.toThrow();
  });

  it('l’agence A peut insérer son propre bien avec prix (historique créé sous RLS)', async () => {
    await asTenant(
      AGENCY_A,
      (tx) => tx`
      INSERT INTO properties
        (agency_id, source_id, external_id, source_hash, property_type, transaction_type, address_city, price)
      VALUES
        (${AGENCY_A}, ${SOURCE_A}, 'ext-a2', 'hash-a2', 'house', 'sale', 'Mérignac', 250000)
    `,
    );

    const rows = await asTenant(
      AGENCY_A,
      (tx) => tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM properties
    `,
    );
    expect(rows[0]?.n).toBe(2); // le bien sans prix + le nouveau
  });
});
