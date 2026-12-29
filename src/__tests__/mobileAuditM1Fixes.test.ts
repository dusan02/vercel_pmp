/**
 * Mobile QA & Data Integrity Fix Pack (M1-A, M1-B, M1-C) — Unit & Regression Tests
 */

import fs from 'fs';
import path from 'path';
import { describe, it, expect } from '@jest/globals';

import {
  formatSignedMcap,
  formatMcap,
  formatEps,
  formatRevenue,
} from '@/components/earnings/EarningsShared';
import { computeThesisPoints } from '@/components/company/analysis/sections/ThesisCard';
import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import { buildGaussianStats } from '@/lib/tradingIdeas/dipTypesAndMath';
import type { AnalysisData } from '@/components/company/analysis/types';

describe('M1-A: Data Integrity Guards', () => {
  it('Earnings formatters never emit -$InfinityT, NaN, or zero-mcap artifacts', () => {
    expect(formatSignedMcap(-Infinity)).toBe('');
    expect(formatSignedMcap(Infinity)).toBe('');
    expect(formatSignedMcap(Number.NaN)).toBe('');
    expect(formatSignedMcap(1_500_000_000)).toBe('+$1.50B');
    expect(formatSignedMcap(-250_000_000)).toBe('-$250M');

    expect(formatMcap(0)).toBe('');
    expect(formatMcap(-100)).toBe('');
    expect(formatMcap(Number.NaN)).toBe('');
    expect(formatEps(Number.NaN)).toBe('-');
    expect(formatRevenue(Infinity)).toBe('-');
  });

  it('ThesisCard suppresses Altman Z distress flag & industrial FCF/coverage risks for banks (JPM)', () => {
    const bankThesis = computeThesisPoints({
      sector: 'Financial Services',
      cache: {
        piotroskiScore: 2,
        altmanZ: 0.31,
        beneishScore: -2.5,
        revenueCagr: 8.5,
        negativeNiYears: 0,
      },
      analysisData: {
        metrics: {
          leverageSector: 'financial_institution',
          fcfComparable: false,
          fcfMargin: -0.25,
          interestCoverage: 1.2,
        },
      } as unknown as AnalysisData,
      roe: 16.5,
    });

    expect(bankThesis.risks.some((r) => /Altman Z/i.test(r))).toBe(false);
    expect(bankThesis.risks.some((r) => /FCF margin/i.test(r))).toBe(false);
    expect(bankThesis.risks.some((r) => /Interest coverage/i.test(r))).toBe(false);
    expect(bankThesis.strengths.some((s) => /ROE/i.test(s))).toBe(true);

    // Industrial company with Altman Z = 0.8 STILL gets the distress flag
    const industrialThesis = computeThesisPoints({
      sector: 'Industrials',
      cache: {
        piotroskiScore: 2,
        altmanZ: 0.8,
        beneishScore: -2.5,
        revenueCagr: 2.0,
        negativeNiYears: 0,
      },
      analysisData: {
        metrics: {
          leverageSector: 'standard',
          fcfComparable: true,
        },
      } as unknown as AnalysisData,
      roe: 5.0,
    });
    expect(industrialThesis.risks.some((r) => /Altman Z 0\.8/i.test(r))).toBe(true);
  });

  it('KeyMetricsTable marks P/FCF, FCF Yield, Altman Z, and Piotroski F-Score as N/A (Sector) for financial institutions', () => {
    const bankData = {
      piotroskiScore: 2,
      metrics: {
        leverageSector: 'financial_institution',
        fcfComparable: false,
        currentPe: 13.0,
        pfcf: 5.4,
        fcfYield: 0.185,
        altmanZ: 0.21,
        roicStatus: 'not_applicable_sector',
      },
      balanceSheet: {},
      ttm: {},
      statements: [],
    } as unknown as AnalysisData;

    const built = buildMetrics(bankData);
    const pfcf = built.valuation.find((m) => m.label === 'P/FCF');
    const fcfY = built.valuation.find((m) => m.label === 'FCF Yield');
    const altZ = built.solvency.find((m) => m.label === 'Altman Z-Score');
    const pio = built.quality.find((m) => m.label === 'Piotroski F-Score');

    expect(pfcf?.value).toBe('N/A (Sector)');
    expect(pfcf?.statusType).toBe('neutral');
    expect(fcfY?.value).toBe('N/A (Sector)');
    expect(fcfY?.statusType).toBe('neutral');
    expect(altZ?.value).toBe('N/A (Sector)');
    expect(altZ?.statusType).toBe('neutral');
    expect(pio?.value).toBe('N/A (Sector)');
    expect(pio?.statusType).toBe('neutral');
  });

  it('Gaussian badge label does not falsely claim "< 2.0%" when RSI <= 27 has > 2.05% Gaussian percentile (FIVE case)', () => {
    // Mean 53, stdDev 14.7 -> RSI 25.2 gives Z = -1.89, percentile ≈ 2.94%
    const synthetic = Array.from({ length: 100 }, (_, i) => 24 + (i / 99) * 58);
    const stats = buildGaussianStats('dailyRsi', 'Daily RSI (14)', 'RSI', synthetic, 25.2, 53.0, 14.7, true);
    expect(stats.zone).toBe('CAPITULATION_1');
    if ((stats.gaussianPercentile ?? 0) > 2.05) {
      expect(stats.zoneLabelSk).not.toContain('< 2.0%');
      expect(stats.zoneLabelSk).toContain('% tail');
    }
  });
});

describe('M1-B & M1-C: Mobile UI/Touch & Console Cleanliness Regression Guards', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

  it('PortfolioPositionSheet sits above GlobalBottomNav (z-[120] > z-[110])', () => {
    expect(read('src/components/GlobalBottomNav.tsx')).toContain('z-[110]');
    expect(read('src/components/portfolio/PortfolioPositionSheet.tsx')).toContain('z-[120]');
  });

  it('PortfolioMobileSummary supports light mode (not hardcoded dark navy)', () => {
    const src = read('src/components/portfolio/PortfolioMobileSummary.tsx');
    expect(src).toContain('from-white');
    expect(src).toContain('dark:from-slate-900');
  });

  it('HeatmapMetricChips prevents flex horizontal page overflow on mobile', () => {
    const src = read('src/components/HeatmapMetricChips.tsx');
    expect(src).toContain('min-w-0 max-w-full w-full');
  });

  it('PriceChartToolbar anchors Compare popover left-0 on mobile and sits above GlobalBottomNav (z-[120])', () => {
    const src = read('src/components/company/chart/PriceChartToolbar.tsx');
    expect(src).toContain('left-0 sm:right-0 sm:left-auto top-full mt-1 z-[120]');
  });

  it('MoversExplorer keys StandoutCard by symbol and MoversSubNav includes /brief', () => {
    expect(read('src/components/movers/MoversExplorer.tsx')).toContain('key={`${s.label}-${s.mover.symbol}`}');
    expect(read('src/components/movers/MoversSubNav.tsx')).toContain("href: '/brief'");
    expect(read('src/app/brief/layout.tsx')).toContain('<MoversSubNav />');
  });

  it('NotificationToggle renders active Bell (not BellOff) when Alerts On', () => {
    const src = read('src/components/notifications/NotificationToggle.tsx');
    const idx = src.indexOf('Alerts On');
    expect(idx).toBeGreaterThan(-1);
    const snippet = src.slice(idx, idx + 150);
    expect(snippet).toContain('<Bell ');
    expect(snippet).not.toContain('<BellOff');
  });

  it('PriceCandlestickChart calls /api/user/drawings?ticker= (no 404 path)', () => {
    const src = read('src/components/company/PriceCandlestickChart.tsx');
    expect(src).toContain('/api/user/drawings?ticker=');
    expect(src).not.toContain('/api/user/drawings/${ticker}');
  });

  it('save-blog-snapshot cron skips weekends and US market holidays', () => {
    const src = read('src/app/api/cron/save-blog-snapshot/route.ts');
    expect(src).toContain('isMarketHoliday');
    expect(src).toContain("reason: isWeekend ? 'weekend' : 'us_market_holiday'");
  });
});
