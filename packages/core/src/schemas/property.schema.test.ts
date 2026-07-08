import { describe, expect, it } from 'vitest';
import type { NormalizedProperty } from '../types/property.types.js';
import { normalizedPropertySchema, propertyPhotoSchema } from './property.schema.js';

/**
 * Construit un bien normalisé minimal mais valide (tous les champs requis présents).
 * Les tests partent de cette base et n'altèrent qu'un champ pour isoler chaque règle.
 */
function makeValidProperty(overrides: Partial<NormalizedProperty> = {}): NormalizedProperty {
  return {
    agencyId: 'agency-1',
    sourceId: 'source-1',
    externalId: 'ext-123',
    sourceHash: 'a'.repeat(32),
    propertyType: 'house',
    transactionType: 'sale',
    priceOnRequest: false,
    priceCurrency: 'EUR',
    priceIsNegociable: false,
    priceIncludesFees: true,
    addressCity: 'Bordeaux',
    addressCountryCode: 'FR',
    hasGarden: true,
    hasTerrace: false,
    hasBalcony: false,
    hasPool: false,
    hasGarage: true,
    hasParking: false,
    hasCellar: false,
    hasElevator: false,
    hasAirConditioning: false,
    hasFireplace: false,
    kitchenEquipped: true,
    riskFlood: false,
    isCoproperty: false,
    photos: [],
    status: 'active',
    ...overrides,
  };
}

describe('normalizedPropertySchema — bien valide', () => {
  it('accepte un bien minimal valide et renvoie des données typées', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.addressCity).toBe('Bordeaux');
      expect(result.data.propertyType).toBe('house');
    }
  });

  it('accepte un bien « prix sur demande » (price absent, priceOnRequest true)', () => {
    const result = normalizedPropertySchema.safeParse(
      makeValidProperty({ price: undefined, priceOnRequest: true }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.price).toBeUndefined();
      expect(result.data.priceOnRequest).toBe(true);
    }
  });

  it('accepte un bien complet réaliste (prix, surfaces, géo, DPE, photos, dates)', () => {
    const result = normalizedPropertySchema.safeParse(
      makeValidProperty({
        price: 350000,
        areaLiving: 120,
        roomsTotal: 5,
        roomsBedrooms: 3,
        locationLat: 44.8378,
        locationLng: -0.5792,
        locationPrecision: 'exact',
        constructionYear: 1998,
        condition: 'good',
        orientation: ['south', 'east'],
        dpeEnergyClass: 'C',
        dpeEnergyValue: 145,
        riskSeismic: 2,
        publishedAt: new Date('2026-01-15'),
        photos: [{ url: 'https://cdn.example.com/1.jpg', isMain: true, order: 0 }],
      }),
    );
    expect(result.success).toBe(true);
  });
});

describe('normalizedPropertySchema — contraintes métier', () => {
  it('rejette un prix négatif', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ price: -1000 }));
    expect(result.success).toBe(false);
  });

  it('rejette un prix à 0 (positif strict : "prix sur demande" doit être undefined)', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ price: 0 }));
    expect(result.success).toBe(false);
  });

  it('rejette une ville vide', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ addressCity: '' }));
    expect(result.success).toBe(false);
  });

  it('rejette un type de bien inconnu', () => {
    const result = normalizedPropertySchema.safeParse(
      // @ts-expect-error — valeur hors enum, justement testée à l'exécution
      makeValidProperty({ propertyType: 'chateau' }),
    );
    expect(result.success).toBe(false);
  });

  it('rejette une latitude hors bornes', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ locationLat: 200 }));
    expect(result.success).toBe(false);
  });

  it('rejette une devise qui ne fait pas 3 caractères', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ priceCurrency: 'EU' }));
    expect(result.success).toBe(false);
  });

  it('rejette un nombre de chambres négatif', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ roomsBedrooms: -1 }));
    expect(result.success).toBe(false);
  });

  it('rejette un nombre de chambres non entier', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ roomsBedrooms: 2.5 }));
    expect(result.success).toBe(false);
  });

  it('rejette une zone sismique hors plage 0-5', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ riskSeismic: 9 }));
    expect(result.success).toBe(false);
  });

  it('autorise un étage négatif (sous-sol)', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ floorNumber: -1 }));
    expect(result.success).toBe(true);
  });
});

describe('normalizedPropertySchema — champs requis manquants', () => {
  it('rejette un bien sans booléen d’équipement requis', () => {
    const bien = makeValidProperty();
    // @ts-expect-error — on retire volontairement un champ requis
    delete bien.hasGarden;
    expect(normalizedPropertySchema.safeParse(bien).success).toBe(false);
  });

  it('expose le détail des erreurs (issues) en cas d’échec', () => {
    const result = normalizedPropertySchema.safeParse(makeValidProperty({ addressCity: '' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThan(0);
      expect(result.error.issues[0]?.path).toContain('addressCity');
    }
  });
});

describe('propertyPhotoSchema', () => {
  it('accepte une photo valide', () => {
    const result = propertyPhotoSchema.safeParse({
      url: 'https://cdn.example.com/photo.jpg',
      isMain: true,
      order: 0,
    });
    expect(result.success).toBe(true);
  });

  it('rejette une URL de photo invalide', () => {
    const result = propertyPhotoSchema.safeParse({ url: 'pas-une-url', isMain: true, order: 0 });
    expect(result.success).toBe(false);
  });

  it('rejette un ordre négatif', () => {
    const result = propertyPhotoSchema.safeParse({
      url: 'https://cdn.example.com/photo.jpg',
      isMain: false,
      order: -1,
    });
    expect(result.success).toBe(false);
  });
});
