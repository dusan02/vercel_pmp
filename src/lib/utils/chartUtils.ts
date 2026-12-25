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
                    result.push({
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
                    });
                    continue;
                }
                const deCumulated: FinancialStatement = {
                    ...q,
                    id: q.id,
                    revenue: deCumulate(q.revenue, prevQ.revenue),
                    netIncome: deCumulate(q.netIncome, prevQ.netIncome),
                    ...(q.netIncomeCommon !== undefined
                        ? { netIncomeCommon: deCumulate(q.netIncomeCommon, prevQ.netIncomeCommon) }
                        : {}),
                    ebit: deCumulate(q.ebit, prevQ.ebit),
                    grossProfit: deCumulate(q.grossProfit, prevQ.grossProfit),
                    operatingCashFlow: deCumulate(q.operatingCashFlow, prevQ.operatingCashFlow),
                    capex: deCumulateAbs(q.capex, prevQ.capex),
                    sbc: deCumulateAbs(q.sbc, prevQ.sbc),
                    ...(q.interestExpense !== undefined
                        ? { interestExpense: deCumulate(q.interestExpense, prevQ.interestExpense) }
                        : {}),
                };
                result.push(deCumulated);
            }
        }

        // If we have FY but no explicit Q4, derive Q4 = FY - Q3_YTD (only when Q3 exists)
        if (fyStmt && !qMap.has(4)) {
            const q3 = qMap.get(3);
            if (q3) {
                const q4: FinancialStatement = {
                    ...fyStmt,
                    id: fyStmt.id,
                    fiscalPeriod: 'Q4',
                    period: 'Q4',
                    revenue: deCumulate(fyStmt.revenue, q3.revenue),
                    netIncome: deCumulate(fyStmt.netIncome, q3.netIncome),
                    ...(fyStmt.netIncomeCommon !== undefined
                        ? { netIncomeCommon: deCumulate(fyStmt.netIncomeCommon, q3.netIncomeCommon) }
                        : {}),
                    ebit: deCumulate(fyStmt.ebit, q3.ebit),
                    grossProfit: deCumulate(fyStmt.grossProfit, q3.grossProfit),
                    operatingCashFlow: deCumulate(fyStmt.operatingCashFlow, q3.operatingCashFlow),
                    capex: deCumulateAbs(fyStmt.capex, q3.capex),
                    sbc: deCumulateAbs(fyStmt.sbc, q3.sbc),
                    ...(fyStmt.interestExpense !== undefined
                        ? { interestExpense: deCumulate(fyStmt.interestExpense, q3.interestExpense) }
                        : {}),
                };
                result.push(q4);
            }
        }
    }

    return result;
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
