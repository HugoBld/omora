import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { buildQuery, fetchPoiDistances, OverpassError } from './overpass.js';
import { POI_CATEGORIES } from './poi-categories.js';

const ENDPOINT = 'https://overpass.test/api/interpreter';
/** Coordonnées du centre de Bordeaux : celles ayant servi à capturer la fixture. */
const BORDEAUX = { lat: 44.8378, lng: -0.5792 };

interface OverpassFixture {
  elements: OverpassFixtureElement[];
}

const fixture = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../test/fixtures/overpass-bordeaux.json', import.meta.url)),
    'utf8',
  ),
) as OverpassFixture;

const server = setupServer(http.post(ENDPOINT, () => HttpResponse.json(fixture)));

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('buildQuery', () => {
  it('couvre toutes les catégories déclarées, avec leurs rayons', () => {
    const query = buildQuery(BORDEAUX);
    for (const category of POI_CATEGORIES) {
      expect(query).toContain(category.osmFilter);
      expect(query).toContain(`around:${category.radiusM},`);
    }
  });

  it('interroge nœuds, chemins et relations et demande centroïdes + tags', () => {
    const query = buildQuery(BORDEAUX);
    // `nwr` : une école est souvent un polygone, pas un point.
    expect(query).toContain('nwr(');
    // `center` donne le centroïde des polygones, `tags` permet de les reclasser.
    expect(query).toContain('out center tags;');
  });

  it('insère les coordonnées du bien', () => {
    expect(buildQuery(BORDEAUX)).toContain('44.8378,-0.5792');
  });
});

describe('fetchPoiDistances — fixture Overpass réelle (Bordeaux)', () => {
  it('calcule les distances aux catégories présentes', async () => {
    const distances = await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT });

    // La fixture contient des pharmacies (nœuds) et des écoles (polygones).
    expect(distances.distPharmacyM).toBeGreaterThan(0);
    expect(distances.distSchoolPrimaryM).toBeGreaterThan(0);
  });

  it('retient le point d’intérêt le PLUS PROCHE de chaque catégorie', async () => {
    const distances = await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT });

    // Distance minimale recalculée à la main depuis la fixture.
    const pharmacies = fixture.elements.filter((e) => e.tags.amenity === 'pharmacy');
    const closest = Math.min(...pharmacies.map((e) => straightLineM(BORDEAUX, coordsOf(e))));

    expect(distances.distPharmacyM).toBe(Math.round(closest));
  });

  it('gère les polygones (way/relation) via leur centroïde', async () => {
    // Les écoles de la fixture n'existent QUE sous forme de chemins avec `center` :
    // les ignorer ferait disparaître la distance à l'école.
    const distances = await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT });
    expect(distances.distSchoolPrimaryM).toBeDefined();
  });

  it('omet les catégories sans résultat plutôt que de renvoyer 0', async () => {
    const distances = await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT });
    // Aucun tram dans la fixture → champ absent, pas une distance nulle trompeuse.
    expect(distances.distTramM).toBeUndefined();
  });

  it('retourne un objet vide si Overpass ne trouve rien', async () => {
    server.use(http.post(ENDPOINT, () => HttpResponse.json({ elements: [] })));
    expect(await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT })).toEqual({});
  });

  it('ignore les éléments dépourvus de coordonnées', async () => {
    server.use(
      http.post(ENDPOINT, () =>
        HttpResponse.json({ elements: [{ type: 'way', id: 1, tags: { amenity: 'school' } }] }),
      ),
    );
    expect(await fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT })).toEqual({});
  });
});

describe('fetchPoiDistances — échecs', () => {
  it('lève une OverpassError sur réponse HTTP en erreur', async () => {
    server.use(http.post(ENDPOINT, () => new HttpResponse(null, { status: 429 })));

    await expect(fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT })).rejects.toBeInstanceOf(
      OverpassError,
    );
  });

  it('expose le code HTTP pour le diagnostic', async () => {
    server.use(http.post(ENDPOINT, () => new HttpResponse(null, { status: 504 })));

    await expect(fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT })).rejects.toMatchObject({
      status: 504,
    });
  });

  it('échoue si le délai est dépassé (le repli est géré par l’orchestrateur)', async () => {
    server.use(
      http.post(ENDPOINT, async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return HttpResponse.json(fixture);
      }),
    );

    await expect(
      fetchPoiDistances(BORDEAUX, { endpoint: ENDPOINT, timeoutMs: 20 }),
    ).rejects.toThrow();
  });
});

// ── Aides de test : recalcul indépendant de l'implémentation ──────────────────

interface OverpassFixtureElement {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags: Record<string, string>;
}

function coordsOf(e: OverpassFixtureElement): { lat: number; lng: number } {
  return e.lat !== undefined && e.lon !== undefined
    ? { lat: e.lat, lng: e.lon }
    : { lat: e.center?.lat ?? 0, lng: e.center?.lon ?? 0 };
}

/** Haversine réécrite dans le test, pour ne pas valider le code par lui-même. */
function straightLineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
