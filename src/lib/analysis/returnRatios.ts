/**
 * Canonical Return Ratios Engine: ROIC, ROE, and ROA (Phase D).
 *
 * Single source of truth shared across Analysis (`derivePillarInputs` / `computeMetrics`),
 * Score Calculator (`AnalysisCache`), Key Metrics, Compare, and Historical Fundamental Charts.
 *
 * Financial methodology:
 * - ROIC = NOPAT / Average Invested Capital
 *     where NOPAT = EBIT * (1 - effectiveTaxRate)  (default US statutory 21%)
 *     and Invested Capital = Total Equity + Total Debt - Cash & Marketable Securities
 * - ROE  = Net Income / Average Shareholders' Equity
 *     suppressed (null) whenever ending equity <= 0 or average equity <= 0.
 * - ROA  = Net Income / Average Total Assets
 *
 * Strict integrity rules:
 * 1. Average beginning/ending balance sheet capital is preferred for all flow-over-stock
 *    ratios (matching TTM/Annual income statements with 1Y-prior + current balance sheets);
 *    falls back explicitly to ending balance (`capitalBasis: 'ending_fallback'`) only when
 *    no prior-year balance sheet row exists.
 * 2. Missing balance sheet fields are NEVER silently substituted with zero (missing
 *    totalEquity or missing cashAndEquivalents yields null Invested Capital rather than
 *    distorted capital; missing totalDebt is treated as 0 ONLY when a complete balance
 *    sheet with totalAssets and totalEquity confirms a debt-free filer).
 * 3. Sector-specific ROIC gating: suppresses industrial ROIC for Banks, Insurers,
 *    Brokers/Capital Markets, and REITs (where debt/float is operating liability or
 *    GAAP depreciation distorts EBIT), while keeping ROIC active for asset-light
 *    payment networks & credit agencies (V, MA, SPGI).
 * 4. High-cash / near-zero Invested Capital guard: suppresses ROIC when
 *    Average Invested Capital <= 0 or when near-zero capital (< 5% of Average Assets)
 *    produces extreme distortion (> 300%).
 */

import { sanitizeCashAndEquivalents } from '@/services/analysis/financialsExtraction';

export const DEFAULT_STATUTORY_TAX_RATE = 0.21;
export const MAX_ABS_ROIC = 3.0; // 300%
export const MAX_ABS_ROE = 5.0;  // 500%
export const MAX_ABS_ROA = 3.0;  // 300%
const MS_PER_DAY = 86_400_000;

export type RoicInapplicableReason = 'bank' | 'insurer' | 'capital_markets' | 'reit';

export type ReturnRatioStatus =
    | 'ok'
    | 'not_applicable_sector'
    | 'negative_equity'
    | 'negative_invested_capital'
    | 'near_zero_capital_distortion'
    | 'missing_data'
    | 'out_of_range';

export type CapitalBasis = 'average' | 'ending_fallback' | 'unavailable';

export interface BalanceSheetCapitalRow {
    endDate: Date;
    fiscalPeriod: string | null;
    fiscalYear: number | null;
    totalEquity: number | null;
    totalDebt: number | null;
    cashAndEquivalents: number | null;
    totalAssets: number | null;
    currentAssets?: number | null | undefined;
    totalLiabilities?: number | null | undefined;
}

export interface ReturnRatiosInput {
    /** TTM or Annual Operating Income (EBIT) — flow numerator for ROIC. */
    ebit: number | null | undefined;
    /** TTM or Annual Net Income — flow numerator for ROE & ROA. */
    netIncome: number | null | undefined;
    /** Ending balance sheet matching the end of the flow period. */
    endingBs: BalanceSheetCapitalRow | null | undefined;
    /** Prior-year balance sheet (~1Y earlier) for beginning/ending averaging. */
    beginningBs?: BalanceSheetCapitalRow | null | undefined;
    /** Company sector (for sector-specific ROIC applicability). */
    sector?: string | null | undefined;
    /** Company industry (for sector-specific ROIC applicability). */
    industry?: string | null | undefined;
    /** Optional effective tax rate override in [0, 0.40]; defaults to 21% statutory. */
    taxRate?: number | null | undefined;
}

export interface ReturnRatiosResult {
    /** Decimal (e.g. 0.25 = 25%). Null if inapplicable, missing, or distorted. */
    roic: number | null;
    /** Decimal (e.g. 0.30 = 30%). Null if negative equity or missing. */
    roe: number | null;
    /** Decimal (e.g. 0.12 = 12%). Null if missing. */
    roa: number | null;
    nopat: number | null;
    avgInvestedCapital: number | null;
    avgEquity: number | null;
    avgTotalAssets: number | null;
    capitalBasis: CapitalBasis;
    roicStatus: ReturnRatioStatus;
    roeStatus: ReturnRatioStatus;
    roaStatus: ReturnRatioStatus;
    roicInapplicableReason: RoicInapplicableReason | null;
}

const BANK_RE = /\bbanks?\b|savings\s+institution|thrift|depository|commercial\s+bank|regional\s+bank/i;
const INSURER_RE = /\binsur|reinsur|surety|underwrit/i;
const CAPITAL_MARKETS_RE = /broker|dealer|capital\s+markets|investment\s+bank|mortgage\s+finance|financial\s+conglomerate/i;
const REIT_RE = /\breit\b|real\s+estate\s+investment\s+trust/i;

/**
 * Determine whether industrial EBIT-based ROIC is economically meaningful
 * for a company's sector & industry.
 */
export function isRoicApplicable(
    sector?: string | null,
    industry?: string | null,
): { applicable: boolean; reason: RoicInapplicableReason | null } {
    const ind = (industry ?? '').trim();
    const sec = (sector ?? '').trim();

    if (REIT_RE.test(ind) || /^real\s+estate$/i.test(sec)) {
        return { applicable: false, reason: 'reit' };
    }
    if (BANK_RE.test(ind)) {
        return { applicable: false, reason: 'bank' };
    }
    if (INSURER_RE.test(ind)) {
        return { applicable: false, reason: 'insurer' };
    }
    if (CAPITAL_MARKETS_RE.test(ind)) {
        return { applicable: false, reason: 'capital_markets' };
    }
    return { applicable: true, reason: null };
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Compute Invested Capital = Total Equity + Total Debt - Cash & Marketable Securities.
 * Never silently substitutes missing `totalEquity` or missing `cashAndEquivalents` with 0.
 * Missing `totalDebt` is treated as 0 ONLY when `totalAssets` and `totalEquity` are both
 * present (confirmed complete balance sheet of a debt-free filer, e.g. ISRG).
 */
export function computeInvestedCapital(bs: BalanceSheetCapitalRow | null | undefined): number | null {
    if (!bs) return null;
    if (!isFiniteNum(bs.totalEquity)) return null;

    const sanitizedCash = sanitizeCashAndEquivalents(
        bs.cashAndEquivalents,
        bs.currentAssets,
        bs.totalAssets,
    );
    if (!isFiniteNum(sanitizedCash)) return null;

    let debt: number;
    if (isFiniteNum(bs.totalDebt)) {
        debt = Math.max(0, bs.totalDebt);
    } else if (isFiniteNum(bs.totalAssets) && bs.totalAssets > 0) {
        // Confirmed balance sheet with no debt line item (debt-free company)
        debt = 0;
    } else {
        return null;
    }

    return bs.totalEquity + debt - sanitizedCash;
}

/**
 * Find the matching prior-year balance sheet row (~12 months before `endingBs`)
 * to form a true Beginning + Ending capital average for TTM or Annual ratios.
 * Supports both calendar and non-calendar fiscal year ends cleanly.
 */
export function findPriorYearBalanceSheet<T extends BalanceSheetCapitalRow>(
    endingBs: T | null | undefined,
    statements: readonly T[],
): T | null {
    if (!endingBs || statements.length < 2) return null;

    const hasBalanceData = (s: T) =>
        isFiniteNum(s.totalAssets) || isFiniteNum(s.totalEquity) || isFiniteNum(s.cashAndEquivalents);

    // 1. Exact same fiscal period 1 fiscal year earlier (handles 52/53-week non-calendar FYs cleanly)
    if (endingBs.fiscalPeriod != null && endingBs.fiscalYear != null) {
        const exactMatch = statements.find(
            (s) =>
                s !== endingBs &&
                s.fiscalPeriod === endingBs.fiscalPeriod &&
                s.fiscalYear === endingBs.fiscalYear! - 1 &&
                hasBalanceData(s),
        );
        if (exactMatch) return exactMatch;
    }

    // 2. Closest balance sheet row ~1 year earlier within [270d, 460d] window
    const endMs = endingBs.endDate.getTime();
    let best: T | null = null;
    let bestDiff = Infinity;
    for (const s of statements) {
        if (s === endingBs || !hasBalanceData(s)) continue;
        const deltaDays = (endMs - s.endDate.getTime()) / MS_PER_DAY;
        if (deltaDays >= 270 && deltaDays <= 460) {
            const diff = Math.abs(deltaDays - 365.25);
            if (diff < bestDiff) {
                bestDiff = diff;
                best = s;
            }
        }
    }
    return best;
}

function averagePositiveOrNull(
    endVal: number | null | undefined,
    beginVal: number | null | undefined,
): { value: number | null; usedAverage: boolean } {
    if (!isFiniteNum(endVal) || endVal <= 0) {
        return { value: null, usedAverage: false };
    }
    if (isFiniteNum(beginVal) && beginVal > 0) {
        return { value: (beginVal + endVal) / 2, usedAverage: true };
    }
    return { value: endVal, usedAverage: false };
}

export function computeReturnRatios(input: ReturnRatiosInput): ReturnRatiosResult {
    const endBs = input.endingBs ?? null;
    const begBs = input.beginningBs ?? null;

    const taxRate =
        isFiniteNum(input.taxRate) && input.taxRate >= 0 && input.taxRate <= 0.4
            ? input.taxRate
            : DEFAULT_STATUTORY_TAX_RATE;

    const ebit = isFiniteNum(input.ebit) ? input.ebit : null;
    const netIncome = isFiniteNum(input.netIncome) ? input.netIncome : null;
    const nopat = ebit !== null ? ebit * (1 - taxRate) : null;

    // ── Average Total Assets & ROA ─────────────────────────────────────────
    const assetsAvg = averagePositiveOrNull(endBs?.totalAssets, begBs?.totalAssets);
    const avgTotalAssets = assetsAvg.value;
    let roa: number | null = null;
    let roaStatus: ReturnRatioStatus = 'missing_data';
    if (netIncome !== null && avgTotalAssets !== null && avgTotalAssets > 0) {
        const rawRoa = netIncome / avgTotalAssets;
        if (Number.isFinite(rawRoa) && Math.abs(rawRoa) <= MAX_ABS_ROA) {
            roa = rawRoa;
            roaStatus = 'ok';
        } else {
            roaStatus = 'out_of_range';
        }
    }

    // ── Average Shareholders' Equity & ROE ─────────────────────────────────
    const endEquity = isFiniteNum(endBs?.totalEquity) ? endBs!.totalEquity : null;
    const begEquity = isFiniteNum(begBs?.totalEquity) ? begBs!.totalEquity : null;
    let avgEquity: number | null = null;
    let usedAvgEquity = false;
    let roe: number | null = null;
    let roeStatus: ReturnRatioStatus = 'missing_data';

    if (endEquity !== null && endEquity <= 0) {
        roeStatus = 'negative_equity';
    } else if (endEquity !== null && endEquity > 0) {
        if (begEquity !== null && begEquity > 0) {
            avgEquity = (begEquity + endEquity) / 2;
            usedAvgEquity = true;
        } else if (begEquity !== null && begEquity <= 0) {
            // Transitioned out of negative equity during the year: ending equity is the only positive base
            avgEquity = endEquity;
        } else {
            avgEquity = endEquity;
        }
        if (netIncome !== null && avgEquity > 0) {
            const rawRoe = netIncome / avgEquity;
            if (Number.isFinite(rawRoe) && Math.abs(rawRoe) <= MAX_ABS_ROE) {
                roe = rawRoe;
                roeStatus = 'ok';
            } else {
                roeStatus = 'out_of_range';
            }
        }
    }

    // ── Average Invested Capital & ROIC ────────────────────────────────────
    const sectorCheck = isRoicApplicable(input.sector, input.industry);
    const endIC = computeInvestedCapital(endBs);
    const begIC = computeInvestedCapital(begBs);

    let avgInvestedCapital: number | null = null;
    let usedAvgIC = false;
    if (endIC !== null && begIC !== null) {
        avgInvestedCapital = (begIC + endIC) / 2;
        usedAvgIC = true;
    } else if (endIC !== null) {
        avgInvestedCapital = endIC;
    }

    let roic: number | null = null;
    let roicStatus: ReturnRatioStatus = 'missing_data';
    if (!sectorCheck.applicable) {
        roic = null;
        roicStatus = 'not_applicable_sector';
    } else if (avgInvestedCapital === null || nopat === null) {
        roic = null;
        roicStatus = 'missing_data';
    } else if (avgInvestedCapital <= 0) {
        roic = null;
        roicStatus = 'negative_invested_capital';
    } else {
        const rawRoic = nopat / avgInvestedCapital;
        const nearZeroCapital =
            avgTotalAssets !== null &&
            avgTotalAssets > 0 &&
            avgInvestedCapital < 0.05 * avgTotalAssets;
        if (!Number.isFinite(rawRoic)) {
            roicStatus = 'out_of_range';
        } else if (Math.abs(rawRoic) > MAX_ABS_ROIC && nearZeroCapital) {
            roic = null;
            roicStatus = 'near_zero_capital_distortion';
        } else if (Math.abs(rawRoic) > MAX_ABS_ROIC) {
            roic = null;
            roicStatus = 'out_of_range';
        } else {
            roic = rawRoic;
            roicStatus = 'ok';
        }
    }

    const capitalBasis: CapitalBasis =
        endBs === null
            ? 'unavailable'
            : (usedAvgIC || usedAvgEquity || assetsAvg.usedAverage)
                ? 'average'
                : 'ending_fallback';

    return {
        roic,
        roe,
        roa,
        nopat,
        avgInvestedCapital,
        avgEquity,
        avgTotalAssets,
        capitalBasis,
        roicStatus,
        roeStatus,
        roaStatus,
        roicInapplicableReason: sectorCheck.reason,
    };
}
