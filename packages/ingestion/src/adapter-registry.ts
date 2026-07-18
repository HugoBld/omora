import type { SourceAdapter, SourceType } from '@immo/core';

/**
 * Registre des adaptateurs de sources.
 * Ajouter une source = créer une classe `SourceAdapter` + l'enregistrer ici.
 * Le schéma DB et le pipeline ne changent JAMAIS.
 */
export class SourceAdapterRegistry {
  private readonly adapters = new Map<SourceType, SourceAdapter>();

  /**
   * Enregistre un adaptateur pour son type de source.
   * Un second enregistrement pour le même type REMPLACE le précédent (utile en
   * test pour substituer un adaptateur factice).
   */
  register(adapter: SourceAdapter): void {
    this.adapters.set(adapter.sourceType, adapter);
  }

  /**
   * Retourne l'adaptateur d'un type de source.
   * @throws si aucun adaptateur n'est enregistré : c'est une erreur de
   * configuration (source déclarée en base sans code correspondant), qui doit
   * échouer bruyamment au démarrage plutôt que silencieusement à l'ingestion.
   */
  get(sourceType: SourceType): SourceAdapter {
    const adapter = this.adapters.get(sourceType);
    if (!adapter) {
      throw new Error(`No adapter registered for source type: ${sourceType}`);
    }
    return adapter;
  }

  /** Indique si un type de source est supporté, sans lever d'erreur. */
  has(sourceType: SourceType): boolean {
    return this.adapters.has(sourceType);
  }

  /** Types de sources actuellement supportés (diagnostic / back-office). */
  listRegistered(): SourceType[] {
    return [...this.adapters.keys()];
  }
}
