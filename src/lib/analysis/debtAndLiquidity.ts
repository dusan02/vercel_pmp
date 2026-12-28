/**
 * Canonical Debt, Leverage & Short-Term Liquidity Engine (Phase H).
 *
 * Single source of truth for:
 * - Net Debt / Net Cash (using sanitized Cash + Current Marketable Securities)
 * - Net Debt / EBITDA & Debt / EBITDA (strictly suppressed on negative/zero EBITDA)
 * - Debt / Equity (strictly suppressed on negative/zero Equity)
 * - Interest Coverage (EBIT / |Interest Expense|, strictly null on 0/missing expense)
 * - Cash / Debt (strictly null when debt-free)
 * - Current Ratio & Quick Ratio (suppressed for unclassified Financial Institutions)
 * - Optional ASC 842 Operating Lease Liabilities inclusion (`totalDebtInclLeases`)
 * - Sector-specific gating for Banks, Insurers, Brokers, and REITs.
 */

import { sanitizeCashAndEquivalents } from '@/services/analysis/financialsExtraction';
import { isRoicApplicable } from '@/lib/analysis/returnRatios';

export type LeverageSectorProfile = 'standard' | 'financial_institution' | 'reit';

export type LiquidityStatus =
    | 'strong'
    | 'adequate'
    | 'tight'
    | 'not_applicable_financial'
    | 'unavailable';

export interface DebtAndLiquidityInput {
    totalDebt: number | null | undefined;
    /** Optional ASC 842 operating lease liabilities (finance leases are already inside totalDebt). */
    operatingLeaseLiabilities?: number | null;
    cashAndEquivalents: number | null | undefined;
    totalEquity?: number | null;
    totalAssets?: number | null;
    currentAssets?: number | null;
    currentLiabilities?: number | null;
    inventory?: number | null;
    ebit?: number | null;
    /** EBITDA (EBIT + D&A). If unavailable, falls back to EBIT ONLY when explicitly requested. */
    ebitda?: number | null;
    interestExpense?: number | null;
    sector?: string | null;
    industry?: string | null;
}

export interface DebtAndLiquidityResult {
    sectorProfile: LeverageSectorProfile;
    effectiveCash: number | null;
    totalDebt: number | null;
    totalDebtInclLeases: number | null;
    netDebt: number | null;
    isNetCash: boolean | null;
    netDebtToEbitda: number | null;
    debtToEbitda: number | null;
    debtToEquity: number | null;
    interestCoverage: number | null;
    cashToDebt: number | null;
    currentRatio: number | null;
    quickRatio: number | null;
    liquidityStatus: LiquidityStatus;
    ebitdaGuard: 'ok' | 'negative_or_zero_ebitda' | 'missing_ebitda' | 'not_applicable_financial';
    equityGuard: 'ok' | 'negative_equity' | 'missing_equity';
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

export function classifyLeverageSector(sector?: string | null, industry?: string | null): LeverageSectorProfile {
    const check = isRoicApplicable(sector, industry);
    if (!check.applicable) {
        if (check.reason === 'reit') return 'reit';
        return 'financial_institution';
    }
    return 'standard';
}

export function computeDebtAndLiquidity(input: DebtAndLiquidityInput): DebtAndLiquidityResult {
    const sectorProfile = classifyLeverageSector(input.sector, input.industry);
    const isFinancial = sectorProfile === 'financial_institution';

    const effectiveCash = sanitizeCashAndEquivalents(
        input.cashAndEquivalents,
        input.currentAssets,
        input.totalAssets,
    );
    const totalDebt = isFiniteNum(input.totalDebt) ? Math.max(0, input.totalDebt) : null;
    const leases = isFiniteNum(input.operatingLeaseLiabilities) && input.operatingLeaseLiabilities > 0
        ? input.operatingLeaseLiabilities
        : 0;
    const totalDebtInclLeases = totalDebt !== null ? totalDebt + leases : null;

    const netDebt = totalDebt !== null && effectiveCash !== null
        ? totalDebt - effectiveCash
        : null;
    const isNetCash = netDebt !== null ? netDebt <= 0 : null;

    // Debt / Equity: strictly suppressed on negative or zero equity
    let equityGuard: DebtAndLiquidityResult['equityGuard'] = 'missing_equity';
    let debtToEquity: number | null = null;
    if (isFiniteNum(input.totalEquity)) {
        if (input.totalEquity <= 0) {
            equityGuard = 'negative_equity';
        } else {
            equityGuard = 'ok';
            if (totalDebt !== null) {
                debtToEquity = totalDebt / input.totalEquity;
            }
        }
    }

    // EBITDA-based leverage: strictly suppressed for Financial Institutions and when EBITDA <= 0
    let ebitdaGuard: DebtAndLiquidityResult['ebitdaGuard'] = 'missing_ebitda';
    let debtToEbitda: number | null = null;
    let netDebtToEbitda: number | null = null;
    if (isFinancial) {
        ebitdaGuard = 'not_applicable_financial';
    } else if (isFiniteNum(input.ebitda)) {
        if (input.ebitda <= 0) {
            ebitdaGuard = 'negative_or_zero_ebitda';
        } else {
            ebitdaGuard = 'ok';
            if (totalDebt !== null) debtToEbitda = totalDebt / input.ebitda;
            if (netDebt !== null) netDebtToEbitda = netDebt / input.ebitda;
        }
    }

    // Interest Coverage: suppressed for Financial Institutions (deposit interest is operating cost)
    // and when interestExpense is 0 or missing (never Infinity)
    const interestCoverage =
        !isFinancial &&
        isFiniteNum(input.ebit) &&
        isFiniteNum(input.interestExpense) &&
        Math.abs(input.interestExpense) > 0
            ? input.ebit / Math.abs(input.interestExpense)
            : null;

    // Cash / Debt: meaningful only when company carries positive debt
    const cashToDebt =
        !isFinancial && effectiveCash !== null && totalDebt !== null && totalDebt > 0
            ? effectiveCash / totalDebt
            : null;

    // Short-term Liquidity: Current Ratio & Quick Ratio (suppressed for unclassified Financial Institutions)
    const ca = isFiniteNum(input.currentAssets) && input.currentAssets >= 0 ? input.currentAssets : null;
    const cl = isFiniteNum(input.currentLiabilities) && input.currentLiabilities > 0 ? input.currentLiabilities : null;
    const inv = isFiniteNum(input.inventory) && input.inventory >= 0 ? input.inventory : null;

    const currentRatio = !isFinancial && ca !== null && cl !== null ? ca / cl : null;
    const quickRatio =
        !isFinancial && ca !== null && cl !== null && inv !== null
            ? Math.max(0, ca - inv) / cl
            : null;

    let liquidityStatus: LiquidityStatus;
    if (isFinancial) {
        liquidityStatus = 'not_applicable_financial';
    } else if (currentRatio === null) {
        liquidityStatus = 'unavailable';
    } else if (currentRatio >= 1.5) {
        liquidityStatus = 'strong';
    } else if (currentRatio >= 1.0) {
        liquidityStatus = 'adequate';
    } else {
        liquidityStatus = 'tight';
    }

    return {
        sectorProfile,
        effectiveCash,
        totalDebt,
        totalDebtInclLeases,
        netDebt,
        isNetCash,
        netDebtToEbitda,
        debtToEbitda,
        debtToEquity,
        interestCoverage,
        cashToDebt,
        currentRatio,
        quickRatio,
        liquidityStatus,
        ebitdaGuard,
        equityGuard,
    };
}
