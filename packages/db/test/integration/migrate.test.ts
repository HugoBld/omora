import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDbClient, type DbClient } from '../../src/client.js';
import { migrate } from '../../src/migrate.js';

// Chemin des migrations résolu depuis ce fichier de test → racine du repo.
const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../../infrastructure/migrations', import.meta.url),
);

// Les 6 tables métier attendues (hors schema_migrations et spatial_ref_sys de PostGIS).
const EXPECTED_TABLES = [
  'agencies',
  'ingestion_sources',
  'properties',
  'property_price_history',
  'ingestion_logs',
  'conversations',
];

describe('migrate — vrai Postgres+PostGIS via Testcontainers', () => {
  let container: StartedPostgreSqlContainer;
  let sql: DbClient;

  beforeAll(async () => {
    // Même image que le docker-compose de dev : PostGIS embarqué.
    container = await new PostgreSqlContainer('postgis/postgis:16-3.4').start();
    sql = createDbClient(container.getConnectionUri());
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
    await container?.stop();
  });

  it('applique 001 et crée les 6 tables métier', async () => {
    const applied = await migrate(sql, MIGRATIONS_DIR);
    expect(applied).toContain('001_initial_schema.sql');

    const tables = await sql<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    const names = tables.map((t) => t.table_name);
    for (const expected of EXPECTED_TABLES) {
      expect(names).toContain(expected);
    }
  });

  it('active bien l’extension PostGIS (colonne géographique utilisable)', async () => {
    const [row] = await sql<{ postgis: string }[]>`SELECT postgis_version() AS postgis`;
    expect(row?.postgis).toBeTruthy();
  });

  it('est idempotent : un second run n’applique aucune migration', async () => {
    const applied = await migrate(sql, MIGRATIONS_DIR);
    expect(applied).toEqual([]);
  });

  it('enregistre la migration dans schema_migrations', async () => {
    const rows = await sql<{ filename: string }[]>`SELECT filename FROM schema_migrations`;
    expect(rows.map((r) => r.filename)).toContain('001_initial_schema.sql');
  });
});
