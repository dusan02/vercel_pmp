/**
 * Canonical Dividend Analytics Engine (Phase F).
 *
 * Reuses `adjustDividendsForSplits` and `buildDividendProfile` from
 * `marketProfileMath.ts` (single source for Polygon split-adjusted events)
 * and computes institutional dividend quality metrics:
 * - TTM & Forward Dividend Yield (regular dividends only — special dividends separated)
 * - Annualized Regular Dividend per Share
 * - Earnings Payout Ratio & FCF Payout Ratio (suppressed when EPS/FCF <= 0)
 * - 1Y, 3Y, and 5Y Regular Dividend Growth / CAGR
 * - Dividend Consistency, Cut detection (> 5% rate reduction), and Suspension detection (> 456d gap)
 * - Zero inference of dividends from missing or stale data.
 */

import {
    adjustDividendsForSplits,
    buildDividendProfile,
    type DividendEvent,
    type DividendProfile,
    type RawDividend,
    type RawSplit,
} from '@/lib/analysis/marketProfileMath';

export type DividendStatus = 'growing' | 'stable' | 'cut' | 'suspended' | 'none';

export interface DividendMetricsInput {
    /** Pre-adjusted events OR raw Polygon dividends + splits. */
    events?: DividendEvent[] | null;
    rawDividends?: RawDividend[] | null;
    rawSplits?: RawSplit[] | null;
    currentPrice: number | null | undefined;
    ttmEps?: number | null;
    fcfPerShare?: number | null;
    /** Reference ISO date YYYY-MM-DD (defaults to today UTC). */
    asOfDate?: string;
    currency?: string;
}

export interface DividendMetricsResult {
    status: DividendStatus;
    active: boolean;
    annualDividendPerShare: number | null;
    ttmRegularDividendPerShare: number | null;
    specialDividendsTtm: number | null;
    dividendYieldTtmPct: number | null;
    forwardDividendYieldPct: number | null;
    earningsPayoutRatioPct: number | null;
    fcfPayoutRatioPct: number | null;
    dividendGrowth1yPct: number | null;
    dividendGrowth3yPct: number | null;
    dividendGrowth5yPct: number | null;
    consecutiveGrowthYears: number | null;
    hasDividendCut: boolean;
    profile: DividendProfile | null;
}

const DAY_MS = 86_400_000;

function isFinitePos(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function isoDateMinusDays(iso: string, days: number): string {
    const ms = Date.parse(`${iso}T00:00:00Z`) - days * DAY_MS;
    return new Date(ms).toISOString().slice(0, 10);
}

function windowRegularSum(regular: readonly DividendEvent[], endIso: string, yearsBack: number): number {
    const winEnd = isoDateMinusDays(endIso, Math.round(yearsBack * 365.25));
    const winStart = isoDateMinusDays(winEnd, 365);
    return regular
        .filter((e) => e.exDate > winStart && e.exDate <= winEnd)
        .reduce((s, e) => s + e.amount, 0);
}

function computeWindowCagr(
    ttmRegular: number | null,
    regular: readonly DividendEvent[],
    today: string,
    years: 1 | 3 | 5,
): number | null {
    if (!isFinitePos(ttmRegular)) return null;
    const prior = windowRegularSum(regular, today, years);
    if (!isFinitePos(prior)) return null;
    const cagr = (Math.pow(ttmRegular / prior, 1 / years) - 1) * 100;
    return Number.isFinite(cagr) ? parseFloat(cagr.toFixed(2)) : null;
}

export function computeDividendMetrics(input: DividendMetricsInput): DividendMetricsResult {
    const today = input.asOfDate ?? new Date().toISOString().slice(0, 10);
    const events: DividendEvent[] = input.events
        ? input.events
        : input.rawDividends
            ? adjustDividendsForSplits(input.rawDividends, input.rawSplits ?? [])
            : [];

    if (events.length === 0) {
        return {
            status: 'none',
            active: false,
            annualDividendPerShare: null,
            ttmRegularDividendPerShare: null,
            specialDividendsTtm: null,
            dividendYieldTtmPct: null,
            forwardDividendYieldPct: null,
            earningsPayoutRatioPct: null,
            fcfPayoutRatioPct: null,
            dividendGrowth1yPct: null,
            dividendGrowth3yPct: null,
            dividendGrowth5yPct: null,
            consecutiveGrowthYears: null,
            hasDividendCut: false,
            profile: null,
        };
    }

    const profile = buildDividendProfile(events, today, input.currency ?? 'USD');
    const regular = events.filter((e) => e.kind === 'regular' && e.exDate <= today);
    const special = events.filter((e) => e.kind === 'special' && e.exDate <= today);

    const yearAgo = isoDateMinusDays(today, 365);
    const specialTtmSum = special
        .filter((e) => e.exDate > yearAgo && e.exDate <= today)
        .reduce((s, e) => s + e.amount, 0);
    const specialDividendsTtm = specialTtmSum > 0 ? specialTtmSum : null;

    const active = Boolean(profile?.active);
    const ttmRegular = active && isFinitePos(profile?.ttmTotal) ? profile!.ttmTotal! : null;
    const annualDps = active && isFinitePos(profile?.forwardAnnual) ? profile!.forwardAnnual! : null;

    const price = isFinitePos(input.currentPrice) ? input.currentPrice : null;
    const dividendYieldTtmPct = active && ttmRegular !== null && price !== null
        ? (ttmRegular / price) * 100
        : null;
    const forwardDividendYieldPct = active && annualDps !== null && price !== null
        ? (annualDps / price) * 100
        : null;

    // Payout ratios: strictly suppressed (null) when denominator <= 0 or dividend inactive
    const earningsPayoutRatioPct = active && ttmRegular !== null && isFinitePos(input.ttmEps)
        ? (ttmRegular / input.ttmEps) * 100
        : null;
    const fcfPayoutRatioPct = active && ttmRegular !== null && isFinitePos(input.fcfPerShare)
        ? (ttmRegular / input.fcfPerShare) * 100
        : null;

    const dividendGrowth1yPct = active ? computeWindowCagr(ttmRegular, regular, today, 1) : null;
    const dividendGrowth3yPct = active ? computeWindowCagr(ttmRegular, regular, today, 3) : null;
    const dividendGrowth5yPct = active ? computeWindowCagr(ttmRegular, regular, today, 5) : null;

    // Detect dividend cut (> 5% reduction in indicated annual rate vs prior-year indicated rate).
    // Comparing indicated rates (amount × frequency) prevents false-positive cuts when 5 quarterly
    // ex-dates happen to fall inside a 365-day rolling window due to a 1–2 day calendar shift.
    const priorYearEvents = regular.filter((e) => e.exDate <= yearAgo && e.exDate > isoDateMinusDays(yearAgo, 365));
    const latestPriorReg = priorYearEvents[0] ?? null;
    const priorIndicatedRate =
        latestPriorReg && latestPriorReg.frequency != null && latestPriorReg.frequency > 0
            ? latestPriorReg.amount * latestPriorReg.frequency
            : windowRegularSum(regular, today, 1);
    const hasDividendCut = active && annualDps !== null && isFinitePos(priorIndicatedRate)
        ? annualDps < priorIndicatedRate * 0.95
        : false;

    let status: DividendStatus;
    if (!active) {
        status = regular.length > 0 ? 'suspended' : 'none';
    } else if (hasDividendCut) {
        status = 'cut';
    } else if ((profile?.growthStreak ?? 0) >= 1 || (dividendGrowth1yPct ?? 0) > 1) {
        status = 'growing';
    } else {
        status = 'stable';
    }

    return {
        status,
        active,
        annualDividendPerShare: annualDps,
        ttmRegularDividendPerShare: ttmRegular,
        specialDividendsTtm,
        dividendYieldTtmPct,
        forwardDividendYieldPct,
        earningsPayoutRatioPct,
        fcfPayoutRatioPct,
        dividendGrowth1yPct,
        dividendGrowth3yPct,
        dividendGrowth5yPct,
        consecutiveGrowthYears: profile?.growthStreak ?? null,
        hasDividendCut,
        profile,
    };
}
