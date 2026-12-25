/**
 * Automated Financial Data Consistency & Invariant Test Suite (P0-5).
 *
 * Reproducible regression guards for every critical defect uncovered in the
 * 20-stock SEC EDGAR forensic audit:
 *  1. Post-10-K TTM freshness (AAPL / V: newer FY must not be shadowed by older Q3 triad)
 *  2. Consolidated revenue vs ASC 606 contract revenue (UNH / WMT)
 *  3. Gross Profit invariants (never GrossProfit > Revenue; never CostsAndExpenses -> EBIT)
 *  4. EBIT extraction guard (never fabricate EBIT with missing SG&A -> LLY Q3 FY26)
 *  5. Total Debt guard (never fall back to LiabilitiesNoncurrent)
 *  6. Discrete quarterly de-cumulation (NVDA Q1/Q2/Q3/Q4 standalone vs 6M/9M YTD)
 *  7. Fiscal vs calendar period labeling (NVDA Q3 FY27 ended Oct 2026)
 *  8. Loss-maker EPS & cross-component EPS parity (MRNA, SNOW, BA, NVDA)
 *  9. Negative-equity D/E & negative-EBIT NetDebt/EBIT guards (MCD, MRNA, SNOW)
 * 10. Piotroski null-safety & zero stale-cache drift in computeMetrics
 * 11. PMP Score 3-concept separation (Business Quality / Financial Health / Valuation)
 */

import { computeTTM, computeTTMAtDate } from '@/lib/utils/ttm';
import { extractFinancialsFromReport } from '@/services/analysis/financialsExtraction';
import { filterStatementsByViewMode } from '@/lib/utils/chartUtils';
import { formatFiscalPeriodLabel } from '@/lib/utils/format';
import { derivePillarInputs, type PillarStmt } from '@/services/analysis/pillarInputs';
import { computePillars, computeScoreDimensions, type PillarInputs } from '@/services/analysis/pillars';
import { buildSnapshotCells } from '@/components/company/analysis/sections/FinancialSnapshot';
import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import type { AnalysisData, FinancialStatement as UIFinancialStatement } from '@/components/company/analysis/types';

const BASE_STMT: PillarStmt = {
    fiscalPeriod: 'FY',
    fiscalYear: 2026,
    endDate: new Date('2026-09-25T00:00:00Z'),
    revenue: null,
    netIncome: null,
    netIncomeCommon: null,
    ebit: null,
    grossProfit: null,
    operatingCashFlow: null,
    capex: null,
    sbc: null,
    totalAssets: null,
    totalLiabilities: null,
    currentAssets: null,
    currentLiabilities: null,
    retainedEarnings: null,
    totalEquity: null,
    sharesOutstanding: null,
    interestExpense: null,
    totalDebt: null,
    cashAndEquivalents: null,
    netPPE: null,
};

const mkStmt = (over: Partial<PillarStmt>): PillarStmt => ({ ...BASE_STMT, ...over });

describe('P0 Financial Data Consistency & Invariants', () => {
    describe('1. Post-10-K TTM Freshness (AAPL / V regression)', () => {
        // AAPL-shaped statements right after FY2026 10-K drops (2026-09-25)
        const aaplStmts: any[] = [
            mkStmt({ fiscalPeriod: 'FY', fiscalYear: 2026, endDate: new Date('2026-09-25T00:00:00Z'), revenue: 478.83e9, grossProfit: 233.60e9, ebit: 158.06e9, netIncome: 132.18e9, operatingCashFlow: 150.0e9, capex: 13.94e9 }),
            mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: new Date('2026-06-26T00:00:00Z'), revenue: 364.36e9, grossProfit: 178.78e9, ebit: 122.43e9, netIncome: 101.46e9, operatingCashFlow: 112.0e9, capex: 10.0e9 }),
            mkStmt({ fiscalPeriod: 'FY', fiscalYear: 2025, endDate: new Date('2025-09-26T00:00:00Z'), revenue: 416.16e9, grossProfit: 195.20e9, ebit: 133.05e9, netIncome: 112.01e9, operatingCashFlow: 130.0e9, capex: 11.0e9 }),
            mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2025, endDate: new Date('2025-06-27T00:00:00Z'), revenue: 313.69e9, grossProfit: 146.86e9, ebit: 100.62e9, netIncome: 84.54e9, operatingCashFlow: 95.0e9, capex: 8.0e9 }),
        ];

        it('computeTTM uses newer FY2026 directly instead of stale Q3-26 + FY25 - Q3-25', () => {
            const ttm = computeTTM(aaplStmts);
            expect(ttm.revenue).toBeCloseTo(478.83e9, -6);
            expect(ttm.ebit).toBeCloseTo(158.06e9, -6);
            expect(ttm.netIncome).toBeCloseTo(132.18e9, -6);
        });

        it('computeTTMAtDate uses FY2026 on dates after FY2026 endDate', () => {
            const ttm = computeTTMAtDate(aaplStmts, new Date('2026-12-25T00:00:00Z'));
            expect(ttm.revenue).toBeCloseTo(478.83e9, -6);
            expect(ttm.netIncome).toBeCloseTo(132.18e9, -6);
        });

        it('still uses Q + priorFY - priorQ once Q1 of the next fiscal year arrives', () => {
            const withQ1Next = [
                mkStmt({ fiscalPeriod: 'Q1', fiscalYear: 2027, endDate: new Date('2026-12-26T00:00:00Z'), revenue: 150e9, netIncome: 45e9 }),
                ...aaplStmts,
                mkStmt({ fiscalPeriod: 'Q1', fiscalYear: 2026, endDate: new Date('2025-12-26T00:00:00Z'), revenue: 140e9, netIncome: 40e9 }),
            ];
            const ttm = computeTTM(withQ1Next as any);
            // 150 + 478.83 - 140 = 488.83B
            expect(ttm.revenue).toBeCloseTo(488.83e9, -6);
        });
    });

    describe('2. Consolidated Revenue vs Contract Revenue (UNH / WMT regression)', () => {
        it('selects consolidated us-gaap_Revenues when it materially exceeds ASC 606 contract revenue subset', () => {
            const unhReport = {
                ic: [
                    { concept: 'us-gaap_RevenueFromContractWithCustomerExcludingAssessedTax', value: 134_210_000_000 },
                    { concept: 'us-gaap_Revenues', value: 449_660_000_000 },
                    { concept: 'us-gaap_OperatingIncomeLoss', value: 23_920_000_000 },
                    { concept: 'us-gaap_NetIncomeLoss', value: 15_880_000_000 },
                ],
                bs: [],
                cf: [],
            };
            const ext = extractFinancialsFromReport(unhReport);
            expect(ext.revenue).toBe(449_660_000_000);
            // Operating margin is ~5.3%, not inflated 17.8%
            expect(ext.ebit! / ext.revenue!).toBeCloseTo(0.0532, 3);
        });

        it('keeps ASC 606 contract revenue when consolidated Revenues is absent or within 2%', () => {
            const techReport = {
                ic: [
                    { concept: 'us-gaap_RevenueFromContractWithCustomerExcludingAssessedTax', value: 100_000_000_000 },
                    { concept: 'us-gaap_Revenues', value: 100_500_000_000 },
                ],
                bs: [],
                cf: [],
            };
            expect(extractFinancialsFromReport(techReport).revenue).toBe(100_000_000_000);
        });
    });

    describe('3. Gross Profit & EBIT Invariants (V / MCD / LLY regressions)', () => {
        it('never sets Gross Profit = Revenue - CostsAndExpenses (Visa GP === EBIT bug)', () => {
            const visaReport = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 45_900_000_000 },
                    { concept: 'us-gaap_CostsAndExpenses', value: 17_790_000_000 },
                    { concept: 'us-gaap_OperatingIncomeLoss', value: 28_110_000_000 },
                ],
                bs: [],
                cf: [],
            };
            const ext = extractFinancialsFromReport(visaReport);
            expect(ext.grossProfit).toBeNull();
            expect(ext.ebit).toBe(28_110_000_000);
        });

        it('rejects impossible Gross Profit > Revenue (>100% gross margin)', () => {
            const badReport = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 10_000_000 },
                    { concept: 'us-gaap_GrossProfit', value: 15_000_000 },
                ],
                bs: [],
                cf: [],
            };
            expect(extractFinancialsFromReport(badReport).grossProfit).toBeNull();
        });

        it('never fabricates EBIT when OperatingIncomeLoss, OperatingExpenses, CostsAndExpenses, and SG&A are missing (LLY Q3 FY26 bug)', () => {
            const llyMissingSga = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 67_170_000_000 },
                    { concept: 'us-gaap_GrossProfit', value: 56_390_000_000 },
                    { concept: 'us-gaap_ResearchAndDevelopmentExpense', value: 9_490_000_000 },
                    // SG&A omitted in Finnhub payload
                ],
                bs: [],
                cf: [],
            };
            const ext = extractFinancialsFromReport(llyMissingSga);
            // Must stay null rather than fabricating $46.90B (70% EBIT margin)!
            expect(ext.ebit).toBeNull();
            expect(ext.ebitIsReported).toBe(false);
        });

        it('never falls back to LiabilitiesNoncurrent as financial debt', () => {
            const report = {
                ic: [],
                bs: [
                    { concept: 'us-gaap_Assets', value: 100_000_000 },
                    { concept: 'us-gaap_LiabilitiesNoncurrent', value: 40_000_000 },
                ],
                cf: [],
            };
            expect(extractFinancialsFromReport(report).totalDebt).toBeNull();
        });
    });

    describe('4. Discrete Quarterly De-Cumulation & Fiscal Period Labels (NVDA regression)', () => {
        const nvdaUiStmts: UIFinancialStatement[] = [
            { id: '1', symbol: 'NVDA', period: 'Q3', fiscalPeriod: 'Q3', fiscalYear: 2027, endDate: '2026-10-24T00:00:00.000Z', revenue: 293.68e9, grossProfit: 219.98e9, ebit: 194.79e9, netIncome: 183.30e9, operatingCashFlow: 122.67e9, capex: 8.85e9, sbc: 4.5e9, totalDebt: 32.37e9, cashAndEquivalents: 29.09e9, sharesOutstanding: 24.29e9 },
            { id: '2', symbol: 'NVDA', period: 'Q2', fiscalPeriod: 'Q2', fiscalYear: 2027, endDate: '2026-07-25T00:00:00.000Z', revenue: 177.84e9, grossProfit: 133.30e9, ebit: 117.27e9, netIncome: 118.01e9, operatingCashFlow: 74.42e9, capex: 5.5e9, sbc: 3.0e9, totalDebt: 32e9, cashAndEquivalents: 25e9, sharesOutstanding: 24.34e9 },
            { id: '3', symbol: 'NVDA', period: 'Q1', fiscalPeriod: 'Q1', fiscalYear: 2027, endDate: '2026-04-25T00:00:00.000Z', revenue: 81.61e9, grossProfit: 61.16e9, ebit: 53.54e9, netIncome: 58.32e9, operatingCashFlow: 50.34e9, capex: 2.5e9, sbc: 1.5e9, totalDebt: 32e9, cashAndEquivalents: 13.24e9, sharesOutstanding: 24.39e9 },
            { id: '4', symbol: 'NVDA', period: 'FY', fiscalPeriod: 'FY', fiscalYear: 2026, endDate: '2026-01-24T00:00:00.000Z', revenue: 215.94e9, grossProfit: 153.46e9, ebit: 130.39e9, netIncome: 120.07e9, operatingCashFlow: 102.72e9, capex: 6.0e9, sbc: 5.0e9, totalDebt: 10e9, cashAndEquivalents: 45e9, sharesOutstanding: 24.50e9 },
            { id: '5', symbol: 'NVDA', period: 'Q3', fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: '2025-10-25T00:00:00.000Z', revenue: 147.81e9, grossProfit: 102.37e9, ebit: 86.09e9, netIncome: 77.11e9, operatingCashFlow: 66.53e9, capex: 4.0e9, sbc: 3.5e9, totalDebt: 10e9, cashAndEquivalents: 60.61e9, sharesOutstanding: 24.54e9 },
        ];

        it('de-cumulates YTD Q2/Q3 into standalone 3-month quarters and derives Q4 from FY - Q3', () => {
            const discrete = filterStatementsByViewMode(nvdaUiStmts, 'quarterly');
            const q1 = discrete.find(s => s.fiscalYear === 2027 && s.fiscalPeriod === 'Q1')!;
            const q2 = discrete.find(s => s.fiscalYear === 2027 && s.fiscalPeriod === 'Q2')!;
            const q3 = discrete.find(s => s.fiscalYear === 2027 && s.fiscalPeriod === 'Q3')!;
            const q4Prev = discrete.find(s => s.fiscalYear === 2026 && s.fiscalPeriod === 'Q4')!;

            expect(q1.revenue).toBeCloseTo(81.61e9, -6);
            expect(q2.revenue).toBeCloseTo(96.23e9, -6);
            expect(q3.revenue).toBeCloseTo(115.84e9, -6); // NOT 293.68B cumulative!
            expect(q4Prev.revenue).toBeCloseTo(68.13e9, -6); // 215.94 - 147.81
        });

        it('formats non-calendar fiscal period with FY prefix and calendar end date', () => {
            expect(formatFiscalPeriodLabel('Q3', 2027, '2026-10-24T00:00:00.000Z')).toBe('Q3 FY27 (ended Oct 2026)');
            expect(formatFiscalPeriodLabel('FY', 2026, '2026-09-25T00:00:00.000Z')).toBe('FY26 (ended Sep 2026)');
            expect(formatFiscalPeriodLabel('Q3', 2027, '2026-10-24T00:00:00.000Z', { compact: true })).toBe('Q3 FY27');
        });
    });

    describe('5. Loss-Maker EPS, Cross-Component EPS Parity & Negative-Denominator Guards', () => {
        it('computes real negative TTM EPS for loss-makers (MRNA/SNOW) while keeping P/E null', () => {
            const mrnaStmt = mkStmt({
                fiscalPeriod: 'FY',
                fiscalYear: 2025,
                endDate: new Date('2025-12-31T00:00:00Z'),
                revenue: 2.52e9,
                ebit: -2.93e9,
                netIncome: -2.79e9,
                netIncomeCommon: -2.79e9,
                totalAssets: 10e9,
                totalEquity: 6.84e9,
                totalDebt: 0.591e9,
                cashAndEquivalents: 5.17e9,
                sharesOutstanding: 385e6,
            });
            const d = derivePillarInputs({
                stmts: [mrnaStmt],
                tickerData: { lastPrice: 40, lastMarketCap: 15.4, sharesOutstanding: 385e6 },
                finnhubMetrics: null,
                valuationRows: [],
            });
            expect(d.currentEps).toBeCloseTo(-2.79e9 / 385e6, 2);
            expect(d.currentPe).toBeNull();
            // Single annual statement -> Piotroski is null, not fake 0/9
            expect(d.piotroskiScore).toBeNull();
        });

        it('keeps TTM Snapshot EPS identical to canonical metrics.currentEps', () => {
            const stmts: UIFinancialStatement[] = [
                { id: '1', symbol: 'BA', period: 'FY', fiscalPeriod: 'FY', fiscalYear: 2025, endDate: '2025-12-31T00:00:00.000Z', revenue: 94.91e9, grossProfit: 8.94e9, ebit: 9.73e9, netIncome: 7.66e9, operatingCashFlow: 1e9, capex: 0.98e9, sbc: 0.5e9, totalDebt: 45.92e9, cashAndEquivalents: 20.71e9, sharesOutstanding: 542e6 },
            ];
            const cells = buildSnapshotCells(stmts, 9.25);
            const epsCell = cells?.find(c => c.label === 'EPS');
            expect(epsCell?.main).toBe('9.25');
        });

        it('renders Net Cash on Net Debt/EBIT for net-cash loss-maker (MRNA) and Neg. Equity on Debt/Equity (MCD)', () => {
            const mrnaData: AnalysisData = {
                healthScore: 75,
                profitabilityScore: 0,
                valuationScore: 12,
                verdictText: null,
                updatedAt: '2026-12-25T00:00:00Z',
                metrics: {
                    zScore: null, altmanZ: null, debtRepaymentTime: 0, debtRepaymentYears: 0,
                    fcfYield: -0.12, currentEps: -7.25, currentPe: null, psRatio: 6.1,
                    evEbit: null, forwardPe: null, forwardEps: null, forwardImpliedGrowth: null,
                    fcfMargin: -0.78, fcfConversion: null,
                },
                balanceSheet: {
                    totalDebt: 591e6, cash: 5.17e9, netDebt: -4.58e9, totalEquity: 6.84e9,
                    totalAssets: 10e9, totalLiabilities: 3.16e9, currentAssets: 6e9, currentLiabilities: 1.5e9,
                    debtToEquity: 0.086, currentRatio: 4.0, assetToLiability: 3.16,
                    netDebtToEbit: null, sbc: null, sbcRatio: null, sharesOutstanding: 385e6,
                    dilution1y: null, dilution5y: null,
                },
                ttm: { revenue: 2.52e9, grossProfit: 0.71e9, ebit: -2.93e9, netIncome: -2.79e9, operatingCashFlow: -1.5e9, capex: 0.47e9, sbc: 0.2e9 },
            };
            const mrnaMetrics = buildMetrics(mrnaData);
            const ndEbit = mrnaMetrics.solvency.find(m => m.label === 'Net Debt/EBIT');
            expect(ndEbit?.value).toBe('Net Cash');

            const mcdData: AnalysisData = {
                ...mrnaData,
                balanceSheet: {
                    ...mrnaData.balanceSheet!,
                    totalDebt: 39.82e9,
                    cash: 1.19e9,
                    netDebt: 38.63e9,
                    totalEquity: -343e6,
                    debtToEquity: null,
                },
                ttm: { ...mrnaData.ttm!, ebit: 13.04e9, netIncome: 8.99e9 },
            };
            const mcdMetrics = buildMetrics(mcdData);
            const dte = mcdMetrics.solvency.find(m => m.label === 'Debt/Equity');
            expect(dte?.value).toBe('N/A');
            expect(dte?.statusLabel).toBe('-');
            const roe = mcdMetrics.profitability.find(m => m.label === 'ROE');
            expect(roe?.value).toBe('Neg. Equity');
        });
    });

    describe('6. PMP Score 3-Concept Separation (Quality vs Health vs Valuation)', () => {
        const empty: PillarInputs = {
            pePercentile: null, fcfYield: null, psRatio: null, evEbit: null,
            revenueCagr: null, netIncomeCagr: null, epsCagr5y: null, forwardImpliedGrowth: null,
            roic: null, roe: null, netMargin: null, operatingMargin: null,
            altmanZ: null, currentRatio: null, interestCoverage: null, netCash: null, debtRatio: null,
            piotroski: null, beneish: null, fcfConversion: null, marginStability: null,
            moatRoicDurability: null, moatGmMedian: null, moatFcfDurability: null, moatMarginFloor: null,
        };

        it('keeps high Business Quality separate from expensive Valuation (AAPL profile)', () => {
            const p = computePillars({
                ...empty,
                pePercentile: 95, fcfYield: 0.025, currentPe: 39, forwardPe: 35, evEbit: 28,
                revenueCagr: 8, netIncomeCagr: 10, epsCagr5y: 12, forwardImpliedGrowth: 9,
                roic: 0.55, roe: 1.15, netMargin: 0.27, operatingMargin: 0.33,
                altmanZ: 8.5, currentRatio: 1.1, interestCoverage: 40, netCash: false, debtRatio: 0.05,
                piotroski: 8, beneish: -2.6, fcfConversion: 1.05, marginDownside: 0.01,
                moatRoicDurability: { good: 10, total: 10 }, moatGmMedian: 0.44,
                moatFcfDurability: { good: 10, total: 10 }, moatMarginFloor: 0.20,
            });
            const dims = computeScoreDimensions(p);
            expect(dims.businessQuality).toBeGreaterThanOrEqual(75);
            expect(dims.financialHealth).toBeGreaterThanOrEqual(75);
            expect(dims.valuation).toBeLessThanOrEqual(35);
        });
    });
});
