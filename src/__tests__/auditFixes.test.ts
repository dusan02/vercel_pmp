/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { validateApiKey, validateRequest } from '@/lib/security/security';
import { getMobileTileLabel } from '@/lib/heatmap/mobileLabels';
import { buildInsiderSentiment } from '@/lib/analysis/marketPositioning';
import { buildCompareFaq } from '@/lib/seo/comparePairs';
import type { CompanyNode } from '@/lib/heatmap/types';

describe('PMP audit regression suite', () => {
  describe('API key protection & fail-closed behavior', () => {
    const origEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...origEnv };
    });

    it('fails closed when no API keys are configured', () => {
      delete process.env.ADMIN_API_KEY;
      delete process.env.PARTNER_API_KEY;
      delete process.env.MONITORING_API_KEY;
      delete process.env.CRON_SECRET_KEY;
      delete process.env.CRON_SECRET;

      expect(validateApiKey('anything')).toBe(false);
      expect(validateApiKey(null)).toBe(false);
    });

    it('blocks unauthenticated access to /api/security/, /api/background/, /api/cache/, and /api/performance', () => {
      process.env.ADMIN_API_KEY = 'super-secret-test-key';

      for (const path of [
        '/api/security/events',
        '/api/background/status',
        '/api/cache/status',
        '/api/performance',
        '/api/admin/panel',
      ]) {
        const req = new NextRequest(`https://premarketprice.com${path}`);
        const res = validateRequest(req);
        expect(res.isValid).toBe(false);
      }
    });

    it('allows authenticated requests with matching X-API-Key or Bearer token', () => {
      process.env.ADMIN_API_KEY = 'super-secret-test-key';

      const reqKey = new NextRequest('https://premarketprice.com/api/security/events', {
        headers: { 'X-API-Key': 'super-secret-test-key' },
      });
      expect(validateRequest(reqKey).isValid).toBe(true);

      const reqBearer = new NextRequest('https://premarketprice.com/api/cache/status', {
        headers: { Authorization: 'Bearer super-secret-test-key' },
      });
      expect(validateRequest(reqBearer).isValid).toBe(true);
    });
  });

  describe('Compare FAQ percentage units', () => {
    it('does not multiply already-percentage revenueCagr by 100', () => {
      const faqs = buildCompareFaq({
        symA: 'AAPL',
        nameA: 'Apple',
        symB: 'MSFT',
        nameB: 'Microsoft',
        peA: 30,
        peB: 32,
        revCagrA: 11.8,
        revCagrB: 14.8,
        healthA: 72,
        healthB: 85,
        overallA: 76,
        overallB: 82,
        netCashA: -20e9,
        netCashB: 30e9,
      });

      const growthFaq = faqs.find((f) => f.question.includes('growing faster'));
      expect(growthFaq?.answer).toContain('14.8%');
      expect(growthFaq?.answer).toContain('11.8%');
      expect(growthFaq?.answer).not.toContain('1480.0%');
      expect(growthFaq?.answer).not.toContain('1180.0%');
    });
  });

  describe('Insider Sentiment (MSPR) contradiction guard', () => {
    it('never reports bullish when latest MSPR and 12m net shares are both negative', () => {
      const res = buildInsiderSentiment([
        { year: 2026, month: 9, change: 1000, mspr: 100 },
        { year: 2026, month: 10, change: 500, mspr: 50 },
        { year: 2026, month: 11, change: -500000, mspr: -20 },
      ]);

      expect(res).not.toBeNull();
      expect(res!.latestMspr).toBe(-20);
      expect(res!.netShares12m).toBeLessThan(0);
      expect(res!.signal).not.toBe('bullish');
    });
  });

  describe('Mobile heatmap tile labels', () => {
    it('never truncates a ticker symbol into a misleading prefix', () => {
      const node = {
        symbol: 'INTC',
        name: 'Intel Corporation',
        sector: 'Technology',
        industry: 'Semiconductors',
        marketCap: 100,
        currentPrice: 25,
        changePercent: 1.5,
      } as CompanyNode;

      // Narrow tile where 4 chars cannot fit at MIN_SYMBOL_PX
      const narrowLabel = getMobileTileLabel(node, 18, 18, 'percent');
      expect(narrowLabel.showSymbol).toBe(false);
      expect(narrowLabel.symbol).toBe('');

      // Wide tile where full symbol fits cleanly
      const wideLabel = getMobileTileLabel(node, 60, 45, 'percent');
      expect(wideLabel.showSymbol).toBe(true);
      expect(wideLabel.symbol).toBe('INTC');
    });
  });
});
