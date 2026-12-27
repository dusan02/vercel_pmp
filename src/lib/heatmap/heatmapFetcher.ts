import { prisma } from '@/lib/db/prisma';
import { NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS } from '@/lib/universe/assetClassification';
import { SessionPrice, DailyRef } from '@prisma/client';
import { resolveTickerIdentity } from '@/lib/utils/tickerIdentity';
import { getCacheKey } from '@/lib/redis/keys';
import { getDateET, createETDate, toET } from '@/lib/utils/dateET';
import { getLastTradingDay } from '@/lib/utils/timeUtils';
import { mGetJsonMap } from '@/lib/redis/operations';

export interface TickerInfo {
  name: string;
  sector: string;
  industry: string;
  sharesOutstanding: number | null;
  lastPrice: number | null;
  lastPriceUpdated: Date | null;
  latestPrevClose: number | null;
  latestPrevCloseDate: Date | null;
  lastChangePct: number | null;
  lastMarketCap: number | null;
  lastMarketCapDiff: number | null;
  latestMoversZScore: number | null;
  latestMoversRVOL: number | null;
  healthScore: number | null;
  valuationScore: number | null;
  growthScore: number | null;
  profitabilityScore: number | null;
  qualityScore: number | null;
  moatScore: number | null;
  piotroskiScore: number | null;
  altmanZ: number | null;
  beneishScore: number | null;
  fcfMargin: number | null;
  peRatio: number | null;
  forwardPe: number | null;
  psRatio: number | null;
  pbRatio: number | null;
  pegRatio: number | null;
  evEbitda: number | null;
  roe: number | null;
  netMargin: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  dividendYield: number | null;
  beta: number | null;
}

export interface HeatmapFetchResult {
  tickerMap: Map<string, TickerInfo>;
  tickerSymbols: string[];
  sessionPrices: SessionPrice[];
  dailyRefs: DailyRef[];
  cachedStockDataMap: Map<string, any>;
  prevCloseBatchMap: Map<string, number>;
  todayYMD: string;
  today: Date;
  tomorrow: Date;
  dayAgo: Date;
}

/**
 * Fetch all tickers from DB with sector/industry overrides applied.
 */
export async function fetchTickers(maxTickers: number): Promise<{
  tickers: any[];
  tickerMap: Map<string, TickerInfo>;
  tickerSymbols: string[];
}> {
  const tickers = await prisma.ticker.findMany({
    where: {
      inHeatmap: true,
      assetType: 'STOCK',
      symbol: { notIn: ['GOOG', 'BRK.A', ...NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS] },
    },
    select: {
      symbol: true,
      name: true,
      sector: true,
      industry: true,
      sharesOutstanding: true,
      lastPrice: true,
      lastPriceUpdated: true,
      latestPrevClose: true,
      latestPrevCloseDate: true,
      lastChangePct: true,
      lastMarketCap: true,
      lastMarketCapDiff: true,
      latestMoversZScore: true,
      latestMoversRVOL: true,
      analysisCache: {
        select: {
          healthScore: true,
          valuationScore: true,
          growthScore: true,
          profitabilityScore: true,
          qualityScore: true,
          moatScore: true,
          piotroskiScore: true,
          altmanZ: true,
          beneishScore: true,
          fcfMargin: true,
        },
      },
      finnhubMetrics: {
        select: {
          peRatio: true,
          forwardPe: true,
          psRatio: true,
          pbRatio: true,
          pegRatio: true,
          evEbitda: true,
          roe: true,
          netMargin: true,
          revenueGrowth: true,
          earningsGrowth: true,
          dividendYield: true,
          beta: true,
        },
      },
    },
    take: maxTickers,
  });
  console.log(`📊 Found ${tickers.length} tickers (sector/industry may be missing in dev)`);

  const tickerMap = new Map<string, TickerInfo>();
  for (const t of tickers) {
    const symbol = t.symbol;
    const identity = resolveTickerIdentity(symbol, t.name, t.sector, t.industry);
    const sector = identity.sector;
    const industry = identity.industry;
    const name = identity.name;

    tickerMap.set(symbol, {
      name,
      sector,
      industry,
      sharesOutstanding: t.sharesOutstanding,
      lastPrice: t.lastPrice,
      lastPriceUpdated: t.lastPriceUpdated,
      latestPrevClose: t.latestPrevClose,
      latestPrevCloseDate: t.latestPrevCloseDate,
      lastChangePct: t.lastChangePct,
      lastMarketCap: t.lastMarketCap,
      lastMarketCapDiff: t.lastMarketCapDiff,
      latestMoversZScore: t.latestMoversZScore,
      latestMoversRVOL: t.latestMoversRVOL,
      healthScore: t.analysisCache?.healthScore ?? null,
      valuationScore: t.analysisCache?.valuationScore ?? null,
      growthScore: t.analysisCache?.growthScore ?? null,
      profitabilityScore: t.analysisCache?.profitabilityScore ?? null,
      qualityScore: t.analysisCache?.qualityScore ?? null,
      moatScore: t.analysisCache?.moatScore ?? null,
      piotroskiScore: t.analysisCache?.piotroskiScore ?? null,
      altmanZ: t.analysisCache?.altmanZ ?? null,
      beneishScore: t.analysisCache?.beneishScore ?? null,
      fcfMargin: t.analysisCache?.fcfMargin ?? null,
      peRatio: t.finnhubMetrics?.peRatio ?? null,
      forwardPe: t.finnhubMetrics?.forwardPe ?? null,
      psRatio: t.finnhubMetrics?.psRatio ?? null,
      pbRatio: t.finnhubMetrics?.pbRatio ?? null,
      pegRatio: t.finnhubMetrics?.pegRatio ?? null,
      evEbitda: t.finnhubMetrics?.evEbitda ?? null,
      roe: t.finnhubMetrics?.roe ?? null,
      netMargin: t.finnhubMetrics?.netMargin ?? null,
      revenueGrowth: t.finnhubMetrics?.revenueGrowth ?? null,
      earningsGrowth: t.finnhubMetrics?.earningsGrowth ?? null,
      dividendYield: t.finnhubMetrics?.dividendYield ?? null,
      beta: t.finnhubMetrics?.beta ?? null,
    });
  }

  return { tickers, tickerMap, tickerSymbols: tickers.map(t => t.symbol) };
}

/**
 * Fetch SessionPrice and DailyRef records in parallel.
 */
export async function fetchPriceData(
  tickerSymbols: string[],
  canUseFastPath: boolean,
  timeframe: string,
  dayAgo: Date,
  tomorrow: Date,
  oneWeekAgo: Date,
  today: Date
): Promise<{ sessionPrices: SessionPrice[]; dailyRefs: DailyRef[] }> {
  if (!canUseFastPath || timeframe !== 'day') {
    const [sessionPricesResult, dailyRefsResult] = await Promise.all([
      prisma.sessionPrice.findMany({
        where: {
          symbol: { in: tickerSymbols },
          date: { gte: dayAgo, lt: tomorrow },
        },
        orderBy: [
          { lastTs: 'desc' },
          { session: 'asc' },
        ],
      }),
      prisma.dailyRef.findMany({
        where: {
          symbol: { in: tickerSymbols },
          date: { gte: oneWeekAgo, lte: today },
        },
        orderBy: { date: 'desc' },
      }),
    ]);

    console.log(`💰 Found ${sessionPricesResult.length} SessionPrice records`);
    console.log(`📊 Found ${dailyRefsResult.length} DailyRef records (last 7 days state)`);
    return { sessionPrices: sessionPricesResult, dailyRefs: dailyRefsResult };
  }

  console.log('🚀 Fast Path: Using denormalized Ticker data (skipping SessionPrice/DailyRef)');
  return { sessionPrices: [], dailyRefs: [] };
}

/**
 * Slim DailyRef fetch of the LAST COMPLETED trading session — returns
 * symbol → {regularClose, previousClose} for `dayAgo` (D-1). Needed on
 * every path: at pre-market open the prevClose reference re-anchors to the
 * new day and untraded tickers report price == prevClose → change 0, which
 * would erase the last session's real moves from the map. The substitution
 * in transformToHeatmap reads this map instead.
 */
export async function fetchLastSessionRefs(
  tickerSymbols: string[],
  dayAgo: Date
): Promise<Map<string, { close: number; prevClose: number }>> {
  const rows = await prisma.dailyRef.findMany({
    where: { symbol: { in: tickerSymbols }, date: dayAgo },
    select: { symbol: true, regularClose: true, previousClose: true },
  });
  const map = new Map<string, { close: number; prevClose: number }>();
  for (const r of rows) {
    if (r.regularClose && r.regularClose > 0 && r.previousClose && r.previousClose > 0) {
      map.set(r.symbol, { close: r.regularClose, prevClose: r.previousClose });
    }
  }
  return map;
}

/**
 * Slim DailyRef fetch for the 1-week metric on the fast path
 * (where the full DailyRef query is skipped). Returns only the
 * fields buildWeekRefCloseMap needs, ordered newest first.
 */
export async function fetchWeekRefCloses(
  tickerSymbols: string[],
  oneWeekAgo: Date,
  today: Date
): Promise<Pick<DailyRef, 'symbol' | 'date' | 'regularClose' | 'previousClose'>[]> {
  return prisma.dailyRef.findMany({
    where: {
      symbol: { in: tickerSymbols },
      date: { gte: oneWeekAgo, lte: today },
    },
    select: { symbol: true, date: true, regularClose: true, previousClose: true },
    orderBy: { date: 'desc' },
  });
}

export interface PerfRefCloses {
  month: Map<string, number>;
  quarter: Map<string, number>;
  halfyear: Map<string, number>;
  ytd: Map<string, number>;
  year: Map<string, number>;
}

/**
 * Reference closes from DailyValuationHistory for longer-term performance
 * metrics (1M, YTD, 1Y). For each target date we fetch a small trailing
 * window and take the latest close on/before the target.
 */
export async function fetchPerfRefCloses(
  tickerSymbols: string[],
  now: Date,
  todayYMD: string
): Promise<PerfRefCloses> {
  const DAY = 24 * 60 * 60 * 1000;
  const targets: { key: keyof PerfRefCloses; target: Date }[] = [
    { key: 'month', target: new Date(now.getTime() - 30 * DAY) },
    { key: 'quarter', target: new Date(now.getTime() - 91 * DAY) },
    { key: 'halfyear', target: new Date(now.getTime() - 182 * DAY) },
    { key: 'ytd', target: createETDate(`${todayYMD.slice(0, 4)}-01-01`) },
    { key: 'year', target: new Date(now.getTime() - 365 * DAY) },
  ];

  const result: PerfRefCloses = {
    month: new Map(), quarter: new Map(), halfyear: new Map(),
    ytd: new Map(), year: new Map(),
  };

  await Promise.all(targets.map(async ({ key, target }) => {
    const lo = new Date(target.getTime() - 7 * DAY);
    const hi = new Date(target.getTime() + 1 * DAY);
    // NOTE: no `closePrice` negation in `where` — with ~1000 symbols the
    // `in` list exceeds SQLite's variable limit and a `not`/`gt` filter
    // prevents Prisma from splitting the query into batches. The JS filter
    // below already drops null/≤0 closes, so the SQL filter was redundant.
    const rows = await prisma.dailyValuationHistory.findMany({
      where: {
        symbol: { in: tickerSymbols },
        date: { gte: lo, lte: hi },
      },
      select: { symbol: true, date: true, closePrice: true },
      orderBy: { date: 'asc' },
    });
    const map = result[key];
    for (const r of rows) {
      if (r.closePrice == null || r.closePrice <= 0 || r.date > target) continue;
      map.set(r.symbol, r.closePrice); // ascending → last write wins = closest ≤ target
    }
  }));

  return result;
}

/**
 * Batch fetch cached stock data from Redis using mGet.
 */
export async function fetchCachedStockData(
  tickerSymbols: string[],
  tickerMap: Map<string, TickerInfo>
): Promise<Map<string, any>> {
  const project = 'pmp';
  // Exclude duplicate share classes that double-count the same mega-cap on the heatmap
  const validTickers = tickerSymbols.filter(
    ticker => ticker !== 'GOOG' && ticker !== 'BRK.A' && tickerMap.has(ticker)
  );
  const cacheKeys = validTickers.map(ticker => getCacheKey(project, ticker, 'stock'));

  const cachedStockDataMap = new Map<string, any>();
  try {
    if (cacheKeys.length > 0) {
      const cachedData = await mGetJsonMap<any>(cacheKeys);
      validTickers.forEach((ticker, index) => {
        const cacheKey = cacheKeys[index];
        if (!cacheKey) return;
        const data = cachedData.get(cacheKey);
        if (data) {
          cachedStockDataMap.set(ticker, data);
        }
      });
    }
  } catch (e) {
    console.warn('Batch cache fetch failed, fallback handled by mGetJson');
  }
  return cachedStockDataMap;
}

/**
 * On-demand batch fetch previousClose for tickers missing it.
 */
export async function fetchPrevCloseOnDemand(
  tickerSymbols: string[],
  tickerMap: Map<string, TickerInfo>,
  cachedStockDataMap: Map<string, any>,
  previousCloseMap: Map<string, number>,
  priceMap: Map<string, { price: number; changePct: number; tsMs: number; source: string }>,
  todayYMD: string
): Promise<Map<string, number>> {
  const tickersNeedingPrevClose: string[] = [];
  for (const ticker of tickerSymbols) {
    if (ticker === 'GOOG' || ticker === 'BRK.A') continue;
    const tickerInfo = tickerMap.get(ticker);
    if (!tickerInfo) continue;

    const cachedStockData = cachedStockDataMap.get(ticker);
    if (!cachedStockData || !cachedStockData.closePrice) {
      const previousClose = previousCloseMap.get(ticker) || 0;
      const priceInfo = priceMap.get(ticker);
      const currentPrice = priceInfo?.price || 0;
      if (previousClose === 0 && currentPrice > 0) {
        tickersNeedingPrevClose.push(ticker);
      }
    }
  }

  const prevCloseBatchMap = new Map<string, number>();
  const missingBefore = tickersNeedingPrevClose.length;
  if (missingBefore > 0) {
    const startTime = Date.now();
    console.log(`🔄 On-demand fetching previousClose for ${missingBefore} tickers (max 150, timeout 5000ms)...`);
    try {
      const { fetchPreviousClosesBatchAndPersist } = await import('@/lib/utils/onDemandPrevClose');
      const results = await fetchPreviousClosesBatchAndPersist(
        tickersNeedingPrevClose,
        todayYMD,
        { maxTickers: 150, timeoutBudget: 5000, maxConcurrent: 10 }
      );
      results.forEach((prevClose, ticker) => prevCloseBatchMap.set(ticker, prevClose));
      const duration = Date.now() - startTime;
      const missingAfter = missingBefore - prevCloseBatchMap.size;
      console.log(`✅ On-demand prevClose: ${missingBefore} missing → ${prevCloseBatchMap.size} fetched → ${missingAfter} still missing (${duration}ms, persisted to DB)`);
    } catch (error) {
      console.warn(`⚠️ On-demand prevClose fetch failed:`, error);
    }
  }
  return prevCloseBatchMap;
}

/**
 * Compute ET date boundaries for the heatmap query.
 */
export function computeDateBoundaries(now: Date) {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const addETCalendarDays = (base: Date, days: number) => {
    const p = toET(base);
    const utcNoon = new Date(Date.UTC(p.year, p.month - 1, p.day, 12, 0, 0));
    utcNoon.setUTCDate(utcNoon.getUTCDate() + days);
    return `${utcNoon.getUTCFullYear()}-${pad2(utcNoon.getUTCMonth() + 1)}-${pad2(utcNoon.getUTCDate())}`;
  };

  const todayYMD = getDateET(now);
  const tomorrowYMD = addETCalendarDays(now, 1);
  const today = createETDate(todayYMD);
  const tomorrow = createETDate(tomorrowYMD);
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  // Week-reference closes need a wider window: with only 7d, the sliding
  // 168h edge clips the oldest trading day mid-morning (ref.date is an
  // ET-midnight instant), silently shifting the '1 week' baseline one
  // session nearer — and holiday weeks only contain 4 sessions anyway.
  const weekRefLookback = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const dayAgo = getLastTradingDay(now);

  return { todayYMD, today, tomorrow, oneWeekAgo, weekRefLookback, dayAgo };
}

/**
 * Deduplicate SessionPrice records to latest per ticker.
 */
export function deduplicateSessionPrices(records: SessionPrice[]): SessionPrice[] {
  const priceMap = new Map<string, SessionPrice>();
  for (const sp of records) {
    const existing = priceMap.get(sp.symbol);
    if (!existing || (sp.lastTs && existing.lastTs && sp.lastTs > existing.lastTs)) {
      priceMap.set(sp.symbol, sp);
    }
  }
  return Array.from(priceMap.values());
}

/**
 * Deduplicate DailyRef records to latest per ticker.
 */
export function deduplicateDailyRefs(records: DailyRef[]): DailyRef[] {
  const map = new Map<string, DailyRef>();
  for (const dr of records) {
    if (!map.has(dr.symbol)) {
      map.set(dr.symbol, dr);
    }
  }
  return Array.from(map.values());
}
