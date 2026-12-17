import { cache } from 'react';
import { prisma } from '@/lib/db/prisma';
import {
  readTickerPageSqliteData,
  read52WeekRangeSqlite,
  readTodayPremarketSqlite,
  readRecentMovesSqlite,
  readInsiderActivity90dSqlite,
  readFinancialFlowsSqlite,
} from '@/lib/db/readonlySqlite';
import { dedupeShareClasses } from '@/lib/companyNames';
import type { StatementRow } from '@/components/company/analysis/sections/FinancialFlowsSection';
import { detectSession } from '@/lib/utils/timeUtils';
import { createETDate, getDateET, nowET } from '@/lib/utils/dateET';
import { getAnalysisResponse } from './analysisResponse';
import { getHistoryResponse } from './historyResponse';
import { getTickerNews, isAboutTicker } from './newsService';
import type { MarketProfileSeed } from './marketProfile';

export const getAnalysisQuote = cache((data: {
  lastPrice: number | null;
  lastChangePct: number | null;
  lastClosedRef?: { regularClose: number | null; previousClose: number | null } | null;
} | null, marketSession = detectSession(nowET())) => {
  const positive = (v: number | null | undefined) => v != null && Number.isFinite(v) && v > 0 ? v : null;
  const price = positive(marketSession === 'closed' ? data?.lastClosedRef?.regularClose : data?.lastPrice);
  const previousClose = positive(data?.lastClosedRef?.previousClose);
  const changePct = marketSession === 'closed'
    ? price != null && previousClose != null ? (price / previousClose - 1) * 100 : null
    : price != null && data?.lastChangePct != null && Number.isFinite(data.lastChangePct) ? data.lastChangePct : null;
  return { price, changePct, marketSession };
});

const API_BASE = `http://127.0.0.1:${process.env.PORT || 3001}`;

// React cache() dedupes this ~15-relation query between generateMetadata and
// the page render — it used to run twice per request.
export const getTickerData = cache(async function getTickerData(symbol: string) {
  try {
    const sqliteRes = readTickerPageSqliteData(symbol);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }

    // lastClosedRef = the latest DailyRef row that actually closed. Ticker.
    // latestPrevClose is the NEXT session's reference (== the last close
    // itself), so price/prevClose degenerates to 0.00% on weekends — the
    // closed-session move needs the row that carried the real close.
    const [ticker, lastClosedRef] = await Promise.all([
      prisma.ticker.findUnique({
      where: { symbol },
      select: {
        symbol: true,
        name: true,
        assetType: true,
        sector: true,
        industry: true,
        lastPrice: true,
        lastChangePct: true,
        lastMarketCap: true,
        sharesOutstanding: true,
        description: true,
        employees: true,
        websiteUrl: true,
        headquarters: true,
        latestPrevClose: true,
        moversReason: true,
        moversCategory: true,
        latestMoversZScore: true,
        latestMoversRVOL: true,
        aiConfidence: true,
        isSbcAlert: true,
        analysisCache: {
          select: {
            overallScore: true,
            healthScore: true,
            profitabilityScore: true,
            valuationScore: true,
            growthScore: true,
            qualityScore: true,
            moatScore: true,
            verdictText: true,
            piotroskiScore: true,
            altmanZ: true,
            beneishScore: true,
            interestCoverage: true,
            negativeNiYears: true,
            revenueCagr: true,
            netIncomeCagr: true,
            fcfMargin: true,
            debtRepaymentYears: true,
            humanDebtInfo: true,
            humanPeInfo: true,
            pePercentile: true,
            fundLevel: true,
            valLevel: true,
            verdictKey: true,
          },
        },
        finnhubMetrics: {
          select: {
            peRatio: true,
            forwardPe: true,
            dividendYield: true,
            roe: true,
            payoutRatio: true,
            revenueGrowth: true,
          },
        },
        finnhubPriceTarget: {
          select: {
            targetHigh: true,
            targetLow: true,
            targetMean: true,
            targetMedian: true,
            numberOfAnalysts: true,
            currentPrice: true,
            fetchedAt: true,
          },
        },
        finnhubRecommendation: {
          select: {
            period: true,
            strongBuy: true,
            buy: true,
            hold: true,
            sell: true,
            strongSell: true,
            fetchedAt: true,
          },
        },
        finnhubInsiderTransactions: {
          orderBy: { transactionDate: 'desc' },
          take: 8,
          select: {
            name: true,
            change: true,
            share: true,
            transactionPrice: true,
            filingDate: true,
            transactionDate: true,
            transactionCode: true,
          },
        },
        ewScoreSnapshots: {
          orderBy: { asOfDate: 'desc' },
          take: 1,
          select: {
            totalScore: true,
            maxPossible: true,
            fundamentalsScore: true,
            momentumScore: true,
            qualityScore: true,
            earningsScore: true,
            earningsBlocked: true,
            rank: true,
            asOfDate: true,
            rationaleJson: true,
          },
        },
      },
      }),
      prisma.dailyRef.findFirst({
        where: { symbol, regularClose: { not: null, gt: 0 } },
        orderBy: { date: 'desc' },
        select: { previousClose: true, regularClose: true },
      }),
    ]);
    return ticker ? { ...ticker, lastClosedRef } : ticker;
  } catch (e) {
    // CI build prerenders without a real DB — treat as missing rather than
    // failing the build. At runtime a DB error must surface as 500, not be
    // masked as a cacheable 404 (ISR caches notFound results).
    if (process.env.NEXT_PHASE === 'phase-production-build') return null;
    throw e;
  }
});

/**
 * Fetch recent significant moves from SessionPrice for the "Recent Market Moves"
 * section. Same logic as /movers/[symbol] — |zScore| >= 2.0, last 30 days.
 */
export async function getRecentSignificantMoves(symbol: string) {
  try {
    const since = new Date();
    since.setDate(since.getDate() - 180);

    const sqliteRes = readRecentMovesSqlite(symbol, since);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }

    return await prisma.sessionPrice.findMany({
      where: {
        symbol,
        date: { gte: since },
        OR: [{ zScore: { gte: 2.0 } }, { zScore: { lte: -2.0 } }],
      },
      orderBy: { date: 'desc' },
      take: 5,
      select: { date: true, session: true, changePct: true, zScore: true, lastPrice: true },
    });
  } catch {
    return [];
  }
}

/**
 * Raw 90-day insider filings for the activity summary — one source splits
 * open-market (P/S) signal trades from compensation-mechanical filings
 * (A/M/F/G/D). Independent of the cron-fresh InsiderAggregate so the page
 * never shows a summary inconsistent with the filing table below it.
 */
export async function getInsiderActivity90d(symbol: string) {
  try {
    const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    const sqliteRes = readInsiderActivity90dSqlite(symbol, since);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }
    return await prisma.finnhubInsiderTransaction.findMany({
      where: { symbol, transactionDate: { gte: since } },
      select: { transactionCode: true, change: true, transactionPrice: true },
    });
  } catch {
    return [];
  }
}

/**
 * Latest financial statements for the Financial Flows sankey section.
 * Section-level data — degrades gracefully (section hidden) on error.
 */
export async function getFinancialFlowsData(symbol: string): Promise<StatementRow[]> {
  try {
    const sqliteRes = readFinancialFlowsSqlite(symbol);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }
    return await prisma.financialStatement.findMany({
      where: { symbol, revenue: { gt: 0 } },
      orderBy: { endDate: 'desc' },
      take: 16,
      select: {
        period: true,
        fiscalYear: true,
        fiscalPeriod: true,
        endDate: true,
        revenue: true,
        grossProfit: true,
        ebit: true,
        netIncome: true,
        netIncomeCommon: true,
        operatingCashFlow: true,
        capex: true,
        sbc: true,
        sharesOutstanding: true,
        totalAssets: true,
        totalLiabilities: true,
        currentAssets: true,
        currentLiabilities: true,
        retainedEarnings: true,
        totalEquity: true,
        totalDebt: true,
        cashAndEquivalents: true,
        netPPE: true,
      },
    });
  } catch {
    return [];
  }
}

/**
 * Fetch sector peers for the "Related Stocks" section.
 * Returns up to 10 tickers in the same sector, sorted by market cap (desc),
 * excluding the current ticker. Falls back to an empty array on error.
 */
export async function getSectorPeers(sector: string | null | undefined, excludeSymbol: string) {
  if (!sector) return [];
  try {
    const peers = await prisma.ticker.findMany({
      where: {
        sector,
        symbol: { not: excludeSymbol },
        lastMarketCap: { gt: 0 },
        analysisCache: { isNot: null },
      },
      orderBy: { lastMarketCap: 'desc' },
      // Over-fetch — share classes (GOOG/GOOGL) collapse to one company below
      take: 16,
      select: { symbol: true, name: true, lastChangePct: true },
    });
    return dedupeShareClasses(peers, 10);
  } catch {
    return [];
  }
}

/**
 * 52-week closing range — use daily price history, not short-lived DailyRef.
 * Hide incomplete or stale history rather than label a partial range 52WK.
 */
export async function get52WeekRange(symbol: string) {
  try {
    const sqliteRes = read52WeekRangeSqlite(symbol);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }

    const now = Date.now();
    const day = 86_400_000;
    const cutoff = new Date(now - 365 * day);
    const range = await prisma.dailyValuationHistory.aggregate({
      where: { symbol, closePrice: { gt: 0 }, date: { gte: cutoff, lte: new Date(now) } },
      _max: { closePrice: true, date: true },
      _min: { closePrice: true, date: true },
      _count: { closePrice: true },
    });
    if (range._count.closePrice < 200 || !range._min.date || !range._max.date
      || range._min.date.getTime() > cutoff.getTime() + 10 * day
      || range._max.date.getTime() < now - 10 * day) return null;
    return { low: range._min.closePrice, high: range._max.closePrice };
  } catch {
    return null;
  }
}

/**
 * Today's pre-market session result — the 'pre' SessionPrice row the polygon
 * worker keeps updated from 4:00–9:30 AM ET. Persists after the session ends,
 * so it stays available through the regular session / after-hours. Null on
 * weekends, holidays, or before the first pre-market tick.
 */
export async function getTodayPremarket(symbol: string) {
  try {
    const etDate = createETDate(getDateET());
    const sqliteRes = readTodayPremarketSqlite(symbol, etDate);
    if (sqliteRes.ok) {
      return sqliteRes.data;
    }

    return await prisma.sessionPrice.findUnique({
      where: { symbol_date_session: { symbol, date: etDate, session: 'pre' } },
      select: { lastPrice: true, changePct: true, lastTs: true },
    });
  } catch {
    return null;
  }
}

/** SSR pre-fetch analysis data — same Redis-cache + compute pipeline as
 *  /api/analysis/[ticker] (origin passed so stale-cache revalidation still
 *  fires), without a localhost HTTP hop on every cold ISR render. Bounded so
 *  a Redis-miss + Prisma backlog never stalls click navigation. */
export async function prefetchAnalysisData(symbol: string): Promise<any> {
  try {
    return await raceWithTimeout(getAnalysisResponse(symbol, { origin: API_BASE }), 1500);
  } catch {
    return null;
  }
}

/** SSR pre-fetch history data — same Redis-cached pipeline as
 *  /api/analysis/[ticker]/history, no HTTP hop. */
export async function prefetchHistoryData(symbol: string): Promise<any> {
  try {
    return await getHistoryResponse(symbol);
  } catch {
    return null;
  }
}

export interface TopNewsItem {
  headline: string;
  source: string | null;
  datetime: number | null;
  url: string | null;
}

/**
 * Run an SSR prefetch within a bounded timeout budget so cold external calls
 * or heavy computes never stall page navigation; client components hydrate via
 * their fallback API routes when null is returned.
 */
export async function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * SSR pre-fetch top news headline — feeds the "what's happening" context
 * strip when there is no AI mover insight. Returns the first item that is
 * actually about this company (see isAboutTicker), else null.
 * Bounded to 350ms so a cold Finnhub call never blocks SSR (NewsSection
 * hydrates client-side and the background call still warms Redis).
 */
export async function prefetchTopNews(symbol: string, companyName: string | null = null): Promise<TopNewsItem | null> {
  const news = await raceWithTimeout(getTickerNews(symbol, companyName), 350);
  if (!news) return null;
  const first = news.find((n) => n.headline && isAboutTicker(n, symbol, companyName)) ?? null;
  return first
    ? {
        headline: String(first.headline),
        source: first.source ? String(first.source) : null,
        datetime: typeof first.datetime === 'number' ? first.datetime : null,
        url: first.url ? String(first.url) : null,
      }
    : null;
}

/**
 * SSR pre-fetch for Gaussian RSI & Dip card (and ETF technical verdict).
 * Checks Redis `dip:item:v3:{symbol}` first, else computes with a 350ms
 * timeout budget so a cold Polygon 10Y fetch never stalls the SSR render
 * (client TechnicalDipSection falls back to /api/trading-ideas/[ticker]).
 */
export async function prefetchDipData(symbol: string) {
  try {
    const { getCachedData, setCachedData } = await import('@/lib/redis/operations');
    const cacheKey = `dip:item:v3:${symbol}`;
    try {
      const cached = await getCachedData(cacheKey) as { success?: boolean; data?: any } | null;
      if (cached?.data) return cached.data;
    } catch {}

    const { evaluateDipIdeaForSymbol } = await import('@/lib/tradingIdeas/dipEngine');
    const item = await raceWithTimeout(evaluateDipIdeaForSymbol(symbol, false), 350);
    if (item) {
      try {
        await setCachedData(cacheKey, { success: true, data: item }, 45);
      } catch {}
    }
    return item;
  } catch {
    return null;
  }
}

/**
 * SSR pre-fetch for Market Profile (S&P 500 relative performance, 1Y risk,
 * Finnhub peers, split-adjusted dividends, Polygon listing/SEC facts).
 * Bounded by a 450ms timeout budget so cold external calls never stall SSR
 * (MarketProfileSection hydrates from /api/analysis/[ticker]/market-profile).
 */
export async function prefetchMarketProfile(symbol: string, seed?: MarketProfileSeed) {
  if (process.env.NEXT_PHASE === 'phase-production-build') return null;
  try {
    const { getMarketProfile } = await import('./marketProfile');
    return await raceWithTimeout(getMarketProfile(symbol, seed), 450);
  } catch {
    return null;
  }
}

