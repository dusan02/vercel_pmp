import {
    computeNtmConsensus,
} from '@/lib/analysis/forwardEarnings';

describe('Phase C — Canonical Forward EPS & Time-Weighted NTM P/E Engine', () => {
    const asOf = new Date('2026-12-28T12:00:00Z');

    describe('1. Non-calendar fiscal year companies & FY boundary rollover', () => {
        it('NVDA (FY ends Jan 31): uses pure continuous time-weighting (no artificial cliff discontinuity)', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 137.99,
                    priceCurrency: 'USD',
                    estimateCurrency: 'USD',
                    fy0Eps: 9.65313,
                    fy0EndDate: '2027-01-31',
                    fy1Eps: 16.64063,
                    fy1EndDate: '2028-01-31',
                    analystCount: 57,
                    estimatesUpdatedAt: asOf,
                    finnhubForwardPe: 14.47, // stale FY0 from Finnhub — must be overridden!
                },
                asOf,
            );

            expect(res.status).toBe('ok');
            expect(res.basis).toBe('ntm_weighted');
            // 33.5 days remaining out of 365.25 -> ~9.17% FY0 + ~90.83% FY+1
            expect(res.fy0Weight!).toBeGreaterThan(0.08);
            expect(res.fy0Weight!).toBeLessThan(0.11);
            expect(res.ntmEps!).toBeCloseTo(16.0, 1);
            expect(res.forwardPe!).toBeCloseTo(137.99 / res.ntmEps!, 2); // ~8.62x (not 14.5x!)
            expect(res.growthBasis).toBe('consensus_fy1_vs_fy0');
            expect(res.forwardImpliedGrowth).toBeCloseTo(((16.64063 / 9.65313) - 1) * 100, 1); // ~+72.4%
        });

        it('MSFT (FY ends Jun 30): computes time-weighted NTM EPS (~50.3% FY0 + 49.7% FY+1)', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 462.10,
                    priceCurrency: 'USD',
                    estimateCurrency: 'USD',
                    fy0Eps: 20.08249,
                    fy0EndDate: '2027-06-30',
                    fy1Eps: 24.27576,
                    fy1EndDate: '2028-06-30',
                    analystCount: 33,
                    estimatesUpdatedAt: asOf,
                },
                asOf,
            );

            expect(res.status).toBe('ok');
            expect(res.basis).toBe('ntm_weighted');
            expect(res.fy0Weight!).toBeGreaterThan(0.49);
            expect(res.fy0Weight!).toBeLessThan(0.52);
            // Blended NTM EPS sits strictly between FY0 ($20.08) and FY+1 ($24.28)
            expect(res.ntmEps!).toBeGreaterThan(22.0);
            expect(res.ntmEps!).toBeLessThan(22.3);
            expect(res.forwardPe!).toBeCloseTo(462.10 / res.ntmEps!, 2); // ~20.85x
            expect(res.growthBasis).toBe('consensus_fy1_vs_fy0');
            expect(res.forwardImpliedGrowth!).toBeCloseTo(((24.27576 / 20.08249) - 1) * 100, 1); // ~+20.9%
        });

        it('handles exact boundary dates continuously with zero cliff jump across FY end', () => {
            // Day 56 vs Day 54 before FY end: continuous NTM must move smoothly (< 0.5%), never cliff-jump!
            const d56 = new Date('2026-11-05T00:00:00Z');
            const d54 = new Date('2026-11-07T00:00:00Z');
            const r56 = computeNtmConsensus({ currentPrice: 100, fy0Eps: 5, fy0EndDate: '2026-12-31', fy1Eps: 10 }, d56);
            const r54 = computeNtmConsensus({ currentPrice: 100, fy0Eps: 5, fy0EndDate: '2026-12-31', fy1Eps: 10 }, d54);
            expect(r56.basis).toBe('ntm_weighted');
            expect(r54.basis).toBe('ntm_weighted');
            expect(Math.abs(r54.ntmEps! - r56.ntmEps!)).toBeLessThan(0.05);

            // Day 1 before FY end -> smoothly approaches FY+1
            const d1 = new Date('2026-12-30T00:00:00Z');
            const r1 = computeNtmConsensus({ currentPrice: 100, fy0Eps: 5, fy0EndDate: '2026-12-31', fy1Eps: 10 }, d1);
            expect(r1.ntmEps!).toBeCloseTo(9.99, 1);

            // Past FY0 end date -> smoothly reaches 100% FY+1
            const dAfter = new Date('2027-01-10T00:00:00Z');
            const resPast = computeNtmConsensus(
                { currentPrice: 100, fy0Eps: 5, fy0EndDate: '2026-12-31', fy1Eps: 10, fy1EndDate: '2027-12-31' },
                dAfter,
            );
            expect(resPast.basis).toBe('fy1_rollover');
            expect(resPast.ntmEps).toBe(10);
        });

        it('detects genuinely stale fiscal periods (expired FY0/FY1 end dates) even when freshly fetched', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 50,
                    fy0Eps: 3.5,
                    fy0EndDate: '2025-12-31', // > 90 days in the past!
                    fy1Eps: 4.0,
                    fy1EndDate: '2026-12-20', // also expired
                    estimatesUpdatedAt: asOf, // freshly fetched today, but underlying periods are stale!
                },
                asOf,
            );
            expect(res.status).toBe('stale_estimates');
            expect(res.forwardPe).toBeNull();
            expect(res.ntmEps).toBeNull();
        });
    });

    describe('2. Calendar fiscal year companies', () => {
        it('META (FY ends Dec 31): mid-year (Jul 1) gives ~50/50 blend of FY0 and FY+1', () => {
            const midYear = new Date('2026-07-01T00:00:00Z');
            const res = computeNtmConsensus(
                {
                    currentPrice: 700,
                    fy0Eps: 30,
                    fy0EndDate: '2026-12-31',
                    fy1Eps: 36,
                    fy1EndDate: '2027-12-31',
                },
                midYear,
            );
            expect(res.status).toBe('ok');
            expect(res.basis).toBe('ntm_weighted');
            expect(res.ntmEps).toBeCloseTo(33.0, 1);
            expect(res.forwardPe).toBeCloseTo(700 / 33.0, 1);
        });
    });

    describe('3. Negative EPS, Zero EPS, Missing Consensus & Out-of-range guards', () => {
        it('loss-making company (negative NTM EPS): preserves negative ntmEps and returns forwardPe = null', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 45,
                    fy0Eps: -3.20,
                    fy0EndDate: '2027-06-30',
                    fy1Eps: -1.80,
                },
                asOf,
            );
            expect(res.status).toBe('negative_eps');
            expect(res.ntmEps!).toBeLessThan(0);
            expect(res.forwardPe).toBeNull();
        });

        it('breakeven company (zero NTM EPS): returns forwardPe = null and status = zero_eps', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 25,
                    fy0Eps: 0,
                    fy0EndDate: '2027-06-30',
                    fy1Eps: 0,
                },
                asOf,
            );
            expect(res.status).toBe('zero_eps');
            expect(res.ntmEps).toBe(0);
            expect(res.forwardPe).toBeNull();
        });

        it('missing consensus & missing Finnhub: never substitutes 0 and never mislabels trailing EPS as forward', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 150,
                    recurringTtmEps: 10, // trailing EPS MUST NOT become forward EPS!
                },
                asOf,
            );
            expect(res.status).toBe('missing_estimates');
            expect(res.basis).toBe('unavailable');
            expect(res.ntmEps).toBeNull();
            expect(res.forwardPe).toBeNull();
            expect(res.forwardImpliedGrowth).toBeNull();
        });

        it('falls back cleanly to Finnhub forwardPE when consensus is absent and passes sanity bounds [1, 500]', () => {
            const ok = computeNtmConsensus(
                {
                    currentPrice: 200,
                    finnhubForwardPe: 20,
                    recurringTtmEps: 8,
                },
                asOf,
            );
            expect(ok.status).toBe('ok');
            expect(ok.basis).toBe('finnhub_fallback');
            expect(ok.forwardPe).toBe(20);
            expect(ok.ntmEps).toBeCloseTo(10, 4);
            expect(ok.growthBasis).toBe('finnhub_vs_ttm');
            expect(ok.forwardImpliedGrowth).toBeCloseTo(25, 4);

            const tooLow = computeNtmConsensus({ currentPrice: 200, finnhubForwardPe: 0.4 }, asOf);
            expect(tooLow.status).toBe('out_of_range');
            expect(tooLow.forwardPe).toBeNull();

            const tooHigh = computeNtmConsensus({ currentPrice: 200, finnhubForwardPe: 950 }, asOf);
            expect(tooHigh.status).toBe('out_of_range');
            expect(tooHigh.forwardPe).toBeNull();
        });
    });

    describe('4. Stale estimates, currency consistency & split adjustment', () => {
        it('rejects stale analyst estimates older than maxEstimateAgeDays (default 90d)', () => {
            const staleDate = new Date('2026-08-01T00:00:00Z'); // ~149 days old
            const res = computeNtmConsensus(
                {
                    currentPrice: 120,
                    fy0Eps: 5,
                    fy0EndDate: '2027-06-30',
                    fy1Eps: 6,
                    estimatesUpdatedAt: staleDate,
                },
                asOf,
            );
            expect(res.status).toBe('stale_estimates');
            expect(res.forwardPe).toBeNull();
            expect(res.ntmEps).toBeNull();
        });

        it('rejects currency mismatch (e.g. USD ADR price vs JPY/TWD consensus EPS)', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 200,
                    priceCurrency: 'USD',
                    estimateCurrency: 'TWD',
                    fy0Eps: 65,
                    fy0EndDate: '2027-12-31',
                    fy1Eps: 80,
                },
                asOf,
            );
            expect(res.status).toBe('currency_mismatch');
            expect(res.forwardPe).toBeNull();
            expect(res.ntmEps).toBeNull();
        });

        it('applies split adjustment divisor cleanly for pre-split consensus estimates', () => {
            const res = computeNtmConsensus(
                {
                    currentPrice: 140,
                    fy0Eps: 96.5, // pre-10:1-split EPS
                    fy0EndDate: '2027-01-31',
                    fy1Eps: 166.4,
                    splitFactor: 10,
                },
                asOf,
            );
            const postSplitDirect = computeNtmConsensus(
                {
                    currentPrice: 140,
                    fy0Eps: 9.65,
                    fy0EndDate: '2027-01-31',
                    fy1Eps: 16.64,
                },
                asOf,
            );
            expect(res.status).toBe('ok');
            expect(res.ntmEps).toBeCloseTo(postSplitDirect.ntmEps!, 4);
            expect(res.forwardPe).toBeCloseTo(postSplitDirect.forwardPe!, 4);
        });
    });
});
