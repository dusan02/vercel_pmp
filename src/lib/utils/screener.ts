import { VERDICT_LABELS } from '@/lib/analysis/verdict';

export interface ScreenerResult {
    symbol: string;
    /** 1Y closes downsampled to ~52 weekly points (null = no history). */
    sparkline: number[] | null;
    /** FinnhubMetrics fundamentals used by metric filters (null = no data). */
    metrics: {
        roe: number | null;
        roa: number | null;
        peRatio: number | null;
        forwardPe: number | null;
        psRatio: number | null;
        pbRatio: number | null;
        pegRatio: number | null;
        evEbitda: number | null;
        evSales: number | null;
        priceFreeCashFlow: number | null;
        priceCashFlow: number | null;
        grossMargin: number | null;
        operatingMargin: number | null;
        netMargin: number | null;
        revenueGrowth: number | null;
        earningsGrowth: number | null;
        bookValueGrowth: number | null;
        dividendYield: number | null;
        payoutRatio: number | null;
        beta: number | null;
        currentRatio: number | null;
        quickRatio: number | null;
        debtEquityRatio: number | null;
        interestCoverage: number | null;
        assetTurnover?: number | null;
        week52Position: number | null;
    } | null;
    healthScore: number | null;
    profitabilityScore: number | null;
    valuationScore: number | null;
    growthScore: number | null;
    qualityScore: number | null;
    moatScore?: number | null;
    overallScore: number | null;
    altmanZ: number | null;
    piotroskiScore: number | null;
    beneishScore: number | null;
    fcfMargin: number | null;
    fcfConversion: number | null;
    debtRepaymentYears: number | null;
    interestCoverage: number | null;
    revenueCagr: number | null;
    netIncomeCagr: number | null;
    epsCagr5y?: number | null;
    roic?: number | null;
    priceToCash?: number | null;
    rsi14?: number | null;
    sma20Pct?: number | null;
    sma50Pct?: number | null;
    sma200Pct?: number | null;
    perf1m?: number | null;
    perf3m?: number | null;
    perf6m?: number | null;
    perfYtd?: number | null;
    perf1y?: number | null;
    marginStability: number | null;
    /** Current P/E percentile vs own DailyValuationHistory (0=cheapest, 100=priciest). */
    pePercentile: number | null;
    /** Signed % vs trailing 1Y/3Y/5Y/10Y P/E median (negative = below median). */
    peVsMedian1yPct?: number | null;
    peVsMedian3yPct: number | null;
    peVsMedian5yPct?: number | null;
    peVsMedian10yPct?: number | null;
    /** Persisted PMP-verdict axes — fundLevel strong|mixed|weak, valLevel
        cheap|fair|expensive|unknown, verdictKey '<fund>_<val>'|'insufficient'. */
    fundLevel: string | null;
    valLevel: string | null;
    verdictKey: string | null;
    lastQualitySignalAt: string | null;
    /** Analyst consensus counts (FinnhubRecommendation, latest period). */
    analysts: {
        strongBuy: number | null;
        buy: number | null;
        hold: number | null;
        sell: number | null;
        strongSell: number | null;
    } | null;
    // Insider activity aggregates (90d P/S window; null = no insider data)
    insiderNetBuyPct90d: number | null;
    insiderNetBuyValue90d: number | null;
    insiderLargestBuyValue90d: number | null;
    insiderLargestSellValue90d: number | null;
    insiderUniqueBuyers14d: number | null;
    insiderUniqueSellers14d: number | null;
    /** "Fundamentals confirm trend" combo signal (rev/sh +30% 1Y, EPS up, ≥80% of 52w high). */
    trendSignal?: {
        qualified: boolean;
        revG1y: number | null;
        epsG1y: number | null;
        pctOfHigh: number | null;
    } | null;
    ticker: {
        name: string | null;
        sector: string | null;
        industry: string | null;
        logoUrl: string | null;
        employees: number | null;
        lastPrice: number | null;
        lastChangePct: number | null;
        lastMarketCap: number | null;
        marketCapDiff: number | null;
        latestMoversRVOL?: number | null;
        stdDevReturn20d?: number | null;
    } | null;
}

// Market Cap filter presets (in billions)
export const MARKET_CAP_PRESETS = [
    { id: 'all',       label: 'All',         min: undefined, max: undefined },
    { id: 'mega',      label: 'Mega >$200B', min: 200,       max: undefined },
    { id: 'large',     label: 'Large $10-200B', min: 10,     max: 200 },
    { id: 'midplus',   label: 'Mid+ >$2B',   min: 2,         max: undefined },
    { id: 'mid',       label: 'Mid $2-10B',  min: 2,         max: 10 },
    { id: 'small',     label: 'Small <$2B',  min: undefined, max: 2 },
] as const;

export interface ScreenerPagination {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}

/**
 * Score range filters (AnalysisCache columns) — registry driving hook state,
 * the slider grid, URL params AND API params. Two vocabularies coexist by
 * design: URLs use minValue/minProfit (back-compat with saved screens and
 * SEO deep links), the API expects minValuation/minProfitability — keeping
 * both in one def makes the mapping explicit instead of a silent rename
 * hazard between the hook's fetch and the route's parsing.
 */
export const SCORE_FILTERS = [
    { key: 'overall',       label: 'Overall',       urlMin: 'minOverall', urlMax: 'maxOverall', apiMin: 'minOverall',       apiMax: 'maxOverall',       field: 'overallScore',       accent: 'amber'   },
    { key: 'valuation',     label: 'Valuation',     urlMin: 'minValue',   urlMax: 'maxValue',   apiMin: 'minValuation',     apiMax: 'maxValuation',     field: 'valuationScore',     accent: 'violet'  },
    { key: 'growth',        label: 'Growth',        urlMin: 'minGrowth',  urlMax: 'maxGrowth',  apiMin: 'minGrowth',        apiMax: 'maxGrowth',        field: 'growthScore',        accent: 'sky'     },
    { key: 'profitability', label: 'Profitability', urlMin: 'minProfit',  urlMax: 'maxProfit',  apiMin: 'minProfitability', apiMax: 'maxProfitability', field: 'profitabilityScore', accent: 'emerald' },
    { key: 'health',        label: 'Fin. Health',   urlMin: 'minHealth',  urlMax: 'maxHealth',  apiMin: 'minHealth',        apiMax: 'maxHealth',        field: 'healthScore',        accent: 'blue'    },
    { key: 'quality',       label: 'Quality',       urlMin: 'minQuality', urlMax: 'maxQuality', apiMin: 'minQuality',       apiMax: 'maxQuality',       field: 'qualityScore',       accent: 'rose'    },
    { key: 'moat',          label: 'Moat',          urlMin: 'minMoat',    urlMax: 'maxMoat',    apiMin: 'minMoat',          apiMax: 'maxMoat',          field: 'moatScore',          accent: 'indigo'  },
] as const;
export type ScoreFilterKey = (typeof SCORE_FILTERS)[number]['key'];
export type ScoreRange = { min?: number; max?: number };
/** Absent entry = full 0–100 range (no constraint). */
export const SCORE_RANGE_MIN = 0;
export const SCORE_RANGE_MAX = 100;

/**
 * Verdict enum filters — the two atomic axes of the PMP verdict persisted on
 * AnalysisCache (fundLevel/valLevel). `param` is shared by the URL and the API.
 * fund=strong + val=expensive reproduces "High quality, but expensive" exactly —
 * the persisted verdictKey is written by the same classifyVerdict the page uses.
 */
export const VERDICT_FILTERS = [
    {
        key: 'fund', param: 'fund', field: 'fundLevel', label: 'Fundamentals',
        hint: 'Avg of Growth/Profit/Health/Quality pillars: Strong ≥68, Weak ≤45',
        options: [
            { value: 'strong', label: 'Strong' },
            { value: 'mixed', label: 'Mixed' },
            { value: 'weak', label: 'Weak' },
        ],
    },
    {
        key: 'val', param: 'val', field: 'valLevel', label: 'Valuation',
        hint: 'vs own valuation history: Cheap ≤25th pctl, Expensive ≥75th',
        options: [
            { value: 'cheap', label: 'Cheap' },
            { value: 'fair', label: 'Fair' },
            { value: 'expensive', label: 'Expensive' },
            { value: 'unknown', label: 'Unknown' },
        ],
    },
    {
        key: 'verdict', param: 'verdict', field: 'verdictKey', label: 'Verdict',
        hint: 'Exact PMP verdict — the same headline the analysis page shows',
        options: Object.keys(VERDICT_LABELS).map((v) => ({ value: v, label: VERDICT_LABELS[v as keyof typeof VERDICT_LABELS] })),
    },
] as const;
export type VerdictFilterKey = (typeof VERDICT_FILTERS)[number]['key'];
export const VERDICT_PARAM_VALUES: Record<VerdictFilterKey, string[]> = Object.fromEntries(
    VERDICT_FILTERS.map((d) => [d.key, d.options.map((o) => o.value as string)])
) as Record<VerdictFilterKey, string[]>;

/**
 * Single-bound advanced filters (AnalysisCache columns). `param` is shared by
 * the URL and the API (same name both sides). `active()` decides when the
 * value actually constrains the query — defaults are sentinel values, not
 * real bounds. `displayScale` converts stored units → UI (FCF margin is
 * stored as a decimal, displayed as %).
 */
export const ADVANCED_FILTERS = [
    { key: 'minAltman',        param: 'minAltman',        field: 'altmanZ',             def: 0,    displayScale: 1,   active: (v: number) => v > 0,    label: 'Min Altman Z',           hint: 'Safe >3, Grey 1.8–3, Risk <1.8' },
    { key: 'minPiotroski',     param: 'minPiotroski',     field: 'piotroskiScore',      def: 0,    displayScale: 1,   active: (v: number) => v > 0,    label: 'Min Piotroski F (0–9)',   hint: '≥7 Strong, 4–6 Avg, <4 Weak', int: true },
    { key: 'maxBeneish',       param: 'maxBeneish',       field: 'beneishScore',        def: 10,   displayScale: 1,   active: (v: number) => v < 10,   label: 'Max Beneish M',           hint: '<-2.22 Safe, -2.22 to -1.78 Grey, >-1.78 Risky' },
    { key: 'minFcfMargin',     param: 'minFcfMargin',     field: 'fcfMargin',           def: -100, displayScale: 100, active: (v: number) => v > -100, label: 'Min FCF Margin (%)',      hint: '≥15% High, ≥5% Good, <0% Negative' },
    { key: 'maxDebtRepayment', param: 'maxDebtRepayment', field: 'debtRepaymentYears',  def: 350,  displayScale: 1,   active: (v: number) => v < 350,  label: 'Max Debt Repay (years)', hint: '0 = No debt, ≤3 Fast, ≤5 OK, >5 Slow' },
] as const;
export type AdvancedFilterKey = (typeof ADVANCED_FILTERS)[number]['key'];

/** ScreenerPreset score field → SCORE_FILTERS key (preset apply + active check). */
export const PRESET_SCORE_KEYS = {
    minOverall: 'overall', minValue: 'valuation', minGrowth: 'growth',
    minProfit: 'profitability', minHealth: 'health', minQuality: 'quality',
    minMoat: 'moat',
} as const satisfies Record<string, ScoreFilterKey>;

export interface ScreenerResponse {
    results: ScreenerResult[];
    pagination: ScreenerPagination;
}

export const SECTORS = [
    'Technology', 'Healthcare', 'Financial Services', 'Consumer Cyclical',
    'Industrials', 'Communication Services', 'Consumer Defensive',
    'Energy', 'Utilities', 'Real Estate', 'Basic Materials', 'Other',
];

/**
 * FinnhubMetrics-backed range filters shown under "Metric filters".
 * bounds = slider range (UI), not data range — the API accepts any value.
 * DB coverage on prod (999 tickers): roe 988, pe 926, fpe 953, ps 991,
 * pb 987, peg 869, evEbitda 884, grossM 874, netM 991, revG 977, earnG 796,
 * divY 707 (null = non-payer), beta 998, curR 933, de 994, intCov 910.
 */
export const METRIC_FILTERS = [
    // Valuation
    { key: 'peRatio', label: 'P/E', min: 0, max: 100, step: 1, group: 'Valuation' },
    { key: 'forwardPe', label: 'Fwd P/E', min: 0, max: 80, step: 1, group: 'Valuation' },
    { key: 'psRatio', label: 'P/S', min: 0, max: 30, step: 1, group: 'Valuation' },
    { key: 'pbRatio', label: 'P/B', min: 0, max: 20, step: 1, group: 'Valuation' },
    { key: 'pegRatio', label: 'PEG', min: 0, max: 5, step: 0.1, group: 'Valuation' },
    { key: 'evEbitda', label: 'EV/EBITDA', min: 0, max: 60, step: 1, group: 'Valuation' },
    { key: 'evSales', label: 'EV/Sales', min: 0, max: 20, step: 0.5, group: 'Valuation' },
    { key: 'priceFreeCashFlow', label: 'P/FCF', min: 0, max: 100, step: 1, group: 'Valuation' },
    { key: 'priceCashFlow', label: 'P/CF', min: 0, max: 60, step: 1, group: 'Valuation' },
    // Profitability
    { key: 'roe', label: 'ROE %', min: -50, max: 100, step: 1, group: 'Profitability' },
    { key: 'roa', label: 'ROA %', min: -30, max: 50, step: 1, group: 'Profitability' },
    { key: 'grossMargin', label: 'Gross Margin %', min: 0, max: 100, step: 1, group: 'Profitability' },
    { key: 'operatingMargin', label: 'Op Margin %', min: -50, max: 60, step: 1, group: 'Profitability' },
    { key: 'netMargin', label: 'Net Margin %', min: -50, max: 60, step: 1, group: 'Profitability' },
    { key: 'assetTurnover', label: 'Asset Turnover', min: 0, max: 3, step: 0.1, group: 'Profitability' },
    // Growth
    { key: 'revenueGrowth', label: 'Rev Growth %', min: -50, max: 100, step: 1, group: 'Growth' },
    { key: 'earningsGrowth', label: 'EPS Growth %', min: -50, max: 100, step: 1, group: 'Growth' },
    { key: 'bookValueGrowth', label: 'BV Growth %', min: -30, max: 60, step: 1, group: 'Growth' },
    // Dividends
    { key: 'dividendYield', label: 'Div Yield %', min: 0, max: 10, step: 0.1, group: 'Dividends' },
    { key: 'payoutRatio', label: 'Payout %', min: 0, max: 100, step: 1, group: 'Dividends' },
    // Balance sheet
    { key: 'debtEquityRatio', label: 'D/E', min: 0, max: 5, step: 0.1, group: 'Balance Sheet' },
    { key: 'currentRatio', label: 'Current Ratio', min: 0, max: 10, step: 0.1, group: 'Balance Sheet' },
    { key: 'quickRatio', label: 'Quick Ratio', min: 0, max: 5, step: 0.1, group: 'Balance Sheet' },
    { key: 'interestCoverage', label: 'Int. Coverage', min: 0, max: 50, step: 1, group: 'Balance Sheet' },
    // Risk
    { key: 'beta', label: 'Beta', min: 0, max: 4, step: 0.1, group: 'Risk' },
    // Price context — position inside the 52-week range (0 = at low,
    // 100 = at high). Stored on FinnhubMetrics, refreshed with metrics sync.
    { key: 'week52Position', label: '52W Position %', min: 0, max: 100, step: 5, group: 'Price Context' },
] as const;

export type MetricFilterKey = (typeof METRIC_FILTERS)[number]['key'];

/** Ordered group names for rendering METRIC_FILTERS by category. */
export const METRIC_GROUPS = [...new Set(METRIC_FILTERS.map((d) => d.group))];

/**
 * Insider-activity range filters (InsiderAggregate relation). Not rendered
 * as sliders — netBuyValue90d is in dollars (awkward slider bounds) — but
 * valid as preset/URL keys (net insider buying is a classic turnaround
 * tell: Turnarounds preset uses netBuyValue90d ≥ 0).
 */
export const INSIDER_RANGE_FILTERS = [
    { key: 'netBuyValue90d', label: 'Insider Net Buy $ (90d)', min: 0, max: 100_000_000, step: 1_000_000 },
    { key: 'netBuyPct90d', label: 'Insider Net Buy % (90d)', min: 0, max: 0.05, step: 0.001 },
] as const;

/**
 * Ticker-backed range filters (price / day change) — rendered in the main
 * filter grid, stored in the same metricRanges map. Param convention
 * matches the metric params (minPrice/maxPrice/minChangePct/maxChangePct).
 */
export const MARKET_RANGE_FILTERS = [
    { key: 'price', label: 'Price $', min: 0, max: 1000, step: 10, field: 'lastPrice', group: 'Market' },
    { key: 'changePct', label: 'Day Change %', min: -20, max: 20, step: 0.5, field: 'lastChangePct', group: 'Market' },
    { key: 'rvol', label: 'Rel. Volume ×', min: 0, max: 5, step: 0.1, field: 'latestMoversRVOL', group: 'Market',
      hint: 'Relative volume vs 20-day average — >1.5× signals unusual trading activity.' },
    { key: 'volatility20d', label: 'Volatility 20D %', min: 0, max: 8, step: 0.1, field: 'stdDevReturn20d', group: 'Market',
      hint: '20-day daily return standard deviation (%).' },
    { key: 'employees', label: 'Employees', min: 0, max: 3_000_000, step: 1000, field: 'employees', group: 'Market' },
] as const;

/**
 * Analyst-consensus range filters (FinnhubRecommendation relation). Same
 * registry/param convention as insider filters — valid as URL/preset keys,
 * not rendered as sliders (per-count ranges are niche; the Analysts column
 * shows the full picture).
 */
export const ANALYST_RANGE_FILTERS = [
    { key: 'strongBuy', label: 'Analyst Strong Buys', min: 0, max: 60, step: 1 },
    { key: 'buy', label: 'Analyst Buys', min: 0, max: 60, step: 1 },
    { key: 'sell', label: 'Analyst Sells', min: 0, max: 20, step: 1 },
    { key: 'strongSell', label: 'Analyst Strong Sells', min: 0, max: 20, step: 1 },
] as const;

/**
 * Analysis-derived range filters (AnalysisCache relation). pePercentile /
 * peVsMedian3yPct rank the CURRENT P/E against the stock's own
 * DailyValuationHistory series (pePercentile 0 = cheapest day on record,
 * 50 ≈ at/below median; peVsMedian3yPct < 0 = below the trailing-3Y median).
 * Rendered as sliders in the "Analysis" group of Metric filters.
 */
export const ANALYSIS_RANGE_FILTERS = [
    { key: 'pePercentile', label: 'P/E Hist. Percentile', min: 0, max: 100, step: 1, group: 'Analysis',
      hint: 'Share of the stock’s own ~5Y P/E history priced below today — 0 = cheapest day on record, 50 ≈ at the median, 100 = most expensive. Low = cheap vs own history.' },
    // P/E vs own trailing-window median — rendered as ONE "P/E vs historical
    // median" block with a 1Y/3Y/5Y toggle (PE_MEDIAN_WINDOWS), not as
    // four separate sliders.
    { key: 'peVsMedian1yPct', label: 'P/E vs 1Y Median %', min: -80, max: 100, step: 1, group: 'Analysis',
      hint: 'Current P/E vs its own trailing-1-year median — −20 = 20 % below (cheaper), +20 = 20 % above (pricier).' },
    { key: 'peVsMedian3yPct', label: 'P/E vs 3Y Median %', min: -80, max: 100, step: 1, group: 'Analysis',
      hint: 'Current P/E vs its own trailing-3-year median — −20 = 20 % below (cheaper), +20 = 20 % above (pricier).' },
    { key: 'peVsMedian5yPct', label: 'P/E vs 5Y Median %', min: -80, max: 100, step: 1, group: 'Analysis',
      hint: 'Current P/E vs its own trailing-5-year median — −20 = 20 % below (cheaper), +20 = 20 % above (pricier).' },
    { key: 'priceToCash', label: 'P/Cash', min: 0, max: 100, step: 1, group: 'Analysis',
      hint: 'Market cap ÷ cash & short-term investments — lower means larger cash cushion.' },
    { key: 'roic', label: 'ROIC %', min: -30, max: 80, step: 1, group: 'Analysis',
      hint: 'Return on Invested Capital (TTM NOPAT ÷ invested capital).' },
    { key: 'revenueCagr', label: 'Rev CAGR 5Y %', min: -30, max: 60, step: 1, group: 'Analysis',
      hint: '5-year revenue compound annual growth rate — sustained top-line momentum, not one-off spikes.' },
    { key: 'netIncomeCagr', label: 'NI CAGR 5Y %', min: -50, max: 100, step: 1, group: 'Analysis',
      hint: '5-year net income compound annual growth rate — earnings trajectory over the cycle.' },
    { key: 'epsCagr5y', label: 'EPS CAGR 5Y %', min: -50, max: 100, step: 1, group: 'Analysis',
      hint: '5-year diluted EPS compound annual growth rate (split-adjusted).' },
    { key: 'fcfConversion', label: 'FCF Conv ×', min: -1, max: 3, step: 0.05, group: 'Analysis',
      hint: 'Free cash flow ÷ net income — >1 means cash exceeds reported profit (high earnings quality).' },
    { key: 'marginStability', label: 'Margin σ', min: 0, max: 0.5, step: 0.01, group: 'Analysis',
      hint: 'Standard deviation (σ) of annual operating margins — lower means more consistent profitability (<0.05 = <5pp).' },
    // Technical & Price Performance (DailyValuationHistory closes)
    { key: 'rsi14', label: 'RSI (14)', min: 0, max: 100, step: 1, group: 'Technical',
      hint: '14-day Wilder Relative Strength Index — <30 oversold, >70 overbought.' },
    { key: 'sma20Pct', label: 'vs SMA 20 %', min: -40, max: 40, step: 1, group: 'Technical',
      hint: 'Price distance from 20-day simple moving average (%).' },
    { key: 'sma50Pct', label: 'vs SMA 50 %', min: -50, max: 50, step: 1, group: 'Technical',
      hint: 'Price distance from 50-day simple moving average (%).' },
    { key: 'sma200Pct', label: 'vs SMA 200 %', min: -60, max: 80, step: 1, group: 'Technical',
      hint: 'Price distance from 200-day simple moving average (%).' },
    { key: 'perf1m', label: 'Perf 1M %', min: -50, max: 50, step: 1, group: 'Technical',
      hint: '1-month (21 trading days) price return (%).' },
    { key: 'perf3m', label: 'Perf 3M %', min: -60, max: 80, step: 1, group: 'Technical',
      hint: '3-month (63 trading days) price return (%).' },
    { key: 'perf6m', label: 'Perf 6M %', min: -70, max: 100, step: 1, group: 'Technical',
      hint: '6-month (126 trading days) price return (%).' },
    { key: 'perfYtd', label: 'Perf YTD %', min: -70, max: 100, step: 1, group: 'Technical',
      hint: 'Year-to-date price return (%).' },
    { key: 'perf1y', label: 'Perf 1Y %', min: -80, max: 150, step: 2, group: 'Technical',
      hint: '1-year (252 trading days) price return (%).' },
] as const;

/** Median windows for the screener "P/E vs historical median" block. */
export const PE_MEDIAN_WINDOWS = [
    { id: '1y', label: '1Y', key: 'peVsMedian1yPct' },
    { id: '3y', label: '3Y', key: 'peVsMedian3yPct' },
    { id: '5y', label: '5Y', key: 'peVsMedian5yPct' },
    // 10Y (peVsMedian10yPct) is computed + persisted but hidden: prod P/E
    // history is only ~5Y deep (Polygon plan limit), so it is always null.
] as const;
export type PeMedianWindowId = (typeof PE_MEDIAN_WINDOWS)[number]['id'];
export const PE_MEDIAN_KEYS: ReadonlySet<string> = new Set(PE_MEDIAN_WINDOWS.map((w) => w.key));

/**
 * AnalysisCache columns valid as bare `sort=<field>:asc|desc` values —
 * derived from the score/advanced/analysis registries (single source).
 */
export const ANALYSIS_SORT_FIELDS: ReadonlySet<string> = new Set([
    ...SCORE_FILTERS.map((d) => d.field),
    ...ADVANCED_FILTERS.map((d) => d.field),
    ...ANALYSIS_RANGE_FILTERS.map((d) => d.key),
]);

export type RangeFilterKey =
    | MetricFilterKey
    | (typeof MARKET_RANGE_FILTERS)[number]['key']
    | (typeof INSIDER_RANGE_FILTERS)[number]['key']
    | (typeof ANALYST_RANGE_FILTERS)[number]['key']
    | (typeof ANALYSIS_RANGE_FILTERS)[number]['key'];

export type RangeFilterSource = 'ticker' | 'finnhub' | 'insider' | 'recommendation' | 'analysis';

/**
 * Unified range-filter registry — the single source of truth for which
 * min<Cap>/max<Cap> params the screener API accepts and which DB field each
 * maps to. `field` = DB column (defaults to key when omitted).
 * Route builds `{ tickerField | finnhubMetrics.is | insiderAggregate.is }`
 * filters by bucketing parsed ranges on `source`.
 */
export const RANGE_FILTERS: {
    key: RangeFilterKey; label: string;
    min: number; max: number; step: number;
    source: RangeFilterSource; field?: string;
}[] = [
    ...MARKET_RANGE_FILTERS.map((d) => ({ ...d, source: 'ticker' as const })),
    ...METRIC_FILTERS.map((d) => ({ ...d, source: 'finnhub' as const })),
    ...INSIDER_RANGE_FILTERS.map((d) => ({ ...d, source: 'insider' as const })),
    ...ANALYST_RANGE_FILTERS.map((d) => ({ ...d, source: 'recommendation' as const })),
    ...ANALYSIS_RANGE_FILTERS.map((d) => ({ ...d, source: 'analysis' as const })),
];

/**
 * Stride-downsample a price series to at most `maxPoints` points.
 * Always keeps the first and last point (trend endpoints matter most for
 * a sparkline). Input is assumed oldest → newest.
 */
export function downsampleSeries(values: number[], maxPoints = 52): number[] {
    if (values.length <= maxPoints) return values.slice();
    const stride = Math.ceil(values.length / maxPoints);
    const pts = values.filter((_, i) => i % stride === 0);
    const last = values[values.length - 1]!;
    if (pts[pts.length - 1] !== last) pts.push(last);
    return pts;
}

/**
 * Quick-screen preset — score defaults + optional metric/market ranges.
 * `ranges` keys are RangeFilterKey (metric keys → FinnhubMetrics, plus
 * `price`/`changePct` → Ticker columns).
 */
export interface ScreenerPreset {
    minValue?: number; minGrowth?: number; minProfit?: number;
    minHealth?: number; minQuality?: number; minMoat?: number; minOverall?: number;
    minAltman?: number; minFcfMargin?: number;
    marketCapPreset?: string;
    sort?: string;
    /** Backtested "fundamentals confirm trend" combo (server-side symbol filter). */
    trendConfirmed?: boolean;
    /** Verdict enum axes — persisted AnalysisCache levels (exact verdict match). */
    fund?: string; val?: string; verdict?: string;
    ranges?: Partial<Record<RangeFilterKey, { min?: number; max?: number }>>;
}

/**
 * One-click screens. First group = score-based (AnalysisCache). Second group
 * = classic literature categories mapped onto our metric filters:
 *
 * - Value (Graham): P/E≤15, P/B≤1.5 (Graham's 15×1.5 rule), current
 *   ratio ≥1.5, positive earnings growth (Intelligent Investor ch.14).
 * - Dividend Growth: yield 1.5–6% (upper cap avoids yield traps), ROE≥12%,
 *   D/E≤1, EPS growth ≥5% (consensus dividend-growth screens).
 * - Fast Growers (Lynch): EPS growth ≥20%, revenue growth ≥15%, PEG≤2
 *   (One Up on Wall Street — 20–25% growers at a sane price).
 * - GARP: PEG≤1 (Lynch's signature ratio), EPS growth ≥10%, P/E 1–40.
 * - Asset Plays: P/B 0.1–1, P/S≤1.5, current ratio ≥1 — trading below book
 *   with enough liquidity to not be distressed.
 * - Turnarounds: P/S≤1 (beaten down), forward P/E 1–25 (market expects
 *   profits back), current ratio ≥1.5 (survivable), ranked by 90d insider
 *   buying — management buying the trough is the classic tell.
 * - Stalwarts (Lynch): EPS growth 8–20%, ROE≥12%, net margin ≥10% —
 *   large steady compounders, not explosive.
 */
export const QUICK_SCREENS: {
    label: string; tip?: string; group: 'score' | 'classic' | 'lynch' | 'discovery' | 'verdict';
    /** Lucide icon name(s) — rendered left of the label in the preset pill
        and the /analysis "In screens" badges (mapped in screenerIcons.tsx). */
    icon?: string | string[];
    preset: ScreenerPreset;
}[] = [
    { label: 'Quality Compounders', tip: 'Quality ≥80 · Profit ≥75 · Growth ≥60', group: 'score', icon: 'Gem', preset: { minQuality: 80, minProfit: 75, minGrowth: 60 } },
    { label: 'Quality at Reasonable Price', tip: 'Quality ≥75 · Valuation ≥60', group: 'score', icon: 'Scale', preset: { minQuality: 75, minValue: 60 } },
    { label: 'Growth at Reasonable Price', tip: 'Growth ≥75 · Valuation ≥60', group: 'score', icon: 'Tag', preset: { minGrowth: 75, minValue: 60 } },
    { label: 'Growth + Quality', tip: 'Growth ≥75 · Quality ≥75', group: 'score', icon: ['TrendingUp', 'Check'], preset: { minGrowth: 75, minQuality: 75 } },
    { label: 'Strong Balance Sheets', tip: 'Health ≥80 · Altman Z ≥3', group: 'score', icon: 'Vault', preset: { minHealth: 80, minAltman: 3 } },
    { label: 'Cash Machines', tip: 'FCF margin ≥15% · Profit ≥60 · P/FCF ≤30 (cheap FCF)', group: 'score', icon: 'Banknote', preset: { minFcfMargin: 0.15, minProfit: 60, ranges: { priceFreeCashFlow: { min: 0.1, max: 30 } } } },
    { label: 'Top Overall', tip: 'Overall score ≥75', group: 'score', icon: 'Trophy', preset: { minOverall: 75 } },
    // Strategy screens — classic investor categories on raw fundamentals.
    // Floors (`min`) on valuation ratios exclude negative/nonsense values
    // (negative P/E = loss-maker, negative P/B = negative equity).
    // Classic — timeless buy-and-hold strategies (Graham value, dividends).
    { label: 'Value (Graham)', tip: 'P/E 1–15 · P/B 0.1–1.5 · Current ≥1.5 · EPS growth >0 · pays dividend', group: 'classic', icon: 'Sprout', preset: { ranges: { peRatio: { min: 1, max: 15 }, pbRatio: { min: 0.1, max: 1.5 }, currentRatio: { min: 1.5 }, earningsGrowth: { min: 0 }, dividendYield: { min: 0.1 } } } },
    { label: 'Dividend Growth', tip: 'Yield 1.5–6% · Payout 0–75% · ROE ≥12% · D/E 0–1 · EPS growth ≥5%', group: 'classic', icon: 'Coins', preset: { ranges: { dividendYield: { min: 1.5, max: 6 }, payoutRatio: { min: 0, max: 75 }, roe: { min: 12 }, debtEquityRatio: { min: 0, max: 1 }, earningsGrowth: { min: 5 } } } },
    // Lynch — Peter Lynch's stock categories (growth rates, PEG, cyclical plays).
    // Floors (`min`) on valuation ratios exclude negative/nonsense values
    // (negative P/E = loss-maker, negative P/B = negative equity).
    { label: 'Fast Growers (Lynch)', tip: 'EPS ≥20% · Rev ≥15% · PEG ≤2 · profitable · D/E ≤2', group: 'lynch', icon: 'TrendingUp', preset: { ranges: { earningsGrowth: { min: 20 }, revenueGrowth: { min: 15 }, pegRatio: { min: 0.1, max: 2 }, netMargin: { min: 0 }, debtEquityRatio: { min: 0, max: 2 } } } },
    { label: 'GARP (PEG<1)', tip: 'PEG 0–1 · EPS growth ≥10% · P/E 1–40', group: 'lynch', icon: 'Percent', preset: { ranges: { pegRatio: { min: 0.01, max: 1 }, earningsGrowth: { min: 10 }, peRatio: { min: 1, max: 40 } } } },
    { label: 'Asset Plays', tip: 'P/B 0.1–1 · P/S ≤1.5 · Current ≥1 · D/E ≤3 (assets not buried in debt)', group: 'lynch', icon: 'Landmark', preset: { ranges: { pbRatio: { min: 0.1, max: 1 }, psRatio: { min: 0, max: 1.5 }, currentRatio: { min: 1 }, debtEquityRatio: { min: 0, max: 3 } } } },
    { label: 'Turnarounds', tip: 'P/S ≤1 · Fwd P/E 1–25 · Current ≥1.5 · insiders net-buying', group: 'lynch', icon: 'RefreshCcw', preset: { ranges: { psRatio: { min: 0, max: 1 }, forwardPe: { min: 1, max: 25 }, currentRatio: { min: 1.5 }, netBuyValue90d: { min: 0 } } } },
    { label: 'Stalwarts (Lynch)', tip: 'EPS growth 8–20% · ROE ≥12% · Net margin ≥10% · Beta ≤1.4', group: 'lynch', icon: 'ShieldCheck', preset: { ranges: { earningsGrowth: { min: 8, max: 20 }, roe: { min: 12 }, netMargin: { min: 10 }, beta: { min: 0, max: 1.4 } } } },
    { label: 'Slow Growers (Lynch)', tip: 'Yield 2–9% · EPS growth 0–8% · Beta ≤1.2 — dividend payers', group: 'lynch', icon: 'ArrowUpRight', preset: { ranges: { dividendYield: { min: 2, max: 9 }, earningsGrowth: { min: 0, max: 8 }, beta: { min: 0, max: 1.2 } } } },
    // Discovery screens — idea-driven ("quality companies near their 52w
    // low", "insiders buying", "abnormal move on solid fundamentals"). The
    // `sort` field applies once on click; the pill stays active while the
    // user re-sorts the same screen.
    { label: 'Quality Selloff', tip: 'Quality ≥70 · Fin. Health ≥70 · in bottom 25% of 52W range · >$2B — quality names near their yearly low', group: 'discovery', icon: 'TrendingDown', preset: { minQuality: 70, minHealth: 70, marketCapPreset: 'midplus', ranges: { week52Position: { min: 0, max: 25 } }, sort: 'metrics.week52Position:asc' } },
    { label: 'Insider Buying', tip: 'Net insider buying >$0 (90d) · Quality ≥60 · Fin. Health ≥50, sorted by insider buy $', group: 'discovery', icon: 'HandCoins', preset: { minQuality: 60, minHealth: 50, ranges: { netBuyValue90d: { min: 1 } }, sort: 'insider.netBuyValue90d:desc' } },
    { label: 'Selloff + Fundamentals', tip: 'Day change ≤-5% · Overall ≥70 · Quality ≥70 — abnormal drop on strong fundamentals', group: 'discovery', icon: 'ArrowDown', preset: { minOverall: 70, minQuality: 70, ranges: { changePct: { max: -5 } }, sort: 'ticker.lastChangePct:asc' } },
    { label: 'Momentum + Fundamentals', tip: 'Day change ≥+5% · Overall ≥70 · Quality ≥70 — abnormal move on strong fundamentals', group: 'discovery', icon: 'Zap', preset: { minOverall: 70, minQuality: 70, ranges: { changePct: { min: 5 } }, sort: 'ticker.lastChangePct:desc' } },
    { label: 'P/E Below 3Y Median', tip: 'Current P/E below its own trailing-3Y median — sorted by deepest discount vs that median', group: 'discovery', icon: 'History', preset: { ranges: { peVsMedian3yPct: { max: 0 } }, sort: 'peVsMedian3yPct:asc' } },
    { label: 'P/E at Historical Low', tip: 'Current P/E in the bottom decile of its own valuation history (≤10ᵗʰ percentile)', group: 'discovery', icon: 'History', preset: { ranges: { pePercentile: { max: 10 } }, sort: 'pePercentile:asc' } },
    { label: 'Trend × Fundamentals', tip: 'Rev/share +30% (1Y) · EPS growing · price ≥80% of 52w high — backtested combo, ~2× fwd-return edge vs universe', group: 'discovery', icon: ['TrendingUp', 'Check'], preset: { trendConfirmed: true } },
    { label: 'Dip-Buying Capitulation (RSI ≤ 27)', tip: 'Daily RSI (14) ≤ 27 — 1st tranche contrarian capitulation wave (<2% left tail of Gaussian curve)', group: 'discovery', icon: 'TrendingDown', preset: { ranges: { rsi14: { max: 27 } }, sort: 'rsi14:asc' } },
    { label: 'Deep Oversold (RSI ≤ 23)', tip: 'Daily RSI (14) ≤ 23 — 2nd tranche deep oversold zone (<0.8% left tail of Gaussian curve)', group: 'discovery', icon: 'ArrowDown', preset: { ranges: { rsi14: { max: 23 } }, sort: 'rsi14:asc' } },
    { label: 'Capitulation + High Volume', tip: 'Daily RSI (14) ≤ 30 · Relative Volume ≥ 2.0× — high-volume panic selling', group: 'discovery', icon: 'Zap', preset: { ranges: { rsi14: { max: 30 }, rvol: { min: 2 } }, sort: 'rsi14:asc' } },
    { label: 'Overbought / Take Profit (RSI ≥ 78)', tip: 'Daily RSI (14) ≥ 78 — right tail (>98.5% Gaussian curve), euphoria / profit-taking or tax-hedge signal', group: 'discovery', icon: 'TrendingUp', preset: { ranges: { rsi14: { min: 78 } }, sort: 'rsi14:desc' } },
    // Fundamentals × timing — quality business (pillars) in a statistically oversold window.
    { label: 'Oversold Quality Dips', tip: 'Quality ≥70 · Fin. Health ≥60 · Daily RSI ≤35 — strong business in an oversold window', group: 'discovery', icon: ['Gem', 'TrendingDown'], preset: { minQuality: 70, minHealth: 60, ranges: { rsi14: { max: 35 } }, sort: 'rsi14:asc' } },
    { label: 'Quality Pullback to 200D', tip: 'Quality ≥70 · price −10…+3% vs SMA 200 · RSI ≤45 — healthy uptrend retesting its long-term average', group: 'discovery', icon: ['Gem', 'History'], preset: { minQuality: 70, ranges: { sma200Pct: { min: -10, max: 3 }, rsi14: { max: 45 } }, sort: 'sma200Pct:asc' } },
    { label: 'Cheap + Oversold', tip: 'Valuation ≥65 · Fin. Health ≥50 · RSI ≤35 — cheap vs own history AND technically washed out', group: 'discovery', icon: ['Tag', 'TrendingDown'], preset: { minValue: 65, minHealth: 50, ranges: { rsi14: { max: 35 } }, sort: 'rsi14:asc' } },
    // PMP Verdict — every cell of the persisted fundLevel × valLevel grid
    // (the exact headline the analysis page shows). Atomized: the same
    // verdicts are composable from the Fundamentals + Valuation selects.
    { label: 'Strong · Cheap', tip: 'Verdict: "Strong business, attractive price"', group: 'verdict', icon: 'Gem', preset: { verdict: 'strong_cheap', sort: 'pePercentile:asc' } },
    { label: 'Strong · Fair', tip: 'Verdict: "High quality, fairly valued"', group: 'verdict', icon: 'Gem', preset: { verdict: 'strong_fair' } },
    { label: 'Strong · Expensive', tip: 'Verdict: "High quality, but expensive"', group: 'verdict', icon: 'Gem', preset: { verdict: 'strong_expensive', sort: 'pePercentile:desc' } },
    { label: 'Strong · No Val.', tip: 'Verdict: "High quality" — strong pillars, no valuation history', group: 'verdict', icon: 'Gem', preset: { verdict: 'strong_unknown' } },
    { label: 'Mixed · Cheap', tip: 'Verdict: "Mixed fundamentals, cheap valuation"', group: 'verdict', icon: 'Scale', preset: { verdict: 'mixed_cheap', sort: 'pePercentile:asc' } },
    { label: 'Mixed · Fair', tip: 'Verdict: "Mixed fundamentals, fairly valued"', group: 'verdict', icon: 'Scale', preset: { verdict: 'mixed_fair' } },
    { label: 'Mixed · Expensive', tip: 'Verdict: "Mixed fundamentals, expensive valuation"', group: 'verdict', icon: 'Scale', preset: { verdict: 'mixed_expensive' } },
    { label: 'Mixed · No Val.', tip: 'Verdict: "Mixed fundamentals" — no valuation history', group: 'verdict', icon: 'Scale', preset: { verdict: 'mixed_unknown' } },
    { label: 'Weak · Cheap', tip: 'Verdict: "Cheap for a reason — weak fundamentals"', group: 'verdict', icon: 'TrendingDown', preset: { verdict: 'weak_cheap', sort: 'pePercentile:asc' } },
    { label: 'Weak · Fair', tip: 'Verdict: "Weak fundamentals"', group: 'verdict', icon: 'TrendingDown', preset: { verdict: 'weak_fair' } },
    { label: 'Weak · Expensive', tip: 'Verdict: "Weak fundamentals, expensive"', group: 'verdict', icon: 'TrendingDown', preset: { verdict: 'weak_expensive' } },
    { label: 'Weak · No Val.', tip: 'Verdict: "Weak fundamentals" — no valuation history', group: 'verdict', icon: 'TrendingDown', preset: { verdict: 'weak_unknown' } },
    { label: 'Cheap (no fund.)', tip: 'Verdict: "Cheap vs its own history" — valuation-only, pillar scores missing', group: 'verdict', icon: 'Tag', preset: { verdict: 'none_cheap' } },
    { label: 'Fair (no fund.)', tip: 'Verdict: "Fairly valued vs history" — valuation-only, pillar scores missing', group: 'verdict', icon: 'Tag', preset: { verdict: 'none_fair' } },
    { label: 'Expensive (no fund.)', tip: 'Verdict: "Expensive vs its own history" — valuation-only, pillar scores missing', group: 'verdict', icon: 'Tag', preset: { verdict: 'none_expensive' } },
    { label: 'Insufficient Data', tip: 'Verdict: "Insufficient financial data" — no statements on file', group: 'verdict', icon: 'History', preset: { verdict: 'insufficient' } },
];

/** Render order + labels for the preset pill groups (screener UI only). */
export const PRESET_GROUPS: { id: (typeof QUICK_SCREENS)[number]['group']; label: string }[] = [
    { id: 'score', label: 'By score' },
    { id: 'classic', label: 'Classic' },
    { id: 'lynch', label: 'Lynch' },
    { id: 'discovery', label: 'Discovery' },
    { id: 'verdict', label: 'PMP Verdict' },
];

/**
 * Serialize a quick-screen preset to the /screener query string. Same
 * serialization the hook produces (min<Cap>/max<Cap> convention) — used for
 * leaderboard → screener deep links and tests.
 */
/**
 * Evaluate whether one ticker satisfies a quick-screen preset — mirrors the
 * screener API's where-clause semantics: a null metric/score NEVER passes a
 * bound (SQL `is` on a missing relation row fails the row).
 * Used by the /analysis/[ticker] "matches screen X" badges.
 */
export interface PresetMatchContext {
    scores?: {
        healthScore?: number | null; profitabilityScore?: number | null;
        valuationScore?: number | null; growthScore?: number | null;
        qualityScore?: number | null; moatScore?: number | null; overallScore?: number | null;
        altmanZ?: number | null; fcfMargin?: number | null;
        // Analysis-derived range-filter fields (AnalysisCache columns).
        pePercentile?: number | null; peVsMedian3yPct?: number | null;
        peVsMedian1yPct?: number | null; peVsMedian5yPct?: number | null; peVsMedian10yPct?: number | null;
        revenueCagr?: number | null; netIncomeCagr?: number | null; epsCagr5y?: number | null;
        roic?: number | null; priceToCash?: number | null;
        rsi14?: number | null; sma20Pct?: number | null; sma50Pct?: number | null; sma200Pct?: number | null;
        perf1m?: number | null; perf3m?: number | null; perf6m?: number | null; perfYtd?: number | null; perf1y?: number | null;
        fcfConversion?: number | null; marginStability?: number | null;
        // Persisted verdict axes (AnalysisCache columns).
        fundLevel?: string | null; valLevel?: string | null; verdictKey?: string | null;
    } | null;
    metrics?: Partial<Record<MetricFilterKey, number | null>> | null;
    market?: { price?: number | null; changePct?: number | null; marketCapB?: number | null; employees?: number | null; rvol?: number | null; volatility20d?: number | null } | null;
    insider?: Partial<Record<'netBuyValue90d' | 'netBuyPct90d', number | null>> | null;
    trendSignal?: { qualified?: boolean | null } | null;
}

export function matchesPreset(p: ScreenerPreset, ctx: PresetMatchContext): boolean {
    const s = ctx.scores;
    const inRange = (v: number | null | undefined, r: { min?: number; max?: number }) => {
        if (r.min !== undefined && !(v != null && v >= r.min)) return false;
        if (r.max !== undefined && !(v != null && v <= r.max)) return false;
        return true;
    };
    if (p.minValue !== undefined && !inRange(s?.valuationScore, { min: p.minValue })) return false;
    if (p.minGrowth !== undefined && !inRange(s?.growthScore, { min: p.minGrowth })) return false;
    if (p.minProfit !== undefined && !inRange(s?.profitabilityScore, { min: p.minProfit })) return false;
    if (p.minHealth !== undefined && !inRange(s?.healthScore, { min: p.minHealth })) return false;
    if (p.minQuality !== undefined && !inRange(s?.qualityScore, { min: p.minQuality })) return false;
    if (p.minMoat !== undefined && !inRange(s?.moatScore, { min: p.minMoat })) return false;
    if (p.minOverall !== undefined && !inRange(s?.overallScore, { min: p.minOverall })) return false;
    if (p.minAltman !== undefined && !inRange(s?.altmanZ, { min: p.minAltman })) return false;
    if (p.minFcfMargin !== undefined && !inRange(s?.fcfMargin, { min: p.minFcfMargin })) return false;
    if (p.trendConfirmed && ctx.trendSignal?.qualified !== true) return false;
    // Verdict enum axes — same "null never passes" rule as range bounds.
    if (p.fund !== undefined && s?.fundLevel !== p.fund) return false;
    if (p.val !== undefined && s?.valLevel !== p.val) return false;
    if (p.verdict !== undefined && s?.verdictKey !== p.verdict) return false;
    if (p.marketCapPreset && p.marketCapPreset !== 'all') {
        const mc = MARKET_CAP_PRESETS.find((x) => x.id === p.marketCapPreset);
        const capRange: { min?: number; max?: number } = {};
        if (mc?.min !== undefined) capRange.min = mc.min;
        if (mc?.max !== undefined) capRange.max = mc.max;
        if (mc && !inRange(ctx.market?.marketCapB, capRange)) return false;
    }
    for (const [key, r] of Object.entries(p.ranges ?? {})) {
        const def = RANGE_FILTERS.find((d) => d.key === key);
        if (!def || !r) continue;
        let v: number | null | undefined;
        if (def.source === 'finnhub') v = ctx.metrics?.[key as MetricFilterKey];
        else if (def.source === 'insider') v = ctx.insider?.[key as 'netBuyValue90d' | 'netBuyPct90d'];
        else if (def.source === 'analysis') v = (ctx.scores as any)?.[key];
        else v = def.field === 'lastPrice' ? ctx.market?.price
            : def.field === 'employees' ? ctx.market?.employees
            : def.field === 'latestMoversRVOL' ? ctx.market?.rvol
            : def.field === 'stdDevReturn20d' ? ctx.market?.volatility20d
            : ctx.market?.changePct;
        if (!inRange(v, r)) return false;
    }
    return true;
}

// ─── Saved-screen param validation (shared: API route + tests) ────────────

// Derived from the registries — a new score/advanced/range filter is
// automatically a valid saved-screen param.
const SCORE_PARAMS: Set<string> = new Set([
    ...SCORE_FILTERS.flatMap((d) => [d.urlMin, d.urlMax]),
    ...ADVANCED_FILTERS.map((d) => d.param),
]);
const RANGE_PARAMS = new Set(
    RANGE_FILTERS.flatMap((f) => {
        const cap = f.key[0]!.toUpperCase() + f.key.slice(1);
        return [`min${cap}`, `max${cap}`];
    })
);
const STRING_PARAMS = new Set(['sector', 'industry', 'q', 'mcap', 'sort', 'trendConfirmed', 'excludeEtfs']);
// Verdict enum params — value must be one of the persisted level values.
const ENUM_PARAMS = new Map<string, readonly string[]>(
    VERDICT_FILTERS.map((d) => [d.key, d.options.map((o) => o.value) as string[]])
);
const SORT_RE = /^[a-zA-Z0-9.]+:(asc|desc)$/;

/**
 * Validate a serialized screener query string for storage. Every key must be
 * a known filter param, numeric values must parse finite, string params are
 * length-capped — saved params feed straight into URLSearchParams on restore.
 */
export function isValidScreenParams(qs: string): boolean {
    if (qs.length === 0 || qs.length > 2000) return false;
    let sp: URLSearchParams;
    try {
        sp = new URLSearchParams(qs);
    } catch {
        return false;
    }
    for (const [key, value] of sp) {
        if (SCORE_PARAMS.has(key) || RANGE_PARAMS.has(key)) {
            if (value === '' || !Number.isFinite(Number(value))) return false;
        } else if (ENUM_PARAMS.has(key)) {
            if (!ENUM_PARAMS.get(key)!.includes(value)) return false;
        } else if (key === 'sort') {
            if (!SORT_RE.test(value)) return false;
        } else if (STRING_PARAMS.has(key)) {
            if (value.length > 100) return false;
        } else {
            return false;
        }
    }
    return true;
}

export function presetToQueryString(p: ScreenerPreset): string {
    const sp = new URLSearchParams();
    const set = (k: string, v: number | undefined, def: number) => {
        if (v !== undefined && v !== def) sp.set(k, String(v));
    };
    for (const [presetField, key] of Object.entries(PRESET_SCORE_KEYS)) {
        const def = SCORE_FILTERS.find((d) => d.key === key)!;
        set(def.urlMin, p[presetField as keyof ScreenerPreset] as number | undefined, 0);
    }
    if (p.minAltman != null && p.minAltman > 0) sp.set('minAltman', String(p.minAltman));
    if (p.minFcfMargin != null && p.minFcfMargin > -100) sp.set('minFcfMargin', String(p.minFcfMargin));
    if (p.marketCapPreset && p.marketCapPreset !== 'all') sp.set('mcap', p.marketCapPreset);
    if (p.fund) sp.set('fund', p.fund);
    if (p.val) sp.set('val', p.val);
    if (p.verdict) sp.set('verdict', p.verdict);
    for (const [key, r] of Object.entries(p.ranges ?? {})) {
        const cap = key[0]!.toUpperCase() + key.slice(1);
        if (r?.min !== undefined) sp.set(`min${cap}`, String(r.min));
        if (r?.max !== undefined) sp.set(`max${cap}`, String(r.max));
    }
    if (p.sort && p.sort !== 'ticker.lastMarketCap:desc') sp.set('sort', p.sort);
    if (p.trendConfirmed) sp.set('trendConfirmed', '1');
    return sp.toString();
}

export const SORT_OPTIONS = [
    { value: 'overallScore:desc', label: 'Overall Score ↓' },
    { value: 'overallScore:asc', label: 'Overall Score ↑' },
    { value: 'growthScore:desc', label: 'Growth ↓' },
    { value: 'growthScore:asc', label: 'Growth ↑' },
    { value: 'qualityScore:desc', label: 'Quality ↓' },
    { value: 'qualityScore:asc', label: 'Quality ↑' },
    { value: 'moatScore:desc', label: 'Moat ↓' },
    { value: 'moatScore:asc', label: 'Moat ↑' },
    { value: 'healthScore:desc', label: 'Health Score ↓' },
    { value: 'healthScore:asc', label: 'Health Score ↑' },
    { value: 'profitabilityScore:desc', label: 'Profitability ↓' },
    { value: 'profitabilityScore:asc', label: 'Profitability ↑' },
    { value: 'valuationScore:desc', label: 'Valuation ↓' },
    { value: 'valuationScore:asc', label: 'Valuation ↑' },
    { value: 'altmanZ:desc', label: 'Altman Z ↓' },
    { value: 'altmanZ:asc', label: 'Altman Z ↑' },
    { value: 'piotroskiScore:desc', label: 'Piotroski F ↓' },
    { value: 'piotroskiScore:asc', label: 'Piotroski F ↑' },
    { value: 'beneishScore:asc', label: 'Beneish M ↑ (safest)' },
    { value: 'beneishScore:desc', label: 'Beneish M ↓ (riskiest)' },
    { value: 'fcfMargin:desc', label: 'FCF Margin ↓' },
    { value: 'fcfMargin:asc', label: 'FCF Margin ↑' },
    { value: 'debtRepaymentYears:asc', label: 'Debt Repay ↑ (fastest)' },
    { value: 'insider.netBuyPct90d:desc', label: 'Insider Net Buy % ↓ (90D)' },
    { value: 'insider.netBuyPct90d:asc', label: 'Insider Net Sell % ↓ (90D)' },
    { value: 'insider.netBuyValue90d:desc', label: 'Insider Net Buy $ ↓ (90D)' },
    { value: 'insider.netBuyValue90d:asc', label: 'Insider Net Sell $ ↓ (90D)' },
    { value: 'insider.largestBuyValue90d:desc', label: 'Largest Insider Buy ↓' },
    { value: 'insider.largestSellValue90d:desc', label: 'Largest Insider Sell ↓' },
    { value: 'insider.uniqueBuyers14d:desc', label: 'Insider Buyer Cluster ↓ (14D)' },
    { value: 'insider.uniqueSellers14d:desc', label: 'Insider Seller Cluster ↓ (14D)' },
    { value: 'debtRepaymentYears:desc', label: 'Debt Repay ↓ (slowest)' },
    { value: 'revenueCagr:desc', label: 'Revenue CAGR ↓ (5Y)' },
    { value: 'netIncomeCagr:desc', label: 'Net Income CAGR ↓ (5Y)' },
    { value: 'epsCagr5y:desc', label: 'EPS CAGR ↓ (5Y)' },
    { value: 'roic:desc', label: 'ROIC ↓' },
    { value: 'priceToCash:asc', label: 'P/Cash ↑ (most cash)' },
    { value: 'rsi14:asc', label: 'RSI (14) ↑ (oversold)' },
    { value: 'rsi14:desc', label: 'RSI (14) ↓ (overbought)' },
    { value: 'sma200Pct:desc', label: 'vs SMA 200 ↓ (strongest trend)' },
    { value: 'sma200Pct:asc', label: 'vs SMA 200 ↑ (deepest below)' },
    { value: 'perf1m:desc', label: 'Perf 1M ↓' },
    { value: 'perf3m:desc', label: 'Perf 3M ↓' },
    { value: 'perfYtd:desc', label: 'Perf YTD ↓' },
    { value: 'perf1y:desc', label: 'Perf 1Y ↓' },
    { value: 'ticker.latestMoversRVOL:desc', label: 'Rel. Volume ↓' },
    { value: 'fcfConversion:desc', label: 'FCF Conversion ↓' },
    { value: 'pePercentile:asc', label: 'P/E %ile ↑ (cheapest vs hist)' },
    { value: 'pePercentile:desc', label: 'P/E %ile ↓ (priciest vs hist)' },
    { value: 'peVsMedian1yPct:asc', label: 'P/E vs 1Y Median ↑ (biggest discount)' },
    { value: 'peVsMedian3yPct:asc', label: 'P/E vs 3Y Median ↑ (biggest discount)' },
    { value: 'peVsMedian3yPct:desc', label: 'P/E vs 3Y Median ↓ (biggest premium)' },
    { value: 'peVsMedian5yPct:asc', label: 'P/E vs 5Y Median ↑ (biggest discount)' },
    { value: 'analyst.buy:desc', label: 'Analyst Buys ↓ (count)' },
    { value: 'analyst.strongBuy:desc', label: 'Analyst Strong Buys ↓ (count)' },
    { value: 'analyst.sell:asc', label: 'Analyst Sells ↑ (fewest)' },
    { value: 'ticker.employees:desc', label: 'Employees ↓' },
    { value: 'ticker.employees:asc', label: 'Employees ↑' },
    { value: 'metrics.roe:desc', label: 'ROE ↓' },
    { value: 'metrics.netMargin:desc', label: 'Net Margin ↓' },
    { value: 'metrics.revenueGrowth:desc', label: 'Rev Growth ↓' },
    { value: 'metrics.peRatio:asc', label: 'P/E ↑ (cheapest)' },
    { value: 'metrics.dividendYield:desc', label: 'Div Yield ↓' },
    { value: 'metrics.beta:asc', label: 'Beta ↑ (lowest)' },
    { value: 'metrics.week52Position:asc', label: '52W Position ↑ (near low)' },
    { value: 'metrics.week52Position:desc', label: '52W Position ↓ (near high)' },
    { value: 'ticker.lastPrice:desc', label: 'Price ↓' },
    { value: 'ticker.lastPrice:asc', label: 'Price ↑' },
    { value: 'ticker.lastChangePct:desc', label: 'Day Change ↓ (gainers)' },
    { value: 'ticker.lastChangePct:asc', label: 'Day Change ↑ (losers)' },
    { value: 'ticker.lastMarketCap:desc', label: 'Market Cap ↓' },
    { value: 'ticker.lastMarketCap:asc', label: 'Market Cap ↑' },
    { value: 'ticker.lastMarketCapDiff:desc', label: 'MCap Δ ↓ (biggest gain)' },
    { value: 'ticker.lastMarketCapDiff:asc', label: 'MCap Δ ↑ (biggest loss)' },
    { value: 'ticker.name:desc', label: 'Company Name ↓' },
    { value: 'ticker.name:asc', label: 'Company Name ↑' },
];

export function scoreColor(score: number | null): string {
    if (score === null) return 'text-gray-400';
    if (score >= 75) return 'text-green-600 dark:text-green-400 font-semibold';
    if (score >= 50) return 'text-yellow-600 dark:text-yellow-400 font-medium';
    return 'text-red-600 dark:text-red-400 font-medium';
}

export function scoreBgColor(score: number | null): string {
    if (score === null) return 'text-gray-400';
    if (score >= 75) return 'text-green-500';
    if (score >= 50) return 'text-yellow-500';
    return 'text-red-500';
}

export function altmanZLabel(z: number | null): { color: string; label: string } {
    if (z === null) return { color: 'text-gray-400', label: 'N/A' };
    if (z > 3) return { color: 'text-green-500', label: 'Safe' };
    if (z > 1.8) return { color: 'text-yellow-500', label: 'Grey' };
    return { color: 'text-red-500', label: 'Risk' };
}

export function piotroskiLabel(score: number | null): { color: string; label: string } {
    if (score === null) return { color: 'text-gray-400', label: 'N/A' };
    if (score >= 7) return { color: 'text-green-500', label: 'Strong' };
    if (score >= 4) return { color: 'text-yellow-500', label: 'Avg' };
    return { color: 'text-red-500', label: 'Weak' };
}

export function beneishLabel(score: number | null): { color: string; label: string } {
    if (score === null) return { color: 'text-gray-400', label: 'N/A' };
    if (score < -2.22) return { color: 'text-green-500', label: 'Safe' };
    if (score < -1.78) return { color: 'text-yellow-500', label: 'Grey' };
    return { color: 'text-red-500', label: 'Risky' };
}

export function fcfMarginLabel(margin: number | null): { color: string; label: string } {
    if (margin === null) return { color: 'text-gray-400', label: 'N/A' };
    const pct = margin * 100;
    if (pct >= 15) return { color: 'text-green-500', label: 'High' };
    if (pct >= 5) return { color: 'text-green-500', label: 'Good' };
    if (pct >= 0) return { color: 'text-yellow-500', label: 'Low' };
    return { color: 'text-red-500', label: 'Neg' };
}

export function debtRepayLabel(years: number | null): { color: string; label: string } {
    if (years === null) return { color: 'text-gray-400', label: 'N/A' };
    if (years === 0) return { color: 'text-green-500', label: 'None' };
    if (years <= 3) return { color: 'text-green-500', label: 'Fast' };
    if (years <= 5) return { color: 'text-yellow-500', label: 'OK' };
    return { color: 'text-red-500', label: 'Slow' };
}

/** Format an integer with the proper English ordinal suffix (1st, 2nd, 3rd, 11th, 22nd…). */
export function formatOrdinal(n: number): string {
    const rounded = Math.round(n);
    const abs = Math.abs(rounded);
    const mod100 = abs % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${rounded}th`;
    switch (abs % 10) {
        case 1: return `${rounded}st`;
        case 2: return `${rounded}nd`;
        case 3: return `${rounded}rd`;
        default: return `${rounded}th`;
    }
}

/** Format stock price with thousands separators ($882,000.00, $1,349.81, $279.62). */
export function formatStockPrice(v: number): string {
    return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Valid US/ADR ticker token shape (after stripping an optional leading `$`).
 * Covers standard symbols (V, MU, NVDA, GOOGL) and share classes (BRK.B, BF-B).
 */
const TICKER_TOKEN_RE = /^[A-Z][A-Z0-9.-]{0,5}$/;

export type ParsedScreenerSearch =
    | { mode: 'empty' }
    /** Explicit ticker list (comma/semicolon/newline separated, or `$TICKER` prefixed). */
    | { mode: 'tickers'; symbols: string[] }
    /** Comma/semicolon separated mix of tickers and company names (e.g. "NVDA, Microsoft"). */
    | { mode: 'multi_terms'; terms: { raw: string; ticker: string | null }[] }
    /** Space-separated tokens that may be either tickers ("MU SNDK") or a company name ("Bank of America"). */
    | { mode: 'tickers_or_phrase'; symbols: string[]; phrase: string }
    /** Single-token search (ticker prefix or company name substring). */
    | { mode: 'single'; token: string; tickerPrefix: string; allowNameContains: boolean };

/**
 * Parse a screener search box query into structured match semantics:
 *  - Delimited ticker lists ("MU, SNDK", "NVDA; AVGO\nTSM", "$V, $MA") → exact symbol `IN`
 *  - Cash-tagged single/multi tickers ("$NVDA", "$MU $SNDK") → exact symbol `IN`
 *  - Space-separated short tokens ("MU SNDK", "NVDA AVGO") → exact symbol `IN` OR company name phrase
 *  - Single short ticker (1–2 letters like "MU", "V") → symbol `startsWith` only (avoids noisy
 *    name substrings like "Communications" matching "MU")
 *  - Single 3+ char token ("NVDA", "Apple") or digit-prefixed ("3M") → symbol `startsWith` OR name `contains`
 */
export function parseScreenerSearch(raw: string | undefined | null): ParsedScreenerSearch {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return { mode: 'empty' };

    const hasExplicitDelimiter = /[,;\n\r\t]/.test(trimmed);
    if (hasExplicitDelimiter) {
        const parts = trimmed
            .split(/[,;\n\r\t]+/)
            .map((p) => p.trim())
            .filter(Boolean);
        if (parts.length === 0) return { mode: 'empty' };

        const cleaned = parts.map((p) => ({
            raw: p,
            stripped: p.replace(/^\$+/, '').trim(),
            hadDollar: p.startsWith('$'),
        }));

        const allTickers = cleaned.every(
            (c) => !/\s/.test(c.stripped) && TICKER_TOKEN_RE.test(c.stripped.toUpperCase())
        );
        if (allTickers) {
            const symbols = [...new Set(cleaned.map((c) => c.stripped.toUpperCase()))];
            return { mode: 'tickers', symbols };
        }

        const terms = cleaned.map((c) => {
            const up = c.stripped.toUpperCase();
            const isTicker = !/\s/.test(c.stripped) && TICKER_TOKEN_RE.test(up);
            return { raw: c.stripped, ticker: isTicker ? up : null };
        });
        return { mode: 'multi_terms', terms };
    }

    // No comma/semicolon/newline — check whitespace-separated tokens
    const spaceTokens = trimmed.split(/\s+/).filter(Boolean);
    if (spaceTokens.length >= 2) {
        const allDollarTickers = spaceTokens.every(
            (t) => t.startsWith('$') && TICKER_TOKEN_RE.test(t.replace(/^\$+/, '').toUpperCase())
        );
        if (allDollarTickers) {
            const symbols = [...new Set(spaceTokens.map((t) => t.replace(/^\$+/, '').toUpperCase()))];
            return { mode: 'tickers', symbols };
        }

        const allTickerShaped = spaceTokens.every((t) =>
            TICKER_TOKEN_RE.test(t.replace(/^\$+/, '').toUpperCase())
        );
        if (allTickerShaped) {
            const symbols = [...new Set(spaceTokens.map((t) => t.replace(/^\$+/, '').toUpperCase()))];
            return { mode: 'tickers_or_phrase', symbols, phrase: trimmed };
        }

        return { mode: 'single', token: trimmed, tickerPrefix: trimmed.toUpperCase(), allowNameContains: true };
    }

    // Single token
    const single = spaceTokens[0]!;
    if (single.startsWith('$')) {
        const sym = single.replace(/^\$+/, '').toUpperCase();
        if (TICKER_TOKEN_RE.test(sym)) {
            return { mode: 'tickers', symbols: [sym] };
        }
        return sym
            ? { mode: 'single', token: sym, tickerPrefix: sym, allowNameContains: true }
            : { mode: 'empty' };
    }

    const upper = single.toUpperCase();
    // 1–2 letter purely alphabetic queries (e.g. "V", "MA", "MU", "AI") should match
    // symbol prefixes without pulling in dozens of unrelated company-name substrings
    // (like "Communications" for "MU"). Digit-led queries like "3M" still match names.
    const allowNameContains = single.length >= 3 || /^\d/.test(single);
    return { mode: 'single', token: single, tickerPrefix: upper, allowNameContains };
}

/**
 * Remove one ticker symbol from an active multi-ticker search query so active
 * filter chips can remove individual tickers cleanly.
 */
export function removeTickerFromSearchQuery(raw: string, symbolToRemove: string): string {
    const parsed = parseScreenerSearch(raw);
    const target = symbolToRemove.toUpperCase();
    if (parsed.mode === 'tickers' || parsed.mode === 'tickers_or_phrase') {
        const remaining = parsed.symbols.filter((s) => s !== target);
        return remaining.join(', ');
    }
    return '';
}
