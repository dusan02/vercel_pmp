/**
 * Canonical Trailing Price Return & Homepage Movers/Recap Parity Module
 * (Phase 1.3 — C-02 & C-06).
 *
 * Single source of truth shared by:
 *   - `src/services/analysis/scoreCalculator.ts` (persisted AnalysisCache.perf1y)
 *   - `src/components/compare/ComparePerformanceChart.tsx` (top Compare chart & strip)
 *   - `src/app/compare/[pair]/page.tsx` (bottom "1Y Stock Performance" table row)
 *   - `src/app/api/cron/save-blog-snapshot/route.ts` & `DailyRecapCard.tsx` (C-06)
 *
 * Eliminates the 252-bar vs 365-calendar-day drift (which produced a 15.5pp AMD
 * contradiction and flipped the GOOGL vs MSFT 1Y winner on the same page).
 */

import { isPublicEquity } from '@/lib/universe/assetClassification';

export type TrailingPeriod = '1M' | '3M' | '6M' | 'YTD' | '1Y' | '3Y' | '5Y';

export interface DatedClosePoint {
  /** UTC epoch milliseconds */
  t: number;
  /** Split-adjusted close price (> 0) */
  c: number;
}

const MS_DAY = 24 * 60 * 60 * 1000;

export function cutoffForTrailingPeriod(period: TrailingPeriod, anchorTs: number): number {
  if (period === 'YTD') {
    const d = new Date(anchorTs);
    // Anchor to prior calendar year's final trading day (just before Jan 1 UTC)
    return Date.UTC(d.getUTCFullYear(), 0, 1);
  }
  const days =
    period === '1M'
      ? 30
      : period === '3M'
        ? 91
        : period === '6M'
          ? 182
          : period === '1Y'
            ? 365
            : period === '3Y'
              ? 365 * 3
              : 365 * 5;
  return anchorTs - days * MS_DAY;
}

/**
 * Returns the latest common end timestamp across two ascending price series so
 * head-to-head stock comparisons always measure over the identical end date.
 */
export function computeSharedEndDate(
  seriesA: readonly DatedClosePoint[],
  seriesB: readonly DatedClosePoint[],
): number | null {
  const lastA = seriesA.length > 0 ? seriesA[seriesA.length - 1]!.t : null;
  const lastB = seriesB.length > 0 ? seriesB[seriesB.length - 1]!.t : null;
  if (lastA != null && lastB != null) return Math.min(lastA, lastB);
  return lastA ?? lastB;
}

/**
 * Computes exact calendar-anchored trailing percentage return from an ascending
 * split-adjusted close series.
 *
 * - For `YTD`: uses the last close strictly before Jan 1 of `anchorTs`'s year
 *   (falling back to the first close of the current year if newly listed).
 * - For `1M/3M/6M/1Y/3Y/5Y`: finds the first trading close on or after
 *   `anchorTs - N calendar days` (requiring series coverage within 45d of cutoff).
 * - When `asOfTs` is provided, clamps the end observation to `<= asOfTs`.
 */
export function computeTrailingReturnPct(
  pointsAsc: readonly DatedClosePoint[],
  period: TrailingPeriod,
  asOfTs?: number | null,
): number | null {
  if (pointsAsc.length < 2) return null;

  let endPoint: DatedClosePoint | null = null;
  if (asOfTs != null && Number.isFinite(asOfTs)) {
    for (let i = pointsAsc.length - 1; i >= 0; i--) {
      const p = pointsAsc[i]!;
      if (p.t <= asOfTs && p.c > 0) {
        endPoint = p;
        break;
      }
    }
  } else {
    for (let i = pointsAsc.length - 1; i >= 0; i--) {
      const p = pointsAsc[i]!;
      if (p.c > 0) {
        endPoint = p;
        break;
      }
    }
  }

  if (!endPoint || endPoint.c <= 0) return null;

  if (period === 'YTD') {
    const yearStart = cutoffForTrailingPeriod('YTD', endPoint.t);
    let base: DatedClosePoint | null = null;
    for (let i = pointsAsc.length - 1; i >= 0; i--) {
      const p = pointsAsc[i]!;
      if (p.t < yearStart && p.c > 0) {
        base = p;
        break;
      }
    }
    if (!base) {
      base = pointsAsc.find((p) => p.t >= yearStart && p.t < endPoint!.t && p.c > 0) ?? null;
    }
    if (!base || base.t >= endPoint.t || base.c <= 0) return null;
    return ((endPoint.c - base.c) / base.c) * 100;
  }

  const cutoff = cutoffForTrailingPeriod(period, endPoint.t);
  if (pointsAsc[0]!.t > cutoff + 45 * MS_DAY) return null;

  const base = pointsAsc.find((p) => p.t >= cutoff && p.t < endPoint!.t && p.c > 0);
  if (!base || base.t >= endPoint.t || base.c <= 0) return null;
  return ((endPoint.c - base.c) / base.c) * 100;
}

export interface RecapMoverCandidate {
  ticker: string;
  name?: string | null;
  assetType?: string | null;
  percentChange?: number | null;
  marketCap?: number | null;
}

/**
 * Shared eligibility guard for Homepage Daily Recap & Top Movers (C-06):
 * - Excludes zero-market-cap / stale / delisted tickers (e.g. OGN, ADNH with mcap=0)
 * - Excludes private/pre-IPO instruments and ETFs via centralized `isPublicEquity`
 * - Enforces an optional minimum market cap in billions (default > $0B; >= $0.1B for clean public movers)
 */
export function filterEligibleRecapMovers<T extends RecapMoverCandidate>(
  rows: readonly T[],
  options: { minMarketCapB?: number } = {},
): T[] {
  const minCap = options.minMarketCapB ?? 0.05; // $50M floor strips $0 junk rows while keeping real small-caps like WYFI ($310M)
  return rows.filter((r) => {
    if (!r.ticker) return false;
    if (r.percentChange == null || !Number.isFinite(r.percentChange) || r.percentChange === 0) {
      return false;
    }
    if (r.marketCap == null || !Number.isFinite(r.marketCap) || r.marketCap < minCap) {
      return false;
    }
    return isPublicEquity({
      symbol: r.ticker,
      name: r.name ?? null,
      assetType: r.assetType ?? null,
    });
  });
}
