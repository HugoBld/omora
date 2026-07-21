import { describe, expect, it } from 'vitest';
import { haversineMeters } from './distance.js';

describe('haversineMeters', () => {
  it('retourne 0 pour deux points identiques', () => {
    const p = { lat: 44.8378, lng: -0.5792 };
    expect(haversineMeters(p, p)).toBe(0);
  });

  it('mesure une distance connue (Bordeaux → Paris ≈ 500 km)', () => {
    const bordeaux = { lat: 44.8378, lng: -0.5792 };
    const paris = { lat: 48.8566, lng: 2.3522 };
    const km = haversineMeters(bordeaux, paris) / 1000;
    expect(km).toBeGreaterThan(495);
    expect(km).toBeLessThan(505);
  });

  it('reste précis à l’échelle du quartier (~1,1 km pour 0,01° de latitude)', () => {
    const a = { lat: 44.8378, lng: -0.5792 };
    const b = { lat: 44.8478, lng: -0.5792 };
    expect(haversineMeters(a, b)).toBeGreaterThan(1100);
    expect(haversineMeters(a, b)).toBeLessThan(1120);
  });

  it('est symétrique', () => {
    const a = { lat: 44.8378, lng: -0.5792 };
    const b = { lat: 43.6047, lng: 1.4442 };
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });

  it('gère la traversée du méridien de Greenwich', () => {
    const west = { lat: 48.8566, lng: -0.5 };
    const east = { lat: 48.8566, lng: 0.5 };
    const km = haversineMeters(west, east) / 1000;
    expect(km).toBeGreaterThan(70);
    expect(km).toBeLessThan(75);
  });
});
