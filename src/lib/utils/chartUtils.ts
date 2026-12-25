import type { FinancialStatement } from '@/components/company/analysis/types';

export function filterStatementsByViewMode(
    statements: FinancialStatement[],
    viewMode: 'annual' | 'quarterly'
): FinancialStatement[] {
    if (viewMode === 'annual') {
        let filtered = statements.filter(s =>
            s.fiscalPeriod === 'FY' ||
            s.period === 'annual' ||
            (s.fiscalPeriod && s.fiscalPeriod.startsWith('FY'))
        ); // TTM excluded: it's rolling 12M, not a fiscal year-end — would create a duplicate inflated bar
        if (filtered.length === 0) {
            const yearlyData = new Map<number, FinancialStatement>();
            statements.forEach(s => {
                if (s.fiscalPeriod && s.fiscalPeriod.includes('Q4')) {
                    const year = s.fiscalYear;
                    const existing = yearlyData.get(year);
                    if (!existing || new Date(s.endDate) > new Date(existing.endDate)) {
                        yearlyData.set(year, s);
                    }
                }
            });
            filtered = Array.from(yearlyData.values());
        }
        return filtered;
    }

    // Quarterly mode: filter to quarterly statements and de-cumulate YTD values
    const quarterly = statements.filter(s =>
        s.fiscalPeriod !== 'FY' &&
        s.fiscalPeriod !== 'TTM' &&
        s.period !== 'annual'
    );

    // Group by fiscal year and deduplicate per quarter number (keep newest endDate)
    const byYear = new Map<number, Map<number, FinancialStatement>>();
    for (const s of quarterly) {
        const qNum = parseQuarterNum(s.fiscalPeriod);
        if (qNum === 0) continue;
        const year = s.fiscalYear;
        if (!byYear.has(year)) byYear.set(year, new Map());
        const yearMap = byYear.get(year)!;
        const existing = yearMap.get(qNum);
        if (!existing || new Date(s.endDate).getTime() > new Date(existing.endDate).getTime()) {
            yearMap.set(qNum, s);
        }
    }

    // Index annual FY rows per fiscal year (newest endDate wins if duplicated)
    const fyByYear = new Map<number, FinancialStatement>();
    for (const s of statements) {
        if (s.fiscalPeriod === 'FY') {
            const existing = fyByYear.get(s.fiscalYear);
            if (!existing || new Date(s.endDate).getTime() > new Date(existing.endDate).getTime()) {
                fyByYear.set(s.fiscalYear, s);
            }
        }
    }

    const result: FinancialStatement[] = [];

    for (const [year, qMap] of byYear) {
        // Sort quarter numbers ascending (1, 2, 3, 4)
        const qNums = Array.from(qMap.keys()).sort((a, b) => a - b);
        const fyStmt = fyByYear.get(year);

        for (const qNum of qNums) {
            const q = qMap.get(qNum)!;

            if (qNum === 1) {
                // Q1 is already standalone (3 months); normalize capex/sbc magnitudes
                result.push({
                    ...q,
                    capex: q.capex != null ? Math.abs(q.capex) : null,
                    sbc: q.sbc != null ? Math.abs(q.sbc) : null,
                });
            } else {
                // Require the EXACT immediately preceding quarter (qNum - 1).
                // Never subtract a non-contiguous quarter (e.g. Q3_YTD - Q1 = 6M)
                // and NEVER emit raw cumulative 6M/9M YTD values as a standalone quarter.
                // Point-in-time balance-sheet fields remain intact; all flow fields become null.
                const prevQ = qMap.get(qNum - 1);
                if (!prevQ) {
                    result.push(nullFlowFields(q));
                    continue;
                }
                result.push(deCumulateFlows(q, prevQ));
            }
        }

        // If we have FY but no explicit Q4, derive Q4 = FY - Q3_YTD (only when Q3 exists)
        if (fyStmt && !qMap.has(4)) {
            const q3 = qMap.get(3);
            if (q3) {
                result.push({
                    ...deCumulateFlows(fyStmt, q3),
                    fiscalPeriod: 'Q4',
                    period: 'Q4',
                });
            }
        }
    }

    return result;
}

function nullFlowFields(q: FinancialStatement): FinancialStatement {
    return {
        ...q,
        id: q.id,
        revenue: null,
        netIncome: null,
        ...(q.netIncomeCommon !== undefined ? { netIncomeCommon: null } : {}),
        ebit: null,
        grossProfit: null,
        operatingCashFlow: null,
        capex: null,
        sbc: null,
        ...(q.interestExpense !== undefined ? { interestExpense: null } : {}),
    };
}

function deCumulateFlows(cur: FinancialStatement, prev: FinancialStatement): FinancialStatement {
    return {
        ...cur,
        id: cur.id,
        revenue: deCumulate(cur.revenue, prev.revenue),
        netIncome: deCumulate(cur.netIncome, prev.netIncome),
        ...(cur.netIncomeCommon !== undefined
            ? { netIncomeCommon: deCumulate(cur.netIncomeCommon, prev.netIncomeCommon) }
            : {}),
        ebit: deCumulate(cur.ebit, prev.ebit),
        grossProfit: deCumulate(cur.grossProfit, prev.grossProfit),
        operatingCashFlow: deCumulate(cur.operatingCashFlow, prev.operatingCashFlow),
        capex: deCumulateAbs(cur.capex, prev.capex),
        sbc: deCumulateAbs(cur.sbc, prev.sbc),
        ...(cur.interestExpense !== undefined
            ? { interestExpense: deCumulate(cur.interestExpense, prev.interestExpense) }
            : {}),
    };
}

function parseQuarterNum(fiscalPeriod: string | undefined | null): number {
    if (!fiscalPeriod) return 0;
    const match = fiscalPeriod.match(/Q([1-4])/i);
    return match ? parseInt(match[1]!, 10) : 0;
}

function deCumulate(current: number | null | undefined, prev: number | null | undefined): number | null {
    // Both periods must be present — never fall back to raw cumulative YTD `current`
    if (current == null || prev == null) return null;
    return current - prev;
}

function deCumulateAbs(current: number | null | undefined, prev: number | null | undefined): number | null {
    // CapEx & SBC sign conventions vary across providers (Finnhub positive vs SimFin negative);
    // de-cumulate using magnitudes just like computeDiscreteQuarter in ttm.ts.
    if (current == null || prev == null) return null;
    return Math.abs(current) - Math.abs(prev);
}

export function formatChartYAxis(value: number): string {
    if (value === 0) return '0';
    const abs = Math.abs(value);
    if (abs >= 1000) return `$${(value / 1000).toFixed(1)}B`;
    if (abs >= 1) return `$${value.toFixed(0)}M`;
    return `$${value.toFixed(1)}M`;
}

export function buildPeriodLabel(fiscalPeriod: string | undefined, fiscalYear: number): string {
    const qMatch = fiscalPeriod?.match(/Q(\d)/);
    const shortYear = `'${String(fiscalYear).slice(2)}`;
    if (qMatch) return `Q${qMatch[1]}${shortYear}`;
    if (fiscalPeriod === 'FY' || fiscalPeriod === 'annual') return `FY${shortYear}`;
    return shortYear;
}
