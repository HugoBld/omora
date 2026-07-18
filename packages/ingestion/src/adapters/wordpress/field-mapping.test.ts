import { describe, expect, it } from 'vitest';
import { extractMappedFields } from './field-mapping.js';

describe('extractMappedFields — conversion des valeurs WordPress', () => {
  it('convertit les nombres au format français (espaces, €, virgule décimale)', () => {
    const out = extractMappedFields(
      { prix: '1 250 000 €', surface: '220', dpe: '145,5' },
      { price: 'prix', areaLiving: 'surface', dpeEnergyValue: 'dpe' },
    );
    expect(out.price).toBe(1250000);
    expect(out.areaLiving).toBe(220);
    expect(out.dpeEnergyValue).toBe(145.5);
  });

  it('gère le format anglais (virgule des milliers, point décimal)', () => {
    expect(extractMappedFields({ p: '1,250,000.50' }, { price: 'p' }).price).toBe(1250000.5);
  });

  it('déballe les meta WordPress enveloppées dans un tableau', () => {
    expect(extractMappedFields({ p: ['350000'] }, { price: 'p' }).price).toBe(350000);
  });

  it('convertit les booléens dans leurs écritures courantes', () => {
    const out = extractMappedFields(
      { a: '1', b: 'oui', c: 'yes', d: '0', e: 'non', f: true },
      {
        hasPool: 'a',
        hasGarden: 'b',
        hasGarage: 'c',
        hasCellar: 'd',
        hasElevator: 'e',
        hasTerrace: 'f',
      },
    );
    expect(out.hasPool).toBe(true);
    expect(out.hasGarden).toBe(true);
    expect(out.hasGarage).toBe(true);
    expect(out.hasCellar).toBe(false);
    expect(out.hasElevator).toBe(false);
    expect(out.hasTerrace).toBe(true);
  });

  it('normalise la classe DPE en majuscule et rejette les valeurs invalides', () => {
    expect(extractMappedFields({ d: 'c' }, { dpeEnergyClass: 'd' }).dpeEnergyClass).toBe('C');
    expect(extractMappedFields({ d: 'Z' }, { dpeEnergyClass: 'd' }).dpeEnergyClass).toBeUndefined();
  });

  it('accepte une liste en chaîne séparée par virgules', () => {
    expect(extractMappedFields({ o: 'south, west' }, { orientation: 'o' }).orientation).toEqual([
      'south',
      'west',
    ]);
  });

  it('résout les chemins pointés (champs ACF groupés)', () => {
    const out = extractMappedFields(
      { geo: { lat: '43.5528', lng: '7.0174' } },
      { locationLat: 'geo.lat', locationLng: 'geo.lng' },
    );
    expect(out.locationLat).toBe(43.5528);
    expect(out.locationLng).toBe(7.0174);
  });

  it('arrondit les entiers (une valeur décimale ne doit pas casser la validation)', () => {
    expect(extractMappedFields({ c: '3.4' }, { roomsBedrooms: 'c' }).roomsBedrooms).toBe(3);
  });

  it('autorise un étage négatif mais rejette un prix à 0', () => {
    expect(extractMappedFields({ e: '-1' }, { floorNumber: 'e' }).floorNumber).toBe(-1);
    expect(extractMappedFields({ p: '0' }, { price: 'p' }).price).toBeUndefined();
  });
});

describe('extractMappedFields — robustesse', () => {
  it('omet les champs absents, vides ou inconvertibles (jamais d’erreur)', () => {
    const out = extractMappedFields(
      { vide: '', nul: null, texte: 'à venir' },
      { price: 'vide', areaLiving: 'nul', roomsTotal: 'texte', hasPool: 'inexistant' },
    );
    expect(out).toEqual({});
  });

  it('ne renvoie rien si la source est vide (champs non exposés à l’API)', () => {
    expect(extractMappedFields({}, { price: 'property_price' })).toEqual({});
  });
});
