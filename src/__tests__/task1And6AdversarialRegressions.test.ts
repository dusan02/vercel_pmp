import { computePegMetrics } from '@/lib/analysis/pegAndGrowth';
import { computeDividendMetrics } from '@/lib/analysis/dividends';
import { computePillars, type PillarInputs } from '@/services/analysis/pillars';
import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import { resetYahooConsensusState } from '@/lib/clients/yahooConsensusClient';

describe('Task 1 & Task 6 Adversarial Regressions', () => {
    beforeEach(() => {
        resetYahooConsensusState();
    });

    it('PEG Task 1 fix: forwardPeg is strictly null when forwardEpsGrowthPct is missing or <= 0 (never substitutes GAAP CAGR)', () => {
        const missingFwdGrowth = computePegMetrics({
            trailingPe: 20,
            forwardPe: 18,
            trailingEps: 5,
            forwardEps: 5.5,
            forwardEpsGrowthPct: null,
            epsCagr5yPct: 20,
            revenueCagr5yPct: 15,
        });
        expect(missingFwdGrowth.forwardPeg).toBeNull();
        expect(missingFwdGrowth.trailingPeg).toBeCloseTo(1.0, 2);
        expect(missingFwdGrowth.basis).toBe('trailing');

        const negativeFwdGrowth = computePegMetrics({
            trailingPe: 20,
            forwardPe: 22,
            forwardEpsGrowthPct: -5,
            epsCagr5yPct: 20,
            revenueCagr5yPct: 15,
        });
        expect(negativeFwdGrowth.forwardPeg).toBeNull();
        expect(negativeFwdGrowth.basis).toBe('trailing');
    });

    it('Dividends Task 1 fix: 5 quarterly ex-dates in prior 365d due to calendar shift do NOT trigger a false-positive dividend cut', () => {
        const res = computeDividendMetrics({
            rawDividends: [
                // 2026: steady $1.00/quarter ($4.00/yr)
                { ex_dividend_date: '2026-11-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2026-08-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2026-05-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2026-02-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                // Prior 365d window accidentally catches 5 quarterly ex-dates ($5.00 sum, still $1.00/q = $4.00/yr rate!)
                { ex_dividend_date: '2025-11-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-08-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-05-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2025-02-15', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
                { ex_dividend_date: '2024-12-30', cash_amount: 1.0, dividend_type: 'CD', frequency: 4 },
            ],
            currentPrice: 100,
            ttmEps: 8,
            asOfDate: '2026-12-28',
        });
        expect(res.hasDividendCut).toBe(false);
        expect(res.status).toBe('stable');
    });

    it('Pillars Task 1 fix: levered REIT with missing interestCoverage does NOT receive an unearned +25 Health points', () => {
        const base: PillarInputs = {
            pePercentile: 50, fcfYield: 0.05, psRatio: 5, evEbit: 15,
            revenueCagr: 6, netIncomeCagr: 6, epsCagr5y: 6, forwardImpliedGrowth: 6,
            roic: null, roicNotApplicable: true, roe: 0.08, netMargin: 0.2, operatingMargin: 0.35,
            altmanZ: null, currentRatio: null, interestCoverage: null,
            netCash: false, debtRatio: 0.45, leverageSector: 'reit',
            piotroski: 5, beneish: -2.2, fcfConversion: 0.9, marginStability: 0.03,
        };
        const p = computePillars(base);
        // icLeg must be 0 pts (not 25!) when interestCoverage is null on a levered REIT
        expect(p.health.legs.find((l) => l.key === 'interestCoverage')?.points).toBe(0);
        expect(p.health.score).toBeLessThan(30);
    });

    it('KeyMetricsTable Task 2 integration: surfaces FCF / Share, EPS CAGR (3Y) & N/A (Sector) cleanly', () => {
        const built = buildMetrics({
            symbol: 'JPM',
            ticker: { lastPrice: 240, lastMarketCap: 680, sharesOutstanding: 2.85e9, sector: 'Financial Services', industry: 'Banks' },
            metrics: {
                currentPe: 13.5,
                forwardPe: 12.8,
                roic: null,
                roicStatus: 'not_applicable_sector',
                roicInapplicableReason: 'bank',
                roe: 0.165,
                roa: 0.013,
                epsCagr3y: 11.4,
                fcfPerShare: null,
                fcfComparable: false,
                leverageSector: 'financial_institution',
            },
            balanceSheet: { totalEquity: 350e9, totalDebt: 450e9, cash: 150e9, netDebt: 300e9 },
            ttm: { revenue: 160e9, netIncome: 52e9, ebit: 70e9 },
        } as any);

        expect(built.profitability.find((r) => r.label === 'ROIC')?.value).toBe('N/A (Sector)');
        expect(built.profitability.find((r) => r.label === 'FCF Margin')?.value).toBe('N/A (Sector)');
        expect(built.solvency.find((r) => r.label === 'Altman Z-Score')?.value).toBe('N/A (Sector)');
        expect(built.solvency.find((r) => r.label === 'Current Ratio')?.value).toBe('N/A (Sector)');
        expect(built.solvency.find((r) => r.label === 'Interest Coverage')?.value).toBe('N/A (Sector)');
        expect(built.perShare.find((r) => r.label === 'FCF / Share')?.value).toBe('N/A (Sector)');
        expect(built.growth.find((r) => r.label === 'EPS CAGR (3Y)')?.value).toBe('11.4%');
    });
});
