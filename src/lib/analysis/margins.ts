/**
 * Canonical Profitability & Margin Trends Engine (Phase I).
 *
 * Single source of truth for:
 * - Gross Margin, Operating Margin, EBITDA Margin (never mislabels EBIT as EBITDA),
 *   Net Profit Margin, and FCF Margin on a strictly matched TTM or Annual period
 * - 3Y & 5Y historical margin averages (from annual FY rows)
 * - Margin expansion / contraction in basis points vs. historical average.
 */

import { computeFreeCashFlowValue } from '@/lib/analysis/freeCashFlow';

export type MarginTrend = 'expanding' | 'stable' | 'contracting' | 'unavailable';

export interface MarginPeriodRow {
    fiscalYear?: number;
    periodType?: 'ttm' | 'annual';
    revenue: number | null | undefined;
    grossProfit?: number | null;
    ebit?: number | null;
    depreciationAndAmortization?: number | null;
    ebitda?: number | null;
    netIncome?: number | null;
    operatingCashFlow?: number | null;
    capex?: number | null;
}

export interface MarginSnapshot {
    grossMargin: number | null;
    operatingMargin: number | null;
    ebitdaMargin: number | null;
    netMargin: number | null;
    fcfMargin: number | null;
}

export interface MarginTrendSummary {
    current: MarginSnapshot;
    avg3y: MarginSnapshot;
    avg5y: MarginSnapshot;
    /** Operating margin delta vs 5Y (or 3Y) average in basis points (e.g. +240 = +2.40pp). */
    operatingExpansionBps: number | null;
    grossExpansionBps: number | null;
    operatingTrend: MarginTrend;
    grossTrend: MarginTrend;
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

export function computeMarginSnapshot(row: MarginPeriodRow | null | undefined): MarginSnapshot {
    if (!row || !isFiniteNum(row.revenue) || row.revenue <= 0) {
        return {
            grossMargin: null,
            operatingMargin: null,
            ebitdaMargin: null,
            netMargin: null,
            fcfMargin: null,
        };
    }

    const rev = row.revenue;
    const rawGross = isFiniteNum(row.grossProfit) ? row.grossProfit / rev : null;
    // Gross profit cannot exceed 100% of revenue on valid GAAP statements
    const grossMargin = rawGross !== null && rawGross <= 1.001 && rawGross >= -5 ? rawGross : null;
    const operatingMargin = isFiniteNum(row.ebit) ? row.ebit / rev : null;

    // Never mislabel EBIT as EBITDA: require explicit EBITDA or EBIT + D&A
    const ebitdaVal = isFiniteNum(row.ebitda)
        ? row.ebitda
        : (isFiniteNum(row.ebit) && isFiniteNum(row.depreciationAndAmortization)
            ? row.ebit + Math.abs(row.depreciationAndAmortization)
            : null);
    const ebitdaMargin = ebitdaVal !== null ? ebitdaVal / rev : null;

    const netMargin = isFiniteNum(row.netIncome) ? row.netIncome / rev : null;
    const fcf = computeFreeCashFlowValue(row.operatingCashFlow, row.capex);
    const fcfMargin = fcf !== null ? fcf / rev : null;

    return {
        grossMargin,
        operatingMargin,
        ebitdaMargin,
        netMargin,
        fcfMargin,
    };
}

function meanOf(values: Array<number | null>, minCount: number): number | null {
    const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
    if (valid.length < minCount) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function averageSnapshots(snaps: readonly MarginSnapshot[], minCount: number): MarginSnapshot {
    return {
        grossMargin: meanOf(snaps.map((s) => s.grossMargin), minCount),
        operatingMargin: meanOf(snaps.map((s) => s.operatingMargin), minCount),
        ebitdaMargin: meanOf(snaps.map((s) => s.ebitdaMargin), minCount),
        netMargin: meanOf(snaps.map((s) => s.netMargin), minCount),
        fcfMargin: meanOf(snaps.map((s) => s.fcfMargin), minCount),
    };
}

function classifyTrend(cur: number | null, baseline: number | null): { bps: number | null; trend: MarginTrend } {
    if (cur === null || baseline === null) return { bps: null, trend: 'unavailable' };
    const bps = Math.round((cur - baseline) * 10000);
    if (bps >= 150) return { bps, trend: 'expanding' };
    if (bps <= -150) return { bps, trend: 'contracting' };
    return { bps, trend: 'stable' };
}

/**
 * Compute current margins plus 3Y & 5Y annual averages and expansion/contraction trends.
 * Annual rows are deduplicated by `fiscalYear` and sorted descending (newest first).
 */
export function computeMarginTrends(
    currentRow: MarginPeriodRow | null | undefined,
    annualRows: readonly MarginPeriodRow[],
): MarginTrendSummary {
    const current = computeMarginSnapshot(currentRow);

    const byYear = new Map<number, MarginPeriodRow>();
    for (const r of annualRows) {
        if (isFiniteNum(r.fiscalYear)) byYear.set(r.fiscalYear, r);
    }
    const sortedAnnuals = Array.from(byYear.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([, r]) => computeMarginSnapshot(r));

    const avg3y = averageSnapshots(sortedAnnuals.slice(0, 3), 2);
    const avg5y = averageSnapshots(sortedAnnuals.slice(0, 5), 3);

    const opTrend = classifyTrend(current.operatingMargin, avg5y.operatingMargin ?? avg3y.operatingMargin);
    const gmTrend = classifyTrend(current.grossMargin, avg5y.grossMargin ?? avg3y.grossMargin);

    return {
        current,
        avg3y,
        avg5y,
        operatingExpansionBps: opTrend.bps,
        grossExpansionBps: gmTrend.bps,
        operatingTrend: opTrend.trend,
        grossTrend: gmTrend.trend,
    };
}
