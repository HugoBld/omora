import { describe, expect, it } from 'vitest';
import type { NormalizedProperty } from '@immo/core';
import { SimulatedEnricher } from './simulated-enricher.js';

function makeProperty(overrides: Partial<NormalizedProperty> = {}): NormalizedProperty {
  return {
    agencyId: 'agency-1',
    sourceId: 'source-1',
    externalId: 'ext-1',
    sourceHash: 'hash-1',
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
    hasGarage: false,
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

const enricher = new SimulatedEnricher();

describe('SimulatedEnricher — déterminisme', () => {
  it('même bien → mêmes valeurs (indispensable pour des tests stables)', async () => {
    const a = await enricher.enrich(makeProperty());
    const b = await enricher.enrich(makeProperty());
    expect(a).toEqual(b);
  });

  it('varie d’un bien à l’autre (identité différente → autre graine)', async () => {
    const a = await enricher.enrich(makeProperty({ externalId: 'ext-1' }));
    const b = await enricher.enrich(makeProperty({ externalId: 'ext-2' }));
    expect(a).not.toEqual(b);
  });
});

describe('SimulatedEnricher — valeurs plausibles', () => {
  it('reste dans des plages réalistes', async () => {
    const e = await enricher.enrich(makeProperty());
    expect(e.clearSkyPctYear).toBeGreaterThanOrEqual(30);
    expect(e.clearSkyPctYear).toBeLessThanOrEqual(60);
    expect(e.riskSeismic).toBeGreaterThanOrEqual(1);
    expect(e.riskSeismic).toBeLessThanOrEqual(5);
    expect(e.walkabilityScore).toBeLessThanOrEqual(100);
    expect(e.distPharmacyM).toBeGreaterThan(0);
  });
});

describe('SimulatedEnricher — déductions cohérentes avec le bien', () => {
  it('déduit les tags des équipements réels', async () => {
    const e = await enricher.enrich(
      makeProperty({ propertyType: 'house', hasGarden: true, hasPool: true, roomsBedrooms: 4 }),
    );
    expect(e.tagsLifestyle).toEqual(expect.arrayContaining(['jardin', 'piscine', 'famille']));
  });

  it('cible le profil « family » pour une grande maison', async () => {
    const e = await enricher.enrich(makeProperty({ propertyType: 'house', roomsBedrooms: 4 }));
    expect(e.buyerProfiles).toContain('family');
  });

  it('marque investissement/investor pour une location', async () => {
    const e = await enricher.enrich(makeProperty({ transactionType: 'rental' }));
    expect(e.tagsLifestyle).toContain('investissement');
    expect(e.buyerProfiles).toContain('investor');
  });

  it('construit le texte d’embedding à partir des vrais champs', async () => {
    const e = await enricher.enrich(
      makeProperty({ title: 'Belle maison lumineuse', addressCity: 'Mérignac', areaLiving: 120 }),
    );
    expect(e.embeddingText).toContain('Mérignac');
    expect(e.embeddingText).toContain('Maison');
  });

  it('déduit un fort potentiel de rénovation pour un bien à rénover', async () => {
    const e = await enricher.enrich(makeProperty({ condition: 'renovation' }));
    expect(e.aiRenovationPotential).toBe('high');
  });
});
