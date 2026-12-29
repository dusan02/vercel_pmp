import { test, expect } from './fixtures/base';

interface TileOverlap {
  a: string;
  b: string;
  ox: number;
  oy: number;
  ar: string;
  br: string;
}

test.describe('Mobile Layout & Overlap Guard @smoke', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Mobile-only layout guard');
  });

  test('homepage heatmap has zero horizontal overflow and zero overlapping tiles on mobile', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const tiles = page.locator('[data-heatmap-tile="1"]');
    await expect(tiles.first()).toBeVisible({ timeout: 15_000 });

    // Wait until layout stabilizes with a real set of rendered tiles
    await expect.poll(async () => tiles.count(), { timeout: 10_000 }).toBeGreaterThan(5);

    const result = await page.evaluate(() => {
      const vw = window.innerWidth;
      const docOverflow = document.documentElement.scrollWidth > vw;

      const tileEls = Array.from(document.querySelectorAll<HTMLElement>('[data-heatmap-tile="1"]'));
      const rects = tileEls
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height, label: (el.textContent ?? '').trim().slice(0, 12) };
        })
        .filter((r) => r.w > 0 && r.h > 0);

      const overlaps: TileOverlap[] = [];
      for (let i = 0; i < rects.length; i++) {
        const A = rects[i]!;
        for (let j = i + 1; j < rects.length; j++) {
          const B = rects[j]!;
          const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
          const oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
          if (ox > 0.5 && oy > 0.5) {
            overlaps.push({
              a: A.label,
              b: B.label,
              ox: Number(ox.toFixed(1)),
              oy: Number(oy.toFixed(1)),
              ar: `${Math.round(A.x)},${Math.round(A.y)},${Math.round(A.w)}x${Math.round(A.h)}`,
              br: `${Math.round(B.x)},${Math.round(B.y)},${Math.round(B.w)}x${Math.round(B.h)}`,
            });
          }
        }
      }

      return {
        vw,
        scrollWidth: document.documentElement.scrollWidth,
        docOverflow,
        tileCount: rects.length,
        overlapCount: overlaps.length,
        sample: overlaps.slice(0, 10),
      };
    });

    expect(
      result.docOverflow,
      `Horizontal overflow on mobile homepage: scrollWidth=${result.scrollWidth} > vw=${result.vw}`,
    ).toBe(false);
    expect(result.tileCount).toBeGreaterThan(5);
    expect(
      result.overlapCount,
      `Found ${result.overlapCount} overlapping heatmap tiles on mobile:\n${JSON.stringify(result.sample, null, 2)}`,
    ).toBe(0);
  });

  test('analysis page has zero horizontal overflow on mobile', async ({ page }) => {
    await page.goto('/analysis/AAPL', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 2, name: /Price History/i })).toBeVisible({ timeout: 15_000 });

    const { vw, scrollWidth } = await page.evaluate(() => ({
      vw: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));

    expect(
      scrollWidth,
      `Horizontal overflow on mobile /analysis/AAPL: scrollWidth=${scrollWidth} > vw=${vw}`,
    ).toBeLessThanOrEqual(vw);
  });

  test('heatmap, movers, earnings, and portfolio have zero horizontal overflow and no Infinity/NaN garbage on mobile', async ({ page }) => {
    const routes = ['/heatmap', '/premarket-movers', '/earnings', '/portfolio'];

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);

      const check = await page.evaluate(() => {
        const vw = window.innerWidth;
        const scrollWidth = document.documentElement.scrollWidth;
        const text = document.body.innerText || '';
        const garbageMatch = text.match(/[-+]?\$?Infinity[TBMK]?|\bNaN\b/);
        return {
          vw,
          scrollWidth,
          garbage: garbageMatch ? garbageMatch[0] : null,
        };
      });

      expect(
        check.scrollWidth,
        `Horizontal overflow on mobile ${route}: scrollWidth=${check.scrollWidth} > vw=${check.vw}`,
      ).toBeLessThanOrEqual(check.vw);

      expect(
        check.garbage,
        `Garbage math token "${check.garbage}" rendered on mobile ${route}`,
      ).toBeNull();
    }
  });

  test('earnings page keeps mobile calendar collapsed behind Show Calendar toggle above the fold', async ({ page }) => {
    await page.goto('/earnings', { waitUntil: 'domcontentloaded' });
    const toggleBtn = page.getByRole('button', { name: /Show Calendar/i });
    await expect(toggleBtn).toBeVisible({ timeout: 15_000 });
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  });
});
