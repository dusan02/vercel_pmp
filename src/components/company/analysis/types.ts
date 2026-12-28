/**
 * Shared types for the Analysis tab.
 *
 * Centralizing these here breaks circular dependencies between
 * AnalysisTab.tsx, useAnalysis.ts, AnalysisCharts.tsx, and sub-components.
 */

import type { ValuationHistoryStats } from '@/services/analysis/valuationHistory';
import type { FairMethod } from '@/lib/valuation/fairValue';
import type { PillarScores } from '@/services/analysis/pillars';
export type { ValuationHistoryStat, ValuationHistoryStats } from '@/services/analysis/valuationHistory';
export type { Pillar, PillarLeg, PillarScores } from '@/services/analysis/pillars';

// ── Financial statement (shared across all chart components) ────────────────

export interface FinancialStatement {
    id: string;
    symbol: string;
    period: string;
    endDate: string;
    fiscalYear: number;
    fiscalPeriod: string;
    revenue: number | null;
    netIncome: number | null;
    netIncomeCommon?: number | null;
    ebit: number | null;
    grossProfit: number | null;
    operatingCashFlow: number | null;
    capex: number | null;
    totalDebt: number | null;
    cashAndEquivalents: number | null;
    sharesOutstanding: number | null;
    sbc: number | null;
    // Balance-sheet (point-in-time) fields — carried through de-cumulation
    // untouched; used by the /financials table and balance-sheet charts.
    totalAssets?: number | null;
    totalLiabilities?: number | null;
    totalEquity?: number | null;
    currentAssets?: number | null;
    currentLiabilities?: number | null;
    retainedEarnings?: number | null;
    interestExpense?: number | null;
    netPPE?: number | null;
}

// ── Valuation percentile stats ──────────────────────────────────────────────

export interface RatioStats {
    avg: number;
    p10: number;
    p25: number;
    median: number;
    p75: number;
    p90: number;
    min: number;
    max: number;
    count: number;
}

// ── Computed analysis metrics ───────────────────────────────────────────────

export interface AnalysisMetrics {
    zScore: number | null;
    altmanZ: number | null;
    debtRepaymentTime: number | null;
    debtRepaymentYears: number | null;
    fcfYield: number | null;
    /** Which fallback produced fcfYield: own TTM, last daily snapshot, or
     *  Finnhub P/FCF inverse (drives the honesty of the UI tooltip). */
    fcfYieldSource?: 'ttm' | 'history' | 'finnhub' | null;
    /** Own TTM P/FCF (Market Cap / TTM FCF) — null when TTM FCF <= 0;
     *  only falls back to Finnhub when own TTM FCF is unavailable. */
    priceFreeCashFlow?: number | null;
    priceFreeCashFlowSource?: 'ttm' | 'history' | 'finnhub' | null;
    currentEps: number | null;
    currentPe: number | null;
    /** Distinguishes P/E calculated from common shareholders net income from consolidated fallback */
    peBasis?: 'COMMON' | 'CONSOLIDATED_FALLBACK' | null;
    /** Own TTM P/S (mcap / TTM revenue) — null when TTM revenue unavailable. */
    psRatio: number | null;
    /** Own TTM EV/EBIT — D&A not in our data, so EBIT not EBITDA. */
    evEbit: number | null;
    /** Own TTM EV/Sales ((mcap + netDebt) / TTM revenue) — same dataset as P/S. */
    evSales?: number | null;
    /** Own XBRL cash & ST investments per share (cash / current shares). */
    cashPerShare?: number | null;
    /** Own XBRL book value per share (total equity / current shares). */
    bookValuePerShare?: number | null;
    forwardPe: number | null;
    forwardEps: number | null;
    forwardImpliedGrowth: number | null;
    fcfMargin: number | null;
    fcfConversion: number | null;
    /** Own-statement EBIT / |interest expense|, Finnhub fallback. */
    interestCoverage?: number | null;
    /** Canonical return ratios (Phase D — Average Beginning/Ending Capital, decimal e.g. 0.25 = 25%). */
    roic?: number | null;
    roe?: number | null;
    roa?: number | null;
    roicStatus?: string | null;
    roeStatus?: string | null;
    roaStatus?: string | null;
    roicInapplicableReason?: string | null;
    capitalBasis?: 'average' | 'ending_fallback' | 'unavailable' | null;
    /** Canonical PEG, 3Y EPS CAGR, FCF/Share, Sector Gating & Margin Trends (Phases E–J). */
    epsCagr3y?: number | null;
    trailingPeg?: number | null;
    forwardPeg?: number | null;
    canonicalPeg?: number | null;
    pegBasis?: 'forward' | 'trailing' | 'unavailable' | null;
    fcfPerShare?: number | null;
    fcfComparable?: boolean;
    cashConversionQuality?: string | null;
    leverageSector?: 'standard' | 'financial_institution' | 'reit' | null;
    operatingMarginAvg5y?: number | null;
    operatingExpansionBps?: number | null;
    grossExpansionBps?: number | null;
    operatingMarginTrend?: 'expanding' | 'stable' | 'contracting' | 'unavailable' | null;
}



// ── Valuation summary (undervaluation %) ────────────────────────────────────

export interface ValuationSummary {
    currentUndervaluation: number | null;
    avg5yUndervaluation: number | null;
    intrinsicCagr: number | null;
}

// ── Ticker info embedded in AnalysisData ────────────────────────────────────

export interface TickerInfo {
    name: string | null;
    description: string | null;
    websiteUrl: string | null;
    logoUrl: string | null;
    sector: string | null;
    industry: string | null;
    employees: number | null;
    lastPrice: number | null;
    lastMarketCap: number | null;
    lastChangePct: number | null;
    lastMarketCapDiff: number | null;
    headquarters: string | null;
    lastPriceUpdated: string | null;
    latestPrevClose: number | null;
    sharesOutstanding?: number | null;
}

// ── Balance sheet summary ───────────────────────────────────────────────────

export interface BalanceSheetSummary {
    totalDebt: number | null;
    cash: number | null;
    netDebt: number | null;
    totalEquity: number | null;
    totalAssets: number | null;
    totalLiabilities: number | null;
    currentAssets: number | null;
    currentLiabilities: number | null;
    debtToEquity: number | null;
    currentRatio: number | null;
    assetToLiability: number | null;
    netDebtToEbit: number | null;
    sbc: number | null;
    sbcRatio: number | null;
    sharesOutstanding: number | null;
    dilution1y: number | null;
    dilution5y: number | null;
}

// ── TTM (Trailing Twelve Months) ────────────────────────────────────────────

export interface TTMData {
    netIncome: number | null;
    netIncomeCommon?: number | null;
    revenue: number | null;
    ebit: number | null;
    grossProfit: number | null;
    operatingCashFlow: number | null;
    capex: number | null;
    sbc: number | null;
}

// ── Correlation ─────────────────────────────────────────────────────────────

export interface CorrelationData {
    priceVsImpliedPS: number | null;
    priceVsImpliedPE: number | null;
}

// ── Finnhub pre-computed metrics ────────────────────────────────────────────

export interface FinnhubMetrics {
    peRatio: number | null;
    forwardPe: number | null;
    pbRatio: number | null;
    psRatio: number | null;
    evEbitda: number | null;
    evSales: number | null;
    grossMargin: number | null;
    operatingMargin: number | null;
    netMargin: number | null;
    roe: number | null;
    roa: number | null;
    roic: number | null;
    currentRatio: number | null;
    quickRatio: number | null;
    debtEquityRatio: number | null;
    interestCoverage: number | null;
    revenueGrowth: number | null;
    earningsGrowth: number | null;
    revenuePerShare: number | null;
    netIncomePerShare: number | null;
    bookValuePerShare: number | null;
    cashPerShare: number | null;
    freeCashFlowPerShare: number | null;
    dividendYield: number | null;
    payoutRatio: number | null;
    beta: number | null;
    assetTurnover: number | null;
    pegRatio: number | null;
    priceFreeCashFlow: number | null;
    /** When this Finnhub snapshot was last fetched — shown as the metrics as-of date */
    fetchedAt: string;
}

// ── Main AnalysisData payload ───────────────────────────────────────────────

export interface AnalysisData {
    healthScore: number | null;
    profitabilityScore: number | null;
    valuationScore: number | null;
    growthScore?: number | null;
    qualityScore?: number | null;
    moatScore?: number | null;
    overallScore?: number | null;
    verdictText: string | null;
    updatedAt: string;
    metrics: AnalysisMetrics;
    statements?: FinancialStatement[];
    peers?: string[];
    piotroskiScore?: number | null;
    beneishScore?: number | null;
    interestCoverage?: number | null;
    revenueCagr?: number | null;
    netIncomeCagr?: number | null;
    humanDebtInfo?: string | null;
    humanPeInfo?: string | null;
    marginStability?: number | null;
    negativeNiYears?: number | null;
    /** No statements carry any fundamentals — show "insufficient data", not weak scores. */
    insufficientData?: boolean | null;
    ticker?: TickerInfo | null;
    balanceSheet?: BalanceSheetSummary | null;
    ttm?: TTMData | null;

    // Correlation / valuation extras (from /history endpoint)
    priceHistory?: { date: string; price: number }[];
    impliedPricePS?: { date: string; impliedPrice: number }[];
    impliedPricePE?: { date: string; impliedPrice: number }[];
    correlation?: CorrelationData;

    // Valuation history (intrinsic vs price)
    valuationHistory?: { date: string; price: number; intrinsic: number | null; undervaluationPct: number | null }[];
    valuationHistoryPE?: { date: string; price: number; intrinsic: number; undervaluationPct: number | null }[];
    valuationHistoryPS?: { date: string; price: number; intrinsic: number; undervaluationPct: number | null }[];
    valuationBasis?: 'composite' | 'pe' | 'ps' | null;
    fairValueMethod?: FairMethod | null;
    valuationSummary?: ValuationSummary | null;
    valuationSummaryPE?: ValuationSummary | null;
    valuationSummaryPS?: ValuationSummary | null;
    valuationForecast?: { date: string; intrinsic: number }[];
    valuationForecastPE?: { date: string; intrinsic: number }[];
    valuationForecastPS?: { date: string; intrinsic: number }[];

    // Valuation charts (P/E & P/S bands)
    peHistory?: { date: string; value: number }[];
    psHistory?: { date: string; value: number }[];
    valuationCurrent?: { pe: number | null; ps: number | null } | null;
    valuationStats?: { pe: RatioStats | null; ps: RatioStats | null } | null;

    // Historical percentile stats vs own daily valuation history (TTM basis)
    valuationHistoryStats?: ValuationHistoryStats | null;

    // Five-pillar profile (radar) — read-time computed, shared definitions
    pillars?: PillarScores | null;
    /** Same six scores re-derived on the inputs of ~30 days ago (radar ghost). */
    pillarsPrev?: { asOf: string; scores: Record<string, number> } | null;

    // EPS CAGR (historical, from per-share earnings history)
    epsCagr3y?: number | null;
    epsCagr5y?: number | null;

    // "Fundamentals confirm trend" signal (backtested combo:
    // rev/sh +30% 1Y AND EPS growth AND price ≥80% of 52w high)
    trendSignal?: {
        qualified: boolean;
        revG1y: number | null;
        epsG1y: number | null;
        pctOfHigh: number | null;
    } | null;

    // Finnhub pre-computed metrics (primary source for ratios)
    finnhub?: FinnhubMetrics | null;
}

// ── Component props ─────────────────────────────────────────────────────────

export interface AnalysisTabProps {
    ticker: string;
}
