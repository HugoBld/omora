import { describe, expect, it } from 'vitest';
import type { NormalizedProperty, RawPropertyPayload, SourceAdapter } from '@immo/core';
import { SourceAdapterRegistry } from './adapter-registry.js';

function makeFakeAdapter(sourceType: SourceAdapter['sourceType']): SourceAdapter {
  return {
    sourceType,
    normalize(_raw: RawPropertyPayload): NormalizedProperty {
      throw new Error('not implemented in fake');
    },
    computeHash(_raw: RawPropertyPayload): string {
      return 'fake-hash';
    },
  };
}

describe('SourceAdapterRegistry', () => {
  it('retourne l’adaptateur enregistré pour son sourceType', () => {
    const registry = new SourceAdapterRegistry();
    const adapter = makeFakeAdapter('wordpress_api');
    registry.register(adapter);

    expect(registry.get('wordpress_api')).toBe(adapter);
  });

  it('lève une erreur explicite si aucun adaptateur ne correspond', () => {
    const registry = new SourceAdapterRegistry();

    expect(() => registry.get('wordpress_api')).toThrowError(
      'No adapter registered for source type: wordpress_api',
    );
  });

  it('has() reflète l’état du registre', () => {
    const registry = new SourceAdapterRegistry();
    expect(registry.has('manual')).toBe(false);

    registry.register(makeFakeAdapter('manual'));
    expect(registry.has('manual')).toBe(true);
  });

  it('listRegistered() liste tous les types enregistrés', () => {
    const registry = new SourceAdapterRegistry();
    registry.register(makeFakeAdapter('wordpress_api'));
    registry.register(makeFakeAdapter('proprio_csv'));

    expect(registry.listRegistered()).toEqual(['wordpress_api', 'proprio_csv']);
  });

  it('un ré-enregistrement remplace l’adaptateur existant', () => {
    const registry = new SourceAdapterRegistry();
    const first = makeFakeAdapter('wordpress_api');
    const second = makeFakeAdapter('wordpress_api');

    registry.register(first);
    registry.register(second);

    expect(registry.get('wordpress_api')).toBe(second);
    expect(registry.listRegistered()).toHaveLength(1);
  });
});
