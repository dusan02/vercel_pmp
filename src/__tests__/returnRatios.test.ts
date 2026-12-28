import {
    computeInvestedCapital,
    computeReturnRatios,
    findPriorYearBalanceSheet,
    isRoicApplicable,
    type BalanceSheetCapitalRow,
} from '@/lib/analysis/returnRatios';
import { buildFundamentalSeries } from '@/lib/analysis/fundamentalSeries';
import { computePillars } from '@/services/analysis/pillars';

describe('Phase D — Canonical Return Ratios Engine (ROIC / ROE / ROA)', () => {
    describe('1. Normal operating companies — Average Beginning/Ending Capital', () => {
        it('NVDA (Q3 FY27 vs Q3 FY26): uses Average Equity & Average Invested Capital (matches Finviz ~117.4% ROE)', () => {
            const q3Fy27: BalanceSheetCapitalRow = {
                endDate: new Date('2026-10-25'),
                fiscalPeriod: 'Q3',
                fiscalYear: 2027,
                totalEquity: 266_666_000_000,
                totalDebt: 32_371_000_000,
                cashAndEquivalents: 97_731_000_000,
                totalAssets: 372_188_000_000,
                currentAssets: 221_994_000_000,
            };
            const q3Fy26: BalanceSheetCapitalRow = {
                endDate: new Date('2025-10-26'),
                fiscalPeriod: 'Q3',
                fiscalYear: 2026,
                totalEquity: 118_897_000_000,
                totalDebt: 8_467_000_000,
                cashAndEquivalents: 38_500_000_000,
                totalAssets: 161_148_000_000,
                currentAssets: 95_000_000_000,
            };

            const res = computeReturnRatios({
                ebit: 239_100_000_000,
                netIncome: 226_300_000_000,
                endingBs: q3Fy27,
                beginningBs: q3Fy26,
                sector: 'Technology',
                industry: 'Semiconductors',
            });

            expect(res.capitalBasis).toBe('average');
            expect(res.roicStatus).toBe('ok');
            expect(res.roeStatus).toBe('ok');
            expect(res.roaStatus).toBe('ok');

            // Average Equity = (118.897B + 266.666B) / 2 = 192.7815B -> ROE = 226.3 / 192.7815 ≈ 117.39%
            expect(res.avgEquity).toBeCloseTo(192_781_500_000, -4);
            expect(res.roe! * 100).toBeCloseTo(117.39, 1);

            // Average Assets = (161.148B + 372.188B) / 2 = 266.668B -> ROA = 226.3 / 266.668 ≈ 84.86%
            expect(res.roa! * 100).toBeCloseTo(84.86, 1);

            // NOPAT = 239.1B * 0.79 = 188.889B; Avg IC = (88.864B + 201.306B) / 2 = 145.085B -> ROIC ≈ 130.19%
            expect(res.nopat).toBeCloseTo(188_889_000_000, -4);
            expect(res.roic! * 100).toBeCloseTo(130.19, 1);
        });

        it('falls back explicitly to ending capital when no prior-year balance sheet exists', () => {
            const fy26: BalanceSheetCapitalRow = {
                endDate: new Date('2026-06-30'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: 200_000_000_000,
                totalDebt: 50_000_000_000,
                cashAndEquivalents: 60_000_000_000,
                totalAssets: 400_000_000_000,
            };
            const res = computeReturnRatios({
                ebit: 100_000_000_000,
                netIncome: 80_000_000_000,
                endingBs: fy26,
                beginningBs: null,
                sector: 'Technology',
                industry: 'Software—Application',
            });
            expect(res.capitalBasis).toBe('ending_fallback');
            expect(res.roe).toBeCloseTo(0.40, 4);
            expect(res.roa).toBeCloseTo(0.20, 4);
            expect(res.roic).toBeCloseTo((100 * 0.79) / 190, 4);
        });
    });

    describe('2. High-cash & High-debt companies', () => {
        it('high-cash company (Cash >= Equity + Debt): suppresses negative/undefined ROIC cleanly', () => {
            const bs: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: 10_000_000_000,
                totalDebt: 1_000_000_000,
                cashAndEquivalents: 14_000_000_000, // exceeds Equity + Debt -> IC = -3B
                totalAssets: 20_000_000_000,
            };
            const res = computeReturnRatios({
                ebit: 2_000_000_000,
                netIncome: 1_600_000_000,
                endingBs: bs,
                sector: 'Technology',
                industry: 'Software',
            });
            expect(res.roic).toBeNull();
            expect(res.roicStatus).toBe('negative_invested_capital');
            // ROE and ROA remain valid
            expect(res.roe).toBeCloseTo(0.16, 4);
            expect(res.roa).toBeCloseTo(0.08, 4);
        });

        it('high-debt company: includes full debt in Invested Capital (ROIC < ROE under leverage)', () => {
            const bs: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: 10_000_000_000,
                totalDebt: 40_000_000_000,
                cashAndEquivalents: 2_000_000_000,
                totalAssets: 65_000_000_000,
            };
            const res = computeReturnRatios({
                ebit: 6_000_000_000,
                netIncome: 3_000_000_000,
                endingBs: bs,
                sector: 'Industrials',
                industry: 'Railroads',
            });
            // IC = 10 + 40 - 2 = 48B -> ROIC = 4.74 / 48 = 9.875%; ROE = 3 / 10 = 30%
            expect(res.avgInvestedCapital).toBe(48_000_000_000);
            expect(res.roic!).toBeCloseTo((6 * 0.79) / 48, 4);
            expect(res.roe!).toBeCloseTo(0.30, 4);
            expect(res.roic!).toBeLessThan(res.roe!);
        });
    });

    describe('3. Negative equity & Missing balance sheet values', () => {
        it('negative equity (e.g. MCD heavy buybacks): suppresses ROE with negative_equity status', () => {
            const bs: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: -5_000_000_000,
                totalDebt: 50_000_000_000,
                cashAndEquivalents: 2_000_000_000,
                totalAssets: 55_000_000_000,
            };
            const res = computeReturnRatios({
                ebit: 11_000_000_000,
                netIncome: 8_000_000_000,
                endingBs: bs,
                sector: 'Consumer Cyclical',
                industry: 'Retail-Eating Places',
            });
            expect(res.roe).toBeNull();
            expect(res.roeStatus).toBe('negative_equity');
            // ROIC still works because Debt (50B) + Equity (-5B) - Cash (2B) = 43B > 0
            expect(res.avgInvestedCapital).toBe(43_000_000_000);
            expect(res.roic!).toBeCloseTo((11 * 0.79) / 43, 4);
        });

        it('never silently substitutes missing totalEquity or missing cashAndEquivalents with 0', () => {
            const missingEquity: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: null,
                totalDebt: 10_000_000_000,
                cashAndEquivalents: 2_000_000_000,
                totalAssets: 30_000_000_000,
            };
            expect(computeInvestedCapital(missingEquity)).toBeNull();

            const missingCash: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: 20_000_000_000,
                totalDebt: 5_000_000_000,
                cashAndEquivalents: null,
                totalAssets: 30_000_000_000,
            };
            expect(computeInvestedCapital(missingCash)).toBeNull();

            // Debt-free filer with confirmed totalAssets & totalEquity (e.g. ISRG): missing totalDebt = 0 is valid
            const debtFree: BalanceSheetCapitalRow = {
                endDate: new Date('2026-09-30'),
                fiscalPeriod: 'Q3',
                fiscalYear: 2026,
                totalEquity: 15_000_000_000,
                totalDebt: null,
                cashAndEquivalents: 4_042_000_000,
                totalAssets: 18_000_000_000,
            };
            expect(computeInvestedCapital(debtFree)).toBe(10_958_000_000);
        });
    });

    describe('4. Sector-specific ROIC gating (Banks, Insurers, Capital Markets, REITs)', () => {
        it('suppresses industrial ROIC for Banks, Insurers, Brokers, and REITs while keeping ROE & ROA', () => {
            const bs: BalanceSheetCapitalRow = {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                totalEquity: 300_000_000_000,
                totalDebt: 400_000_000_000,
                cashAndEquivalents: 100_000_000_000,
                totalAssets: 4_000_000_000_000,
            };

            const bank = computeReturnRatios({ ebit: 70e9, netIncome: 50e9, endingBs: bs, sector: 'Financial Services', industry: 'Banks' });
            expect(bank.roic).toBeNull();
            expect(bank.roicStatus).toBe('not_applicable_sector');
            expect(bank.roicInapplicableReason).toBe('bank');
            expect(bank.roe).toBeCloseTo(50 / 300, 4);
            expect(bank.roa).toBeCloseTo(50 / 4000, 4);

            const insurer = computeReturnRatios({ ebit: 70e9, netIncome: 50e9, endingBs: bs, sector: 'Financial Services', industry: 'Fire, Marine & Casualty Insurance' });
            expect(insurer.roic).toBeNull();
            expect(insurer.roicInapplicableReason).toBe('insurer');

            const reit = computeReturnRatios({ ebit: 5e9, netIncome: 3e9, endingBs: bs, sector: 'Real Estate', industry: 'Real Estate Investment Trusts' });
            expect(reit.roic).toBeNull();
            expect(reit.roicInapplicableReason).toBe('reit');

            const broker = isRoicApplicable('Financial Services', 'Security Brokers, Dealers & Flotation Companies');
            expect(broker.applicable).toBe(false);
            expect(broker.reason).toBe('capital_markets');

            // Asset-light payment networks (V, MA) and rating agencies (SPGI) MUST retain ROIC
            expect(isRoicApplicable('Financial Services', 'Credit Services').applicable).toBe(true);
            expect(isRoicApplicable('Financial Services', 'Services-Consumer Credit Reporting, Collection Agencies').applicable).toBe(true);
        });

        it('computePillars re-normalizes Profitability when roicNotApplicable=true (no -25pt Bank/REIT penalty)', () => {
            const base = {
                pePercentile: 40, fcfYield: 0.05, psRatio: 3, evEbit: 12,
                revenueCagr: 10, netIncomeCagr: 12, epsCagr5y: 12, forwardImpliedGrowth: 10,
                roic: null, roe: 0.18, netMargin: 0.25, operatingMargin: 0.35,
                altmanZ: null, currentRatio: null, interestCoverage: null, netCash: null, debtRatio: null,
                piotroski: 6, beneish: -2.2, fcfConversion: 0.9, marginStability: 0.04,
            };
            const penalized = computePillars({ ...base, roicNotApplicable: false });
            const renorm = computePillars({ ...base, roicNotApplicable: true });
            // Without re-normalization, missing ROIC caps Profitability at <= 75; with re-normalization,
            // strong ROE/NetMargin/OpMargin score proportionally out of 100 (> 90)!
            expect(penalized.profitability.score).toBeLessThanOrEqual(75);
            expect(renorm.profitability.score).toBeGreaterThanOrEqual(90);
            expect(renorm.profitability.legs[0]!.display).toBe('n/a (sector)');
        });
    });

    describe('5. Non-calendar FY alignment & Historical series consistency', () => {
        it('findPriorYearBalanceSheet matches exact prior-year period for non-calendar fiscal years (Jan 31, Jun 30)', () => {
            const stmts: BalanceSheetCapitalRow[] = [
                { endDate: new Date('2026-10-25'), fiscalPeriod: 'Q3', fiscalYear: 2027, totalEquity: 266e9, totalDebt: 32e9, cashAndEquivalents: 97e9, totalAssets: 372e9 },
                { endDate: new Date('2026-07-26'), fiscalPeriod: 'Q2', fiscalYear: 2027, totalEquity: 229e9, totalDebt: 33e9, cashAndEquivalents: 80e9, totalAssets: 320e9 },
                { endDate: new Date('2025-10-26'), fiscalPeriod: 'Q3', fiscalYear: 2026, totalEquity: 119e9, totalDebt: 8e9, cashAndEquivalents: 38e9, totalAssets: 161e9 },
            ];
            const prior = findPriorYearBalanceSheet(stmts[0], stmts);
            expect(prior).toBe(stmts[2]);
        });

        it('buildFundamentalSeries computes annual historical ROE/ROA/ROIC with Average Beginning/Ending Capital', () => {
            const series = buildFundamentalSeries([
                {
                    endDate: new Date('2024-12-31'),
                    fiscalPeriod: 'FY',
                    fiscalYear: 2024,
                    revenue: 100e9,
                    grossProfit: 60e9,
                    ebit: 30e9,
                    netIncome: 24e9,
                    operatingCashFlow: 30e9,
                    capex: 5e9,
                    sbc: 2e9,
                    totalEquity: 100e9,
                    totalDebt: 20e9,
                    cashAndEquivalents: 20e9,
                    totalAssets: 200e9,
                },
                {
                    endDate: new Date('2025-12-31'),
                    fiscalPeriod: 'FY',
                    fiscalYear: 2025,
                    revenue: 140e9,
                    grossProfit: 84e9,
                    ebit: 45e9,
                    netIncome: 36e9,
                    operatingCashFlow: 42e9,
                    capex: 6e9,
                    sbc: 3e9,
                    totalEquity: 140e9,
                    totalDebt: 20e9,
                    cashAndEquivalents: 20e9,
                    totalAssets: 280e9,
                },
            ]);
            expect(series).toHaveLength(2);
            const fy25 = series[1]!;
            // Avg Equity = (100 + 140)/2 = 120B -> ROE = 36 / 120 = 0.30 (NOT 36/140 = 0.2571!)
            expect(fy25.roe).toBeCloseTo(0.30, 4);
            // Avg Assets = (200 + 280)/2 = 240B -> ROA = 36 / 240 = 0.15
            expect(fy25.roa).toBeCloseTo(0.15, 4);
            // Avg IC = (100 + 140)/2 = 120B -> ROIC = 45 * 0.79 / 120 = 0.2963
            expect(fy25.roic).toBeCloseTo((45 * 0.79) / 120, 3);
        });
    });
});
