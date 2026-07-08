import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbClient } from './client.js';

/**
 * Dossier des migrations SQL versionnées, à la racine du repo.
 * Résolu depuis l'emplacement de ce fichier (packages/db/src) → racine.
 */
const DEFAULT_MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../infrastructure/migrations', import.meta.url),
);

/**
 * Applique les migrations SQL non encore exécutées, dans l'ordre alphabétique
 * des fichiers (001_, 002_, ...).
 *
 * - Idempotent : chaque fichier appliqué est enregistré dans `schema_migrations`.
 *   Un fichier déjà présent est ignoré → relancer `migrate()` ne fait rien.
 * - Atomique : chaque migration s'exécute dans une transaction. Si elle échoue
 *   en cours de route, elle est annulée entièrement (rien de partiel en base).
 *
 * @returns la liste des fichiers effectivement appliqués lors de cet appel.
 */
export async function migrate(
  sql: DbClient,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  // Table de suivi (créée au premier run, puis inerte).
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

  const alreadyApplied = await sql<{ filename: string }[]>`SELECT filename FROM schema_migrations`;
  const appliedSet = new Set(alreadyApplied.map((row) => row.filename));

  const applied: string[] = [];
  for (const filename of files) {
    if (appliedSet.has(filename)) continue;

    const content = await readFile(join(migrationsDir, filename), 'utf8');
    await sql.begin(async (tx) => {
      // `unsafe` = protocole simple : autorise un fichier multi-instructions
      // (CREATE TABLE, fonctions $$...$$, triggers). Pas de valeur interpolée ici.
      await tx.unsafe(content);
      await tx`INSERT INTO schema_migrations (filename) VALUES (${filename})`;
    });
    applied.push(filename);
  }

  return applied;
}
