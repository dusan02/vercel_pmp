/**
 * Key Metrics pillar layout — structural regression tests.
 *
 * Guards the redesign invariants:
 *  1. Five pillar groups render (Valuation/Growth/Profitability/Financial
 *     Health/Quality) plus the Balance Sheet context card
 *  2. Pillar header shows the same score as the radar (data.pillars)
 *  3. Missing metrics keep their row and render as '—', never disappear
 *  4. Pillar-leg metrics (P/FCF, EPS CAGR, Implied EPS Growth) render real
 *     values from the existing payload — nothing is recomputed client-side
 *  5. FCF Conversion lives under Quality (it moved out of Profitability)
 */
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useAnalysis } from '@/hooks/useAnalysis';
import { renderToStaticMarkup } from 'react-dom/server';
import { KeyMetricsTable, buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import { computePillars } from '@/services/analysis/pillars';
import { InsiderTransactionsSection } from '@/components/company/analysis/sections/InsiderTransactionsSection';
import type { AnalysisData } from '@/components/company/analysis/types';

function fixture(overrides: Partial<AnalysisData> = {}): AnalysisData {
    return {
        healthScore: 80, profitabilityScore: 90, valuationScore: 40,
        verdictText: null, updatedAt: '2026-09-18T00:00:00Z',
        metrics: {
            zScore: null, altmanZ: 6.45, debtRepaymentTime: null, debtRepaymentYears: 0.4,
            fcfYield: 0.048, currentEps: 12.1, currentPe: 14.0,
            psRatio: 3.9, evEbit: 12.2,
            forwardPe: 13.5, forwardEps: 13.0, forwardImpliedGrowth: 7.4,
            fcfMargin: 0.408, fcfConversion: 0.95,
        },
        finnhub: {
            peRatio: 14.2, forwardPe: 13.4, pbRatio: 2.1, psRatio: null,
            evEbitda: 11.8, grossMargin: null, operatingMargin: null, netMargin: null,
            roe: 35.1, roa: null, roic: null, currentRatio: 1.5, quickRatio: null,
            debtEquityRatio: 0.4, interestCoverage: 25.0, revenueGrowth: null,
            earningsGrowth: null, revenuePerShare: null, netIncomePerShare: null,
            bookValuePerShare: null, freeCashFlowPerShare: null, dividendYield: null,
            payoutRatio: null, beta: null, pegRatio: 1.2, priceFreeCashFlow: 20.4,
            fetchedAt: '2026-09-18T00:00:00Z',
        },
        ttm: {
            netIncome: 7.4e9, revenue: 25.5e9, ebit: 8.2e9, grossProfit: 21e9,
            operatingCashFlow: 9.9e9, capex: -1.5e9, sbc: 0.4e9,
        },
        ticker: { lastMarketCap: 118.5 } as AnalysisData['ticker'],
        balanceSheet: {
            totalDebt: 13e9, cash: 25e9, netDebt: -12e9, totalEquity: 24e9,
            totalAssets: 30e9, totalLiabilities: 6e9, currentAssets: 29e9,
            currentLiabilities: 19e9, debtToEquity: 0.54, currentRatio: 1.5,
            assetToLiability: 5.0, netDebtToEbit: -1.4, sbc: 0.4e9,
            sbcToRevenue: null, sbcRatio: 5.4, sharesOutstanding: 0.45e9,
            dilution1y: 0.5, dilution5y: -1.2,
        } as AnalysisData['balanceSheet'],
        revenueCagr: 11.7, netIncomeCagr: -8.6, epsCagr5y: 8.3,
        piotroskiScore: 7, beneishScore: -3.02, marginStability: 0.04,
        statements: [{ endDate: new Date() }] as never,
        pillars: computePillars({
            pePercentile: 30, fcfYield: 0.048, psRatio: 3.9, evEbit: 12.2,
            revenueCagr: 11.7, netIncomeCagr: -8.6, epsCagr5y: 8.3, forwardImpliedGrowth: 7.4,
            roic: 0.27, roe: 0.31, netMargin: 0.29, operatingMargin: 0.32,
            altmanZ: 6.45, currentRatio: 1.5, interestCoverage: 25, netCash: true, debtRatio: null,
            piotroski: 7, beneish: -3.02, fcfConversion: 0.95, marginStability: 0.04,
            moatRoicDurability: null, moatGmMedian: null, moatFcfDurability: null, moatMarginFloor: null,
        }),
        ...overrides,
    } as unknown as AnalysisData;
}

function render(data: AnalysisData): string {
    return renderToStaticMarkup(React.createElement(KeyMetricsTable, { data }));
}

describe('Analysis background refresh', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    });
    afterEach(() => {
        jest.useRealTimers();
    });

    it.each([200, 500])('preserves mounted chart state during refresh, including HTTP %s', async status => {
        const data = fixture();
        let finish!: (value: unknown) => void;
        const response = new Promise(resolve => { finish = resolve; });
        (global.fetch as jest.Mock).mockImplementation(() => response);
        function Chart() {
            const [period, setPeriod] = useState('Annual');
            return React.createElement('button', { onClick: () => setPeriod('Quarterly') }, period);
        }
        function Harness() {
            const result = useAnalysis('AVGO', data, {});
            return result.loading || !result.data ? React.createElement('p', null, 'Loading') : React.createElement(Chart);
        }
        const container = document.createElement('div');
        const root = createRoot(container);
        try {
            await act(async () => root.render(React.createElement(Harness)));
            await act(async () => container.querySelector('button')!.click());
            await act(async () => jest.advanceTimersByTime(5000));
            expect(container.textContent).toBe('Quarterly');
            await act(async () => finish({ ok: status === 200, status, json: async () => data }));
            expect(container.textContent).toBe('Quarterly');
        } finally {
            await act(async () => root.unmount());
        }
    });
});

describe('Key Metrics — pillar layout', () => {
    it('renders all five pillar groups plus Balance Sheet', () => {
        const html = render(fixture());
        for (const t of ['>Valuation<', '>Growth<', '>Profitability<', '>Financial Health<', '>Quality<', '>Balance Sheet<']) {
            expect(html).toContain(t);
        }
    });

    it('shows the pillar score in each card header — same value as the radar', () => {
        const data = fixture();
        const html = render(data);
        // Growth score = 20+0+12+12 = 44 → must appear in the header's aria-label
        expect(html).toContain(`Growth score ${data.pillars!.growth.score} out of 100`);
        expect(html).toContain(`Valuation score ${data.pillars!.valuation.score} out of 100`);
    });

    it('missing metrics keep their row and render as —', () => {
        const data = fixture({ epsCagr5y: null });
        data.metrics!.forwardImpliedGrowth = null;
        const html = render(data);
        // Row labels still present, values rendered as the muted dash
        expect(html).toContain('EPS CAGR (5Y)');
        expect(html).toContain('Implied EPS Growth');
        expect(html).toContain('—');
        // No raw "N/A" text leaks into the markup
        expect(html).not.toContain('>N/A<');
    });

    it('renders P/FCF, EPS CAGR and Implied EPS Growth from existing payload fields', () => {
        const html = render(fixture());
        expect(html).toContain('P/FCF');
        expect(html).toContain('14.1x');          // own TTM: $118.5B / ($9.9B - $1.5B)
        expect(html).toContain('8.3%');           // epsCagr5y
        expect(html).toContain('7.4%');           // forwardImpliedGrowth
    });

    it('explains both grade scales and includes metric status in tap disclosures', () => {
        const data = fixture();
        data.finnhub!.beta = 1.5;
        const doc = new DOMParser().parseFromString(render(data), 'text/html');
        expect(doc.body.textContent).toContain('How grades work');
        expect(doc.body.textContent).toContain('not an average');
        const beta = Array.from(doc.querySelectorAll('details')).find(el => el.querySelector('summary')?.textContent?.includes('Beta'))!;
        expect(beta.querySelector('p')?.textContent).toContain('Grade C: Volatile');
    });

    it('FCF Conversion sits in the Quality group, not Profitability', () => {
        const { quality, profitability } = buildMetrics(fixture());
        expect(quality.some(m => m.label === 'FCF Conversion')).toBe(true);
        expect(profitability.some(m => m.label === 'FCF Conversion')).toBe(false);
    });

    it('values render unchanged from buildMetrics (no client-side recomputation)', () => {
        const data = fixture();
        const { valuation, growth } = buildMetrics(data);
        const html = render(data);
        for (const m of [...valuation, ...growth]) {
            if (m.value !== 'N/A') expect(html).toContain(m.value);
        }
    });

    it('works without pillar scores — cards render scoreless headers', () => {
        const html = render(fixture({ pillars: null }));
        expect(html).toContain('>Valuation<');
        expect(html).not.toContain('/100');
    });

    it('uses a full-width valuation snapshot followed by four equally sized pillar cards', () => {
        const doc = new DOMParser().parseFromString(render(fixture()), 'text/html');
        const headings = Array.from(doc.querySelectorAll('h3'));
        const valuation = headings.find(h => h.textContent?.trim() === 'Valuation')!.parentElement!.parentElement!;
        expect(valuation.classList.contains('col-span-full')).toBe(true);
        expect(valuation.querySelector('.xl\\:grid-cols-4')).not.toBeNull();
        const profitability = headings.find(h => h.textContent?.trim() === 'Profitability')!.parentElement!.parentElement!;
        const group = profitability.parentElement!;
        expect(group.classList.contains('xl:grid-cols-4')).toBe(true);
        expect(Array.from(group.querySelectorAll('h3')).map(h => h.textContent?.trim()))
            .toEqual(['Profitability', 'Growth', 'Financial Health', 'Quality']);
    });

    it('keeps every metric and its tap explanation, including the additional context', () => {
        const data = fixture();
        const doc = new DOMParser().parseFromString(render(data), 'text/html');
        const metrics = buildMetrics(data);
        for (const metric of [...metrics.valuation, ...metrics.profitability, ...metrics.growth,
            ...metrics.solvency, ...metrics.quality, ...metrics.balanceSheet, ...metrics.perShare, ...metrics.market]) {
            const disclosure = Array.from(doc.querySelectorAll('details')).find(el => el.getAttribute('title') === metric.hint);
            expect(disclosure?.querySelector('summary')?.textContent).toContain(metric.label);
            expect(disclosure?.querySelector('p')?.textContent).toContain(metric.hint);
        }
    });
});

describe('Insider transactions — compact table', () => {
    const transactions = Array.from({ length: 8 }, (_, i) => ({
        name: i === 0 ? 'Alex Shareholder' : null,
        change: i === 0 ? 258 : -351,
        filingDate: '2026-08-25',
        transactionDate: `2026-08-${String(21 - i).padStart(2, '0')}`,
        transactionCode: i === 0 ? 'P' : 'S',
    }));
    const renderTransactions = (rows = transactions) => new DOMParser().parseFromString(
        renderToStaticMarkup(React.createElement(InsiderTransactionsSection, { transactions: rows })), 'text/html'
    );

    it('shows labeled table columns and five initial filings in input order', () => {
        const doc = renderTransactions();
        const table = doc.querySelector('table')!;
        expect(table).not.toBeNull();
        expect(Array.from(table.querySelectorAll('thead th')).map(h => h.textContent?.trim()))
            .toEqual(['Trade date', 'Insider', 'Transaction', 'Shares', 'Value', 'Stake', 'Filed']);
        const rows = table.querySelectorAll('tbody tr');
        expect(rows).toHaveLength(5);
        expect(rows[0]!.textContent).toContain('Alex Shareholder');
        expect(rows[0]!.textContent).toContain('+258');
        expect(rows[0]!.textContent).toContain('Open market buy');
        expect(rows[1]!.textContent).toContain('-351');
        expect(rows[1]!.textContent).toContain('2026-08-20');
        expect(rows[1]!.textContent).toContain('2026-08-25');
        expect(rows[1]!.textContent).toContain('—');
    });

    it('renders a bottom expand/collapse button that reveals all filings inside one seamless table', async () => {
        Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
        const container = document.createElement('div');
        const root = createRoot(container);
        try {
            await act(async () => root.render(React.createElement(InsiderTransactionsSection, { transactions })));
            expect(container.querySelectorAll('table')).toHaveLength(1);
            expect(container.querySelectorAll('tbody tr')).toHaveLength(5);

            const toggle = container.querySelector('button[aria-expanded]') as HTMLButtonElement;
            expect(toggle).not.toBeNull();
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(toggle.textContent).toContain('Show 3 more filings');
            // Toggle sits after the table (at the bottom of the container).
            const table = container.querySelector('table')!;
            expect(table.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

            // Expand: still one single table (no duplicated header) and button stays at the bottom.
            await act(async () => toggle.click());
            expect(container.querySelectorAll('table')).toHaveLength(1);
            expect(container.querySelectorAll('thead')).toHaveLength(1);
            expect(container.querySelectorAll('tbody tr')).toHaveLength(8);
            expect(toggle.getAttribute('aria-expanded')).toBe('true');
            expect(toggle.textContent).toContain('Show fewer filings');
            expect(table.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

            // Collapse back to 5 rows.
            await act(async () => toggle.click());
            expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
        } finally {
            await act(async () => root.unmount());
        }
    });

    it('omits the toggle for short lists and hides the entire section when empty', () => {
        expect(renderTransactions(transactions.slice(0, 2)).querySelector('button[aria-expanded]')).toBeNull();
        expect(renderToStaticMarkup(React.createElement(InsiderTransactionsSection, { transactions: [] }))).toBe('');
    });

    it('badges neutral Form 4 codes by code, not by share-delta sign', () => {
        const doc = renderTransactions([
            { name: 'Amy Grant', change: 6500, filingDate: '2026-08-25', transactionDate: '2026-08-20', transactionCode: 'A' },
            { name: 'Bob Withheld', change: -36, filingDate: '2026-08-25', transactionDate: '2026-08-19', transactionCode: 'F' },
            { name: 'Cara Seller', change: -1200, filingDate: '2026-08-25', transactionDate: '2026-08-18', transactionCode: 'S' },
            { name: 'Dan Unknown', change: 500, filingDate: '2026-08-25', transactionDate: '2026-08-17', transactionCode: 'J' },
        ]);
        const badges = Array.from(doc.querySelectorAll('span.inline-flex'));
        const badge = (needle: string) => badges.find(b => b.textContent === needle)!;

        // Grant (+6.5K) and tax withholding (−36) must stay neutral — the
        // share-delta sign must not turn them into Buy/Sell signals.
        expect(badge('Grant / award').className).toContain('bg-gray-100');
        expect(badge('Tax withholding').className).toContain('bg-gray-100');
        expect(badge('Sell').className).toContain('bg-rose-100');
        // Unknown codes fall back to the delta sign.
        expect(badge('Buy').className).toContain('bg-emerald-100');

        // Shares column follows badge direction, not the raw delta sign.
        const rows = Array.from(doc.querySelectorAll('tbody tr'));
        expect(rows[0]!.querySelector('td:nth-child(4)')!.className).not.toContain('text-emerald-600');
        expect(rows[1]!.querySelector('td:nth-child(4)')!.className).not.toContain('text-rose-600');
        expect(rows[2]!.querySelector('td:nth-child(4)')!.className).toContain('text-rose-600');
    });
});
