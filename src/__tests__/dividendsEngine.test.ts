import { computeDividendMetrics } from '@/lib/analysis/dividends';
import type { RawDividend, RawSplit } from '@/lib/analysis/marketProfileMath';

describe('Phase F — Canonical Dividend Analytics Engine', () => {
    const today = '2026-12-28';

    it('adjusts historical dividends for stock splits and computes yields, payout ratios & 1Y/3Y/5Y CAGR', () => {
        // Quarterly payer with a 4:1 split on 2023-08-01; pre-split $2.00 -> post-split $0.50
        const rawDividends: RawDividend[] = [
            // 2026 ($0.75/q = $3.00/yr)
            { ex_dividend_date: '2026-11-15', cash_amount: 0.75, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2026-08-15', cash_amount: 0.75, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2026-05-15', cash_amount: 0.75, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2026-02-15', cash_amount: 0.75, dividend_type: 'CD', frequency: 4 },
            // 2025 ($0.65/q = $2.60/yr)
            { ex_dividend_date: '2025-11-15', cash_amount: 0.65, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2025-08-15', cash_amount: 0.65, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2025-05-15', cash_amount: 0.65, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2025-02-15', cash_amount: 0.65, dividend_type: 'CD', frequency: 4 },
            // 2023 ($0.55/q = $2.20/yr post-split)
            { ex_dividend_date: '2023-11-15', cash_amount: 0.55, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2023-08-15', cash_amount: 0.55, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2023-05-15', cash_amount: 2.20, dividend_type: 'CD', frequency: 4 }, // pre-split
            { ex_dividend_date: '2023-02-15', cash_amount: 2.20, dividend_type: 'CD', frequency: 4 }, // pre-split
            // 2021 ($2.00/q pre-split -> $0.50/q post-split = $2.00/yr)
            { ex_dividend_date: '2021-11-15', cash_amount: 2.00, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2021-08-15', cash_amount: 2.00, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2021-05-15', cash_amount: 2.00, dividend_type: 'CD', frequency: 4 },
            { ex_dividend_date: '2021-02-15', cash_amount: 2.00, dividend_type: 'CD', frequency: 4 },
            // Special dividend in 2026 (MUST NOT inflate regular yield or payout!)
            { ex_dividend_date: '2026-06-01', cash_amount: 10.00, dividend_type: 'SC', frequency: 0 },
        ];
        const rawSplits: RawSplit[] = [
            { execution_date: '2023-08-01', split_from: 1, split_to: 4 },
        ];

        const res = computeDividendMetrics({
            rawDividends,
            rawSplits,
            currentPrice: 100,
            ttmEps: 10,
            fcfPerShare: 12,
            asOfDate: today,
        });

        expect(res.active).toBe(true);
        expect(res.status).toBe('growing');
        expect(res.ttmRegularDividendPerShare).toBeCloseTo(3.0, 4);
        expect(res.annualDividendPerShare).toBeCloseTo(3.0, 4);
        expect(res.specialDividendsTtm).toBeCloseTo(10.0, 4); // tracked separately!
        expect(res.dividendYieldTtmPct).toBeCloseTo(3.0, 2); // NOT 13.0%!
        expect(res.forwardDividendYieldPct).toBeCloseTo(3.0, 2);
        expect(res.earningsPayoutRatioPct).toBeCloseTo(30.0, 2);
        expect(res.fcfPayoutRatioPct).toBeCloseTo(25.0, 2);
        expect(res.dividendGrowth1yPct!).toBeCloseTo(((3.0 / 2.6) - 1) * 100, 1);
        expect(res.dividendGrowth3yPct!).toBeCloseTo((Math.pow(3.0 / 2.2, 1 / 3) - 1) * 100, 1);
        expect(res.dividendGrowth5yPct!).toBeCloseTo((Math.pow(3.0 / 2.0, 1 / 5) - 1) * 100, 1);
        expect(res.hasDividendCut).toBe(false);
    });

    it('detects dividend cuts (> 5% drop) and suppresses payout when EPS or FCF <= 0', () => {
        const res = computeDividendMetrics({
            rawDividends: [
                { ex_dividend_date: '2026-11-01', cash_amount: 0.25, dividend_type: 'CD', frequency: 4 }, // $1.00/yr
                { ex_dividend_date: '2026-08-01', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-11-01', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-08-01', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-05-01', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-02-01', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
            ],
            currentPrice: 50,
            ttmEps: -2.5,
            fcfPerShare: 0,
            asOfDate: today,
        });

        expect(res.status).toBe('cut');
        expect(res.hasDividendCut).toBe(true);
        expect(res.earningsPayoutRatioPct).toBeNull();
        expect(res.fcfPayoutRatioPct).toBeNull();
    });

    it('marks stale dividends (> 456 days old) as suspended and never infers yield from stale data', () => {
        const res = computeDividendMetrics({
            rawDividends: [
                { ex_dividend_date: '2025-01-15', cash_amount: 0.50, dividend_type: 'CD', frequency: 4 },
            ],
            currentPrice: 40,
            ttmEps: 4,
            asOfDate: today,
        });
        expect(res.active).toBe(false);
        expect(res.status).toBe('suspended');
        expect(res.dividendYieldTtmPct).toBeNull();
        expect(res.forwardDividendYieldPct).toBeNull();
    });

    it('returns status = none cleanly when a company pays no dividends', () => {
        const res = computeDividendMetrics({ currentPrice: 150, ttmEps: 8, asOfDate: today });
        expect(res.status).toBe('none');
        expect(res.dividendYieldTtmPct).toBeNull();
    });
});
