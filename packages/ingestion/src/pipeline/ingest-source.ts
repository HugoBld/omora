import { normalizedPropertySchema, type RawPropertyPayload, type SourceAdapter } from '@immo/core';
import {
  getExistingHashes,
  updateEnrichment,
  upsertProperty,
  withTenant,
  type DbClient,
} from '@immo/db';
import { consoleLogger, type Logger } from '../logger.js';
import type { Enricher } from '../enrichment/enricher.js';

/**
 * Bilan d'un sync. Les champs correspondent aux colonnes de `ingestion_logs`,
 * pour que la persistance du bilan soit une simple recopie.
 */
export interface IngestionSummary {
  /** Biens reçus de la source. */
  totalReceived: number;
  /** Nouveaux biens insérés. */
  totalCreated: number;
  /** Biens existants dont le contenu a changé. */
  totalUpdated: number;
  /** Biens inchangés (hash identique) — aucun traitement effectué. */
  totalSkipped: number;
  /** Biens écartés (données invalides ou erreur) — les autres continuent. */
  totalErrors: number;
  /** Détail des rejets, pour diagnostic côté opérateur. */
  errors: { externalId: string; reason: string }[];
}

export interface IngestSourceParams {
  sql: DbClient;
  /** Tenant propriétaire des biens ingérés. */
  agencyId: string;
  /** Source d'ingestion (clé de déduplication avec external_id). */
  sourceId: string;
  /** Adaptateur configuré pour cette source. */
  adapter: SourceAdapter;
  /**
   * Pages de biens bruts. Injecté plutôt que construit ici : l'orchestrateur reste
   * indépendant du transport (HTTP, fichier, webhook) et donc testable sans réseau.
   */
  pages: AsyncIterable<unknown[]>;
  /**
   * Enrichissement à appliquer aux biens créés ou mis à jour. Optionnel : sans
   * lui, les biens sont ingérés bruts (utile en test). Un bien inchangé (gate
   * source_hash) n'est jamais ré-enrichi.
   */
  enricher?: Enricher;
  logger?: Logger;
}

/**
 * Orchestre un sync complet : récupération → gate `source_hash` → normalisation →
 * validation → écriture en base, page par page.
 *
 * Deux garanties structurantes :
 *
 * 1. **Aucun bien ne fait tomber le sync.** Chaque bien est traité isolément :
 *    données invalides ou erreur inattendue → il est compté en erreur, journalisé,
 *    et le traitement continue. Un catalogue avec 3 fiches sales s'ingère quand même.
 *
 * 2. **Rien n'est retraité inutilement.** Le hash du bien est comparé à celui
 *    connu AVANT tout traitement. Un bien inchangé est ignoré immédiatement —
 *    c'est ce qui économisera les appels géo et LLM quand l'enrichissement sera
 *    branché (~95 % des biens sur un sync quotidien).
 */
export async function ingestSource(params: IngestSourceParams): Promise<IngestionSummary> {
  const { sql, agencyId, sourceId, adapter, pages, enricher } = params;
  const logger = params.logger ?? consoleLogger;

  const summary: IngestionSummary = {
    totalReceived: 0,
    totalCreated: 0,
    totalUpdated: 0,
    totalSkipped: 0,
    totalErrors: 0,
    errors: [],
  };

  for await (const page of pages) {
    summary.totalReceived += page.length;

    // Une seule requête pour tout le lot : on récupère les hash déjà connus.
    const externalIds = adapter.extractExternalIds?.(page) ?? [];
    const knownHashes = await withTenant(sql, agencyId, (tx) =>
      getExistingHashes(tx, sourceId, externalIds),
    );

    for (const [index, item] of page.entries()) {
      const externalId = externalIds[index] ?? '';

      try {
        const raw: RawPropertyPayload = {
          sourceType: adapter.sourceType,
          sourceId,
          agencyId,
          externalId,
          rawData: item,
          receivedAt: new Date(),
        };

        // Le gate : contenu inchangé depuis le dernier sync → on ne fait rien.
        if (knownHashes.get(externalId) === adapter.computeHash(raw)) {
          summary.totalSkipped += 1;
          continue;
        }

        const parsed = normalizedPropertySchema.safeParse(adapter.normalize(raw));
        if (!parsed.success) {
          const reason = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || '(racine)'}: ${issue.message}`)
            .join(' | ');
          recordError(summary, logger, { agencyId, sourceId, externalId }, reason);
          continue;
        }

        // Une transaction par bien : en Postgres une requête en erreur avorte toute
        // la transaction — on isole donc chaque bien pour ne pas perdre ses voisins.
        const result = await withTenant(sql, agencyId, (tx) => upsertProperty(tx, parsed.data));
        if (result.status === 'created') summary.totalCreated += 1;
        else if (result.status === 'updated') summary.totalUpdated += 1;
        else summary.totalSkipped += 1;

        // Enrichissement des seuls biens nouveaux ou modifiés (un bien inchangé
        // est déjà enrichi). Fait HORS de la transaction d'upsert : l'enrichissement
        // réel appellera des API lentes, on ne tient pas une transaction ouverte.
        if (enricher && result.status !== 'unchanged') {
          try {
            const enrichment = await enricher.enrich(parsed.data);
            await withTenant(sql, agencyId, (tx) => updateEnrichment(tx, result.id, enrichment));
          } catch (error) {
            // Le bien est ingéré ; seul son enrichissement a échoué → on le signale
            // sans le perdre ni le compter en erreur (il est bien en base).
            const reason = error instanceof Error ? error.message : String(error);
            logger.warn({ agencyId, sourceId, externalId, reason }, 'enrichissement échoué');
          }
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        recordError(summary, logger, { agencyId, sourceId, externalId }, reason);
      }
    }
  }

  logger.info({ agencyId, sourceId, ...summary, errors: summary.errors.length }, 'sync terminé');
  return summary;
}

/** Comptabilise et journalise un bien écarté, sans interrompre le sync. */
function recordError(
  summary: IngestionSummary,
  logger: Logger,
  context: { agencyId: string; sourceId: string; externalId: string },
  reason: string,
): void {
  summary.totalErrors += 1;
  summary.errors.push({ externalId: context.externalId, reason });
  logger.warn({ ...context, reason }, 'bien ignoré');
}
