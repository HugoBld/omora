import postgres from 'postgres';
import type { DbClient } from './client.js';

/**
 * Exécute `fn` dans le contexte tenant d'une agence, soumis au Row Level Security.
 *
 * Ouvre une transaction, y bascule sur le rôle applicatif `app_tenant` (non
 * privilégié, donc soumis aux policies RLS) et fixe l'agence courante. Toutes
 * les requêtes de `fn` ne voient et n'écrivent alors QUE les données de cette
 * agence — le RLS (migration 002) le garantit au niveau de PostgreSQL, même si
 * une requête oublie son filtre `agency_id`.
 *
 * C'est le point d'entrée standard de toute opération tenant (ingestion
 * aujourd'hui, recherche demain).
 *
 * Note V1 : `app_tenant` est NOLOGIN ; l'app se connecte avec le rôle
 * propriétaire et bascule via SET LOCAL ROLE. En prod on utilisera un rôle de
 * connexion dédié.
 */
export function withTenant<T>(
  sql: DbClient,
  agencyId: string,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    // SET LOCAL / is_local=true : portée limitée à la transaction, réinitialisés
    // automatiquement au COMMIT (aucune fuite de contexte entre requêtes du pool).
    await tx`SET LOCAL ROLE app_tenant`;
    await tx`SELECT set_config('app.current_agency_id', ${agencyId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}
