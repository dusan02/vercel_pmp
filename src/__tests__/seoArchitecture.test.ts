/**
 * @jest-environment node
 */
import robots from '@/app/robots';
import { isCuratedCompareSlug } from '@/lib/seo/comparePairs';
import {
  buildSitemapIndexXml,
  buildUrlsetXml,
  getCoreSitemapEntries,
  SITEMAP_CHILD_PATHS,
} from '@/lib/seo/sitemapData';
import { evaluatePremarketIndexability } from '@/lib/seo/premarketIndexability';

describe('Technical SEO Architecture (Sitemap Index, Compare Crawl Trap, Robots, Hysteresis)', () => {
  describe('Sitemap index & core sitemap', () => {
    it('builds valid sitemap index referencing all 5 child sitemaps', () => {
      const xml = buildSitemapIndexXml('2026-12-25');
      expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      for (const path of SITEMAP_CHILD_PATHS) {
        expect(xml).toContain(`<loc>https://premarketprice.com${path}</loc>`);
      }
    });

    it('includes /brief, /unusual-volume, /premarket-movers/weekly and excludes redirected/noindex pages', () => {
      const entries = getCoreSitemapEntries('2026-12-25');
      const urls = new Set(entries.map((e) => e.url));

      expect(urls.has('https://premarketprice.com/brief')).toBe(true);
      expect(urls.has('https://premarketprice.com/unusual-volume')).toBe(true);
      expect(urls.has('https://premarketprice.com/premarket-movers/weekly')).toBe(true);
      expect(urls.has('https://premarketprice.com/premarket-movers')).toBe(true);
      expect(urls.has('https://premarketprice.com/heatmap')).toBe(true);
      expect(urls.has('https://premarketprice.com/earnings')).toBe(true);

      // Must NOT include deprecated/redirected/excluded routes
      for (const u of urls) {
        expect(u).not.toContain('/valuation/');
        expect(u).not.toContain('/financials/');
        expect(u).not.toContain('/stock/');
        expect(u).not.toContain('/biggest-movers');
        expect(u).not.toContain('/trading-ideas');
        expect(u).not.toContain('?tab=');
      }

      const xml = buildUrlsetXml(entries);
      expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">');
      expect(xml).toContain('hreflang="zh-CN"');
    });
  });

  describe('Compare crawl-trap curation guard', () => {
    it('allows curated pairs (canonical or reversed) and marks arbitrary pairs as non-curated', () => {
      expect(isCuratedCompareSlug('amd-vs-nvda')).toBe(true);
      expect(isCuratedCompareSlug('NVDA-vs-AMD')).toBe(true);
      expect(isCuratedCompareSlug('aapl-vs-msft')).toBe(true);

      // Arbitrary combinatorial pairs must NOT be curated
      expect(isCuratedCompareSlug('shel-vs-wds')).toBe(false);
      expect(isCuratedCompareSlug('a-vs-zz')).toBe(false);
      expect(isCuratedCompareSlug('nvda-vs-nvda')).toBe(false);
      expect(isCuratedCompareSlug('malformed')).toBe(false);
    });
  });

  describe('robots.txt crawler rules', () => {
    it('blocks Bytespider and Meta-ExternalAgent while allowing Google, Bing, and AI search bots', () => {
      const config = robots();
      expect(config.sitemap).toBe('https://premarketprice.com/sitemap.xml');

      const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
      const blockedRule = rules.find((r) => {
        const agents = Array.isArray(r.userAgent) ? r.userAgent : [r.userAgent];
        return agents.includes('Bytespider');
      });
      expect(blockedRule).toBeDefined();
      expect(blockedRule!.disallow).toContain('/');
      expect(blockedRule!.userAgent).toEqual(expect.arrayContaining(['Bytespider', 'Meta-ExternalAgent']));

      const aiRule = rules.find((r) => {
        const agents = Array.isArray(r.userAgent) ? r.userAgent : [r.userAgent];
        return agents.includes('OAI-SearchBot');
      });
      expect(aiRule).toBeDefined();
      expect(aiRule!.userAgent).toEqual(
        expect.arrayContaining(['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot']),
      );
    });
  });

  describe('Premarket noindex hysteresis (90-day window)', () => {
    it('turns ON at >=3 moves, OFF at <1 move, and holds prior state in [1,2] band', () => {
      expect(evaluatePremarketIndexability({ moves90d: 3, wasPreviouslyIndexable: false })).toEqual({
        indexable: true,
        reason: 'meets_on_threshold',
      });
      expect(evaluatePremarketIndexability({ moves90d: 5, wasPreviouslyIndexable: false })).toEqual({
        indexable: true,
        reason: 'meets_on_threshold',
      });
      expect(evaluatePremarketIndexability({ moves90d: 0, wasPreviouslyIndexable: true })).toEqual({
        indexable: false,
        reason: 'below_off_threshold',
      });
      // Hysteresis band: 1 or 2 moves preserves prior state without flapping
      expect(evaluatePremarketIndexability({ moves90d: 2, wasPreviouslyIndexable: true })).toEqual({
        indexable: true,
        reason: 'hysteresis_hold',
      });
      expect(evaluatePremarketIndexability({ moves90d: 1, wasPreviouslyIndexable: true })).toEqual({
        indexable: true,
        reason: 'hysteresis_hold',
      });
      expect(evaluatePremarketIndexability({ moves90d: 2, wasPreviouslyIndexable: false })).toEqual({
        indexable: false,
        reason: 'hysteresis_hold',
      });
      expect(evaluatePremarketIndexability({ moves90d: 1, wasPreviouslyIndexable: false })).toEqual({
        indexable: false,
        reason: 'hysteresis_hold',
      });
    });
  });
});
