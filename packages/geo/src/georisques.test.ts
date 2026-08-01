import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { fetchNaturalRisks, GeorisquesError } from './georisques.js';

const BASE = 'https://georisques.test/api/v1';
const BORDEAUX = { lat: 44.8378, lng: -0.5792 };

/** Réponses calquées sur celles observées en production (Bordeaux). */
const bordeauxRisks = {
  data: [
    {
      code_insee: '33063',
      libelle_commune: 'BORDEAUX',
      risques_detail: [
        { num_risque: '11', libelle_risque_long: 'Inondation' },
        { num_risque: '12', libelle_risque_long: 'Mouvement de terrain' },
        { num_risque: '13', libelle_risque_long: 'Séisme' },
        { num_risque: '18', libelle_risque_long: 'Radon' },
        { num_risque: '21', libelle_risque_long: 'Risque industriel' },
      ],
    },
  ],
};

const server = setupServer(
  http.get(`${BASE}/gaspar/risques`, () => HttpResponse.json(bordeauxRisks)),
  http.get(`${BASE}/zonage_sismique`, () =>
    HttpResponse.json({ data: [{ code_zone: '2', zone_sismicite: '2 - FAIBLE' }] }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('fetchNaturalRisks', () => {
  it('détecte les risques d’une commune (cas réel Bordeaux)', async () => {
    const risks = await fetchNaturalRisks(BORDEAUX, { endpoint: BASE });

    expect(risks.riskFlood).toBe(true);
    expect(risks.riskIndustrial).toBe(true);
    expect(risks.riskRadon).toBe(true);
    expect(risks.riskSeismic).toBe(2);
  });

  it('renvoie false pour les risques absents, pas undefined', async () => {
    server.use(
      http.get(`${BASE}/gaspar/risques`, () =>
        HttpResponse.json({ data: [{ risques_detail: [] }] }),
      ),
    );
    const risks = await fetchNaturalRisks(BORDEAUX, { endpoint: BASE });

    // « Aucun risque recensé » est une information ; ce n'est pas « on ne sait pas ».
    expect(risks.riskFlood).toBe(false);
    expect(risks.riskIndustrial).toBe(false);
  });

  it('transmet la longitude AVANT la latitude (ordre attendu par l’API)', async () => {
    let seen: string | null = null;
    server.use(
      http.get(`${BASE}/gaspar/risques`, ({ request }) => {
        seen = new URL(request.url).searchParams.get('latlon');
        return HttpResponse.json(bordeauxRisks);
      }),
    );
    await fetchNaturalRisks(BORDEAUX, { endpoint: BASE });

    expect(seen).toBe('-0.5792,44.8378');
  });

  it('lit une zone sismique élevée (commune de montagne)', async () => {
    server.use(
      http.get(`${BASE}/zonage_sismique`, () => HttpResponse.json({ data: [{ code_zone: '4' }] })),
    );
    const risks = await fetchNaturalRisks({ lat: 45.9237, lng: 6.8694 }, { endpoint: BASE });
    expect(risks.riskSeismic).toBe(4);
  });

  it('ignore une zone sismique hors de l’échelle réglementaire 1-5', async () => {
    server.use(
      http.get(`${BASE}/zonage_sismique`, () => HttpResponse.json({ data: [{ code_zone: '9' }] })),
    );
    const risks = await fetchNaturalRisks(BORDEAUX, { endpoint: BASE });
    // Mieux vaut une donnée absente qu'une donnée fausse.
    expect(risks.riskSeismic).toBeUndefined();
  });

  it('tolère une commune sans zonage sismique renseigné', async () => {
    server.use(http.get(`${BASE}/zonage_sismique`, () => HttpResponse.json({ data: [] })));
    const risks = await fetchNaturalRisks(BORDEAUX, { endpoint: BASE });

    expect(risks.riskSeismic).toBeUndefined();
    expect(risks.riskFlood).toBe(true); // le reste reste exploitable
  });

  it('échoue si l’un des deux appels échoue', async () => {
    server.use(http.get(`${BASE}/zonage_sismique`, () => new HttpResponse(null, { status: 500 })));
    await expect(fetchNaturalRisks(BORDEAUX, { endpoint: BASE })).rejects.toBeInstanceOf(
      GeorisquesError,
    );
  });
});
