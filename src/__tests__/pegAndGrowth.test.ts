import {
    computeEpsCagr,
    computePegMetrics,
    normalizeGrowthForPeg,
    PEG_GROWTH_CAP_PCT,
} from '@/lib/analysis/pegAndGrowth';

describe('Phase E — Canonical PEG & EPS Growth Engine', () => {
    describe('1. EPS CAGR (3Y & 5Y, fiscal-year aligned)', () => {
        const msftRows = [
            { fiscalYear: 2026, netIncomeCommon: 105e9, sharesOutstanding: 7.45e9 }, // EPS 14.094
            { fiscalYear: 2025, netIncomeCommon: 92e9, sharesOutstanding: 7.48e9 },  // EPS 12.299
            { fiscalYear: 2024, netIncomeCommon: 88e9, sharesOutstanding: 7.47e9 },  // EPS 11.780
            { fiscalYear: 2023, netIncomeCommon: 72e9, sharesOutstanding: 7.47e9 },  // EPS 9.639
            { fiscalYear: 2022, netIncomeCommon: 72.7e9, sharesOutstanding: 7.54e9 },// EPS 9.642
            { fiscalYear: 2021, netIncomeCommon: 61.3e9, sharesOutstanding: 7.60e9 },// EPS 8.066
        ];

        it('computes exact 3Y and 5Y EPS CAGR aligned by fiscalYear', () => {
            const c3 = computeEpsCagr(msftRows, 3);
            const c5 = computeEpsCagr(msftRows, 5);
            expect(c3.status).toBe('ok');
            expect(c3.spanYears).toBe(3);
            expect(c3.cagrPct!).toBeCloseTo((Math.pow(14.094 / 9.639, 1 / 3) - 1) * 100, 1);

            expect(c5.status).toBe('ok');
            expect(c5.spanYears).toBe(5);
            expect(c5.cagrPct!).toBeCloseTo((Math.pow(14.094 / 8.066, 1 / 5) - 1) * 100, 1);
        });

        it('returns negative_eps (null) when start or end EPS is <= 0', () => {
            const lossStart = [
                { fiscalYear: 2026, eps: 5.0 },
                { fiscalYear: 2021, eps: -2.0 },
            ];
            expect(computeEpsCagr(lossStart, 5)).toMatchObject({ cagrPct: null, status: 'negative_eps' });

            const lossEnd = [
                { fiscalYear: 2026, eps: -1.5 },
                { fiscalYear: 2021, eps: 4.0 },
            ];
            expect(computeEpsCagr(lossEnd, 5)).toMatchObject({ cagrPct: null, status: 'negative_eps' });
        });

        it('protects against extreme CAGR outliers (> 300%)', () => {
            const rebound = [
                { fiscalYear: 2026, eps: 10.0 },
                { fiscalYear: 2023, eps: 0.05 }, // 484% CAGR -> outlier
            ];
            expect(computeEpsCagr(rebound, 3)).toMatchObject({ cagrPct: null, status: 'outlier' });
        });
    });

    describe('2. Trailing PEG & Forward PEG (GAAP vs Non-GAAP consistency)', () => {
        it('computes both Forward PEG and Trailing PEG cleanly with 50% growth cap', () => {
            const res = computePegMetrics({
                trailingPe: 14.7,
                forwardPe: 8.62,
                trailingEps: 9.37,
                forwardEps: 16.0,
                forwardEpsGrowthPct: 72.4,
                epsCagr5yPct: 95.3,
                revenueCagr5yPct: 66.9,
            });
            expect(res.status).toBe('ok');
            expect(res.basis).toBe('forward');
            // Growth capped at 50% -> Forward PEG = 8.62 / 50 = 0.1724; Trailing PEG = 14.7 / 50 = 0.294
            expect(res.forwardGrowthUsedPct).toBe(PEG_GROWTH_CAP_PCT);
            expect(res.forwardPeg!).toBeCloseTo(8.62 / 50, 3);
            expect(res.trailingPeg!).toBeCloseTo(14.7 / 50, 3);
            expect(res.canonicalPeg).toBe(res.forwardPeg);
        });

        it('suppresses PEG (invalid_growth) when underlying growth is <= 0% or < 1%', () => {
            const shrinking = computePegMetrics({
                trailingPe: 18,
                forwardPe: 19,
                forwardEpsGrowthPct: -5,
                epsCagr5yPct: -2,
                revenueCagr5yPct: 0.5,
            });
            expect(shrinking.status).toBe('invalid_growth');
            expect(shrinking.canonicalPeg).toBeNull();
            expect(shrinking.forwardPeg).toBeNull();
            expect(shrinking.trailingPeg).toBeNull();
        });

        it('suppresses PEG (negative_eps) for loss-making companies', () => {
            const loss = computePegMetrics({
                trailingPe: -12,
                trailingEps: -3.5,
                forwardPe: null,
                forwardEps: -1.2,
                forwardEpsGrowthPct: 40,
            });
            expect(loss.status).toBe('negative_eps');
            expect(loss.canonicalPeg).toBeNull();
        });

        it('normalizes mixed growth signals via median to resist a single distorted read', () => {
            expect(normalizeGrowthForPeg([-44, 18, 15])).toBe(15); // median survives one-off -44%
            expect(normalizeGrowthForPeg([292, 22, 18])).toBe(22); // median survives cyclical +292%
            expect(normalizeGrowthForPeg([null, undefined])).toBeNull();
        });
    });
});
