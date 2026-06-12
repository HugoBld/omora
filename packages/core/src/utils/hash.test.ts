import { describe, expect, it } from 'vitest';
import { computeSourceHash, stableStringify } from './hash.js';

describe('stableStringify', () => {
  it('produit la même chaîne quel que soit l’ordre des clés', () => {
    const a = { price: 350000, city: 'Bordeaux', rooms: 5 };
    const b = { rooms: 5, price: 350000, city: 'Bordeaux' };
    expect(stableStringify(a)).toBe(stableStringify(b));
  });

  it('trie aussi les clés des objets imbriqués', () => {
    const a = { meta: { surface: 120, dpe: 'C' }, id: 1 };
    const b = { id: 1, meta: { dpe: 'C', surface: 120 } };
    expect(stableStringify(a)).toBe(stableStringify(b));
  });

  it('préserve l’ordre des tableaux (l’ordre des photos est significatif)', () => {
    const a = { photos: ['1.jpg', '2.jpg'] };
    const b = { photos: ['2.jpg', '1.jpg'] };
    expect(stableStringify(a)).not.toBe(stableStringify(b));
  });

  it('gère les valeurs primitives et null', () => {
    expect(stableStringify(null)).toBe('null');
    expect(stableStringify(42)).toBe('42');
    expect(stableStringify('test')).toBe('"test"');
  });
});

describe('computeSourceHash', () => {
  it('est idempotent : même payload → même hash', () => {
    const payload = { id: 123, title: 'Maison Bordeaux', price: 350000 };
    expect(computeSourceHash(payload)).toBe(computeSourceHash(payload));
  });

  it('est insensible à l’ordre des clés du payload', () => {
    expect(computeSourceHash({ a: 1, b: 2 })).toBe(computeSourceHash({ b: 2, a: 1 }));
  });

  it('change dès qu’une valeur change', () => {
    expect(computeSourceHash({ price: 350000 })).not.toBe(computeSourceHash({ price: 351000 }));
  });

  it('retourne un MD5 hexadécimal de 32 caractères', () => {
    expect(computeSourceHash({ id: 1 })).toMatch(/^[a-f0-9]{32}$/);
  });
});
