import { computeDebtAndLiquidity } from '@/lib/analysis/debtAndLiquidity';

describe('Phase H — Canonical Debt & Financial Strength Engine', () => {
    it('computes Net Cash, Cash/Debt, Net Debt/EBITDA, Interest Coverage, Current & Quick Ratio cleanly (NVDA)', () => {
        const res = computeDebtAndLiquidity({
            totalDebt: 32.371e9,
            operatingLeaseLiabilities: 5.777e9,
            cashAndEquivalents: 97.731e9,
            totalEquity: 266.666e9,
            totalAssets: 372.188e9,
            currentAssets: 221.994e9,
            currentLiabilities: 54.361e9,
            inventory: 39.724e9,
            ebit: 239.1e9,
            ebitda: 245.0e9,
            interestExpense: 0.475e9,
            sector: 'Technology',
            industry: 'Semiconductors',
        });

        expect(res.sectorProfile).toBe('standard');
        expect(res.isNetCash).toBe(true);
        expect(res.netDebt!).toBeCloseTo(-65.36e9, -6);
        expect(res.totalDebtInclLeases!).toBeCloseTo(38.148e9, -6);
        expect(res.cashToDebt!).toBeCloseTo(3.02, 2);
        expect(res.netDebtToEbitda!).toBeCloseTo(-65.36 / 245.0, 3);
        expect(res.debtToEbitda!).toBeCloseTo(32.371 / 245.0, 3);
        expect(res.debtToEquity!).toBeCloseTo(32.371 / 266.666, 3);
        expect(res.interestCoverage!).toBeCloseTo(239.1 / 0.475, 1);
        expect(res.currentRatio!).toBeCloseTo(221.994 / 54.361, 2);
        expect(res.quickRatio!).toBeCloseTo((221.994 - 39.724) / 54.361, 2);
        expect(res.liquidityStatus).toBe('strong');
    });

    it('suppresses Debt/EBITDA & Net Debt/EBITDA on negative/zero EBITDA and Debt/Equity on negative Equity', () => {
        const distressed = computeDebtAndLiquidity({
            totalDebt: 50e9,
            cashAndEquivalents: 2e9,
            totalEquity: -5e9,
            ebit: -1e9,
            ebitda: -0.5e9,
            interestExpense: 0, // zero interest must never return Infinity
            sector: 'Consumer Cyclical',
            industry: 'Retail-Eating Places',
        });

        expect(distressed.ebitdaGuard).toBe('negative_or_zero_ebitda');
        expect(distressed.debtToEbitda).toBeNull();
        expect(distressed.netDebtToEbitda).toBeNull();
        expect(distressed.equityGuard).toBe('negative_equity');
        expect(distressed.debtToEquity).toBeNull();
        expect(distressed.interestCoverage).toBeNull();
    });

    it('suppresses industrial leverage & liquidity ratios for Financial Institutions (Banks/Insurers) while keeping REITs active', () => {
        const bank = computeDebtAndLiquidity({
            totalDebt: 400e9,
            cashAndEquivalents: 100e9,
            totalEquity: 300e9,
            ebit: 70e9,
            ebitda: 75e9,
            interestExpense: 80e9,
            currentAssets: 500e9,
            currentLiabilities: 600e9,
            sector: 'Financial Services',
            industry: 'Banks',
        });
        expect(bank.sectorProfile).toBe('financial_institution');
        expect(bank.debtToEbitda).toBeNull();
        expect(bank.netDebtToEbitda).toBeNull();
        expect(bank.interestCoverage).toBeNull();
        expect(bank.currentRatio).toBeNull();
        expect(bank.quickRatio).toBeNull();
        expect(bank.liquidityStatus).toBe('not_applicable_financial');

        const reit = computeDebtAndLiquidity({
            totalDebt: 25e9,
            cashAndEquivalents: 0.5e9,
            totalEquity: 30e9,
            ebit: 2.2e9,
            ebitda: 4.5e9,
            interestExpense: 0.9e9,
            sector: 'Real Estate',
            industry: 'Real Estate Investment Trusts',
        });
        expect(reit.sectorProfile).toBe('reit');
        expect(reit.netDebtToEbitda!).toBeCloseTo(24.5 / 4.5, 2);
        expect(reit.interestCoverage!).toBeCloseTo(2.2 / 0.9, 2);
    });
});
