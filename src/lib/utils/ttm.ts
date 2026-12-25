import { FinancialStatement } from '@prisma/client';

/**
 * Shared TTM (Trailing Twelve Months) calculation.
 * Finnhub reports cumulative quarterly values (Q1=3M, Q2=6M, Q3=9M). Q4 is embedded in FY.
 * Standard formula: TTM = latest_quarter + FY - same_quarter_previous_year
 * This gives 12 contiguous months regardless of which quarter is latest.
 */

export interface TTMResult {
    netIncome: number | null;
    netIncomeCommon?: number | null;
    revenue: number | null;
    ebit: number | null;
    grossProfit: number | null;
    operatingCashFlow: number | null;
    capex: number | null;
    sbc: number | null;
}

/**
 * Statement periods whose stored flows span ~12 months — the only rows a
 * sub-TTM fallback may draw from. 'H2' doubles as the annual report for
 * semiannual filers (BHP, DEO: H1 rows carry no flows, H2 holds the full
 * year). Quarterly rows are cumulative-YTD (<12M), so a lone quarter must
 * never stand in for TTM (GOOG Oct'21: P/E ≈ 107 off one quarter's NI).
 * 'Q4' is deliberately excluded — never stored and ambiguous
 * (cumulative-12M vs a discrete quarter).
 */
export const isAnnualPeriod = (p: string | null): boolean => p === 'FY' || p === 'H2';

interface TTMContext {
    canTtm: boolean;
    ttmActive: boolean;
    latestQ: FinancialStatement | null;
    matchingFY: FinancialStatement | null;
    prevYearSameQ: FinancialStatement | null;
    fallbackFY: FinancialStatement | null;
}

/**
 * Shared TTM triad resolver used by both `computeTTM` and `computeTTMAtDate`
 * so current and point-in-time historical TTM never diverge in period-selection
 * or period-alignment rules.
 *
 * Expects `sorted` already ordered by `endDate` descending.
 */
function resolveTTMContext(sorted: FinancialStatement[]): TTMContext {
    const quarterlyStmts = sorted.filter(s => !isAnnualPeriod(s.fiscalPeriod));
    const annualStmts = sorted.filter(s => isAnnualPeriod(s.fiscalPeriod));

    const latestQ = quarterlyStmts[0] ?? null;
    const newestAnnual = annualStmts[0] ?? null;
    // When the newest annual (FY/H2) report is at least as recent as the newest
    // quarterly row (e.g. AAPL / V right after FY26 10-K is filed, while Q3 FY26
    // is 3 months older), the completed annual report IS the current TTM —
    // computing Q3 + prior_FY - prior_Q3 would freeze TTM 3 months in the past.
    const latestAnnualIsNewer = !!(
        newestAnnual &&
        latestQ &&
        (
            new Date(newestAnnual.endDate).getTime() >= new Date(latestQ.endDate).getTime() ||
            (newestAnnual.fiscalYear != null && latestQ.fiscalYear != null && newestAnnual.fiscalYear >= latestQ.fiscalYear)
        )
    );

    // The matching FY for the 3-row triad is always `latestQ.fiscalYear - 1`
    // (the fiscal year ending between prevYearSameQ and latestQ).
    const matchingFY = !latestAnnualIsNewer && latestQ?.fiscalYear != null
        ? annualStmts.find(s => s.fiscalYear === latestQ.fiscalYear! - 1) ?? null
        : null;
    const prevYearSameQ = !latestAnnualIsNewer && latestQ
        ? quarterlyStmts.find(s => s.fiscalPeriod === latestQ.fiscalPeriod && s.fiscalYear === latestQ.fiscalYear! - 1) ?? null
        : null;
    const fallbackFY = latestAnnualIsNewer ? newestAnnual : (matchingFY ?? newestAnnual ?? null);

    const canTtm = !latestAnnualIsNewer && !!(latestQ && matchingFY && prevYearSameQ);
    const revTtmActive = !!(
        canTtm
        && latestQ?.revenue != null
        && matchingFY?.revenue != null
        && prevYearSameQ?.revenue != null
    );
    const niTtmActive = !!(
        canTtm
        && latestQ?.netIncome != null
        && matchingFY?.netIncome != null
        && prevYearSameQ?.netIncome != null
    );
    // When core TTM (revenue or net income) is active on the newer quarterly period,
    // all TTM flow fields must stay period-aligned — never mix current-quarter TTM
    // revenue with a stale prior-FY EBIT/OCF/CapEx when a quarterly field is null
    // (e.g. JPM Q3 FY26 revenue vs Dec 2025 FY EBIT).
    const ttmActive = revTtmActive || niTtmActive;

    return { canTtm, ttmActive, latestQ, matchingFY, prevYearSameQ, fallbackFY };
}

function resolveTTMField(
    ctx: TTMContext,
    field: keyof FinancialStatement,
    absFields = false,
): number | null {
    if (ctx.canTtm && ctx.latestQ && ctx.matchingFY && ctx.prevYearSameQ) {
        const qVal = ctx.latestQ[field] as number | null;
        const fyVal = ctx.matchingFY[field] as number | null;
        const prevQVal = ctx.prevYearSameQ[field] as number | null;
        if (qVal != null && fyVal != null && prevQVal != null) {
            // capex/sbc sign conventions differ between providers (Finnhub
            // positive outflow vs SimFin raw negative) — use magnitudes.
            if (absFields) return Math.abs(qVal) + Math.abs(fyVal) - Math.abs(prevQVal);
            return qVal + fyVal - prevQVal;
        }
    }
    if (ctx.ttmActive) return null;
    const fb = (ctx.fallbackFY as any)?.[field] as number | null;
    return fb != null && absFields ? Math.abs(fb) : fb ?? null;
}

/**
 * Compute TTM values from a set of financial statements.
 * @param stmts Financial statements (defensively sorted by endDate desc internally)
 * @returns TTMResult with all TTM fields, or null values if TTM can't be computed
 */
export function computeTTM(stmts: FinancialStatement[]): TTMResult {
    const sorted = [...stmts].sort(
        (a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime(),
    );
    const ctx = resolveTTMContext(sorted);

    return {
        netIncome: resolveTTMField(ctx, 'netIncome'),
        netIncomeCommon: resolveTTMField(ctx, 'netIncomeCommon'),
        revenue: resolveTTMField(ctx, 'revenue'),
        ebit: resolveTTMField(ctx, 'ebit'),
        grossProfit: resolveTTMField(ctx, 'grossProfit'),
        operatingCashFlow: resolveTTMField(ctx, 'operatingCashFlow'),
        capex: resolveTTMField(ctx, 'capex', true),
        sbc: resolveTTMField(ctx, 'sbc', true),
    };
}

/**
 * Compute TTM for a point-in-time (for historical valuation).
 * Only uses statements with endDate <= the given date.
 *
 * Primary formula: TTM = latestQ + matchingFY - prevYearSameQ
 * Fallback: when the matching FY or prevYearSameQ is missing, or when a
 * completed FY/H2 report is at least as recent as the newest quarter on or
 * before `date`, use the latest available FY value as TTM.
 */
export function computeTTMAtDate(stmts: FinancialStatement[], date: Date): {
    netIncome: number | null;
    netIncomeCommon: number | null;
    revenue: number | null;
    ebit: number | null;
    operatingCashFlow: number | null;
    capex: number | null;
} {
    const cutoff = date.getTime();
    const stmtsBeforeDate = [...stmts]
        .filter(s => new Date(s.endDate).getTime() <= cutoff)
        .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime());
    const ctx = resolveTTMContext(stmtsBeforeDate);

    return {
        netIncome: resolveTTMField(ctx, 'netIncome'),
        netIncomeCommon: resolveTTMField(ctx, 'netIncomeCommon'),
        revenue: resolveTTMField(ctx, 'revenue'),
        ebit: resolveTTMField(ctx, 'ebit'),
        operatingCashFlow: resolveTTMField(ctx, 'operatingCashFlow'),
        capex: resolveTTMField(ctx, 'capex', true),
    };
}

/**
 * Normalizes cumulative quarterly statements into discrete quarters (Q1, Q2, Q3, Q4).
 * Finnhub reports cumulative YTD flows: Q1 = 3M, Q2 = 6M, Q3 = 9M, FY = 12M.
 * Returns an object of discrete quarterly values or null if a contiguous link is missing.
 */
export function computeDiscreteQuarter(
    currentStmt: FinancialStatement,
    allStmts: FinancialStatement[]
): {
    discreteRevenue: number | null;
    discreteNetIncome: number | null;
    discreteOperatingCashFlow: number | null;
    discreteCapex: number | null;
    isContiguous: boolean;
} {
    const p = currentStmt.fiscalPeriod;
    const y = currentStmt.fiscalYear;

    // Q1 is inherently discrete (first 3 months of fiscal year)
    if (p === 'Q1') {
        return {
            discreteRevenue: currentStmt.revenue,
            discreteNetIncome: currentStmt.netIncome,
            discreteOperatingCashFlow: currentStmt.operatingCashFlow,
            discreteCapex: currentStmt.capex != null ? Math.abs(currentStmt.capex) : null,
            isContiguous: true,
        };
    }

    // For Q2: need Q1 of same fiscal year -> Q2_discrete = Q2_cum - Q1_cum
    if (p === 'Q2') {
        const q1 = allStmts.find(s => s.fiscalYear === y && s.fiscalPeriod === 'Q1');
        if (!q1) {
            return { discreteRevenue: null, discreteNetIncome: null, discreteOperatingCashFlow: null, discreteCapex: null, isContiguous: false };
        }
        return {
            discreteRevenue: currentStmt.revenue != null && q1.revenue != null ? currentStmt.revenue - q1.revenue : null,
            discreteNetIncome: currentStmt.netIncome != null && q1.netIncome != null ? currentStmt.netIncome - q1.netIncome : null,
            discreteOperatingCashFlow: currentStmt.operatingCashFlow != null && q1.operatingCashFlow != null ? currentStmt.operatingCashFlow - q1.operatingCashFlow : null,
            discreteCapex: currentStmt.capex != null && q1.capex != null ? Math.abs(currentStmt.capex) - Math.abs(q1.capex) : null,
            isContiguous: true,
        };
    }

    // For Q3: need Q2 of same fiscal year -> Q3_discrete = Q3_cum - Q2_cum
    if (p === 'Q3') {
        const q2 = allStmts.find(s => s.fiscalYear === y && s.fiscalPeriod === 'Q2');
        if (!q2) {
            return { discreteRevenue: null, discreteNetIncome: null, discreteOperatingCashFlow: null, discreteCapex: null, isContiguous: false };
        }
        return {
            discreteRevenue: currentStmt.revenue != null && q2.revenue != null ? currentStmt.revenue - q2.revenue : null,
            discreteNetIncome: currentStmt.netIncome != null && q2.netIncome != null ? currentStmt.netIncome - q2.netIncome : null,
            discreteOperatingCashFlow: currentStmt.operatingCashFlow != null && q2.operatingCashFlow != null ? currentStmt.operatingCashFlow - q2.operatingCashFlow : null,
            discreteCapex: currentStmt.capex != null && q2.capex != null ? Math.abs(currentStmt.capex) - Math.abs(q2.capex) : null,
            isContiguous: true,
        };
    }

    // For Q4 (embedded in FY): need FY and Q3 of same fiscal year -> Q4_discrete = FY - Q3_cum
    if (p === 'FY') {
        const q3 = allStmts.find(s => s.fiscalYear === y && s.fiscalPeriod === 'Q3');
        if (!q3) {
            return { discreteRevenue: null, discreteNetIncome: null, discreteOperatingCashFlow: null, discreteCapex: null, isContiguous: false };
        }
        return {
            discreteRevenue: currentStmt.revenue != null && q3.revenue != null ? currentStmt.revenue - q3.revenue : null,
            discreteNetIncome: currentStmt.netIncome != null && q3.netIncome != null ? currentStmt.netIncome - q3.netIncome : null,
            discreteOperatingCashFlow: currentStmt.operatingCashFlow != null && q3.operatingCashFlow != null ? currentStmt.operatingCashFlow - q3.operatingCashFlow : null,
            discreteCapex: currentStmt.capex != null && q3.capex != null ? Math.abs(currentStmt.capex) - Math.abs(q3.capex) : null,
            isContiguous: true,
        };
    }

    return { discreteRevenue: null, discreteNetIncome: null, discreteOperatingCashFlow: null, discreteCapex: null, isContiguous: false };
}
