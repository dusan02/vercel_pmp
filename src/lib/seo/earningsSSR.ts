import { prisma } from '@/lib/db/prisma';
import { chunkQuery } from '@/lib/db/chunkQuery';
import { getDateET } from '@/lib/utils/dateET';
import { getCachedData, setCachedData } from '@/lib/redis/operations';
import { getPreviousClose } from '@/lib/utils/marketCapUtils';

export interface EarningsSSRRow {
  ticker: string;
  companyName: string;
  date: string; // YYYY-MM-DD
  time: string; // 'bmo' | 'amc' | 'tbd'
  epsEstimate: number | null;
  epsActual: number | null;
  revenueEstimate: number | null;
  revenueActual: number | null;
  epsSurprisePercent: number | null;
  revenueSurprisePercent: number | null;
  marketCap: number | null;
  percentChange: number | null;
  hasReported: boolean;
  // Live snapshot from Ticker (enrich only): current price, day % move and
  // market-cap delta in dollars. For reported rows the % shown should prefer
  // earningsDayMovePct — the earnings-day reaction, not today's drift.
  price: number | null;
  priceChangePct: number | null;
  marketCapDiff: number | null;
  // Enriched at read time (join Ticker/AnalysisCache/EwScoreSnapshot/DailyRef).
  // EarningsCalendar.marketCap/.percentChange columns are never written by
  // the Finnhub sync — these fields are the live replacements.
  sector: string | null;
  stdDev20d: number | null;        // typical daily move proxy (own 20d σ)
  earningsDayMovePct: number | null; // DailyRef-derived move on the report day (bmo) or next session (amc)
  overallScore: number | null;
  valuationScore: number | null;
  growthScore: number | null;
  profitabilityScore: number | null;
  healthScore: number | null;
  qualityScore: number | null;
  ewScore: number | null;
  ewMaxPossible: number | null;
  moversReason?: string | null;
  moversCategory?: string | null;
  rvol?: number | null;
  peRatio?: number | null;
  forwardPe?: number | null;
  week52High?: number | null;
  week52Low?: number | null;
  week52Position?: number | null;
  analystBuy?: number | null;
  analystHold?: number | null;
  analystSell?: number | null;
}

export interface EarningsSSRGroup {
  date: string;
  preMarket: EarningsSSRRow[];
  afterMarket: EarningsSSRRow[];
  timeTbd: EarningsSSRRow[];
  total: number;
}

// Matches classifyEarningsTime() buckets: 'dmh'/'dmt' (during market hours)
// land in 'tbd' — neither pre-market nor after-hours.
function normalizeTime(time: string): 'bmo' | 'amc' | 'tbd' {
  const t = time?.toLowerCase() ?? '';
  if (t === 'bmo' || t === 'before') return 'bmo';
  if (t === 'amc' || t === 'after') return 'amc';
  return 'tbd';
}

function rowFromDB(e: {
  ticker: string;
  companyName: string;
  date: Date;
  time: string;
  epsEstimate: number | null;
  epsActual: number | null;
  revenueEstimate: number | null;
  revenueActual: number | null;
  epsSurprisePercent: number | null;
  revenueSurprisePercent: number | null;
  marketCap: number | null;
  percentChange: number | null;
}): EarningsSSRRow {
  const dateStr = new Date(e.date).toISOString().split('T')[0] ?? '';
  return {
    ticker: e.ticker,
    companyName: e.companyName || e.ticker,
    date: dateStr,
    time: normalizeTime(e.time),
    epsEstimate: e.epsEstimate ?? null,
    epsActual: e.epsActual ?? null,
    revenueEstimate: e.revenueEstimate ?? null,
    revenueActual: e.revenueActual ?? null,
    epsSurprisePercent: e.epsSurprisePercent ?? null,
    revenueSurprisePercent: e.revenueSurprisePercent ?? null,
    marketCap: e.marketCap ?? null,
    percentChange: e.percentChange ?? null,
    hasReported: e.epsActual != null || e.revenueActual != null,
    price: null,
    priceChangePct: null,
    marketCapDiff: null,
    sector: null,
    stdDev20d: null,
    earningsDayMovePct: null,
    overallScore: null,
    valuationScore: null,
    growthScore: null,
    profitabilityScore: null,
    healthScore: null,
    qualityScore: null,
    ewScore: null,
    ewMaxPossible: null,
    moversReason: null,
    moversCategory: null,
    rvol: null,
    peRatio: null,
    forwardPe: null,
    week52High: null,
    week52Low: null,
    week52Position: null,
    analystBuy: null,
    analystHold: null,
    analystSell: null,
  };
}

/**
 * Read-time enrichment: joins Ticker (marketCap/sector/stdDev20d),
 * AnalysisCache (pillar scores), EwScoreSnapshot (latest), and DailyRef
 * (earnings-day move) onto SSR rows. All batched `IN` queries — bounded
 * by the row count of the requested range, no per-row fetches.
 *
 * Day-move semantics: a BMO report's reaction lands in that day's regular
 * session; an AMC report's lands in the NEXT trading day — we take the
 * first DailyRef strictly after the report date for amc/dmt rows.
 */
async function enrichEarningsRows(
  rows: EarningsSSRRow[],
  rangeStart: string,
  rangeEnd: string,
  opts?: { skipPolygonBackfill?: boolean },
): Promise<void> {
  if (rows.length === 0) return;
  const symbols = [...new Set(rows.map((r) => r.ticker))];
  // DailyRef window: report dates + up to 5d after range end (amc next-session move).
  const refStart = new Date(rangeStart + 'T00:00:00Z');
  const refEnd = new Date(rangeEnd + 'T00:00:00Z');
  refEnd.setUTCDate(refEnd.getUTCDate() + 5);

  const mcapLookback = new Date(Date.now() - 14 * 86400_000);

  const [tickers, mcaps, caches, ews, dailyRefs, fhMetrics, fhRecs] = await Promise.all([
    chunkQuery(symbols, (chunk) =>
      prisma.ticker.findMany({
        where: { symbol: { in: chunk } },
        select: {
          symbol: true, name: true, sector: true, stdDevReturn20d: true,
          lastPrice: true, lastChangePct: true, lastMarketCap: true, lastMarketCapDiff: true,
          moversReason: true, moversCategory: true, latestMoversRVOL: true,
        },
      })
    ),
    // DailyValuationHistory is the live market-cap source (Ticker.lastMarketCap
    // and EarningsCalendar.marketCap are both unpopulated).
    chunkQuery(symbols, (chunk) =>
      prisma.dailyValuationHistory.findMany({
        where: { symbol: { in: chunk }, date: { gte: mcapLookback }, marketCap: { gt: 0 } },
        orderBy: { date: 'desc' },
        select: { symbol: true, marketCap: true },
      })
    ),
    chunkQuery(symbols, (chunk) =>
      prisma.analysisCache.findMany({
        where: { symbol: { in: chunk } },
        select: {
          symbol: true, overallScore: true, valuationScore: true, growthScore: true,
          profitabilityScore: true, healthScore: true, qualityScore: true,
        },
      })
    ),
    chunkQuery(symbols, (chunk) =>
      prisma.ewScoreSnapshot.findMany({
        where: { symbol: { in: chunk } },
        orderBy: { asOfDate: 'desc' },
        select: { symbol: true, totalScore: true, maxPossible: true },
      })
    ),
    chunkQuery(symbols, (chunk) =>
      prisma.dailyRef.findMany({
        where: {
          symbol: { in: chunk },
          regularClose: { gt: 0 },
          date: { gte: refStart, lte: refEnd },
        },
        orderBy: { date: 'asc' },
        select: { symbol: true, date: true, previousClose: true, regularClose: true },
      })
    ),
    chunkQuery(symbols, (chunk) =>
      prisma.finnhubMetrics.findMany({
        where: { symbol: { in: chunk } },
        select: {
          symbol: true, peRatio: true, forwardPe: true,
          week52High: true, week52Low: true, week52Position: true,
        },
      })
    ),
    chunkQuery(symbols, (chunk) =>
      prisma.finnhubRecommendation.findMany({
        where: { symbol: { in: chunk } },
        select: {
          symbol: true, strongBuy: true, buy: true, hold: true, sell: true, strongSell: true,
        },
      })
    ),
  ]);

  const tickerBy = new Map(tickers.map((t) => [t.symbol, t]));
  const cacheBy = new Map(caches.map((c) => [c.symbol, c]));
  const metricsBy = new Map(fhMetrics.map((m) => [m.symbol, m]));
  const recBy = new Map(fhRecs.map((r) => [r.symbol, r]));
  const ewBy = new Map<string, { totalScore: number; maxPossible: number }>();
  for (const e of ews) {
    if (!ewBy.has(e.symbol)) ewBy.set(e.symbol, e); // desc order — first wins
  }
  const mcapBy = new Map<string, number>();
  for (const m of mcaps) {
    if (!mcapBy.has(m.symbol) && m.marketCap !== null) mcapBy.set(m.symbol, m.marketCap);
  }
  // DailyRef.date is ET-midnight (stored 04:00/05:00 UTC) while
  // EarningsCalendar.date is UTC-midnight — match by ET date string.
  const refsBy = new Map<string, { dateStr: string; previousClose: number; regularClose: number | null }[]>();
  for (const r of dailyRefs) {
    const arr = refsBy.get(r.symbol) ?? [];
    arr.push({ dateStr: getDateET(r.date), previousClose: r.previousClose, regularClose: r.regularClose });
    refsBy.set(r.symbol, arr);
  }

  for (const row of rows) {
    const t = tickerBy.get(row.ticker);
    if (t) {
      // Finnhub earnings calendar carries no company names — cron stores the
      // ticker as a placeholder. Prefer the real name from Ticker.
      if (t.name && (!row.companyName || row.companyName === row.ticker)) {
        row.companyName = t.name;
      }
      row.sector = t.sector;
      row.stdDev20d = t.stdDevReturn20d;
      row.price = t.lastPrice != null && Number.isFinite(t.lastPrice) && t.lastPrice > 0 ? t.lastPrice : null;
      // Ticker.lastMarketCapDiff is stored in $B — scale to dollars.
      const scaledDiff = t.lastMarketCapDiff !== null && Number.isFinite(t.lastMarketCapDiff)
        ? t.lastMarketCapDiff * 1e9
        : null;
      row.marketCapDiff = scaledDiff;
      row.moversReason = t.moversReason ?? null;
      row.moversCategory = t.moversCategory ?? null;
      row.rvol = t.latestMoversRVOL ?? null;
    }
    const fm = metricsBy.get(row.ticker);
    if (fm) {
      row.peRatio = fm.peRatio ?? null;
      row.forwardPe = fm.forwardPe ?? null;
      row.week52High = fm.week52High ?? null;
      row.week52Low = fm.week52Low ?? null;
      row.week52Position = fm.week52Position ?? null;
    }
    const rec = recBy.get(row.ticker);
    if (rec) {
      const buy = (rec.strongBuy ?? 0) + (rec.buy ?? 0);
      const hold = rec.hold ?? 0;
      const sell = (rec.sell ?? 0) + (rec.strongSell ?? 0);
      if (buy + hold + sell > 0) {
        row.analystBuy = buy;
        row.analystHold = hold;
        row.analystSell = sell;
      }
    }
    row.marketCap = row.marketCap
      ?? mcapBy.get(row.ticker)
      ?? (t?.lastMarketCap != null && t.lastMarketCap > 0 ? t.lastMarketCap * 1e9 : null);
    const c = cacheBy.get(row.ticker);
    if (c) {
      row.overallScore = c.overallScore;
      row.valuationScore = c.valuationScore;
      row.growthScore = c.growthScore;
      row.profitabilityScore = c.profitabilityScore;
      row.healthScore = c.healthScore;
      row.qualityScore = c.qualityScore;
    }
    const ew = ewBy.get(row.ticker);
    if (ew) {
      row.ewScore = Math.round(ew.totalScore);
      row.ewMaxPossible = Math.round(ew.maxPossible);
    }

    // Earnings-day move only for reported rows.
    if (row.hasReported) {
      const refs = refsBy.get(row.ticker);
      if (refs && refs.length > 0) {
        const afterReport = row.time === 'bmo'
          ? refs.find((r) => r.dateStr === row.date)
          : refs.find((r) => r.dateStr > row.date); // amc/tbd → next session
        if (afterReport && afterReport.previousClose > 0 && afterReport.regularClose !== null) {
          row.earningsDayMovePct =
            ((afterReport.regularClose - afterReport.previousClose) / afterReport.previousClose) * 100;
          row.percentChange = row.percentChange ?? row.earningsDayMovePct;
        }
      }
    }

    // Reported rows show the earnings-day reaction; upcoming rows show the
    // live day move from Ticker.
    row.priceChangePct = (row.hasReported ? (row.earningsDayMovePct ?? t?.lastChangePct) : t?.lastChangePct) ?? null;
  }

  // Last resort for symbols outside the tracked universe (CEFs, small caps):
  // Polygon ticker-details + snapshot, Redis-cached — fills marketCap/price.
  if (!opts?.skipPolygonBackfill) {
    await backfillEarningsMarketData(rows).catch((e) =>
      console.warn('[earningsSSR] polygon backfill failed:', e)
    );
  }
}

/**
 * Polygon backfill for tickers outside our tracked universe (closed-end
 * funds, small caps not in Ticker). Without it the day table shows '—' for
 * most non-S&P reporters. Ticker-details gives market_cap (or shares to
 * derive it); snapshot gives a ~15min-delayed price; prevClose goes through
 * the dated-agg getPreviousClose — snapshot.prevDay.c rolls to today's close
 * post-market and would corrupt the % (Sep-30 incident). Redis-cached 6h.
 */
async function backfillEarningsMarketData(rows: EarningsSSRRow[]): Promise<void> {
  const missing = rows.filter((r) => r.marketCap == null || r.price == null).map((r) => r.ticker);
  if (missing.length === 0) return;
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey) return;

  interface ExtData { mcap: number | null; price: number | null; pct: number | null }
  const posNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

  await Promise.allSettled(missing.slice(0, 40).map(async (sym) => {
    const cacheKey = `earnings:ext:v2:${sym}`;
    let data: ExtData | null = null;
    try { data = (await getCachedData(cacheKey)) as ExtData | null; } catch {}

    if (!data) {
      const [detRes, snapRes] = await Promise.all([
        fetch(`https://api.polygon.io/v3/reference/tickers/${sym}?apiKey=${apiKey}`, { signal: AbortSignal.timeout(8000) })
          .then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers/${sym}?apiKey=${apiKey}`, { signal: AbortSignal.timeout(8000) })
          .then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      const det = detRes?.results;
      const snap = snapRes?.ticker;
      // Polygon returns day.c === 0 before the first regular trade of the day;
      // never treat 0 as a real price (0 ?? lastTrade would poison pct to -100% and marketCapDiff to -Infinity).
      const price =
        posNum(snap?.day?.c) ??
        posNum(snap?.lastTrade?.p) ??
        posNum(snap?.min?.c) ??
        posNum(snap?.prevDay?.c);
      let mcap: number | null = posNum(det?.market_cap);
      const shares = posNum(det?.weighted_shares_outstanding) ?? posNum(det?.share_class_shares_outstanding);
      if (mcap == null && price != null && shares != null) mcap = price * shares;
      const prevClose = price != null ? await getPreviousClose(sym).catch(() => 0) : 0;
      const pct = price != null && prevClose > 0 ? (price / prevClose - 1) * 100 : null;
      data = { mcap, price, pct: pct != null && Number.isFinite(pct) ? pct : null };
      try { await setCachedData(cacheKey, data, 6 * 3600); } catch {}
    }

    const row = rows.find((r) => r.ticker === sym);
    if (!row || !data) return;
    const safeMcap = posNum(data.mcap);
    const safePrice = posNum(data.price);
    const safePct =
      data.pct != null && Number.isFinite(data.pct) && data.pct > -99.9 && data.pct < 10_000
        ? data.pct
        : null;
    row.marketCap = row.marketCap ?? safeMcap;
    row.price = row.price ?? safePrice;
    row.priceChangePct = row.priceChangePct ?? safePct;
    if (row.marketCapDiff == null && safeMcap != null && safePct != null) {
      const denom = 1 + safePct / 100;
      if (denom > 0.001) {
        const diff = safeMcap - safeMcap / denom;
        if (Number.isFinite(diff)) row.marketCapDiff = diff;
      }
    }
  }));
}

export interface EarningsWeekDay {
  date: string;
  preMarket: EarningsSSRRow[];
  afterMarket: EarningsSSRRow[];
  timeTbd: EarningsSSRRow[];
}

/**
 * Get earnings for a Mon-Sun week as a date-keyed map.
 * Shared by homepage SSR and /api/earnings/week — one data shape for both.
 * weekStartStr: YYYY-MM-DD of Monday.
 */
export async function getEarningsWeekMap(
  weekStartStr: string,
): Promise<Record<string, EarningsWeekDay>> {
  try {
    const weekDates: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStartStr + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + i);
      weekDates.push(d.toISOString().split('T')[0] ?? '');
    }

    const start = new Date(weekDates[0] + 'T00:00:00Z');
    const end = new Date(weekDates[6] + 'T23:59:59Z');

    const rows = await prisma.earningsCalendar.findMany({
      where: { date: { gte: start, lte: end } },
      orderBy: [{ date: 'asc' }, { time: 'asc' }, { ticker: 'asc' }],
    });

    const byDate = new Map<string, EarningsSSRRow[]>();
    const allRows: EarningsSSRRow[] = [];
    for (const r of rows) {
      const parsed = rowFromDB(r);
      const existing = byDate.get(parsed.date) ?? [];
      existing.push(parsed);
      byDate.set(parsed.date, existing);
      allRows.push(parsed);
    }

    try {
      await enrichEarningsRows(allRows, weekDates[0]!, weekDates[6]!, { skipPolygonBackfill: true });
    } catch (e) {
      console.warn('[earningsSSR] week enrichment failed, continuing without:', e);
    }

    const map: Record<string, EarningsWeekDay> = {};
    for (const dateStr of weekDates) {
      const dayRows = byDate.get(dateStr) ?? [];
      map[dateStr] = {
        date: dateStr,
        preMarket: dayRows.filter((r) => r.time === 'bmo'),
        afterMarket: dayRows.filter((r) => r.time === 'amc'),
        timeTbd: dayRows.filter((r) => r.time === 'tbd'),
      };
    }
    return map;
  } catch (error) {
    console.error('[earningsSSR] Failed to fetch week map:', error);
    return {};
  }
}

/**
 * All earnings dates with per-day row counts — backs the month calendar's
 * day badges. Shared by /api/earnings/dates and the /earnings SSR page so
 * SSR doesn't self-fetch over HTTP.
 */
export async function getEarningsDateCounts(): Promise<{ date: string; count: number }[] | null> {
  try {
    const rows = await prisma.earningsCalendar.findMany({
      select: { date: true },
    });
    const dateMap = new Map<string, number>();
    for (const row of rows) {
      const dateStr = row.date.toISOString().split('T')[0] ?? '';
      dateMap.set(dateStr, (dateMap.get(dateStr) ?? 0) + 1);
    }
    return [...dateMap.entries()]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch (error) {
    console.error('[earningsSSR] Failed to fetch date counts:', error);
    return null;
  }
}

/**
 * Get earnings for a date range from EarningsCalendar DB table.
 * This is the SSR source — no Redis, no live API calls.
 */
export async function getEarningsRange(
  startDate: string,
  endDate: string,
  opts?: { enrich?: boolean },
): Promise<EarningsSSRGroup[]> {
  try {
    const start = new Date(startDate + 'T00:00:00Z');
    const end = new Date(endDate + 'T23:59:59Z');

    const rows = await prisma.earningsCalendar.findMany({
      where: {
        date: { gte: start, lte: end },
      },
      orderBy: [{ date: 'asc' }, { time: 'asc' }, { ticker: 'asc' }],
    });

    // Group by date
    const byDate = new Map<string, EarningsSSRRow[]>();
    const allRows: EarningsSSRRow[] = [];
    for (const r of rows) {
      const parsed = rowFromDB(r);
      const existing = byDate.get(parsed.date) ?? [];
      existing.push(parsed);
      byDate.set(parsed.date, existing);
      allRows.push(parsed);
    }

    if (opts?.enrich) {
      try {
        await enrichEarningsRows(allRows, startDate, endDate);
      } catch (e) {
        // Enrichment is additive — never block the earnings list on it.
        console.warn('[earningsSSR] enrichment failed, continuing without:', e);
      }
    }

    // Build groups for each date in range
    const groups: EarningsSSRGroup[] = [];
    const current = new Date(startDate + 'T00:00:00Z');
    const endObj = new Date(endDate + 'T00:00:00Z');
    while (current <= endObj) {
      const dateStr = current.toISOString().split('T')[0] ?? '';
      const dayRows = byDate.get(dateStr) ?? [];
      groups.push({
        date: dateStr,
        preMarket: dayRows.filter((r) => r.time === 'bmo'),
        afterMarket: dayRows.filter((r) => r.time === 'amc'),
        timeTbd: dayRows.filter((r) => r.time === 'tbd'),
        total: dayRows.length,
      });
      current.setUTCDate(current.getUTCDate() + 1);
    }

    return groups;
  } catch (error) {
    console.error('[earningsSSR] Failed to fetch earnings range:', error);
    // Build-time prerender has no DB — return empty there (ISR regenerates
    // with real data on first request). At RUNTIME throw instead of returning
    // [] so a transient DB error can't get ISR-cached as "No earnings
    // scheduled" (keeps last good version / surfaces as 500).
    if (process.env.NEXT_PHASE === 'phase-production-build') return [];
    throw error;
  }
}

/**
 * Get upcoming earnings (next N days from today).
 */
export async function getUpcomingEarnings(days: number = 14): Promise<EarningsSSRRow[]> {
  try {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0] ?? '';
    const endDate = new Date(today);
    endDate.setUTCDate(endDate.getUTCDate() + days);
    const endStr = endDate.toISOString().split('T')[0] ?? '';

    const groups = await getEarningsRange(todayStr, endStr);
    return groups.flatMap((g) => [...g.preMarket, ...g.afterMarket, ...g.timeTbd]);
  } catch {
    return [];
  }
}

/**
 * Get recently reported earnings (past N days).
 */
export async function getReportedEarnings(days: number = 7): Promise<EarningsSSRRow[]> {
  try {
    const today = new Date();
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - days);
    const startStr = start.toISOString().split('T')[0] ?? '';
    const endStr = today.toISOString().split('T')[0] ?? '';

    const groups = await getEarningsRange(startStr, endStr);
    return groups
      .flatMap((g) => [...g.preMarket, ...g.afterMarket, ...g.timeTbd])
      .filter((r) => r.hasReported);
  } catch {
    return [];
  }
}

/**
 * Get earnings for a specific ticker (upcoming + recent reported).
 */
export async function getEarningsForTicker(
  ticker: string,
  daysBack: number = 90,
  daysForward: number = 30,
): Promise<{ upcoming: EarningsSSRRow[]; recent: EarningsSSRRow[] }> {
  try {
    const today = new Date();
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - daysBack);
    const end = new Date(today);
    end.setUTCDate(end.getUTCDate() + daysForward);

    const rows = await prisma.earningsCalendar.findMany({
      where: {
        ticker: ticker.toUpperCase(),
        date: { gte: start, lte: end },
      },
      orderBy: { date: 'desc' },
    });

    const parsed = rows.map(rowFromDB);
    const todayStr = today.toISOString().split('T')[0] ?? '';

    return {
      upcoming: parsed.filter((r) => r.date >= todayStr),
      recent: parsed.filter((r) => r.date < todayStr),
    };
  } catch {
    return { upcoming: [], recent: [] };
  }
}
