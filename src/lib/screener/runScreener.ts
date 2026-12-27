import { prisma } from '@/lib/db/prisma';
import { getCachedData, setCachedData } from '@/lib/redis/operations';
import { downsampleSeries, RANGE_FILTERS, SCORE_FILTERS, ADVANCED_FILTERS, ANALYSIS_SORT_FIELDS, VERDICT_FILTERS, VERDICT_PARAM_VALUES, MARKET_CAP_PRESETS, parseScreenerSearch } from '@/lib/utils/screener';
import {
    NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS,
    PRIVATE_PRE_IPO_SYMBOLS,
} from '@/lib/universe/assetClassification';
import { computeTrendSignal, type TrendSignal } from '@/lib/analysis/trendSignal';
import { getTrendQualifiedSymbols } from '@/lib/analysis/trendUniverse';

const SCREENER_CACHE_TTL = 600; // 10 minutes
const L1_SCREENER_TTL_MS = 5 * 60 * 1000;
const L1_INDUSTRIES_TTL_MS = 60 * 60 * 1000;
const MAX_L1_ENTRIES = 30;

const screenerL1 = new Map<string, { fetchedAt: number; body: Record<string, any> }>();
const screenerInflight = new Map<string, Promise<Record<string, any>>>();
let industriesMapL1: { fetchedAt: number; all: string[]; bySector: Record<string, string[]> } | null = null;

function cleanIndustryList(raw: (string | null | undefined)[]): string[] {
    return [...new Set(raw.filter((i): i is string => !!i && i !== 'Unknown' && !/^SIC:\s*\d+/i.test(i)))]
        .sort((a, b) => a.localeCompare(b));
}

async function getScreenerIndustriesData(): Promise<{ all: string[]; bySector: Record<string, string[]> }> {
    if (industriesMapL1 && Date.now() - industriesMapL1.fetchedAt < L1_INDUSTRIES_TTL_MS) {
        return { all: industriesMapL1.all, bySector: industriesMapL1.bySector };
    }
    const rows = await prisma.ticker.findMany({
        where: {
            lastPrice: { gt: 0 },
            lastMarketCap: { gt: 0 },
            industry: { not: null },
        },
        distinct: ['sector', 'industry'],
        select: { sector: true, industry: true },
    });
    const bySectorSets = new Map<string, Set<string>>();
    const allRaw: string[] = [];
    for (const r of rows) {
        if (!r.industry || r.industry === 'Unknown' || /^SIC:\s*\d+/i.test(r.industry)) continue;
        allRaw.push(r.industry);
        if (r.sector) {
            let s = bySectorSets.get(r.sector);
            if (!s) {
                s = new Set<string>();
                bySectorSets.set(r.sector, s);
            }
            s.add(r.industry);
        }
    }
    const bySector: Record<string, string[]> = {};
    for (const [sec, set] of bySectorSets) {
        bySector[sec] = [...set].sort((a, b) => a.localeCompare(b));
    }
    const all = cleanIndustryList(allRaw);
    industriesMapL1 = { fetchedAt: Date.now(), all, bySector };
    return { all, bySector };
}

/**
 * Shared screener pipeline — used by /api/analysis/screener (HTTP layer adds
 * NextResponse/status) and by /screener page SSR (initialData for the first
 * paint, replacing the old client-only "Searching..." state).
 *
 * Parses filter params, checks the Redis cache, runs the Prisma query and
 * returns the JSON-serialisable response body.
 */
export async function runScreener(searchParams: URLSearchParams): Promise<Record<string, any>> {
    // NaN-safe param parsing — `?minHealth=abc` must not leak NaN into
    // Prisma filters (it would throw / return garbage instead of ignoring
    // the filter).
    const num = (key: string): number | undefined => {
        const v = searchParams.get(key);
        if (!v) return undefined;
        const n = parseFloat(v);
        return isFinite(n) ? n : undefined;
    };
    const int = (key: string): number | undefined => {
        const v = searchParams.get(key);
        if (!v) return undefined;
        const n = parseInt(v, 10);
        return isFinite(n) ? n : undefined;
    };

    // Score + advanced filters — param→AnalysisCache mapping lives in the
    // SCORE_FILTERS/ADVANCED_FILTERS registries (shared with the UI + saved-
    // screen validator). Accept both API names (minValuation/minProfitability)
    // and URL/preset aliases (minValue/minProfit) so presetToQueryString() and
    // saved-screen deep links work identically when passed to runScreener.
    const scoreRanges: { field: string; min?: number; max?: number }[] = [];
    for (const d of SCORE_FILTERS) {
        const lo = num(d.apiMin) ?? num(d.urlMin);
        const hi = num(d.apiMax) ?? num(d.urlMax);
        if (lo !== undefined || hi !== undefined) {
            const r: { field: string; min?: number; max?: number } = { field: d.field };
            if (lo !== undefined) r.min = lo;
            if (hi !== undefined) r.max = hi;
            scoreRanges.push(r);
        }
    }
    for (const d of ADVANCED_FILTERS) {
        const v = 'int' in d && d.int ? int(d.param) : num(d.param);
        if (v !== undefined) {
            scoreRanges.push({ field: d.field, ...(d.param.startsWith('min') ? { min: v } : { max: v }) });
        }
    }
    const sector = searchParams.get('sector') || undefined;
    const industry = searchParams.get('industry') || undefined;

    // Verdict enum filters — atomic axes of the persisted PMP verdict
    // (fund=strong|mixed|weak, val=cheap|fair|expensive|unknown on
    // AnalysisCache.fundLevel/valLevel). `verdict=<fund>_<val>` pins the exact
    // verdictKey for headline-level deep links; invalid values are ignored.
    const enumFilters: { field: string; value: string }[] = [];
    for (const d of VERDICT_FILTERS) {
        const v = searchParams.get(d.param);
        if (v && VERDICT_PARAM_VALUES[d.key].includes(v)) enumFilters.push({ field: d.field, value: v });
    }
    const enumKey = enumFilters.map((r) => `ac.${r.field}=${r.value}`).join('|');
    // Backtested "fundamentals confirm trend" combo — server-side symbol filter
    const trendConfirmed = searchParams.get('trendConfirmed') === '1';
    // Optional ETF filter — exclude ETF / LEVERAGED_ETF rows when user wants pure equities
    const excludeEtfs = searchParams.get('excludeEtfs') === '1';
    // Search: symbol or company name (case-insensitive contains)
    const q = searchParams.get('q')?.trim() || undefined;
    // Market Cap filter (in billions) — accept explicit minMarketCap/maxMarketCap
    // or the URL/preset shorthand `mcap=mega|large|midplus|mid|small`.
    const mcapId = searchParams.get('mcap');
    const mcapPreset = mcapId ? MARKET_CAP_PRESETS.find((p) => p.id === mcapId) : undefined;
    const minMarketCap = num('minMarketCap') ?? mcapPreset?.min;
    const maxMarketCap = num('maxMarketCap') ?? mcapPreset?.max;

    // Range filters driven by RANGE_FILTERS — the single registry that maps
    // every min<Cap>/max<Cap> param to its target: Ticker column (price,
    // changePct), FinnhubMetrics relation (roe, peRatio, …) or
    // InsiderAggregate relation (netBuyValue90d, netBuyPct90d). Adding a new
    // filterable metric = one line in screener.ts.
    const metricRanges: { source: string; field: string; min?: number; max?: number }[] = [];
    for (const def of RANGE_FILTERS) {
        const cap = def.key[0]!.toUpperCase() + def.key.slice(1);
        const lo = num(`min${cap}`);
        const hi = num(`max${cap}`);
        if (lo !== undefined || hi !== undefined) {
            const range: { source: string; field: string; min?: number; max?: number } = { source: def.source, field: def.field ?? def.key };
            if (lo !== undefined) range.min = lo;
            if (hi !== undefined) range.max = hi;
            metricRanges.push(range);
        }
    }
    const tickerRanges = metricRanges.filter((r) => r.source === 'ticker');
    const finnhubRanges = metricRanges.filter((r) => r.source === 'finnhub');
    const insiderRanges = metricRanges.filter((r) => r.source === 'insider');
    const recommendationRanges = metricRanges.filter((r) => r.source === 'recommendation');
    const analysisRanges = metricRanges.filter((r) => r.source === 'analysis');

    // Price & day-change ranges (Ticker columns, source='ticker')
    const minPrice = tickerRanges.find((r) => r.field === 'lastPrice')?.min;
    const maxPrice = tickerRanges.find((r) => r.field === 'lastPrice')?.max;
    const minChangePct = tickerRanges.find((r) => r.field === 'lastChangePct')?.min;
    const maxChangePct = tickerRanges.find((r) => r.field === 'lastChangePct')?.max;
    const minEmployees = tickerRanges.find((r) => r.field === 'employees')?.min;
    const maxEmployees = tickerRanges.find((r) => r.field === 'employees')?.max;

    // Pagination & Sorting — clamp NaN/negative/oversized values
    const page = Math.max(1, int('page') ?? 1);
    const limit = Math.min(200, Math.max(1, int('limit') ?? 50));
    const sortParams = searchParams.get('sort') || 'ticker.lastMarketCap:desc';
    const parts = sortParams.split(':');
    const sortField = parts[0] || 'ticker.lastMarketCap';
    const sortOrder = (parts[1] === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc';

    // Build cache key from query params — ranges serialize as
    // source.field=min-max so any registry key busts the cache correctly.
    const metricsKey = metricRanges
        .map((r) => `${r.source}.${r.field}=${r.min ?? ''}-${r.max ?? ''}`)
        .join('|');
    // scoreRanges serializes like metricRanges — deterministic field order
    // (registry order) means equal filter sets share one cache entry.
    const scoresKey = scoreRanges
        .map((r) => `ac.${r.field}=${r.min ?? ''}-${r.max ?? ''}`)
        .join('|');
    const cacheKey = `screener:v4:${scoresKey}:${sector || ''}:${industry || ''}:${q || ''}:${minMarketCap ?? ''}:${maxMarketCap ?? ''}:${metricsKey}:${enumKey}:${trendConfirmed ? 'tc1' : ''}:${excludeEtfs ? 'noetf' : ''}:${page}:${limit}:${sortParams}`;
    const l1Hit = screenerL1.get(cacheKey);
    if (l1Hit && Date.now() - l1Hit.fetchedAt < L1_SCREENER_TTL_MS) {
        return l1Hit.body;
    }
    try {
        const cached = await getCachedData(cacheKey);
        if (cached) {
            screenerL1.set(cacheKey, { fetchedAt: Date.now(), body: cached as Record<string, any> });
            return cached as Record<string, any>;
        }
    } catch {}

    const pending = screenerInflight.get(cacheKey);
    if (pending) return pending;

    const job = (async (): Promise<Record<string, any>> => {
    try {
        // ── Base query: Ticker (ALL active stocks with a price and market cap) ──
        const tickerWhere: any = { lastPrice: { gt: 0 }, lastMarketCap: { gt: 0 } };
        const andClauses: any[] = [];
        if (excludeEtfs) {
            tickerWhere.assetType = 'STOCK';
            andClauses.push({ symbol: { notIn: [...NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS] } });
        } else if (!q) {
            // Private/pre-IPO tickers (ANT, SPCX) never appear in default public screener rankings
            // unless explicitly searched by symbol/name.
            andClauses.push({ assetType: { notIn: ['PRIVATE', 'PRIVATE_PRE_IPO'] } });
            andClauses.push({ symbol: { notIn: Array.from(PRIVATE_PRE_IPO_SYMBOLS) } });
        }
        if (sector) tickerWhere.sector = sector;
        if (industry) tickerWhere.industry = industry;
        if (q) {
            // SQLite has no `mode: 'insensitive'` — match raw, lower, upper
            // and Title Case variants (company names are stored Title Case:
            // "apple" must find "Apple Inc.").
            const nameContainsVariants = (text: string) => {
                const title = text.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
                const smartTitle = text
                    .toLowerCase()
                    .split(/\s+/)
                    .map((w, i) => (i > 0 && ['of', 'and', 'the', 'for', 'in', 'on'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
                    .join(' ');
                const variants = [...new Set([text, text.toLowerCase(), text.toUpperCase(), title, smartTitle])];
                return variants.map((v) => ({ name: { contains: v } }));
            };

            const parsed = parseScreenerSearch(q);
            if (parsed.mode === 'tickers') {
                andClauses.push({ symbol: { in: parsed.symbols } });
            } else if (parsed.mode === 'tickers_or_phrase') {
                andClauses.push({
                    OR: [
                        { symbol: { in: parsed.symbols } },
                        ...nameContainsVariants(parsed.phrase),
                    ],
                });
            } else if (parsed.mode === 'multi_terms') {
                const orTerms: any[] = [];
                for (const t of parsed.terms) {
                    if (t.ticker) {
                        orTerms.push({ symbol: t.ticker });
                    } else if (t.raw) {
                        orTerms.push(...nameContainsVariants(t.raw));
                    }
                }
                if (orTerms.length > 0) andClauses.push({ OR: orTerms });
            } else if (parsed.mode === 'single') {
                const orTerms: any[] = [{ symbol: { startsWith: parsed.tickerPrefix } }];
                if (parsed.allowNameContains) {
                    orTerms.push(...nameContainsVariants(parsed.token));
                }
                andClauses.push({ OR: orTerms });
            }
        }
        // Market Cap filter (stored in billions on Ticker)
        if (minMarketCap !== undefined || maxMarketCap !== undefined) {
            tickerWhere.lastMarketCap = { gt: 0 };
            if (minMarketCap !== undefined) tickerWhere.lastMarketCap.gte = minMarketCap;
            if (maxMarketCap !== undefined) tickerWhere.lastMarketCap.lte = maxMarketCap;
        }
        // Market / Ticker column range filters (lastPrice, lastChangePct,
        // employees, latestMoversRVOL, stdDevReturn20d).
        for (const r of tickerRanges) {
            tickerWhere[r.field] = { ...(tickerWhere[r.field] ?? {}) };
            if (r.min !== undefined) tickerWhere[r.field].gte = r.min;
            if (r.max !== undefined) tickerWhere[r.field].lte = r.max;
        }

        // ── Relation range filters (FinnhubMetrics + InsiderAggregate) ──
        // Same pattern as analysisCache — an active range requires the
        // relation row, so tickers without coverage drop out.
        if (finnhubRanges.length > 0) {
            const fm: any = {};
            for (const r of finnhubRanges) {
                fm[r.field] = {};
                if (r.min !== undefined) fm[r.field].gte = r.min;
                if (r.max !== undefined) fm[r.field].lte = r.max;
            }
            tickerWhere.finnhubMetrics = { is: fm };
        }
        if (insiderRanges.length > 0) {
            const ins: any = {};
            for (const r of insiderRanges) {
                ins[r.field] = {};
                if (r.min !== undefined) ins[r.field].gte = r.min;
                if (r.max !== undefined) ins[r.field].lte = r.max;
            }
            tickerWhere.insiderAggregate = { is: ins };
        }
        if (recommendationRanges.length > 0) {
            const rec: any = {};
            for (const r of recommendationRanges) {
                rec[r.field] = {};
                if (r.min !== undefined) rec[r.field].gte = r.min;
                if (r.max !== undefined) rec[r.field].lte = r.max;
            }
            tickerWhere.finnhubRecommendation = { is: rec };
        }

        // ── Fundamental filters apply on the AnalysisCache relation ──
        // Score ranges + analysis-derived ranges merge into ONE `is` clause —
        // an active filter requires the relation row, so tickers without
        // analysis are excluded automatically (they cannot match a bound).
        if (scoreRanges.length > 0 || analysisRanges.length > 0 || enumFilters.length > 0) {
            const ac: any = {};
            for (const r of [...scoreRanges, ...analysisRanges]) {
                ac[r.field] = {};
                if (r.min !== undefined) ac[r.field].gte = r.min;
                if (r.max !== undefined) ac[r.field].lte = r.max;
            }
            for (const r of enumFilters) ac[r.field] = r.value;
            tickerWhere.analysisCache = { is: ac };
        }

        // Trend-confirmed preset — restrict to symbols passing the backtested
        // combo signal (universe computed once/hour for all users). Uses AND
        // so it composes mutually with ticker search (`q`).
        if (trendConfirmed) {
            const qualified = await getTrendQualifiedSymbols();
            andClauses.push({ symbol: { in: [...qualified] } });
        }

        if (andClauses.length > 0) {
            tickerWhere.AND = andClauses;
        }

        const where: any = tickerWhere;

        // Build Prisma orderBy — score fields live on analysisCache, market
        // fields on ticker. Nulls (tickers without analysis) always last.
        // AnalysisCache sort whitelist — derived in screener.ts from the
        // score/advanced/analysis registries (any new field is sortable once
        // it has a filter def).
        const SCORE_FIELDS = ANALYSIS_SORT_FIELDS;
        // Insider aggregate sort fields (insider.<field> → insiderAggregate rel)
        const INSIDER_FIELDS = new Set(['netBuyPct90d', 'netBuyValue90d', 'largestBuyValue90d', 'largestSellValue90d', 'uniqueBuyers14d', 'uniqueSellers14d']);
        // Analyst-consensus sort fields (analyst.<field> → finnhubRecommendation rel)
        const ANALYST_FIELDS = new Set(['strongBuy', 'buy', 'hold', 'sell', 'strongSell']);
        // Whitelist of sortable Ticker columns — an arbitrary `sort=ticker.X`
        // value would otherwise reach Prisma orderBy and 500 on unknown fields.
        const TICKER_FIELDS = new Set(['symbol', 'name', 'sector', 'industry', 'employees', 'lastPrice', 'lastChangePct', 'lastMarketCap', 'lastPriceUpdated', 'latestMoversRVOL', 'stdDevReturn20d', 'lastVolume', 'avgVolume20d']);

        let orderBy: any;
        const isMcapDiffSort = sortField === 'ticker.lastMarketCapDiff';
        if (isMcapDiffSort) {
            // marketCapDiff is a derived field (mcap·pct/(100+pct)) — not a DB
            // column, so Prisma can't orderBy it. Handled in fetchPage below.
            orderBy = { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        } else if (sortField.startsWith('ticker.')) {
            const field = sortField.slice('ticker.'.length);
            // Base query is ticker.findMany — ticker fields are direct columns
            orderBy = TICKER_FIELDS.has(field)
                ? { [field]: { sort: sortOrder, nulls: 'last' } }
                : { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        } else if (sortField.startsWith('insider.')) {
            const field = sortField.slice('insider.'.length);
            orderBy = INSIDER_FIELDS.has(field)
                ? { insiderAggregate: { [field]: { sort: sortOrder, nulls: 'last' } } }
                : { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        } else if (sortField.startsWith('analyst.')) {
            const field = sortField.slice('analyst.'.length);
            orderBy = ANALYST_FIELDS.has(field)
                ? { finnhubRecommendation: { [field]: { sort: sortOrder, nulls: 'last' } } }
                : { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        } else if (sortField.startsWith('metrics.')) {
            // FinnhubMetrics columns — whitelist = finnhub-source keys from
            // the shared RANGE_FILTERS registry.
            const field = sortField.slice('metrics.'.length);
            const finnhubKeys = RANGE_FILTERS.filter((d) => d.source === 'finnhub').map((d) => d.field ?? d.key);
            orderBy = finnhubKeys.includes(field)
                ? { finnhubMetrics: { [field]: { sort: sortOrder, nulls: 'last' } } }
                : { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        } else if (SCORE_FIELDS.has(sortField)) {
            orderBy = { analysisCache: { [sortField]: { sort: sortOrder, nulls: 'last' } } };
        } else {
            orderBy = { lastMarketCap: { sort: 'desc', nulls: 'last' } };
        }

        const skip = (page - 1) * limit;

        const include = {
            analysisCache: {
                select: {
                    healthScore: true,
                    profitabilityScore: true,
                    valuationScore: true,
                    growthScore: true,
                    qualityScore: true,
                    moatScore: true,
                    overallScore: true,
                    altmanZ: true,
                    piotroskiScore: true,
                    beneishScore: true,
                    fcfMargin: true,
                    debtRepaymentYears: true,
                    revenueCagr: true,
                    netIncomeCagr: true,
                    epsCagr5y: true,
                    roic: true,
                    priceToCash: true,
                    rsi14: true,
                    sma20Pct: true,
                    sma50Pct: true,
                    sma200Pct: true,
                    perf1m: true,
                    perf3m: true,
                    perf6m: true,
                    perfYtd: true,
                    perf1y: true,
                    fcfConversion: true,
                    marginStability: true,
                    pePercentile: true,
                    peVsMedian1yPct: true,
                    peVsMedian3yPct: true,
                    peVsMedian5yPct: true,
                    peVsMedian10yPct: true,
                    fundLevel: true,
                    valLevel: true,
                    verdictKey: true,
                },
            },
            finnhubRecommendation: {
                select: {
                    strongBuy: true,
                    buy: true,
                    hold: true,
                    sell: true,
                    strongSell: true,
                },
            },
            insiderAggregate: {
                select: {
                    netBuyPct90d: true,
                    netBuyValue90d: true,
                    largestBuyValue90d: true,
                    largestSellValue90d: true,
                    uniqueBuyers14d: true,
                    uniqueSellers14d: true,
                },
            },
            finnhubMetrics: {
                select: {
                    roe: true,
                    roa: true,
                    peRatio: true,
                    forwardPe: true,
                    psRatio: true,
                    pbRatio: true,
                    pegRatio: true,
                    evEbitda: true,
                    evSales: true,
                    priceFreeCashFlow: true,
                    priceCashFlow: true,
                    grossMargin: true,
                    operatingMargin: true,
                    netMargin: true,
                    revenueGrowth: true,
                    earningsGrowth: true,
                    bookValueGrowth: true,
                    dividendYield: true,
                    payoutRatio: true,
                    beta: true,
                    currentRatio: true,
                    quickRatio: true,
                    debtEquityRatio: true,
                    interestCoverage: true,
                    assetTurnover: true,
                    week52Position: true,
                },
            },
        } as const;

        const diffOf = (t: { lastMarketCap: number | null; lastChangePct: number | null }) =>
            t.lastMarketCap != null && t.lastMarketCap > 0 && t.lastChangePct != null && 100 + t.lastChangePct > 0
                ? (t.lastMarketCap * t.lastChangePct) / (100 + t.lastChangePct)
                : null;

        const fetchPage = async () => {
            if (!isMcapDiffSort) {
                return prisma.ticker.findMany({ where, include, orderBy, skip, take: limit });
            }
            // Rank the full match set on a slim projection (mcap·pct/(100+pct)),
            // then load only the page's rows. Nulls sort last either way.
            const slim = await prisma.ticker.findMany({
                where,
                select: { symbol: true, lastMarketCap: true, lastChangePct: true },
            });
            const ranked = [...slim].sort((a, b) => {
                const da = diffOf(a);
                const db = diffOf(b);
                if (da === null && db === null) return 0;
                if (da === null) return 1;
                if (db === null) return -1;
                return sortOrder === 'asc' ? da - db : db - da;
            });
            const pageSymbols = ranked.slice(skip, skip + limit).map((r) => r.symbol);
            const rows = await prisma.ticker.findMany({
                where: { symbol: { in: pageSymbols } },
                include,
            });
            const pos = new Map(pageSymbols.map((s, i) => [s, i]));
            rows.sort((a, b) => (pos.get(a.symbol) ?? 0) - (pos.get(b.symbol) ?? 0));
            return rows;
        };

        const [tickers, total, industriesData] = await Promise.all([
            fetchPage(),
            prisma.ticker.count({ where }),
            getScreenerIndustriesData(),
        ]);
        const industries = sector ? (industriesData.bySector[sector] ?? []) : industriesData.all;
        const industriesBySector = industriesData.bySector;

        // 1Y sparkline — daily closes from DailyValuationHistory (covers ~999
        // symbols, ~4.8y of history), downsampled to ~52 weekly points so the
        // payload stays small (25 rows × ~52 points ≈ 1.3K numbers).
        const symbolList = tickers.map((t) => t.symbol);
        const sparkBySymbol = new Map<string, number[]>();
        const trendBySymbol = new Map<string, TrendSignal | null>();
        if (symbolList.length > 0) {
            try {
                // 410d covers the trend signal's 1Y lookback (±45d base window);
                // the sparkline itself keeps only the last ~366d.
                const historyFrom = new Date(Date.now() - 410 * 24 * 60 * 60 * 1000);
                const sparkFrom = new Date(Date.now() - 366 * 24 * 60 * 60 * 1000);
                const hist = await prisma.dailyValuationHistory.findMany({
                    where: {
                        symbol: { in: symbolList },
                        date: { gte: historyFrom },
                        closePrice: { not: null, gt: 0 },
                    },
                    select: { symbol: true, date: true, closePrice: true, psRatio: true, peRatio: true, marketCap: true },
                    orderBy: { date: 'asc' },
                });
                const grouped = new Map<string, number[]>();
                const rowsBySymbol = new Map<string, typeof hist>();
                for (const r of hist) {
                    const arr = rowsBySymbol.get(r.symbol);
                    if (arr) arr.push(r);
                    else rowsBySymbol.set(r.symbol, [r]);
                    if (r.date >= sparkFrom) {
                        const cl = grouped.get(r.symbol);
                        if (cl) cl.push(r.closePrice!);
                        else grouped.set(r.symbol, [r.closePrice!]);
                    }
                }
                for (const [sym, closes] of grouped) {
                    sparkBySymbol.set(sym, downsampleSeries(closes, 52));
                }
                const sectorBySymbol = new Map(tickers.map((t) => [t.symbol, t.sector]));
                for (const [sym, srows] of rowsBySymbol) {
                    trendBySymbol.set(sym, computeTrendSignal(srows, { sector: sectorBySymbol.get(sym) }));
                }
            } catch (e) {
                console.warn('⚠️ sparkline fetch failed (non-fatal):', e);
            }
        }

        // Flatten to the response shape the UI expects (AnalysisCache fields
        // hoisted to the top level, null for tickers without analysis)
        const results = tickers.map((t) => ({
            symbol: t.symbol,
            sparkline: sparkBySymbol.get(t.symbol) ?? null,
            trendSignal: trendBySymbol.get(t.symbol) ?? null,
            metrics: t.finnhubMetrics ?? null,
            healthScore: t.analysisCache?.healthScore ?? null,
            profitabilityScore: t.analysisCache?.profitabilityScore ?? null,
            valuationScore: t.analysisCache?.valuationScore ?? null,
            growthScore: t.analysisCache?.growthScore ?? null,
            qualityScore: t.analysisCache?.qualityScore ?? null,
            moatScore: t.analysisCache?.moatScore ?? null,
            overallScore: t.analysisCache?.overallScore ?? null,
            altmanZ: t.analysisCache?.altmanZ ?? null,
            piotroskiScore: t.analysisCache?.piotroskiScore ?? null,
            beneishScore: t.analysisCache?.beneishScore ?? null,
            fcfMargin: t.analysisCache?.fcfMargin ?? null,
            debtRepaymentYears: t.analysisCache?.debtRepaymentYears ?? null,
            revenueCagr: (t.analysisCache as any)?.revenueCagr ?? null,
            netIncomeCagr: (t.analysisCache as any)?.netIncomeCagr ?? null,
            epsCagr5y: (t.analysisCache as any)?.epsCagr5y ?? null,
            roic: (t.analysisCache as any)?.roic ?? null,
            priceToCash: (t.analysisCache as any)?.priceToCash ?? null,
            rsi14: (t.analysisCache as any)?.rsi14 ?? null,
            sma20Pct: (t.analysisCache as any)?.sma20Pct ?? null,
            sma50Pct: (t.analysisCache as any)?.sma50Pct ?? null,
            sma200Pct: (t.analysisCache as any)?.sma200Pct ?? null,
            perf1m: (t.analysisCache as any)?.perf1m ?? null,
            perf3m: (t.analysisCache as any)?.perf3m ?? null,
            perf6m: (t.analysisCache as any)?.perf6m ?? null,
            perfYtd: (t.analysisCache as any)?.perfYtd ?? null,
            perf1y: (t.analysisCache as any)?.perf1y ?? null,
            fcfConversion: t.analysisCache?.fcfConversion ?? null,
            marginStability: t.analysisCache?.marginStability ?? null,
            pePercentile: t.analysisCache?.pePercentile ?? null,
            peVsMedian1yPct: t.analysisCache?.peVsMedian1yPct ?? null,
            peVsMedian3yPct: t.analysisCache?.peVsMedian3yPct ?? null,
            peVsMedian5yPct: t.analysisCache?.peVsMedian5yPct ?? null,
            peVsMedian10yPct: t.analysisCache?.peVsMedian10yPct ?? null,
            fundLevel: t.analysisCache?.fundLevel ?? null,
            valLevel: t.analysisCache?.valLevel ?? null,
            verdictKey: t.analysisCache?.verdictKey ?? null,
            analysts: t.finnhubRecommendation
                ? {
                      strongBuy: t.finnhubRecommendation.strongBuy,
                      buy: t.finnhubRecommendation.buy,
                      hold: t.finnhubRecommendation.hold,
                      sell: t.finnhubRecommendation.sell,
                      strongSell: t.finnhubRecommendation.strongSell,
                  }
                : null,
            insiderNetBuyPct90d: t.insiderAggregate?.netBuyPct90d ?? null,
            insiderNetBuyValue90d: t.insiderAggregate?.netBuyValue90d ?? null,
            insiderLargestBuyValue90d: t.insiderAggregate?.largestBuyValue90d ?? null,
            insiderLargestSellValue90d: t.insiderAggregate?.largestSellValue90d ?? null,
            insiderUniqueBuyers14d: t.insiderAggregate?.uniqueBuyers14d ?? null,
            insiderUniqueSellers14d: t.insiderAggregate?.uniqueSellers14d ?? null,
            ticker: {
                name: t.name,
                sector: t.sector,
                industry: t.industry,
                logoUrl: t.logoUrl,
                employees: t.employees,
                lastPrice: t.lastPrice,
                lastChangePct: t.lastChangePct,
                lastMarketCap: t.lastMarketCap,
                latestMoversRVOL: t.latestMoversRVOL,
                stdDevReturn20d: t.stdDevReturn20d,
                // Derived: prevMcap = mcap / (1 + pct/100) → diff = mcap·pct/(100+pct), in $B
                marketCapDiff: t.lastMarketCap != null && t.lastMarketCap > 0 && t.lastChangePct != null && (100 + t.lastChangePct) > 0
                    ? t.lastMarketCap * t.lastChangePct / (100 + t.lastChangePct)
                    : null,
            },
        }));

        const responseBody = {
            results,
            industries,
            industriesBySector,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };

        if (screenerL1.size >= MAX_L1_ENTRIES) {
            const oldestKey = screenerL1.keys().next().value;
            if (oldestKey) screenerL1.delete(oldestKey);
        }
        screenerL1.set(cacheKey, { fetchedAt: Date.now(), body: responseBody });
        try { await setCachedData(cacheKey, responseBody, SCREENER_CACHE_TTL); } catch {}

        return responseBody;
    } catch (error) {
        console.error('Error in Screener API:', error);
        return l1Hit?.body ?? { error: 'Failed to fetch screened results' };
    }
    })().finally(() => {
        screenerInflight.delete(cacheKey);
    });
    screenerInflight.set(cacheKey, job);
    return job;
}
