import { getCachedData, setCachedData } from '@/lib/redis/operations';

const CACHE_TTL_SECONDS = 21_600; // 6 hours — FINRA SI is bi-monthly, SV daily, MSPR monthly
const FETCH_TIMEOUT_MS = 3500;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export interface InsiderSentimentMonth {
  year: number;
  month: number;
  label: string;
  change: number;
  mspr: number;
}

export interface InsiderSentimentData {
  months: InsiderSentimentMonth[];
  latestMspr: number;
  avg3mMspr: number | null;
  netShares12m: number;
  signal: 'bullish' | 'bearish' | 'neutral';
}

export interface ShortInterestPoint {
  settlementDate: string;
  shortInterest: number;
  avgDailyVolume: number;
  daysToCover: number;
}

export interface ShortInterestData {
  latest: ShortInterestPoint;
  prevShortInterest: number | null;
  changePct: number | null;
  shortPctOfShares: number | null;
  history: ShortInterestPoint[];
  level: 'low' | 'moderate' | 'elevated' | 'high';
}

export interface ShortVolumePoint {
  date: string;
  shortVolume: number;
  totalVolume: number;
  shortVolumeRatio: number;
}

export interface ShortVolumeData {
  latest: ShortVolumePoint;
  avg10dRatio: number;
  days: ShortVolumePoint[];
}

export interface MarketPositioningData {
  insiderSentiment: InsiderSentimentData | null;
  shortInterest: ShortInterestData | null;
  shortVolume: ShortVolumeData | null;
}

export interface RawInsiderSentimentItem {
  year?: number;
  month?: number;
  change?: number;
  mspr?: number;
}

export interface RawShortInterestItem {
  settlement_date?: string;
  short_interest?: number;
  avg_daily_volume?: number;
  days_to_cover?: number;
}

export interface RawShortVolumeItem {
  date?: string;
  short_volume?: number;
  total_volume?: number;
  short_volume_ratio?: number;
}

/**
 * Normalize Finnhub /stock/insider-sentiment monthly rows into a trailing
 * 12-month chronological series with summary statistics.
 */
export function buildInsiderSentiment(raw: RawInsiderSentimentItem[] | null | undefined): InsiderSentimentData | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const valid = raw
    .filter(
      (r): r is { year: number; month: number; change: number; mspr: number } =>
        typeof r.year === 'number' &&
        typeof r.month === 'number' &&
        r.month >= 1 &&
        r.month <= 12 &&
        typeof r.change === 'number' &&
        Number.isFinite(r.change) &&
        typeof r.mspr === 'number' &&
        Number.isFinite(r.mspr),
    )
    .sort((a, b) => (a.year !== b.year ? a.year - b.year : a.month - b.month));

  if (valid.length === 0) return null;

  const recent = valid.slice(-12);
  const months: InsiderSentimentMonth[] = recent.map((r) => ({
    year: r.year,
    month: r.month,
    label: `${MONTH_SHORT[r.month - 1]} ${String(r.year).slice(-2)}`,
    change: r.change,
    mspr: Math.max(-100, Math.min(100, r.mspr)),
  }));

  const latestMspr = months[months.length - 1]!.mspr;
  const last3 = months.slice(-3);
  const avg3mMspr = last3.length > 0 ? last3.reduce((s, m) => s + m.mspr, 0) / last3.length : null;
  const netShares12m = months.reduce((s, m) => s + m.change, 0);

  const ref = avg3mMspr ?? latestMspr;
  // Never emit a contradictory "bullish" signal when both the latest month and
  // trailing 12-month net share flow are negative (net insider selling).
  let signal: InsiderSentimentData['signal'] = 'neutral';
  if (ref >= 15 && latestMspr >= 0 && netShares12m >= 0) {
    signal = 'bullish';
  } else if (ref <= -15 || (latestMspr <= -15 && netShares12m < 0)) {
    signal = 'bearish';
  }

  return { months, latestMspr, avg3mMspr, netShares12m, signal };
}

/**
 * Normalize Polygon /stocks/v1/short-interest settlement snapshots (descending
 * or unsorted) into latest metrics + chronological 6-month history.
 */
export function buildShortInterest(
  raw: RawShortInterestItem[] | null | undefined,
  sharesOutstanding: number | null | undefined,
): ShortInterestData | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const valid: ShortInterestPoint[] = raw
    .filter(
      (r): r is { settlement_date: string; short_interest: number; avg_daily_volume: number; days_to_cover: number } =>
        typeof r.settlement_date === 'string' &&
        r.settlement_date.length >= 10 &&
        typeof r.short_interest === 'number' &&
        Number.isFinite(r.short_interest) &&
        r.short_interest >= 0 &&
        typeof r.avg_daily_volume === 'number' &&
        Number.isFinite(r.avg_daily_volume) &&
        typeof r.days_to_cover === 'number' &&
        Number.isFinite(r.days_to_cover),
    )
    .map((r) => ({
      settlementDate: r.settlement_date.slice(0, 10),
      shortInterest: r.short_interest,
      avgDailyVolume: r.avg_daily_volume,
      daysToCover: r.days_to_cover,
    }))
    .sort((a, b) => a.settlementDate.localeCompare(b.settlementDate));

  if (valid.length === 0) return null;

  const history = valid.slice(-12);
  const latest = history[history.length - 1]!;
  const prev = history.length >= 2 ? history[history.length - 2]! : null;
  const prevShortInterest = prev ? prev.shortInterest : null;
  const changePct =
    prevShortInterest != null && prevShortInterest > 0
      ? ((latest.shortInterest - prevShortInterest) / prevShortInterest) * 100
      : null;

  let shortPctOfShares: number | null = null;
  if (sharesOutstanding != null && Number.isFinite(sharesOutstanding) && sharesOutstanding > 0) {
    const pct = (latest.shortInterest / sharesOutstanding) * 100;
    if (pct >= 0 && pct <= 150) {
      shortPctOfShares = pct;
    }
  }

  let level: ShortInterestData['level'] = 'low';
  if (shortPctOfShares != null) {
    if (shortPctOfShares >= 15 || latest.daysToCover >= 8) level = 'high';
    else if (shortPctOfShares >= 8 || latest.daysToCover >= 5) level = 'elevated';
    else if (shortPctOfShares >= 3 || latest.daysToCover >= 3) level = 'moderate';
  } else {
    if (latest.daysToCover >= 8) level = 'high';
    else if (latest.daysToCover >= 5) level = 'elevated';
    else if (latest.daysToCover >= 3) level = 'moderate';
  }

  return { latest, prevShortInterest, changePct, shortPctOfShares, history, level };
}

/**
 * Normalize Polygon /stocks/v1/short-volume daily records into latest ratio,
 * 10-day average, and chronological daily series.
 */
export function buildShortVolume(raw: RawShortVolumeItem[] | null | undefined): ShortVolumeData | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const valid: ShortVolumePoint[] = raw
    .filter(
      (r): r is { date: string; short_volume: number; total_volume: number; short_volume_ratio?: number } =>
        typeof r.date === 'string' &&
        r.date.length >= 10 &&
        typeof r.short_volume === 'number' &&
        Number.isFinite(r.short_volume) &&
        typeof r.total_volume === 'number' &&
        Number.isFinite(r.total_volume) &&
        r.total_volume > 0,
    )
    .map((r) => {
      const ratio =
        typeof r.short_volume_ratio === 'number' && Number.isFinite(r.short_volume_ratio)
          ? r.short_volume_ratio
          : (r.short_volume / r.total_volume) * 100;
      return {
        date: r.date.slice(0, 10),
        shortVolume: r.short_volume,
        totalVolume: r.total_volume,
        shortVolumeRatio: Math.max(0, Math.min(100, ratio)),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  if (valid.length === 0) return null;

  const days = valid.slice(-10);
  const latest = days[days.length - 1]!;
  const avg10dRatio = days.reduce((s, d) => s + d.shortVolumeRatio, 0) / days.length;

  return { latest, avg10dRatio, days };
}

async function fetchJsonISR<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T | null> {
  try {
    // Must use `next: { revalidate }` (never uncached) because this module can
    // run during ISR rendering of /analysis/[ticker].
    const res = await fetch(url, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchInsiderSentimentCached(symbol: string): Promise<InsiderSentimentData | null> {
  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey || apiKey.startsWith('dummy')) return null;

  const cacheKey = `analysis:insider-sentiment:v1:${symbol}`;
  try {
    const cached = await getCachedData(cacheKey);
    if (cached && typeof cached === 'object' && 'months' in cached) {
      return cached as InsiderSentimentData;
    }
  } catch {}

  const now = new Date();
  const toStr = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - 550 * 86_400_000); // ~18 months
  const fromStr = fromDate.toISOString().slice(0, 10);

  const url =
    `https://finnhub.io/api/v1/stock/insider-sentiment?symbol=${encodeURIComponent(symbol)}` +
    `&from=${fromStr}&to=${toStr}&token=${apiKey}`;
  const payload = await fetchJsonISR<{ data?: RawInsiderSentimentItem[] }>(url);
  const parsed = buildInsiderSentiment(payload?.data);

  if (parsed) {
    try {
      await setCachedData(cacheKey, parsed, CACHE_TTL_SECONDS);
    } catch {}
  }
  return parsed;
}

interface CachedShortPayload {
  shortInterestRaw: RawShortInterestItem[];
  shortVolumeRaw: RawShortVolumeItem[];
}

async function fetchShortDataCached(
  symbol: string,
  sharesOutstanding: number | null | undefined,
): Promise<{ shortInterest: ShortInterestData | null; shortVolume: ShortVolumeData | null }> {
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey || apiKey.startsWith('dummy')) {
    return { shortInterest: null, shortVolume: null };
  }

  const cacheKey = `analysis:short-data:v1:${symbol}`;
  try {
    const cached = (await getCachedData(cacheKey)) as CachedShortPayload | null;
    if (cached && typeof cached === 'object' && Array.isArray(cached.shortInterestRaw)) {
      return {
        shortInterest: buildShortInterest(cached.shortInterestRaw, sharesOutstanding),
        shortVolume: buildShortVolume(cached.shortVolumeRaw),
      };
    }
  } catch {}

  const enc = encodeURIComponent(symbol);
  const [siPayload, svPayload] = await Promise.all([
    fetchJsonISR<{ results?: RawShortInterestItem[] }>(
      `https://api.polygon.io/stocks/v1/short-interest?ticker=${enc}&sort=settlement_date.desc&limit=12&apiKey=${apiKey}`,
    ),
    fetchJsonISR<{ results?: RawShortVolumeItem[] }>(
      `https://api.polygon.io/stocks/v1/short-volume?ticker=${enc}&sort=date.desc&limit=10&apiKey=${apiKey}`,
    ),
  ]);

  const shortInterestRaw = Array.isArray(siPayload?.results) ? siPayload.results : [];
  const shortVolumeRaw = Array.isArray(svPayload?.results) ? svPayload.results : [];

  if (shortInterestRaw.length > 0 || shortVolumeRaw.length > 0) {
    try {
      await setCachedData(cacheKey, { shortInterestRaw, shortVolumeRaw }, CACHE_TTL_SECONDS);
    } catch {}
  }

  return {
    shortInterest: buildShortInterest(shortInterestRaw, sharesOutstanding),
    shortVolume: buildShortVolume(shortVolumeRaw),
  };
}

/**
 * Fetch combined market positioning signals for a ticker:
 * - Finnhub Insider Sentiment (MSPR, trailing 12M)
 * - Polygon Short Interest (bi-monthly FINRA, 6M history + % of shares)
 * - Polygon Daily Short Volume (trailing 10 trading days)
 */
export async function getMarketPositioning(
  symbol: string,
  sharesOutstanding?: number | null,
): Promise<MarketPositioningData> {
  const upper = symbol.toUpperCase();
  const [insiderSentiment, shortData] = await Promise.all([
    fetchInsiderSentimentCached(upper),
    fetchShortDataCached(upper, sharesOutstanding),
  ]);
  return {
    insiderSentiment,
    shortInterest: shortData.shortInterest,
    shortVolume: shortData.shortVolume,
  };
}
