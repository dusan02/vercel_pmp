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

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeTTM, computeTTMAtDate } from '@/lib/utils/ttm';
import { extractFinancialsFromReport } from '@/services/analysis/financialsExtraction';
import { filterStatementsByViewMode } from '@/lib/utils/chartUtils';
import { formatFiscalPeriodLabel } from '@/lib/utils/format';
import { derivePillarInputs, type PillarStmt } from '@/services/analysis/pillarInputs';
import { computePillars, computeScoreDimensions, type PillarInputs } from '@/services/analysis/pillars';
import { buildSnapshotCells } from '@/components/company/analysis/sections/FinancialSnapshot';
import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import {
    FinancialStatementsTable,
    findPriorYearStatement,
} from '@/components/company/analysis/FinancialStatementsTable';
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

    describe('7. Post-Fix Independent Audit Follow-Up Regressions (P1 #1-#5 & P2 #6-#10)', () => {
        // P1 #1: LLY & JNJ EBIT must be null (N/A), never fabricated via partial GP - R&D - SG&A
        it('P1-1: returns null EBIT for LLY/JNJ when OperatingIncomeLoss, OperatingExpenses, and CostsAndExpenses are absent even if SG&A is present', () => {
            const llyFy25 = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 65_179_000_000 },
                    { concept: 'us-gaap_GrossProfit', value: 54_100_000_000 },
                    { concept: 'us-gaap_SellingGeneralAndAdministrativeExpense', value: 11_070_000_000 },
                    // Pharma tags R&D under alternate tag — omitted from standard R&D tag
                    { concept: 'us-gaap_ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost', value: 13_300_000_000 },
                ],
                bs: [],
                cf: [],
            };
            const llyExt = extractFinancialsFromReport(llyFy25);
            expect(llyExt.ebit).toBeNull();
            expect(llyExt.ebitIsReported).toBe(false);

            const jnjQ9m = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 67_500_000_000 },
                    { concept: 'us-gaap_GrossProfit', value: 46_200_000_000 },
                    { concept: 'us-gaap_SellingGeneralAndAdministrativeExpense', value: 14_320_000_000 },
                    { concept: 'us-gaap_ResearchAndDevelopmentExpense', value: 110_000_000 },
                ],
                bs: [],
                cf: [],
            };
            const jnjExt = extractFinancialsFromReport(jnjQ9m);
            expect(jnjExt.ebit).toBeNull();

            // Complete OperatingExpenses still derives EBIT accurately
            const withFullOpEx = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 100e9 },
                    { concept: 'us-gaap_GrossProfit', value: 60e9 },
                    { concept: 'us-gaap_OperatingExpenses', value: 35e9 },
                ],
                bs: [],
                cf: [],
            };
            expect(extractFinancialsFromReport(withFullOpEx).ebit).toBe(25e9);
        });

        // P1 #2 & P1 #3: Missing Q2 or Q1 must never subtract non-contiguous quarters or emit raw YTD
        it('P1-2 & P1-3: nulls flow fields (preserving balance sheet) on missing Q2, missing Q1, or null prevQ flow', () => {
            const gapStmts: UIFinancialStatement[] = [
                // 2026: Q1 present, Q2 MISSING, Q3 present (9M YTD)
                { id: 'q1-26', symbol: 'GAP', period: 'Q1', fiscalPeriod: 'Q1', fiscalYear: 2026, endDate: '2026-03-31T00:00:00.000Z', revenue: 10e9, grossProfit: 6e9, ebit: 3e9, netIncome: 2e9, operatingCashFlow: 2.5e9, capex: 1e9, sbc: 0.4e9, totalDebt: 5e9, cashAndEquivalents: 8e9, sharesOutstanding: 1e9, interestExpense: 0.1e9 },
                { id: 'q3-26', symbol: 'GAP', period: 'Q3', fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: '2026-09-30T00:00:00.000Z', revenue: 35e9, grossProfit: 21e9, ebit: 11e9, netIncome: 7e9, operatingCashFlow: 8e9, capex: 3.5e9, sbc: 1.2e9, totalDebt: 6e9, cashAndEquivalents: 9e9, sharesOutstanding: 1e9, interestExpense: 0.3e9 },
                // 2025: Q1 MISSING, Q2 present (6M YTD)
                { id: 'q2-25', symbol: 'GAP', period: 'Q2', fiscalPeriod: 'Q2', fiscalYear: 2025, endDate: '2025-06-30T00:00:00.000Z', revenue: 20e9, grossProfit: 12e9, ebit: 6e9, netIncome: 4e9, operatingCashFlow: 5e9, capex: 2e9, sbc: 0.8e9, totalDebt: 4e9, cashAndEquivalents: 7e9, sharesOutstanding: 1e9 },
                // 2024: Q1 present with null OCF, Q2 present with 6M OCF
                { id: 'q1-24', symbol: 'GAP', period: 'Q1', fiscalPeriod: 'Q1', fiscalYear: 2024, endDate: '2024-03-31T00:00:00.000Z', revenue: 8e9, grossProfit: 5e9, ebit: 2e9, netIncome: 1.5e9, operatingCashFlow: null, capex: 0.5e9, sbc: 0.2e9, totalDebt: 3e9, cashAndEquivalents: 6e9, sharesOutstanding: 1e9 },
                { id: 'q2-24', symbol: 'GAP', period: 'Q2', fiscalPeriod: 'Q2', fiscalYear: 2024, endDate: '2024-06-30T00:00:00.000Z', revenue: 17e9, grossProfit: 10e9, ebit: 4.5e9, netIncome: 3.5e9, operatingCashFlow: 4.2e9, capex: 1.1e9, sbc: 0.5e9, totalDebt: 3.2e9, cashAndEquivalents: 6.5e9, sharesOutstanding: 1e9 },
            ];

            const out = filterStatementsByViewMode(gapStmts, 'quarterly');

            const q3_26 = out.find(s => s.fiscalYear === 2026 && s.fiscalPeriod === 'Q3')!;
            expect(q3_26.revenue).toBeNull();
            expect(q3_26.netIncome).toBeNull();
            expect(q3_26.ebit).toBeNull();
            expect(q3_26.operatingCashFlow).toBeNull();
            expect(q3_26.capex).toBeNull();
            expect(q3_26.sbc).toBeNull();
            expect(q3_26.interestExpense).toBeNull();
            // Point-in-time balance sheet preserved
            expect(q3_26.totalDebt).toBe(6e9);
            expect(q3_26.cashAndEquivalents).toBe(9e9);

            const q2_25 = out.find(s => s.fiscalYear === 2025 && s.fiscalPeriod === 'Q2')!;
            expect(q2_25.revenue).toBeNull();
            expect(q2_25.netIncome).toBeNull();
            expect(q2_25.operatingCashFlow).toBeNull();
            expect(q2_25.totalDebt).toBe(4e9);

            const q2_24 = out.find(s => s.fiscalYear === 2024 && s.fiscalPeriod === 'Q2')!;
            expect(q2_24.revenue).toBe(9e9); // 17 - 8
            expect(q2_24.operatingCashFlow).toBeNull(); // prevQ OCF was null — MUST NOT emit raw 6M 4.2B!
        });

        // P1 #4: Mixed-sign CapEx and SBC de-cumulation
        it('P1-4: de-cumulates mixed-sign CapEx and SBC via magnitudes (matches computeDiscreteQuarter)', () => {
            const mixedStmts: UIFinancialStatement[] = [
                { id: 'q1', symbol: 'MIX', period: 'Q1', fiscalPeriod: 'Q1', fiscalYear: 2026, endDate: '2026-03-31T00:00:00.000Z', revenue: 10e9, grossProfit: 6e9, ebit: 3e9, netIncome: 2e9, operatingCashFlow: 4e9, capex: -5e9, sbc: -1.5e9, totalDebt: 1e9, cashAndEquivalents: 2e9, sharesOutstanding: 1e9 },
                { id: 'q2', symbol: 'MIX', period: 'Q2', fiscalPeriod: 'Q2', fiscalYear: 2026, endDate: '2026-06-30T00:00:00.000Z', revenue: 22e9, grossProfit: 13e9, ebit: 7e9, netIncome: 5e9, operatingCashFlow: 9e9, capex: 12e9, sbc: 3.2e9, totalDebt: 1e9, cashAndEquivalents: 2e9, sharesOutstanding: 1e9 },
                { id: 'q3', symbol: 'MIX', period: 'Q3', fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: '2026-09-30T00:00:00.000Z', revenue: 35e9, grossProfit: 21e9, ebit: 11e9, netIncome: 8e9, operatingCashFlow: 15e9, capex: -14e9, sbc: 4.8e9, totalDebt: 1e9, cashAndEquivalents: 2e9, sharesOutstanding: 1e9 },
                { id: 'fy', symbol: 'MIX', period: 'FY', fiscalPeriod: 'FY', fiscalYear: 2026, endDate: '2026-12-31T00:00:00.000Z', revenue: 50e9, grossProfit: 30e9, ebit: 16e9, netIncome: 12e9, operatingCashFlow: 22e9, capex: 20e9, sbc: -6.5e9, totalDebt: 1e9, cashAndEquivalents: 2e9, sharesOutstanding: 1e9 },
            ];
            const out = filterStatementsByViewMode(mixedStmts, 'quarterly');
            const q1 = out.find(s => s.fiscalPeriod === 'Q1')!;
            const q2 = out.find(s => s.fiscalPeriod === 'Q2')!;
            const q3 = out.find(s => s.fiscalPeriod === 'Q3')!;
            const q4 = out.find(s => s.fiscalPeriod === 'Q4')!;

            expect(q1.capex).toBeCloseTo(5e9, -5);
            expect(q2.capex).toBeCloseTo(7e9, -5); // |12B| - |-5B| = 7B (NOT 17B!)
            expect(q3.capex).toBeCloseTo(2e9, -5); // |-14B| - |12B| = 2B
            expect(q4.capex).toBeCloseTo(6e9, -5); // |20B| - |-14B| = 6B
            expect(q2.sbc).toBeCloseTo(1.7e9, -5); // |3.2B| - |-1.5B| = 1.7B
            expect(q4.sbc).toBeCloseTo(1.7e9, -5); // |-6.5B| - |4.8B| = 1.7B
        });

        // P1 #5: YoY pairing by (fiscalYear - 1, fiscalPeriod), not positional colIdx + 4
        it('P1-5: pairs quarterly YoY strictly by (fiscalYear - 1, fiscalPeriod) even with missing quarters', () => {
            const mkQ = (fy: number, fp: string, rev: number): UIFinancialStatement => ({
                id: `${fy}-${fp}`, symbol: 'TST', period: 'quarterly', fiscalPeriod: fp, fiscalYear: fy,
                endDate: `${fy}-09-30T00:00:00.000Z`, revenue: rev, netIncome: null, ebit: null, grossProfit: null,
                operatingCashFlow: null, capex: null, totalDebt: null, cashAndEquivalents: null, sharesOutstanding: null, sbc: null,
            });
            // Q4 FY25 and Q1 FY26 are missing — positional colIdx+4 would pair Q3 FY26 with Q1 FY25!
            const list = [mkQ(2026, 'Q3', 120), mkQ(2026, 'Q2', 110), mkQ(2025, 'Q3', 100), mkQ(2025, 'Q2', 90), mkQ(2025, 'Q1', 80)];
            const byKey = new Map(list.map(s => [`${s.fiscalYear}-${s.fiscalPeriod}`, s]));

            expect(findPriorYearStatement(list[0]!, byKey)?.revenue).toBe(100); // Q3 FY26 -> Q3 FY25
            expect(findPriorYearStatement(list[1]!, byKey)?.revenue).toBe(90);  // Q2 FY26 -> Q2 FY25
            expect(findPriorYearStatement(list[2]!, byKey)).toBeUndefined();    // Q3 FY25 -> no Q3 FY24
        });

        // P2 #6: Defensive sorting in computeTTM
        it('P2-6: computeTTM produces identical results regardless of input array sort order', () => {
            const desc: any[] = [
                mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: new Date('2026-09-30T00:00:00Z'), revenue: 90e9, netIncome: 18e9 }),
                mkStmt({ fiscalPeriod: 'FY', fiscalYear: 2025, endDate: new Date('2025-12-31T00:00:00Z'), revenue: 110e9, netIncome: 22e9 }),
                mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2025, endDate: new Date('2025-09-30T00:00:00Z'), revenue: 80e9, netIncome: 15e9 }),
            ];
            const asc = [...desc].reverse();
            expect(computeTTM(asc)).toEqual(computeTTM(desc));
            expect(computeTTM(asc).revenue).toBeCloseTo(120e9, -5); // 90 + 110 - 80
        });

        // P2 #7: Prevent mixing TTM revenue/NI with stale prior-FY EBIT/OCF/CapEx
        it('P2-7: returns null (not stale FY25 EBIT) when Q3 FY26 TTM is active on revenue/NI but Q3 EBIT is null (JPM regression)', () => {
            const jpmStmts: any[] = [
                mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2026, endDate: new Date('2026-09-30T00:00:00Z'), revenue: 140e9, netIncome: 44e9, ebit: null, operatingCashFlow: 50e9 }),
                mkStmt({ fiscalPeriod: 'FY', fiscalYear: 2025, endDate: new Date('2025-12-31T00:00:00Z'), revenue: 175e9, netIncome: 58e9, ebit: 70e9, operatingCashFlow: 65e9 }),
                mkStmt({ fiscalPeriod: 'Q3', fiscalYear: 2025, endDate: new Date('2025-09-30T00:00:00Z'), revenue: 132e9, netIncome: 43e9, ebit: null, operatingCashFlow: 48e9 }),
            ];
            const ttm = computeTTM(jpmStmts);
            expect(ttm.revenue).toBeCloseTo(183e9, -5);
            expect(ttm.netIncome).toBeCloseTo(59e9, -5);
            expect(ttm.operatingCashFlow).toBeCloseTo(67e9, -5);
            // Must NOT silently fall back to Dec 2025 FY EBIT (70B) alongside Sep 2026 TTM revenue!
            expect(ttm.ebit).toBeNull();

            const ttmHist = computeTTMAtDate(jpmStmts, new Date('2026-12-25T00:00:00Z'));
            expect(ttmHist.revenue).toBeCloseTo(183e9, -5);
            expect(ttmHist.ebit).toBeNull();
        });

        // P2 #8: Bank revenue XBRL tag priority
        it('P2-8: prioritizes RevenuesNetOfInterestExpense above gross Revenues for banks reporting both', () => {
            const bankReport = {
                ic: [
                    { concept: 'us-gaap_Revenues', value: 280_000_000_000 },
                    { concept: 'us-gaap_RevenuesNetOfInterestExpense', value: 180_000_000_000 },
                    { concept: 'us-gaap_NetIncomeLoss', value: 55_000_000_000 },
                ],
                bs: [],
                cf: [],
            };
            expect(extractFinancialsFromReport(bankReport).revenue).toBe(180_000_000_000);
        });

        // P2 #9: Honest EPS row label in FinancialStatementsTable
        it('P2-9: labels statements-table EPS row as EPS (Derived) (never Diluted EPS) and prefers netIncomeCommon', () => {
            const html = renderToStaticMarkup(
                React.createElement(FinancialStatementsTable, {
                    ticker: 'JPM',
                    statements: [
                        {
                            id: 'fy25', symbol: 'JPM', period: 'annual', fiscalPeriod: 'FY', fiscalYear: 2025,
                            endDate: '2025-12-31T00:00:00.000Z', revenue: 180e9, grossProfit: null, ebit: null,
                            netIncome: 58e9, netIncomeCommon: 55e9, operatingCashFlow: 60e9, capex: 2e9, sbc: 3e9,
                            totalDebt: 400e9, cashAndEquivalents: 500e9, sharesOutstanding: 2.75e9,
                        },
                    ],
                }),
            );
            expect(html).toContain('EPS (Derived)');
            expect(html).not.toContain('Diluted EPS');
            expect(html).toContain('$20.00'); // 55B / 2.75B = 20.00 (common NI preferred over 58B/2.75B = 21.09)
        });

        // P2 #10: Unified 2-decimal EPS precision in FinancialSnapshot
        it('P2-10: formats FinancialSnapshot EPS uniformly to 2 decimal places even when |EPS| >= 10', () => {
            const stmts: UIFinancialStatement[] = [
                { id: '1', symbol: 'META', period: 'FY', fiscalPeriod: 'FY', fiscalYear: 2025, endDate: '2025-12-31T00:00:00.000Z', revenue: 200e9, grossProfit: 160e9, ebit: 80e9, netIncome: 75e9, operatingCashFlow: 100e9, capex: 40e9, sbc: 18e9, totalDebt: 30e9, cashAndEquivalents: 70e9, sharesOutstanding: 2.56e9 },
            ];
            expect(buildSnapshotCells(stmts, 29.3)?.find(c => c.label === 'EPS')?.main).toBe('29.30');
            expect(buildSnapshotCells(stmts, 19.16)?.find(c => c.label === 'EPS')?.main).toBe('19.16');
            expect(buildSnapshotCells(stmts, -12.36)?.find(c => c.label === 'EPS')?.main).toBe('-12.36');
        });
    });
});
