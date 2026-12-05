import { test, expect } from '@playwright/test';

function assertFiniteNumber(value: unknown, label: string) {
  expect(typeof value, `${label} must be a number, got ${typeof value}`).toBe('number');
  expect(Number.isFinite(value as number), `${label} must be finite (no NaN/Infinity)`).toBe(true);
}

test.describe('Public API Contracts @smoke', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'API contract tests are viewport-independent');
  });

  test('GET /api/health returns 200 with valid status payload', async ({ request }) => {
    const res = await request.get('/api/health', { timeout: 20_000 });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toBeTruthy();
    expect(typeof body).toBe('object');
    expect(typeof body.status).toBe('string');
  });

  test('GET /api/heatmap?limit=50 returns valid compact rows with finite numbers', async ({ request }) => {
    const res = await request.get('/api/heatmap?limit=50');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.rows)).toBe(true);
    expect(body.rows.length).toBeGreaterThan(0);

    // Compact row object: { t: ticker, n: name, s: sector, i: industry, m: marketCapB, c: changePct, d: mcapDiff, p: price, ... }
    for (const row of body.rows.slice(0, 15)) {
      expect(row && typeof row === 'object' && !Array.isArray(row)).toBe(true);
      expect(typeof row.t).toBe('string');
      expect((row.t as string).length).toBeGreaterThan(0);
      assertFiniteNumber(row.p, `heatmap[${row.t}].p`);
      expect(row.p).toBeGreaterThan(0);
      assertFiniteNumber(row.c, `heatmap[${row.t}].c`);
      assertFiniteNumber(row.m, `heatmap[${row.t}].m`);
      expect(row.m).toBeGreaterThan(0);
    }
  });

  test('GET /api/stocks?limit=25 returns valid stock objects with finite numeric fields', async ({ request }) => {
    const res = await request.get('/api/stocks?limit=25');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);

    for (const item of body.data.slice(0, 15)) {
      expect(typeof item.ticker).toBe('string');
      expect(item.ticker.length).toBeGreaterThan(0);
      assertFiniteNumber(item.currentPrice, `stocks[${item.ticker}].currentPrice`);
      expect(item.currentPrice).toBeGreaterThan(0);
      assertFiniteNumber(item.percentChange, `stocks[${item.ticker}].percentChange`);
      assertFiniteNumber(item.marketCap, `stocks[${item.ticker}].marketCap`);
    }
  });

  test('GET /api/earnings/dates returns 200 with valid date structure', async ({ request }) => {
    const res = await request.get('/api/earnings/dates');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toBeTruthy();
    expect(typeof body).toBe('object');
    const dates = body.dates ?? body.data;
    expect(Array.isArray(dates)).toBe(true);
  });
});
