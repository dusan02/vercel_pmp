import {
  buildCompareFaq,
  buildCompareFaqSchema,
  buildCompareSlug,
  CURATED_COMPARE_PAIRS,
  formatMarketCapCompact,
  formatUsdCompact,
  parseCompareSlug,
  pickMetricWinner,
} from '@/lib/seo/comparePairs';

describe('comparePairs SEO & comparison helpers', () => {
  describe('buildCompareSlug & parseCompareSlug', () => {
    it('normalizes pairs alphabetically to lowercase canonical slug', () => {
      expect(buildCompareSlug('NVDA', 'AMD')).toBe('amd-vs-nvda');
      expect(buildCompareSlug('amd', 'nvda')).toBe('amd-vs-nvda');
      expect(buildCompareSlug('BRK.B', 'JPM')).toBe('brk.b-vs-jpm');
    });

    it('parses canonical and non-canonical slugs cleanly', () => {
      expect(parseCompareSlug('amd-vs-nvda')).toEqual({
        a: 'AMD',
        b: 'NVDA',
        canonicalSlug: 'amd-vs-nvda',
        isCanonical: true,
      });

      expect(parseCompareSlug('NVDA-vs-AMD')).toEqual({
        a: 'AMD',
        b: 'NVDA',
        canonicalSlug: 'amd-vs-nvda',
        isCanonical: false,
      });

      expect(parseCompareSlug('brk.b-vs-jpm')).toEqual({
        a: 'BRK.B',
        b: 'JPM',
        canonicalSlug: 'brk.b-vs-jpm',
        isCanonical: true,
      });
    });

    it('rejects self-comparisons and malformed slugs', () => {
      expect(parseCompareSlug('nvda-vs-nvda')).toBeNull();
      expect(parseCompareSlug('nvda')).toBeNull();
      expect(parseCompareSlug('nvda-vs-amd-vs-intc')).toBeNull();
      expect(parseCompareSlug('-vs-nvda')).toBeNull();
      expect(parseCompareSlug('nvda-vs-<script>')).toBeNull();
    });
  });

  describe('formatMarketCapCompact & formatUsdCompact', () => {
    it('formats trillion, billion, and million market caps cleanly', () => {
      expect(formatMarketCapCompact(2879.5)).toBe('$2.88T');
      expect(formatMarketCapCompact(450.24)).toBe('$450.2B');
      expect(formatMarketCapCompact(0.85)).toBe('$850M');
      expect(formatMarketCapCompact(null)).toBe('N/A');
    });

    it('formats raw USD amounts including negative net debt', () => {
      expect(formatUsdCompact(1.25e12)).toBe('$1.25T');
      expect(formatUsdCompact(81.59e9)).toBe('$81.59B');
      expect(formatUsdCompact(-12.3e9)).toBe('-$12.30B');
      expect(formatUsdCompact(420e6)).toBe('$420.0M');
      expect(formatUsdCompact(undefined)).toBe('N/A');
    });
  });

  describe('pickMetricWinner', () => {
    it('picks lower positive multiple when lowerIsBetter + positiveOnly', () => {
      expect(pickMetricWinner(22.5, 35.0, { lowerIsBetter: true, positiveOnly: true })).toBe('a');
      expect(pickMetricWinner(-15, 28.0, { lowerIsBetter: true, positiveOnly: true })).toBe('b');
      expect(pickMetricWinner(null, 28.0, { lowerIsBetter: true, positiveOnly: true })).toBe('b');
      expect(pickMetricWinner(null, null, { lowerIsBetter: true, positiveOnly: true })).toBeNull();
    });

    it('picks higher value by default and detects close ties', () => {
      expect(pickMetricWinner(85, 72)).toBe('a');
      expect(pickMetricWinner(0.18, 0.25)).toBe('b');
      expect(pickMetricWinner(25.0, 25.1)).toBe('tie');
    });
  });

  describe('buildCompareFaq & schema', () => {
    it('builds 4 data-driven FAQ items and valid FAQPage JSON-LD', () => {
      const faqs = buildCompareFaq({
        symA: 'AMD',
        nameA: 'AMD',
        symB: 'NVDA',
        nameB: 'Nvidia',
        peA: 42.1,
        peB: 31.4,
        revCagrA: 19.0,
        revCagrB: 62.0,
        healthA: 88,
        healthB: 96,
        overallA: 74,
        overallB: 89,
        netCashA: 3.2e9,
        netCashB: 25.4e9,
      });

      expect(faqs).toHaveLength(4);
      expect(faqs[0]!.answer).toContain('Nvidia (NVDA) is currently cheaper at 31.4x');
      expect(faqs[1]!.answer).toContain('Nvidia (NVDA) has the stronger historical revenue CAGR');
      expect(faqs[3]!.answer).toContain('89/100 vs 74/100');

      const schema = buildCompareFaqSchema(faqs);
      expect(schema['@type']).toBe('FAQPage');
      expect(schema.mainEntity).toHaveLength(4);
    });
  });

  describe('CURATED_COMPARE_PAIRS', () => {
    it('contains only valid non-self pairs', () => {
      expect(CURATED_COMPARE_PAIRS.length).toBeGreaterThanOrEqual(50);
      for (const [a, b] of CURATED_COMPARE_PAIRS) {
        const parsed = parseCompareSlug(`${a}-vs-${b}`);
        expect(parsed).not.toBeNull();
      }
    });
  });
});
