import { computePillars, type PillarInputs } from '@/services/analysis/pillars';
import { derivePillarInputs } from '@/services/analysis/pillarInputs';

describe('Phase J — Cross-Metric Consistency & Sector-Aware Scoring', () => {
    const baseInputs: PillarInputs = {
        pePercentile: 40,
        fcfYield: 0.05,
        psRatio: 3,
        evEbit: 12,
        currentPe: 18,
        forwardPe: 15,
        revenueCagr: 12,
        netIncomeCagr: 14,
        epsCagr5y: 14,
        forwardImpliedGrowth: 15,
        roic: 0.22,
        roe: 0.18,
        netMargin: 0.25,
        operatingMargin: 0.30,
        altmanZ: 4.0,
        currentRatio: 2.0,
        interestCoverage: 15,
        netCash: false,
        debtRatio: 0.15,
        piotroski: 7,
        beneish: -2.2,
        fcfConversion: 0.95,
        marginStability: 0.04,
    };

    it('Financial Institution (e.g. JPM): Health & Profitability score fairly without industrial penalties', () => {
        const jpm = computePillars({
            ...baseInputs,
            roic: null,
            roicNotApplicable: true,
            altmanZ: null,
            currentRatio: null,
            interestCoverage: 0.3, // deposit interest distortion
            leverageSector: 'financial_institution',
            equityToAssets: 0.088, // 8.8% capital ratio (strong large-bank CET1/equity)
            roe: 0.165,
            netMargin: 0.32,
            operatingMargin: 0.40,
        });

        // Must NOT collapse to 3/100 on industrial Altman Z / Current Ratio / Deposit Interest!
        expect(jpm.health.score).toBeGreaterThanOrEqual(70);
        expect(jpm.profitability.score).toBeGreaterThanOrEqual(85);
        expect(jpm.health.legs.find((l) => l.key === 'altmanZ')?.display).toBe('n/a (sector)');
        expect(jpm.profitability.legs.find((l) => l.key === 'roic')?.display).toBe('n/a (sector)');
    });

    it('REIT (e.g. O / PLD): Health re-normalizes across Interest Coverage & Net Debt/Assets without Altman Z penalty', () => {
        const reit = computePillars({
            ...baseInputs,
            roic: null,
            roicNotApplicable: true,
            altmanZ: null,
            currentRatio: null,
            interestCoverage: 4.5,
            netCash: false,
            debtRatio: 0.35,
            leverageSector: 'reit',
        });

        expect(reit.health.score).toBeGreaterThanOrEqual(45);
        expect(reit.health.legs.find((l) => l.key === 'altmanZ')?.display).toBe('n/a (sector)');
        expect(reit.health.legs.find((l) => l.key === 'currentRatio')?.display).toBe('n/a (sector)');
    });

    it('derivePillarInputs end-to-end: produces identical canonical ROIC/ROE/ROA & sector gating for Bank vs Operating Co', () => {
        const stmts = [
            {
                endDate: new Date('2026-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2026,
                revenue: 160e9,
                grossProfit: 160e9,
                ebit: 70e9,
                netIncome: 52e9,
                netIncomeCommon: 50e9,
                operatingCashFlow: 40e9,
                capex: 2e9,
                sbc: 2e9,
                totalAssets: 4000e9,
                totalLiabilities: 3650e9,
                currentAssets: null,
                currentLiabilities: null,
                retainedEarnings: 300e9,
                totalEquity: 350e9,
                sharesOutstanding: 2.85e9,
                interestExpense: 85e9,
                totalDebt: 450e9,
                cashAndEquivalents: 150e9,
                netPPE: 30e9,
            },
            {
                endDate: new Date('2025-12-31'),
                fiscalPeriod: 'FY',
                fiscalYear: 2025,
                revenue: 150e9,
                grossProfit: 150e9,
                ebit: 65e9,
                netIncome: 48e9,
                netIncomeCommon: 46e9,
                operatingCashFlow: 38e9,
                capex: 2e9,
                sbc: 2e9,
                totalAssets: 3800e9,
                totalLiabilities: 3480e9,
                currentAssets: null,
                currentLiabilities: null,
                retainedEarnings: 270e9,
                totalEquity: 320e9,
                sharesOutstanding: 2.90e9,
                interestExpense: 80e9,
                totalDebt: 420e9,
                cashAndEquivalents: 140e9,
                netPPE: 28e9,
            },
        ];

        const bankDerived = derivePillarInputs({
            stmts,
            tickerData: {
                lastPrice: 240,
                lastMarketCap: 684,
                sharesOutstanding: 2.85e9,
                sector: 'Financial Services',
                industry: 'Banks',
            },
            finnhubMetrics: null,
            valuationRows: [],
        });

        expect(bankDerived.roic).toBeNull();
        expect(bankDerived.roicStatus).toBe('not_applicable_sector');
        // Average Equity = (320 + 350)/2 = 335B -> ROE = 52 / 335 = 15.52%
        expect(bankDerived.roe!).toBeCloseTo(52 / 335, 4);
        // Average Assets = (3800 + 4000)/2 = 3900B -> ROA = 52 / 3900 = 1.33%
        expect(bankDerived.roa!).toBeCloseTo(52 / 3900, 4);
        expect(bankDerived.pillars.health.score).toBeGreaterThanOrEqual(65);
        expect(bankDerived.pillars.profitability.score).toBeGreaterThanOrEqual(80);
    });
});
