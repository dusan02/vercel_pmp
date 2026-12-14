import {
    extractFinancialsFromReport,
    extractSum,
    sanitizeCashAndEquivalents,
} from '@/services/analysis/financialsExtraction';
import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import { computeThesisPoints } from '@/components/company/analysis/sections/ThesisCard';
import { filterSessionBars, findRegularOpenIndex } from '@/lib/market/intradayPoints';
import type { AnalysisData } from '@/components/company/analysis/types';

describe('QA-001 — Balance Sheet cash extraction & invariant', () => {
    it('does not double-count us-gaap_ and bare cash concepts (AMZN FY2025 regression)', () => {
        const report = {
            bs: [
                { concept: 'us-gaap_Assets', value: 818_042_000_000 },
                { concept: 'us-gaap_AssetsCurrent', value: 229_083_000_000 },
                { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', value: 86_810_000_000 },
                { concept: 'us-gaap_MarketableSecuritiesCurrent', value: 36_219_000_000 },
            ],
            ic: [],
            cf: [],
        };

        const extracted = extractFinancialsFromReport(report);
        expect(extracted.cashAndEquivalents).toBe(123_029_000_000);
        expect(extracted.cashAndEquivalents!).toBeLessThanOrEqual(extracted.currentAssets!);
    });

    it('deduplicates repeated prefix/bare concept names inside extractSum', () => {
        const report = {
            bs: [
                { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', value: 50_000_000_000 },
                { concept: 'us-gaap_MarketableSecuritiesCurrent', value: 20_000_000_000 },
            ],
        };
        const sum = extractSum(report, 'bs', [
            'us-gaap_CashAndCashEquivalentsAtCarryingValue',
            'CashAndCashEquivalentsAtCarryingValue',
            'us-gaap_MarketableSecuritiesCurrent',
            'MarketableSecuritiesCurrent',
        ]);
        expect(sum).toBe(70_000_000_000);
    });

    it('never sums overlapping short-term investment synonym tags', () => {
        const report = {
            bs: [
                { concept: 'us-gaap_AssetsCurrent', value: 150_000_000_000 },
                { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', value: 40_000_000_000 },
                { concept: 'us-gaap_MarketableSecuritiesCurrent', value: 30_000_000_000 },
                { concept: 'us-gaap_AvailableForSaleSecuritiesDebtSecuritiesCurrent', value: 30_000_000_000 },
            ],
            ic: [],
            cf: [],
        };
        const extracted = extractFinancialsFromReport(report);
        expect(extracted.cashAndEquivalents).toBe(70_000_000_000);
    });

    it('clamps legacy corrupted cash > currentAssets via sanitizeCashAndEquivalents', () => {
        expect(sanitizeCashAndEquivalents(246_058_000_000, 229_083_000_000, 818_042_000_000)).toBe(229_083_000_000);
        expect(sanitizeCashAndEquivalents(123_029_000_000, 229_083_000_000, 818_042_000_000)).toBe(123_029_000_000);
    });
});

describe('QA-004 & QA-006 — Unified P/FCF and Verdict FCF Margin scale', () => {
    it('returns N/A (Negative FCF) when own TTM FCF <= 0 instead of positive Finnhub P/FCF', () => {
        const data = {
            ticker: { lastMarketCap: 2731.1 },
            ttm: {
                operatingCashFlow: 167.8e9,
                capex: 214.7e9,
                revenue: 790e9,
                netIncome: 134e9,
                ebit: 95e9,
                grossProfit: 390e9,
                sbc: 20e9,
            },
            metrics: {
                fcfYield: -0.017,
                fcfYieldSource: 'ttm',
                fcfMargin: -0.059,
                currentPe: 20.3,
            },
            finnhub: {
                priceFreeCashFlow: 173.8,
            },
            balanceSheet: {},
            statements: [],
        } as unknown as AnalysisData;

        const { valuation } = buildMetrics(data);
        const pfcfCard = valuation.find((c) => c.label === 'P/FCF')!;
        expect(pfcfCard.value).toBe('N/A');
        expect(pfcfCard.statusType).toBe('bad');
        expect(pfcfCard.statusLabel).toBe('Negative FCF');
    });

    it('scales decimal fcfMargin to percentage points in computeThesisPoints', () => {
        const neg = computeThesisPoints({
            analysisData: { metrics: { fcfMargin: -0.059 } } as unknown as AnalysisData,
        });
        expect(neg.risks).toContain('Negative FCF margin (-5.9%) — burning cash');

        const pos = computeThesisPoints({
            analysisData: { metrics: { fcfMargin: 0.245 } } as unknown as AnalysisData,
        });
        expect(pos.strengths).toContain('FCF margin 24.5% — strong cash conversion');
    });
});

describe('QA-002 & QA-003 — Intraday session filtering & open 9:30 marker', () => {
    it('strips previous-evening overnight bars and keeps full 04:00–16:00 ET regular session', () => {
        const bars = [
            { t: Date.parse('2026-12-11T02:00:00Z'), c: 249.0 }, // 2026-12-10 21:00 ET (prev evening!)
            { t: Date.parse('2026-12-11T09:00:00Z'), c: 250.0 }, // 2026-12-11 04:00 ET (pre-market)
            { t: Date.parse('2026-12-11T14:30:00Z'), c: 251.5 }, // 2026-12-11 09:30 ET (regular open)
            { t: Date.parse('2026-12-11T20:55:00Z'), c: 252.39 }, // 2026-12-11 15:55 ET (regular close)
            { t: Date.parse('2026-12-11T22:00:00Z'), c: 253.2 }, // 2026-12-11 17:00 ET (after-hours)
        ];

        const closed = filterSessionBars(bars, '2026-12-11', 'closed');
        expect(closed.map((b) => new Date(b.t).toISOString())).toEqual([
            '2026-12-11T09:00:00.000Z',
            '2026-12-11T14:30:00.000Z',
            '2026-12-11T20:55:00.000Z',
        ]);

        const after = filterSessionBars(bars, '2026-12-11', 'after');
        expect(after).toHaveLength(4);

        // Before 04:00 AM ET pre-market open, overnight ATS bars (00:00–03:55 ET)
        // must return empty so getSessionIntraday falls back to the previous full day.
        const overnightOnly = [
            { t: Date.parse('2026-12-14T05:00:00Z'), c: 253.8 }, // 00:00 ET
            { t: Date.parse('2026-12-14T07:35:00Z'), c: 254.1 }, // 02:35 ET
        ];
        expect(filterSessionBars(overnightOnly, '2026-12-14', 'closed')).toEqual([]);
    });

    it('finds exact 9:30 AM ET index and ignores 21:00 ET overnight bars at index 0', () => {
        const points = [
            { ts: '2026-12-11T02:00:00.000Z' }, // 21:00 ET (must NOT match!)
            { ts: '2026-12-11T09:00:00.000Z' }, // 04:00 ET
            { ts: '2026-12-11T14:25:00.000Z' }, // 09:25 ET
            { ts: '2026-12-11T14:30:00.000Z' }, // 09:30 ET (EST) -> index 3!
            { ts: '2026-12-11T20:55:00.000Z' }, // 15:55 ET
        ];
        expect(findRegularOpenIndex(points)).toBe(3);

        // Daylight saving time (EDT = UTC-4 -> 9:30 AM ET is 13:30Z)
        const dstPoints = [
            { ts: '2026-07-15T08:00:00.000Z' }, // 04:00 EDT
            { ts: '2026-07-15T13:30:00.000Z' }, // 09:30 EDT -> index 1!
        ];
        expect(findRegularOpenIndex(dstPoints)).toBe(1);
    });
});
