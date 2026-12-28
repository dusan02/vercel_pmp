/**
 * Canonical Free Cash Flow & Cash Conversion Engine (Phase G).
 *
 * Single source of truth for:
 * - Free Cash Flow: FCF = Operating Cash Flow - |Capital Expenditures|
 *   (sign-convention safe across both positive and negative SEC XBRL CapEx tags)
 * - True FCF (ex-SBC): FCF - SBC
 * - FCF Margin, FCF Yield, P/FCF (strictly null when FCF <= 0), FCF per Share
 * - FCF Conversion (FCF / Net Income, strictly null when Net Income <= 0)
 * - 3Y & 5Y FCF CAGR (fiscal-year aligned, negative-FCF protected)
 * - Cash Conversion Quality classification
 * - Financial-institution non-comparability gating (Banks, Insurers, Brokers)
 */

import { isRoicApplicable } from '@/lib/analysis/returnRatios';

export type CashConversionQuality =
    | 'high'
    | 'healthy'
    | 'moderate'
    | 'weak'
    | 'negative_fcf'
    | 'not_applicable_financial'
    | 'unavailable';

export interface AnnualFcfRow {
    fiscalYear: number;
    operatingCashFlow: number | null;
    capex: number | null;
}

export interface FreeCashFlowInput {
    operatingCashFlow: number | null | undefined;
    capex: number | null | undefined;
    sbc?: number | null;
    revenue?: number | null;
    netIncome?: number | null;
    marketCap?: number | null;
    sharesOutstanding?: number | null;
    annualRows?: readonly AnnualFcfRow[];
    sector?: string | null;
    industry?: string | null;
}

export interface FreeCashFlowResult {
    comparable: boolean;
    operatingCashFlow: number | null;
    capexOutflow: number | null;
    freeCashFlow: number | null;
    trueFreeCashFlow: number | null;
    fcfMargin: number | null;
    trueFcfMargin: number | null;
    fcfYield: number | null;
    priceToFcf: number | null;
    fcfConversion: number | null;
    fcfPerShare: number | null;
    fcfCagr3yPct: number | null;
    fcfCagr5yPct: number | null;
    cashConversionQuality: CashConversionQuality;
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Determine whether conventional industrial Free Cash Flow (OCF - CapEx)
 * is economically comparable for a company's sector/industry.
 * Banks, Insurers, and Capital Markets/Brokers have OCF dominated by loans,
 * deposits, and policy float (REITs still have meaningful AFFO/FCF-like cash flow,
 * though with maintenance vs growth capex nuance).
 */
export function isFcfComparable(sector?: string | null, industry?: string | null): boolean {
    const check = isRoicApplicable(sector, industry);
    if (!check.applicable && (check.reason === 'bank' || check.reason === 'insurer' || check.reason === 'capital_markets')) {
        return false;
    }
    return true;
}

/**
 * Compute FCF = OCF - |CapEx| safely regardless of whether SEC XBRL reports
 * CapEx as a positive outflow or negative cash-flow line item.
 */
export function computeFreeCashFlowValue(
    ocf: number | null | undefined,
    capex: number | null | undefined,
): number | null {
    if (!isFiniteNum(ocf) || !isFiniteNum(capex)) return null;
    return ocf - Math.abs(capex);
}

export function computeFcfCagr(
    annualRows: readonly AnnualFcfRow[],
    targetYears: 3 | 5,
): number | null {
    if (!annualRows.length) return null;
    const byYear = new Map<number, number>();
    for (const r of annualRows) {
        if (!isFiniteNum(r.fiscalYear)) continue;
        const fcf = computeFreeCashFlowValue(r.operatingCashFlow, r.capex);
        if (fcf !== null) byYear.set(r.fiscalYear, fcf);
    }
    const years = Array.from(byYear.keys()).sort((a, b) => b - a);
    if (years.length < 2) return null;
    const latestYear = years[0]!;
    const latestFcf = byYear.get(latestYear)!;
    if (latestFcf <= 0) return null;

    const exactBaseYear = latestYear - targetYears;
    let baseYear: number | null = byYear.has(exactBaseYear) ? exactBaseYear : null;
    if (baseYear === null) {
        const minSpan = Math.min(2, targetYears);
        const candidates = years
            .slice(1)
            .filter((y) => latestYear - y >= minSpan)
            .sort((a, b) => Math.abs((latestYear - a) - targetYears) - Math.abs((latestYear - b) - targetYears));
        baseYear = candidates[0] ?? null;
    }
    if (baseYear === null) return null;
    const baseFcf = byYear.get(baseYear)!;
    if (baseFcf <= 0) return null;

    const span = latestYear - baseYear;
    const cagr = (Math.pow(latestFcf / baseFcf, 1 / span) - 1) * 100;
    if (!Number.isFinite(cagr) || cagr > 300 || cagr < -80) return null;
    return cagr;
}

export function computeFreeCashFlowMetrics(input: FreeCashFlowInput): FreeCashFlowResult {
    const comparable = isFcfComparable(input.sector, input.industry);
    const ocf = isFiniteNum(input.operatingCashFlow) ? input.operatingCashFlow : null;
    const capexOutflow = isFiniteNum(input.capex) ? Math.abs(input.capex) : null;
    const fcf = comparable ? computeFreeCashFlowValue(ocf, capexOutflow) : null;
    const sbc = isFiniteNum(input.sbc) && input.sbc >= 0 ? input.sbc : null;
    const trueFreeCashFlow = fcf !== null && sbc !== null ? fcf - sbc : null;

    const rev = isFiniteNum(input.revenue) && input.revenue > 0 ? input.revenue : null;
    const ni = isFiniteNum(input.netIncome) ? input.netIncome : null;
    const mcap = isFiniteNum(input.marketCap) && input.marketCap > 0 ? input.marketCap : null;
    const shares = isFiniteNum(input.sharesOutstanding) && input.sharesOutstanding > 0 ? input.sharesOutstanding : null;

    const fcfMargin = fcf !== null && rev !== null ? fcf / rev : null;
    const trueFcfMargin = trueFreeCashFlow !== null && rev !== null ? trueFreeCashFlow / rev : null;
    const fcfYield = fcf !== null && mcap !== null ? fcf / mcap : null;
    const priceToFcf = fcf !== null && fcf > 0 && mcap !== null ? mcap / fcf : null;
    // FCF Conversion strictly requires positive Net Income (negative / negative = fake positive!)
    const fcfConversion = fcf !== null && ni !== null && ni > 0 ? fcf / ni : null;
    const fcfPerShare = fcf !== null && shares !== null ? fcf / shares : null;

    const fcfCagr3yPct = comparable && input.annualRows ? computeFcfCagr(input.annualRows, 3) : null;
    const fcfCagr5yPct = comparable && input.annualRows ? computeFcfCagr(input.annualRows, 5) : null;

    let cashConversionQuality: CashConversionQuality;
    if (!comparable) {
        cashConversionQuality = 'not_applicable_financial';
    } else if (fcf === null) {
        cashConversionQuality = 'unavailable';
    } else if (fcf <= 0) {
        cashConversionQuality = 'negative_fcf';
    } else if (fcfConversion === null) {
        cashConversionQuality = 'unavailable';
    } else if (fcfConversion >= 1.0) {
        cashConversionQuality = 'high';
    } else if (fcfConversion >= 0.8) {
        cashConversionQuality = 'healthy';
    } else if (fcfConversion >= 0.5) {
        cashConversionQuality = 'moderate';
    } else {
        cashConversionQuality = 'weak';
    }

    return {
        comparable,
        operatingCashFlow: ocf,
        capexOutflow,
        freeCashFlow: fcf,
        trueFreeCashFlow,
        fcfMargin,
        trueFcfMargin,
        fcfYield,
        priceToFcf,
        fcfConversion,
        fcfPerShare,
        fcfCagr3yPct,
        fcfCagr5yPct,
        cashConversionQuality,
    };
}
