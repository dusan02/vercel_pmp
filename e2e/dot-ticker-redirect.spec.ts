import { test, expect } from '@playwright/test';

/**
 * Stage 1A Integration / E2E verification for DEF-02:
 * Verifies real Next.js App Router HTTP 308 permanentRedirect for dot-ticker
 * aliases (/analysis/BRK-B and /analysis/BRKB -> /analysis/BRK.B) plus live
 * /api/stocks/search alias ranking.
 */
test.describe('Dot-Ticker Canonical Redirect & Search Aliasing @smoke', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-chromium',
      'HTTP redirect and API routing checks are viewport-independent',
    );
  });

  test('GET /analysis/BRK-B returns HTTP 308 permanentRedirect to /analysis/BRK.B', async ({
    request,
  }) => {
    const res = await request.get('/analysis/BRK-B', { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    const location = res.headers()['location'] ?? '';
    expect(location).toMatch(/\/analysis\/BRK\.B$/);
  });

  test('GET /analysis/BRKB returns HTTP 308 permanentRedirect to /analysis/BRK.B', async ({
    request,
  }) => {
    const res = await request.get('/analysis/BRKB', { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    const location = res.headers()['location'] ?? '';
    expect(location).toMatch(/\/analysis\/BRK\.B$/);
  });

  test('GET /analysis/BRK.B returns HTTP 200 without redirect loop', async ({
    request,
  }) => {
    const res = await request.get('/analysis/BRK.B', { maxRedirects: 0 });
    expect(res.status()).toBe(200);
  });

  test('GET /analysis/NOTAREALTICKERXYZ does not falsely redirect and renders 404 not-found boundary', async ({
    request,
  }) => {
    const res = await request.get('/analysis/NOTAREALTICKERXYZ', { maxRedirects: 0 });
    expect(res.headers()['location']).toBeUndefined();
    const body = await res.text();
    expect(
      res.status() === 404 ||
        body.includes('NEXT_HTTP_ERROR_FALLBACK;404') ||
        body.includes('NEXT_NOT_FOUND'),
      `expected 404 status or Next.js streamed 404 boundary, got HTTP ${res.status()}`,
    ).toBe(true);
  });

  test('GET /api/stocks/search resolves BRK-B and BRKB to canonical BRK.B at rank 0', async ({
    request,
  }) => {
    for (const q of ['BRK-B', 'BRKB', 'BRK.B']) {
      const res = await request.get(`/api/stocks/search?q=${encodeURIComponent(q)}`);
      expect(res.status()).toBe(200);
      const body = await res.json();
      const results = Array.isArray(body) ? body : body.results ?? body.data ?? [];
      expect(results.length, `search results for ${q}`).toBeGreaterThan(0);
      expect(results[0].symbol ?? results[0].ticker).toBe('BRK.B');
    }
  });
});
