import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { fetchWordPressPages, WordPressFetchError } from './wordpress.client.js';

const SITE = 'https://wp.test';
let lastUrl: URL | undefined;
let lastAuth: string | null = null;

const server = setupServer(
  http.get(`${SITE}/wp-json/wp/v2/achats`, ({ request }) => {
    lastUrl = new URL(request.url);
    lastAuth = request.headers.get('Authorization');
    return HttpResponse.json([{ id: 1 }], { headers: { 'X-WP-TotalPages': '1' } });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  lastUrl = undefined;
  lastAuth = null;
});
afterAll(() => server.close());

/** Consomme entièrement le générateur de pages. */
async function drain(pages: AsyncIterable<unknown[]>): Promise<unknown[][]> {
  const out: unknown[][] = [];
  for await (const page of pages) out.push(page);
  return out;
}

describe('fetchWordPressPages', () => {
  it('demande `_embed` (photos) et respecte per_page', async () => {
    await drain(fetchWordPressPages({ baseUrl: SITE, postType: 'achats', perPage: 50 }));
    expect(lastUrl?.searchParams.get('_embed')).toBe('1');
    expect(lastUrl?.searchParams.get('per_page')).toBe('50');
  });

  it('ajoute `modified_after` pour un sync incrémental', async () => {
    await drain(
      fetchWordPressPages({
        baseUrl: SITE,
        postType: 'achats',
        modifiedAfter: new Date('2026-03-15T00:00:00Z'),
      }),
    );
    expect(lastUrl?.searchParams.get('modified_after')).toContain('2026-03-15');
  });

  it('envoie l’auth Basic (Application Passwords) pour un site privé', async () => {
    await drain(
      fetchWordPressPages({
        baseUrl: SITE,
        postType: 'achats',
        auth: { username: 'user', password: 'secret' },
      }),
    );
    const expected = `Basic ${Buffer.from('user:secret').toString('base64')}`;
    expect(lastAuth).toBe(expected);
  });

  it('normalise un baseUrl avec slash final sans doubler', async () => {
    await drain(fetchWordPressPages({ baseUrl: `${SITE}/`, postType: 'achats' }));
    expect(lastUrl?.pathname).toBe('/wp-json/wp/v2/achats');
  });

  it('s’arrête à maxPages même si la source en déclare davantage', async () => {
    server.use(
      http.get(`${SITE}/wp-json/wp/v2/achats`, () =>
        HttpResponse.json([{ id: 1 }], { headers: { 'X-WP-TotalPages': '10' } }),
      ),
    );
    const pages = await drain(
      fetchWordPressPages({ baseUrl: SITE, postType: 'achats', maxPages: 2 }),
    );
    expect(pages).toHaveLength(2);
  });

  it('lève une WordPressFetchError explicite sur réponse en erreur (pas de silence)', async () => {
    server.use(
      http.get(`${SITE}/wp-json/wp/v2/achats`, () => new HttpResponse(null, { status: 500 })),
    );
    await expect(
      drain(fetchWordPressPages({ baseUrl: SITE, postType: 'achats' })),
    ).rejects.toBeInstanceOf(WordPressFetchError);
  });
});
