import {
    computeMarginSnapshot,
    computeMarginTrends,
} from '@/lib/analysis/margins';

describe('Phase I — Canonical Profitability & Margins Engine', () => {
    it('computes all 5 margins accurately and never mislabels EBIT as EBITDA when D&A is missing', () => {
        const withDa = computeMarginSnapshot({
            revenue: 100e9,
            grossProfit: 70e9,
            ebit: 40e9,
            depreciationAndAmortization: 5e9,
            netIncome: 32e9,
            operatingCashFlow: 42e9,
            capex: -7e9,
        });
        expect(withDa.grossMargin).toBeCloseTo(0.70, 4);
        expect(withDa.operatingMargin).toBeCloseTo(0.40, 4);
        expect(withDa.ebitdaMargin).toBeCloseTo(0.45, 4);
        expect(withDa.netMargin).toBeCloseTo(0.32, 4);
        expect(withDa.fcfMargin).toBeCloseTo(0.35, 4);

        const withoutDa = computeMarginSnapshot({
            revenue: 100e9,
            grossProfit: 70e9,
            ebit: 40e9,
            netIncome: 32e9,
        });
        expect(withoutDa.operatingMargin).toBeCloseTo(0.40, 4);
        expect(withoutDa.ebitdaMargin).toBeNull(); // never fakes EBITDA = EBIT!
    });

    it('computes 3Y & 5Y historical averages and detects margin expansion / contraction', () => {
        const annuals = [
            { fiscalYear: 2026, revenue: 200e9, grossProfit: 148e9, ebit: 120e9, netIncome: 100e9, operatingCashFlow: 110e9, capex: 10e9 }, // GM 74%, OM 60%
            { fiscalYear: 2025, revenue: 130e9, grossProfit: 94.9e9, ebit: 78e9, netIncome: 65e9, operatingCashFlow: 70e9, capex: 6e9 },   // GM 73%, OM 60%
            { fiscalYear: 2024, revenue: 60e9, grossProfit: 43.2e9, ebit: 33e9, netIncome: 29e9, operatingCashFlow: 28e9, capex: 2e9 },    // GM 72%, OM 55%
            { fiscalYear: 2023, revenue: 27e9, grossProfit: 15.4e9, ebit: 4.3e9, netIncome: 4.4e9, operatingCashFlow: 5.6e9, capex: 1.8e9 },// GM 57%, OM 16%
            { fiscalYear: 2022, revenue: 27e9, grossProfit: 17.5e9, ebit: 10e9, netIncome: 9.7e9, operatingCashFlow: 9.1e9, capex: 1e9 },   // GM 64.8%, OM 37%
        ];
        const ttmCurrent = {
            periodType: 'ttm' as const,
            revenue: 361.8e9,
            grossProfit: 271.0e9, // 74.9%
            ebit: 239.1e9,        // 66.1%
            netIncome: 226.3e9,   // 62.5%
            operatingCashFlow: 158.9e9,
            capex: 10.2e9,
        };

        const res = computeMarginTrends(ttmCurrent, annuals);
        expect(res.avg3y.grossMargin!).toBeCloseTo((0.74 + 0.73 + 0.72) / 3, 3);
        expect(res.avg5y.operatingMargin!).toBeCloseTo((0.60 + 0.60 + 0.55 + 4.3 / 27 + 10 / 27) / 5, 2);
        expect(res.operatingTrend).toBe('expanding');
        expect(res.grossTrend).toBe('expanding');
        expect(res.operatingExpansionBps!).toBeGreaterThan(1500);
    });

    it('returns null cleanly when revenue <= 0 or missing', () => {
        const res = computeMarginSnapshot({ revenue: 0, grossProfit: 100, ebit: 50, netIncome: 20 });
        expect(res.grossMargin).toBeNull();
        expect(res.operatingMargin).toBeNull();
        expect(res.netMargin).toBeNull();
    });
});
