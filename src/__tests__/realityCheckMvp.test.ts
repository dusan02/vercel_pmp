/**
 * Task 2 Unit Tests — 15-Ticker Snapshot Integrity, CapEx Cycle Warning,
 * GA4 Reserved-Parameter Guard, Email Capture Validation, and noindex SEO Isolation.
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { runFcffValuation } from '@/lib/valuation/fcff';
import {
  buildRawValuationInputsFromSnapshot,
  getRealityCheckSnapshot,
  listRealityCheckSnapshots,
} from '@/lib/realityCheck/loader';
import {
  evaluateCapExCycleWarning,
  REALITY_CHECK_TICKERS,
  type RealityCheckLiveMarket,
} from '@/lib/realityCheck/types';
import {
  trackRealityCheckChartExport,
  trackRealityCheckEmailSubmit,
  trackRealityCheckScenarioChange,
} from '@/lib/realityCheck/analytics';
import { validateSubscribePayload } from '@/lib/realityCheck/subscribeValidation';
import { generateMetadata } from '@/app/reality-check/[ticker]/page';
import { RealityCheckClient } from '@/components/realityCheck/RealityCheckClient';

const mockGaEvent = jest.fn();
jest.mock('@/lib/ga', () => ({
  event: (...args: unknown[]) => mockGaEvent(...args),
}));

describe('Reality Check MVP (Task 2)', () => {
  beforeEach(() => {
    mockGaEvent.mockClear();
  });

  describe('1. 15-Ticker Snapshot Integrity', () => {
    it('contains all 15 locked USD Quality Growth tickers and passes FCFF/EV valuation cleanly', () => {
      const snaps = listRealityCheckSnapshots();
      expect(snaps.map((s) => s.symbol)).toEqual([...REALITY_CHECK_TICKERS]);

      for (const snap of snaps) {
        expect(snap.statementsCurrency).toBe('USD');
        expect(snap.marketDataCurrency).toBe('USD');
        expect(snap.fiscalYear).toBeGreaterThanOrEqual(2025);
        expect(snap.history.length).toBe(5);
        for (const h of snap.history) {
          expect(h.revenue).not.toBeNull();
          expect(h.ebit).not.toBeNull();
          expect(h.da).not.toBeNull();
          expect(h.capEx).not.toBeNull();
        }

        const market: RealityCheckLiveMarket = {
          currentSharePrice: snap.snapshotPrice,
          marketCap: snap.snapshotMarketCap,
          sharesOutstanding: snap.sharesOutstanding,
          priceSource: 'snapshot_fallback',
          asOf: snap.snapshotAsOf,
        };
        const raw = buildRawValuationInputsFromSnapshot(snap, market);
        const report = runFcffValuation(raw, {
          reverseDcf: {
            wacc: snap.defaultScenarios.base.wacc,
            terminalGrowthRate: snap.defaultScenarios.base.terminalGrowthRate,
            projectionYears: snap.defaultScenarios.base.projectionYears,
          },
          scenarios: snap.defaultScenarios,
        });

        expect(report.normalized.currencyMatched).toBe(true);
        expect(report.enterpriseValue.status).toBe('ok');
        expect(report.fcff.status).toBe('ok');
        expect(report.fcff.fcff).toBeGreaterThan(0);
        expect(report.reverseDcf?.status).toBe('ok');
        expect(report.scenarios?.bear.status).toBe('ok');
        expect(report.scenarios?.base.status).toBe('ok');
        expect(report.scenarios?.bull.status).toBe('ok');
      }
    });

    it('returns null for unsupported tickers (e.g. ASML excluded from USD MVP)', () => {
      expect(getRealityCheckSnapshot('ASML')).toBeNull();
      expect(getRealityCheckSnapshot('UNKNOWN')).toBeNull();
      expect(getRealityCheckSnapshot('v')?.symbol).toBe('V');
    });
  });

  describe('2. CapEx Cycle Warning (CapEx / D&A > 1.5x)', () => {
    it('triggers for hyperscalers/CapEx-heavy issuers (MSFT, META, GOOGL, AMZN, NVDA, COST) and stays off for asset-light compounders (V, MA, SPGI, FICO)', () => {
      for (const sym of ['MSFT', 'GOOGL', 'META', 'AMZN', 'NVDA', 'COST']) {
        const snap = getRealityCheckSnapshot(sym)!;
        const warn = evaluateCapExCycleWarning(snap.capEx, snap.da);
        expect(warn.triggered).toBe(true);
        expect(warn.capExToDaRatio).toBeGreaterThan(1.5);
        expect(warn.headline).toContain('High Growth CapEx Cycle');
      }

      for (const sym of ['V', 'MA', 'SPGI', 'FICO', 'BKNG', 'AAPL', 'KLAC', 'SNPS', 'CDNS']) {
        const snap = getRealityCheckSnapshot(sym)!;
        const warn = evaluateCapExCycleWarning(snap.capEx, snap.da);
        expect(warn.triggered).toBe(false);
        expect(warn.capExToDaRatio).toBeLessThanOrEqual(1.5);
      }
    });
  });

  describe('3. GA4 Custom Events — Strict NO reserved `source` parameter', () => {
    it('emits all 3 custom events with origin_feature/ui_section and NEVER emits `source`', () => {
      trackRealityCheckScenarioChange({ ticker: 'msft', presetType: 'bull' });
      trackRealityCheckChartExport({ ticker: 'v', exportAction: 'download_png' });
      trackRealityCheckEmailSubmit({ ticker: 'meta', requestType: 'ticker_request' });

      expect(mockGaEvent).toHaveBeenCalledTimes(3);

      expect(mockGaEvent).toHaveBeenNthCalledWith(1, 'reality_check_scenario_change', {
        ticker: 'MSFT',
        preset_type: 'bull',
        origin_feature: 'reality_check',
        ui_section: 'sandbox',
      });
      expect(mockGaEvent).toHaveBeenNthCalledWith(2, 'reality_check_chart_export', {
        ticker: 'V',
        export_action: 'download_png',
        origin_feature: 'reality_check',
        ui_section: 'share_card',
      });
      expect(mockGaEvent).toHaveBeenNthCalledWith(3, 'reality_check_email_submit', {
        ticker: 'META',
        request_type: 'ticker_request',
        origin_feature: 'reality_check',
        ui_section: 'email_capture',
      });

      for (const [, params] of mockGaEvent.mock.calls) {
        expect(params).not.toHaveProperty('source');
        expect(params).not.toHaveProperty('medium');
        expect(params).not.toHaveProperty('campaign');
      }
    });
  });

  describe('4. Email Capture Validation', () => {
    it('validates alert and ticker_request payloads cleanly and catches honeypot / invalid emails', () => {
      const alertOk = validateSubscribePayload({
        email: 'Investor@Example.com',
        currentTicker: 'V',
      });
      expect(alertOk.kind).toBe('ok');
      if (alertOk.kind === 'ok') {
        expect(alertOk.data.email).toBe('investor@example.com');
        expect(alertOk.data.requestType).toBe('alert');
      }

      const bothOk = validateSubscribePayload({
        email: 'analyst@fund.io',
        currentTicker: 'V',
        requestedTicker: '$asml',
      });
      expect(bothOk.kind).toBe('ok');
      if (bothOk.kind === 'ok') {
        expect(bothOk.data.requestedTicker).toBe('ASML');
        expect(bothOk.data.requestType).toBe('both');
      }

      const bot = validateSubscribePayload({
        email: 'bot@spam.com',
        website: 'http://spam.example',
      });
      expect(bot.kind).toBe('honeypot');

      const badEmail = validateSubscribePayload({ email: 'not-an-email' });
      expect(badEmail.kind).toBe('error');
    });
  });

  describe('5. SEO Freeze Isolation & UI Guardrails', () => {
    it('enforces robots: { index: false, follow: false } for supported and unsupported tickers', async () => {
      const supportedMeta = await generateMetadata({ params: Promise.resolve({ ticker: 'V' }) });
      expect(supportedMeta.robots).toMatchObject({ index: false, follow: false });

      const unsupportedMeta = await generateMetadata({ params: Promise.resolve({ ticker: 'XYZ' }) });
      expect(unsupportedMeta.robots).toMatchObject({ index: false, follow: false });
    });

    it('renders CapEx Cycle Warning for MSFT, omits it for V, and never renders BUY/HOLD/SELL badges', () => {
      const allTickers = listRealityCheckSnapshots().map((s) => ({
        symbol: s.symbol,
        companyName: s.companyName,
      }));

      const msft = getRealityCheckSnapshot('MSFT')!;
      const msftHtml = renderToStaticMarkup(
        React.createElement(RealityCheckClient, {
          snapshot: msft,
          liveMarket: {
            currentSharePrice: msft.snapshotPrice,
            marketCap: msft.snapshotMarketCap,
            sharesOutstanding: msft.sharesOutstanding,
            priceSource: 'snapshot_fallback',
            asOf: msft.snapshotAsOf,
          },
          allTickers,
        }),
      );
      expect(msftHtml).toContain('aria-label="CapEx Cycle Warning"');
      expect(msftHtml).toContain('High Growth CapEx Cycle');
      expect(msftHtml).toContain('Enterprise IRR');
      expect(msftHtml).toContain('data-testid="export-card"');
      expect(msftHtml).not.toMatch(/>\s*(BUY|HOLD|SELL)\s*</);

      const visa = getRealityCheckSnapshot('V')!;
      const visaHtml = renderToStaticMarkup(
        React.createElement(RealityCheckClient, {
          snapshot: visa,
          liveMarket: {
            currentSharePrice: visa.snapshotPrice,
            marketCap: visa.snapshotMarketCap,
            sharesOutstanding: visa.sharesOutstanding,
            priceSource: 'snapshot_fallback',
            asOf: visa.snapshotAsOf,
          },
          allTickers,
        }),
      );
      expect(visaHtml).not.toContain('aria-label="CapEx Cycle Warning"');
      expect(visaHtml).not.toMatch(/>\s*(BUY|HOLD|SELL)\s*</);
      expect(visaHtml).not.toContain('Above Bull');
      expect(visaHtml).not.toContain('Below Bear');

      // AMZN current price ($272.87) > Bull ($126.76) -> pins at right edge with "Above Bull →"
      const amzn = getRealityCheckSnapshot('AMZN')!;
      const amznHtml = renderToStaticMarkup(
        React.createElement(RealityCheckClient, {
          snapshot: amzn,
          liveMarket: {
            currentSharePrice: amzn.snapshotPrice,
            marketCap: amzn.snapshotMarketCap,
            sharesOutstanding: amzn.sharesOutstanding,
            priceSource: 'snapshot_fallback',
            asOf: amzn.snapshotAsOf,
          },
          allTickers,
        }),
      );
      expect(amznHtml).toContain('Above Bull →');
      expect(amznHtml).toContain('left:100%');

      // Synthetic Below Bear case -> pins at left edge with "← Below Bear"
      const belowBearHtml = renderToStaticMarkup(
        React.createElement(RealityCheckClient, {
          snapshot: visa,
          liveMarket: {
            currentSharePrice: 100, // strictly below Visa Bear ($237.89)
            marketCap: 100 * visa.sharesOutstanding,
            sharesOutstanding: visa.sharesOutstanding,
            priceSource: 'snapshot_fallback',
            asOf: visa.snapshotAsOf,
          },
          allTickers,
        }),
      );
      expect(belowBearHtml).toContain('← Below Bear');
      expect(belowBearHtml).toContain('left:0%');
    });
  });
});
