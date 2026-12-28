import {
    computeFreeCashFlowMetrics,
    computeFreeCashFlowValue,
    isFcfComparable,
} from '@/lib/analysis/freeCashFlow';

describe('Phase G — Canonical Free Cash Flow Engine', () => {
    it('handles both positive and negative XBRL CapEx sign conventions identically (FCF = OCF - |CapEx|)', () => {
        expect(computeFreeCashFlowValue(158.9e9, 10.2e9)).toBeCloseTo(148.7e9, -4);
        expect(computeFreeCashFlowValue(158.9e9, -10.2e9)).toBeCloseTo(148.7e9, -4);
        expect(computeFreeCashFlowValue(158.9e9, null)).toBeNull();
    });

    it('computes FCF Margin, True FCF, FCF Yield, P/FCF, FCF/Share, FCF Conversion & 3Y/5Y CAGR', () => {
        const res = computeFreeCashFlowMetrics({
            operatingCashFlow: 158.9e9,
            capex: -10.2e9,
            sbc: 7.6e9,
            revenue: 361.8e9,
            netIncome: 226.3e9,
            marketCap: 3330e9,
            sharesOutstanding: 24.15e9,
            sector: 'Technology',
            industry: 'Semiconductors',
            annualRows: [
                { fiscalYear: 2026, operatingCashFlow: 120e9, capex: 8e9 }, // 112B
                { fiscalYear: 2023, operatingCashFlow: 28e9, capex: 2e9 },  // 26B
                { fiscalYear: 2021, operatingCashFlow: 9e9, capex: 1e9 },   // 8B
            ],
        });

        expect(res.comparable).toBe(true);
        expect(res.freeCashFlow).toBeCloseTo(148.7e9, -4);
        expect(res.trueFreeCashFlow).toBeCloseTo(141.1e9, -4);
        expect(res.fcfMargin!).toBeCloseTo(148.7 / 361.8, 4);
        expect(res.fcfYield!).toBeCloseTo(148.7 / 3330, 4);
        expect(res.priceToFcf!).toBeCloseTo(3330 / 148.7, 2);
        expect(res.fcfConversion!).toBeCloseTo(148.7 / 226.3, 4);
        expect(res.fcfPerShare!).toBeCloseTo(148.7 / 24.15, 2);
        expect(res.cashConversionQuality).toBe('moderate'); // 65.7%
        expect(res.fcfCagr3yPct!).toBeCloseTo((Math.pow(112 / 26, 1 / 3) - 1) * 100, 1);
        expect(res.fcfCagr5yPct!).toBeCloseTo((Math.pow(112 / 8, 1 / 5) - 1) * 100, 1);
    });

    it('suppresses P/FCF on negative FCF and suppresses FCF Conversion on negative Net Income', () => {
        const neg = computeFreeCashFlowMetrics({
            operatingCashFlow: -2e9,
            capex: 3e9,
            netIncome: -4e9, // negative FCF / negative NI must NEVER produce positive conversion!
            marketCap: 50e9,
            revenue: 10e9,
            sector: 'Technology',
            industry: 'Software',
        });
        expect(neg.freeCashFlow).toBe(-5e9);
        expect(neg.priceToFcf).toBeNull();
        expect(neg.fcfConversion).toBeNull();
        expect(neg.cashConversionQuality).toBe('negative_fcf');
    });

    it('marks Banks, Insurers, and Brokers as non-comparable for industrial FCF', () => {
        expect(isFcfComparable('Financial Services', 'Banks')).toBe(false);
        expect(isFcfComparable('Financial Services', 'Fire, Marine & Casualty Insurance')).toBe(false);
        expect(isFcfComparable('Financial Services', 'Credit Services')).toBe(true); // V / MA

        const jpm = computeFreeCashFlowMetrics({
            operatingCashFlow: 40e9,
            capex: 2e9,
            netIncome: 50e9,
            marketCap: 700e9,
            sector: 'Financial Services',
            industry: 'Banks',
        });
        expect(jpm.comparable).toBe(false);
        expect(jpm.freeCashFlow).toBeNull();
        expect(jpm.cashConversionQuality).toBe('not_applicable_financial');
    });
});
