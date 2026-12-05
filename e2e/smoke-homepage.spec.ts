import { test, expect } from './fixtures/base';

test.describe('Homepage Golden Path @smoke', () => {
  test('loads homepage, renders non-empty heatmap, and has no runtime/5xx errors', async ({ page }, testInfo) => {
    const heatmapResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/heatmap') && res.request().method() === 'GET',
      { timeout: 25_000 },
    );

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Heatmap API responds cleanly with non-empty data
    const heatmapRes = await heatmapResponsePromise;
    expect(heatmapRes.status()).toBe(200);
    const heatmapJson = await heatmapRes.json();
    expect(heatmapJson.success).toBe(true);
    expect(Array.isArray(heatmapJson.rows)).toBe(true);
    expect(heatmapJson.rows.length).toBeGreaterThan(10);

    if (testInfo.project.name === 'mobile-chromium') {
      // Mobile renders DOM treemap tiles
      const tiles = page.locator('[data-heatmap-tile="1"]');
      await expect(tiles.first()).toBeVisible({ timeout: 15_000 });
      const tileCount = await tiles.count();
      expect(tileCount).toBeGreaterThan(5);

      const firstTileText = (await tiles.first().textContent())?.trim() ?? '';
      expect(firstTileText.length).toBeGreaterThan(0);
    } else {
      // Desktop renders header banner, main landmark, metric controls, and heatmap heading + sector data
      await expect(page.getByRole('banner')).toBeVisible();
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: /Market Heatmap/i })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('group', { name: /Heatmap metric/i })).toBeVisible();
      await expect(page.getByText('Technology').first()).toBeVisible({ timeout: 15_000 });
    }
  });

  test('loads stock analysis page with headline and price history section', async ({ page }) => {
    await page.goto('/analysis/AAPL', { waitUntil: 'domcontentloaded' });

    // Company H1 heading & Price History H2 render cleanly
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/AAPL|Apple/i);
    await expect(page.getByRole('heading', { level: 2, name: /Price History/i })).toBeVisible({ timeout: 15_000 });
  });
});
