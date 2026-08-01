import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { fetchClearSkyPercent, OpenMeteoError } from './open-meteo.js';

const ENDPOINT = 'https://meteo.test/v1/archive';
const BORDEAUX = { lat: 44.8378, lng: -0.5792 };

/** Réponse d'archive avec une couverture nuageuse quotidienne donnée. */
function archiveWith(cloudCover: (number | null)[]) {
  return HttpResponse.json({ daily: { cloud_cover_mean: cloudCover } });
}

const server = setupServer(http.get(ENDPOINT, () => archiveWith([50, 60, 40])));

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('fetchClearSkyPercent', () => {
  it('retourne l’inverse de la couverture nuageuse moyenne', async () => {
    // Moyenne des nuages = 50 % → ciel dégagé = 50 %.
    server.use(http.get(ENDPOINT, () => archiveWith([40, 50, 60])));
    expect(await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).toBe(50);
  });

  it('donne 100 % pour un ciel toujours dégagé, 0 % pour toujours couvert', async () => {
    server.use(http.get(ENDPOINT, () => archiveWith([0, 0, 0])));
    expect(await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).toBe(100);

    server.use(http.get(ENDPOINT, () => archiveWith([100, 100])));
    expect(await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).toBe(0);
  });

  it('ignore les jours sans mesure plutôt que de fausser la moyenne', async () => {
    server.use(http.get(ENDPOINT, () => archiveWith([40, null, 60, null])));
    expect(await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).toBe(50);
  });

  it('arrondit au dixième', async () => {
    server.use(http.get(ENDPOINT, () => archiveWith([55.34, 55.34, 55.34])));
    expect(await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).toBe(44.7);
  });

  it('interroge la dernière année complète et la moyenne quotidienne', async () => {
    let seen: URL | undefined;
    server.use(
      http.get(ENDPOINT, ({ request }) => {
        seen = new URL(request.url);
        return archiveWith([50]);
      }),
    );
    await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT });

    // Année en cours exclue : une moyenne sur quelques mois serait trompeuse
    // et rendrait deux biens ingérés à des dates différentes incomparables.
    const expectedYear = new Date().getUTCFullYear() - 1;
    expect(seen?.searchParams.get('start_date')).toBe(`${expectedYear}-01-01`);
    expect(seen?.searchParams.get('end_date')).toBe(`${expectedYear}-12-31`);
    expect(seen?.searchParams.get('daily')).toBe('cloud_cover_mean');
    expect(seen?.searchParams.get('latitude')).toBe('44.8378');
  });

  it('accepte une année imposée', async () => {
    let seen: URL | undefined;
    server.use(
      http.get(ENDPOINT, ({ request }) => {
        seen = new URL(request.url);
        return archiveWith([50]);
      }),
    );
    await fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT, year: 2023 });
    expect(seen?.searchParams.get('start_date')).toBe('2023-01-01');
  });
});

describe('fetchClearSkyPercent — échecs', () => {
  it('lève une OpenMeteoError sur erreur HTTP', async () => {
    server.use(http.get(ENDPOINT, () => new HttpResponse(null, { status: 503 })));
    await expect(fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).rejects.toBeInstanceOf(
      OpenMeteoError,
    );
  });

  it('lève une erreur quand l’API signale un problème dans le corps', async () => {
    server.use(
      http.get(ENDPOINT, () =>
        HttpResponse.json({ error: true, reason: 'Latitude must be in range' }),
      ),
    );
    await expect(fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).rejects.toThrow(
      /Latitude/,
    );
  });

  it('lève une erreur si aucune donnée exploitable', async () => {
    server.use(http.get(ENDPOINT, () => archiveWith([null, null])));
    await expect(fetchClearSkyPercent(BORDEAUX, { endpoint: ENDPOINT })).rejects.toThrow(
      /Aucune donnée/,
    );
  });
});
