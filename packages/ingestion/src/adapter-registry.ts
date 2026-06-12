import type { SourceAdapter, SourceType } from '@immo/core';

/**
 * Registre des adaptateurs de sources.
 * Ajouter une source = créer une classe `SourceAdapter` + l'enregistrer ici.
 * Le schéma DB et le pipeline ne changent JAMAIS.
 */
export class SourceAdapterRegistry {
  private readonly adapters = new Map<SourceType, SourceAdapter>();

  register(adapter: SourceAdapter): void {
    this.adapters.set(adapter.sourceType, adapter);
  }

  get(sourceType: SourceType): SourceAdapter {
    const adapter = this.adapters.get(sourceType);
    if (!adapter) {
      throw new Error(`No adapter registered for source type: ${sourceType}`);
    }
    return adapter;
  }

  has(sourceType: SourceType): boolean {
    return this.adapters.has(sourceType);
  }

  listRegistered(): SourceType[] {
    return [...this.adapters.keys()];
  }
}
