import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizedPropertySchema, type RawPropertyPayload } from '@immo/core';
import { WordPressApiAdapter, parseCityAndZip, stripHtml } from './wordpress.adapter.js';
import type { WordPressSourceConfig } from './config.js';

function loadFixture(name: string): unknown {
  const path = fileURLToPath(new URL(`../../../test/fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

const achat = loadFixture('wordpress-immo-reseau-achat.json');
const location = loadFixture('wordpress-immo-reseau-location.json');

const achatConfig: WordPressSourceConfig = {
  transactionType: 'sale',
  propertyTypeClassPrefix: 'categories-achats-',
};
const locationConfig: WordPressSourceConfig = {
  transactionType: 'rental',
  propertyTypeClassPrefix: 'categories-locations-',
};

function wrap(rawData: unknown, externalId = ''): RawPropertyPayload {
  return {
    sourceType: 'wordpress_api',
    sourceId: 'source-1',
    agencyId: 'agency-1',
    externalId,
    rawData,
    receivedAt: new Date('2026-07-08'),
  };
}

describe('WordPressApiAdapter.normalize — fixtures réelles immo-reseau', () => {
  it('achat : transaction, type, ville/CP, titre, description, photo', () => {
    const p = new WordPressApiAdapter(achatConfig).normalize(wrap(achat));

    expect(p.transactionType).toBe('sale');
    expect(p.propertyType).toBe('house'); // taxonomie categories-achats-maison
    expect(p.addressCity).toBe('JAUDRAIS');
    expect(p.addressZipcode).toBe('28250');
    expect(p.addressDepartment).toBe('28');
    expect(p.title).toContain('Maison');
    expect(p.description).toBeTruthy();
    expect(p.description).not.toContain('<'); // HTML retiré
    expect(p.photos).toHaveLength(1);
    expect(p.photos[0]?.url).toMatch(/^https?:\/\//);
    expect(p.status).toBe('active');
    // Champs structurés non exposés → absents/défauts (récupérés en E2 ou enrichissement)
    expect(p.price).toBeUndefined();
    expect(p.priceOnRequest).toBe(false);
  });

  it('location : transaction rental, type apartment (studio → appartement)', () => {
    const p = new WordPressApiAdapter(locationConfig).normalize(wrap(location));

    expect(p.transactionType).toBe('rental');
    expect(p.propertyType).toBe('apartment');
    expect(p.addressCity).toBe('GONFARON');
    expect(p.addressZipcode).toBe('83590');
  });

  it('la sortie normalisée est valide au regard du schéma Zod', () => {
    const achatP = new WordPressApiAdapter(achatConfig).normalize(wrap(achat));
    const locP = new WordPressApiAdapter(locationConfig).normalize(wrap(location));

    expect(normalizedPropertySchema.safeParse(achatP).success).toBe(true);
    expect(normalizedPropertySchema.safeParse(locP).success).toBe(true);
  });
});

describe('WordPressApiAdapter — site « riche » via field_mapping (même code, autre config)', () => {
  const structured = loadFixture('wordpress-acf-structured.json');

  const structuredConfig: WordPressSourceConfig = {
    transactionType: 'sale',
    propertyTypeClassPrefix: 'categories-property-',
    metaSource: 'acf',
    fieldMapping: {
      price: 'property_price',
      areaLiving: 'property_size',
      areaLand: 'land_size',
      roomsBedrooms: 'property_bedrooms',
      roomsBathrooms: 'property_bathrooms',
      floorNumber: 'property_floor',
      constructionYear: 'build_year',
      hasPool: 'has_pool',
      hasGarden: 'has_garden',
      hasGarage: 'has_garage',
      hasElevator: 'elevator',
      dpeEnergyClass: 'dpe_class',
      dpeEnergyValue: 'dpe_value',
      orientation: 'orientation',
      locationLat: 'geo.lat',
      locationLng: 'geo.lng',
      addressCity: 'city',
      addressZipcode: 'zipcode',
    },
  };

  it('récupère les champs structurés que l’API pauvre ne donnait pas', () => {
    const p = new WordPressApiAdapter(structuredConfig).normalize(wrap(structured));

    expect(p.price).toBe(1250000);
    expect(p.areaLiving).toBe(220);
    expect(p.areaLand).toBe(1200);
    expect(p.roomsBedrooms).toBe(5);
    expect(p.roomsBathrooms).toBe(3);
    expect(p.floorNumber).toBe(0);
    expect(p.constructionYear).toBe(2008);
    expect(p.hasPool).toBe(true);
    expect(p.hasGarden).toBe(true);
    expect(p.hasGarage).toBe(false);
    expect(p.hasElevator).toBe(false);
    expect(p.dpeEnergyClass).toBe('C');
    expect(p.dpeEnergyValue).toBe(145.5);
    expect(p.orientation).toEqual(['south', 'west']);
    expect(p.locationLat).toBeCloseTo(43.5528);
    expect(p.locationLng).toBeCloseTo(7.0174);
  });

  it('un champ mappé l’emporte sur l’heuristique du titre', () => {
    const p = new WordPressApiAdapter(structuredConfig).normalize(wrap(structured));
    // Le titre donnerait « CANNES » ; le champ ACF dit « Cannes ».
    expect(p.addressCity).toBe('Cannes');
    expect(p.addressZipcode).toBe('06400');
  });

  it('la sortie reste valide au regard du schéma Zod', () => {
    const p = new WordPressApiAdapter(structuredConfig).normalize(wrap(structured));
    expect(normalizedPropertySchema.safeParse(p).success).toBe(true);
  });

  it('le même adaptateur sans fieldMapping ignore simplement les champs structurés', () => {
    const p = new WordPressApiAdapter({
      transactionType: 'sale',
      propertyTypeClassPrefix: 'categories-property-',
    }).normalize(wrap(structured));

    expect(p.price).toBeUndefined();
    expect(p.addressCity).toBe('CANNES'); // retombe sur le titre
  });
});

describe('WordPressApiAdapter.computeHash', () => {
  const adapter = new WordPressApiAdapter(achatConfig);

  it('est idempotent : même payload → même hash', () => {
    expect(adapter.computeHash(wrap(achat))).toBe(adapter.computeHash(wrap(achat)));
  });

  it('change quand le champ `modified` change', () => {
    const before = adapter.computeHash(wrap(achat));
    const modified = { ...(achat as Record<string, unknown>), modified: '2099-01-01T00:00:00' };
    expect(adapter.computeHash(wrap(modified))).not.toBe(before);
  });
});

describe('WordPressApiAdapter.extractExternalIds', () => {
  it('retourne les id d’un lot', () => {
    const ids = new WordPressApiAdapter(achatConfig).extractExternalIds([achat, location]);
    expect(ids).toEqual(['6619780', '6619701']);
  });
});

describe('robustesse — données incomplètes', () => {
  it('ne plante pas sur un payload vide et retombe sur des valeurs sûres', () => {
    const p = new WordPressApiAdapter(achatConfig).normalize(wrap({}));
    expect(p.propertyType).toBe('other');
    expect(p.addressCity).toBe('');
    expect(p.transactionType).toBe('sale');
    expect(p.photos).toEqual([]);
  });
});

describe('parseCityAndZip', () => {
  it('extrait ville et code postal d’un titre standard', () => {
    expect(parseCityAndZip('Maison à JAUDRAIS (28250)')).toEqual({
      city: 'JAUDRAIS',
      zipcode: '28250',
    });
  });

  it('gère un nom de ville composé', () => {
    expect(parseCityAndZip('Maison de caractère à LA FERTE BERNARD (72400)')).toEqual({
      city: 'LA FERTE BERNARD',
      zipcode: '72400',
    });
  });

  it('retourne une ville vide si le format ne correspond pas', () => {
    expect(parseCityAndZip('Un titre sans format').city).toBe('');
  });
});

describe('stripHtml', () => {
  it('retire les balises et décode les entités courantes', () => {
    expect(stripHtml('<p>Maison&nbsp;d&rsquo;architecte<br />lumineuse</p>')).toBe(
      'Maison d’architecte lumineuse',
    );
  });

  it('gère une balise incomplète en fin (contenu tronqué)', () => {
    expect(stripHtml('<p>Texte tronqué<')).toBe('Texte tronqué');
  });
});
