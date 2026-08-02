/**
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  SCRIPT DE DÉMONSTRATION — USAGE LOCAL UNIQUEMENT, JAMAIS EN PRODUCTION  ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 *
 * Ce fichier n'est PAS du code applicatif :
 *   • il vit dans `scripts/`, hors de `src/` — donc hors du périmètre publié du
 *     package (`exports` ne référence que `./src/index.ts`) et jamais embarqué
 *     dans un déploiement ;
 *   • aucun code de `src/` ne peut l'importer (règle ESLint dédiée) ;
 *   • il refuse de démarrer sur une base non locale (voir assertLocalDatabase) ;
 *   • il crée un TENANT FICTIF (« Agence Démo ») avec des identifiants en dur.
 *
 * En production, la synchronisation ne passera jamais par ici : elle sera
 * déclenchée par le planificateur de syncs ou un endpoint de l'API, avec les
 * sources réelles lues depuis la table `ingestion_sources`.
 *
 * À quoi il sert : voir de vrais biens arriver en base de bout en bout, et
 * peupler la base de dev pour travailler sur la recherche (Sprint 1).
 * Idempotent : le relancer ne réécrit rien (gate source_hash) — c'est la démo.
 *
 * Prérequis : `pnpm docker:up`   ·   Lancement : `pnpm ingest:demo`
 */
import { fileURLToPath } from 'node:url';
import { createDbClient, migrate, withTenant } from '@immo/db';
import { WordPressApiAdapter } from '../src/adapters/wordpress/wordpress.adapter.js';
import { fetchWordPressPages } from '../src/sources/wordpress/wordpress.client.js';
import { ingestSource } from '../src/pipeline/ingest-source.js';
import { silentLogger } from '../src/logger.js';
import { SimulatedEnricher } from '../src/enrichment/simulated-enricher.js';

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../infrastructure/migrations', import.meta.url),
);
const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://immo:localonly@localhost:5432/immo_dev';

// Tenant de démonstration (identifiants fixes → script rejouable).
const AGENCY_ID = '00000000-0000-0000-0000-0000000000de';
const SOURCE_ID = '00000000-0000-0000-0000-0000000000f0';
const SITE = 'https://www.immo-reseau.com';
const POST_TYPE = 'achats';
const PAGES = 2; // ~20 biens : assez pour démontrer, assez court pour être rapide

/**
 * Garde-fou : interdit l'exécution ailleurs qu'en local.
 *
 * Ce script écrit des données fictives et crée un tenant de démonstration. Le
 * lancer par mégarde avec un DATABASE_URL de staging ou de production
 * polluerait des données réelles — on préfère échouer bruyamment.
 */
function assertLocalDatabase(url: string): void {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '::1', ''].includes(host)) {
    throw new Error(
      `Base non locale détectée (${host}). Ce script de démonstration écrit des ` +
        `données fictives : il ne doit JAMAIS viser une base de staging ou de production.`,
    );
  }
}

/** Applique les migrations, prépare le tenant de démo, lance le sync et affiche le bilan. */
async function main(): Promise<void> {
  assertLocalDatabase(DATABASE_URL);
  const sql = createDbClient(DATABASE_URL);

  console.log('▶ Application des migrations…');
  const applied = await migrate(sql, MIGRATIONS_DIR);
  console.log(applied.length ? `  ${applied.length} migration(s) appliquée(s)` : '  déjà à jour');

  console.log('▶ Préparation du tenant de démo…');
  await sql`
    INSERT INTO agencies (id, name, slug, api_key, api_key_hash)
    VALUES (${AGENCY_ID}, 'Agence Démo', 'agence-demo', 'demo-key', 'demo-hash')
    ON CONFLICT (id) DO NOTHING
  `;
  await sql`
    INSERT INTO ingestion_sources (id, agency_id, name, source_type)
    VALUES (${SOURCE_ID}, ${AGENCY_ID}, 'immo-reseau achats', 'wordpress_api')
    ON CONFLICT (id) DO NOTHING
  `;

  console.log(`▶ Sync depuis ${SITE} (${POST_TYPE}, ${PAGES} pages de 10)…`);
  const started = Date.now();
  const summary = await ingestSource({
    sql,
    agencyId: AGENCY_ID,
    sourceId: SOURCE_ID,
    adapter: new WordPressApiAdapter({
      transactionType: 'sale',
      propertyTypeClassPrefix: `categories-${POST_TYPE}-`,
    }),
    pages: fetchWordPressPages({
      baseUrl: SITE,
      postType: POST_TYPE,
      perPage: 10,
      maxPages: PAGES,
    }),
    // Enrichissement simulé (V1) : peuple géo + IA sans API externe. Voir docs/A_REVOIR.md.
    enricher: new SimulatedEnricher(),
    logger: silentLogger,
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  console.log(`\n─── BILAN (${seconds}s) ───`);
  console.table({
    reçus: summary.totalReceived,
    créés: summary.totalCreated,
    'mis à jour': summary.totalUpdated,
    'ignorés (inchangés)': summary.totalSkipped,
    'écartés (invalides)': summary.totalErrors,
  });
  if (summary.errors.length) {
    console.log('Motifs de rejet (3 premiers) :');
    for (const e of summary.errors.slice(0, 3)) console.log(`  • ${e.externalId} → ${e.reason}`);
  }

  console.log('\n─── BIENS EN BASE ───');
  const rows = await withTenant(
    sql,
    AGENCY_ID,
    (tx) => tx<
      {
        external_id: string;
        property_type: string;
        address_city: string;
        ciel: string | null;
        tags: string | null;
      }[]
    >`
    SELECT external_id, property_type, address_city,
           clear_sky_pct_year || ' %' AS ciel,
           array_to_string(tags_lifestyle[1:3], ', ') AS tags
    FROM properties ORDER BY first_seen_at DESC LIMIT 10
  `,
  );
  console.log('(colonnes « ciel » et « tags » = enrichissement SIMULÉ — cf. docs/A_REVOIR.md)');
  console.table(rows);

  const [total] = await withTenant(
    sql,
    AGENCY_ID,
    (tx) => tx<{ n: number }[]>`
    SELECT count(*)::int AS n FROM properties
  `,
  );
  console.log(`Total en base pour ce tenant : ${total?.n ?? 0}`);
  console.log('\n💡 Relancez `pnpm ingest:demo` : tout doit passer en « ignorés ».');

  await sql.end({ timeout: 5 });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\n❌ Échec : ${message}`);
  if (message.includes('ECONNREFUSED')) {
    console.error('   Postgres est-il démarré ? → pnpm docker:up');
  }
  process.exitCode = 1;
});
