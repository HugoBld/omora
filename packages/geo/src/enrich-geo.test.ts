import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { enrichGeo } from './enrich-geo.js';

const OVERPASS = 'https://overpass.test/api/interpreter';
const METEO = 'https://meteo.test/v1/archive';
const GEORISQUES = 'https://georisques.test/api/v1';
const BORDEAUX = { lat: 44.8378, lng: -0.5792 };

const options = {
  overpass: { endpoint: OVERPASS },
  openMeteo: { endpoint: METEO },
  georisques: { endpoint: GEORISQUES },
};

/** Les trois sources répondent normalement. */
const handlers = [
  http.post(OVERPASS, () =>
    HttpResponse.json({
      elements: [
        { type: 'node', lat: 44.84, lon: -0.579, tags: { amenity: 'pharmacy' } },
        { type: 'way', center: { lat: 44.839, lon: -0.582 }, tags: { amenity: 'school' } },
      ],
    }),
  ),
  http.get(METEO, () => HttpResponse.json({ daily: { cloud_cover_mean: [40, 60] } })),
  http.get(`${GEORISQUES}/gaspar/risques`, () =>
    HttpResponse.json({
      data: [{ risques_detail: [{ libelle_risque_long: 'Inondation' }] }],
    }),
  ),
  http.get(`${GEORISQUES}/zonage_sismique`, () =>
    HttpResponse.json({ data: [{ code_zone: '2' }] }),
  ),
];

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('enrichGeo — nominal', () => {
  it('assemble les données des trois sources', async () => {
    const { data, failures } = await enrichGeo(BORDEAUX, options);

    expect(failures).toEqual([]);
    expect(data.distPharmacyM).toBeGreaterThan(0);
    expect(data.distSchoolPrimaryM).toBeGreaterThan(0);
    expect(data.clearSkyPctYear).toBe(50);
    expect(data.riskFlood).toBe(true);
    expect(data.riskSeismic).toBe(2);
  });

  it('interroge les trois sources en parallèle, pas l’une après l’autre', async () => {
    const delay = 120;
    server.use(
      http.post(OVERPASS, async () => {
        await new Promise((r) => setTimeout(r, delay));
        return HttpResponse.json({ elements: [] });
      }),
      http.get(METEO, async () => {
        await new Promise((r) => setTimeout(r, delay));
        return HttpResponse.json({ daily: { cloud_cover_mean: [50] } });
      }),
    );

    const started = Date.now();
    await enrichGeo(BORDEAUX, options);
    const elapsed = Date.now() - started;

    // En séquentiel il faudrait ≥ 240 ms ; en parallèle, ~120 ms.
    expect(elapsed).toBeLessThan(delay * 2);
  });
});

describe('enrichGeo — dégradation gracieuse', () => {
  it('conserve les autres sources quand Overpass tombe', async () => {
    server.use(http.post(OVERPASS, () => new HttpResponse(null, { status: 429 })));

    const { data, failures } = await enrichGeo(BORDEAUX, options);

    // Une école manquante vaut mieux qu'un bien absent du catalogue.
    expect(data.clearSkyPctYear).toBe(50);
    expect(data.riskFlood).toBe(true);
    expect(data.distPharmacyM).toBeUndefined();
    expect(failures).toHaveLength(1);
    expect(failures[0]?.source).toBe('overpass');
    expect(failures[0]?.reason).toContain('429');
  });

  it('signale chaque source tombée séparément', async () => {
    server.use(
      http.get(METEO, () => new HttpResponse(null, { status: 500 })),
      http.get(`${GEORISQUES}/zonage_sismique`, () => new HttpResponse(null, { status: 502 })),
    );

    const { data, failures } = await enrichGeo(BORDEAUX, options);

    expect(failures.map((f) => f.source).sort()).toEqual(['georisques', 'open-meteo']);
    expect(data.distPharmacyM).toBeGreaterThan(0); // Overpass a répondu
  });

  it('ne lève jamais d’exception, même si les trois sources tombent', async () => {
    server.use(
      http.post(OVERPASS, () => new HttpResponse(null, { status: 500 })),
      http.get(METEO, () => new HttpResponse(null, { status: 500 })),
      http.get(`${GEORISQUES}/gaspar/risques`, () => new HttpResponse(null, { status: 500 })),
      http.get(`${GEORISQUES}/zonage_sismique`, () => new HttpResponse(null, { status: 500 })),
    );

    const { data, failures } = await enrichGeo(BORDEAUX, options);

    expect(data).toEqual({});
    expect(failures).toHaveLength(3);
  });

  it('retourne les motifs d’échec plutôt que de les journaliser', async () => {
    server.use(http.post(OVERPASS, () => new HttpResponse(null, { status: 418 })));

    const { failures } = await enrichGeo(BORDEAUX, options);

    // L'appelant a le contexte (agence, bien) pour produire un log exploitable.
    expect(failures[0]?.reason).toContain('418');
  });
});
