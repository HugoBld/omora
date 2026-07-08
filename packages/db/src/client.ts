import postgres from 'postgres';

/**
 * Client Postgres du projet. On utilise `postgres.js` (pas d'ORM, pas de Prisma) :
 * les *tagged templates* protègent nativement contre l'injection SQL
 * (`sql`SELECT ... WHERE id = ${id}`` paramètre la valeur, jamais concaténée),
 * et le driver gère le schéma PostGIS / TEXT[] / JSONB que Prisma gère mal.
 */
export type DbClient = ReturnType<typeof postgres>;

type PostgresOptions = Parameters<typeof postgres>[1];

/**
 * Crée un client Postgres à partir d'une URL de connexion.
 *
 * Factory (et non singleton) : les tests d'intégration créent un client par
 * container jetable. En production, l'app garde son propre client unique.
 * En prod Supabase : toujours l'URL du pooler (port 6543), jamais 5432.
 */
export function createDbClient(
  connectionString: string | undefined = process.env.DATABASE_URL,
  options: PostgresOptions = {},
): DbClient {
  if (!connectionString) {
    throw new Error('DATABASE_URL manquant : impossible de créer le client Postgres.');
  }

  return postgres(connectionString, {
    // Les NOTICE Postgres (ex. « extension "postgis" already exists ») sont
    // silencieux par défaut ; un logger Pino structuré les remplacera plus tard.
    onnotice: () => undefined,
    ...options,
  });
}
