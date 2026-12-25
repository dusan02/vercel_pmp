import { parseScreenerSearch, removeTickerFromSearchQuery, formatOrdinal, formatStockPrice, isValidScreenParams } from '@/lib/utils/screener';
import { buildScreenerCsv } from '@/lib/utils/screenerCsv';
import type { ScreenerResult } from '@/lib/utils/screener';

describe('parseScreenerSearch (single & multi-ticker screener search)', () => {
    it('returns empty for blank or delimiter-only input', () => {
        expect(parseScreenerSearch('')).toEqual({ mode: 'empty' });
        expect(parseScreenerSearch('   ')).toEqual({ mode: 'empty' });
        expect(parseScreenerSearch(', , ;')).toEqual({ mode: 'empty' });
        expect(parseScreenerSearch(null)).toEqual({ mode: 'empty' });
    });

    it('parses comma, semicolon, and newline separated ticker lists into deduplicated exact symbols', () => {
        expect(parseScreenerSearch('MU, SNDK')).toEqual({
            mode: 'tickers',
            symbols: ['MU', 'SNDK'],
        });
        expect(parseScreenerSearch('nvda,avgo,tsm,nvda')).toEqual({
            mode: 'tickers',
            symbols: ['NVDA', 'AVGO', 'TSM'],
        });
        expect(parseScreenerSearch('V; MA\nBRK.B\tBF-B')).toEqual({
            mode: 'tickers',
            symbols: ['V', 'MA', 'BRK.B', 'BF-B'],
        });
        expect(parseScreenerSearch('$MU, $SNDK,')).toEqual({
            mode: 'tickers',
            symbols: ['MU', 'SNDK'],
        });
    });

    it('parses $-prefixed single and space-separated tickers as exact symbol matches', () => {
        expect(parseScreenerSearch('$nvda')).toEqual({
            mode: 'tickers',
            symbols: ['NVDA'],
        });
        expect(parseScreenerSearch('$V $MA $MU')).toEqual({
            mode: 'tickers',
            symbols: ['V', 'MA', 'MU'],
        });
    });

    it('parses space-separated ticker-like tokens as tickers_or_phrase so both "MU SNDK" and "Eli Lilly" work', () => {
        expect(parseScreenerSearch('MU SNDK')).toEqual({
            mode: 'tickers_or_phrase',
            symbols: ['MU', 'SNDK'],
            phrase: 'MU SNDK',
        });
        expect(parseScreenerSearch('nvda avgo tsm')).toEqual({
            mode: 'tickers_or_phrase',
            symbols: ['NVDA', 'AVGO', 'TSM'],
            phrase: 'nvda avgo tsm',
        });
        expect(parseScreenerSearch('Eli Lilly')).toEqual({
            mode: 'tickers_or_phrase',
            symbols: ['ELI', 'LILLY'],
            phrase: 'Eli Lilly',
        });
    });

    it('handles multi-word company names with long tokens as single phrase search', () => {
        expect(parseScreenerSearch('Bank of America')).toEqual({
            mode: 'single',
            token: 'Bank of America',
            tickerPrefix: 'BANK OF AMERICA',
            allowNameContains: true,
        });
        expect(parseScreenerSearch('Cadence Design Systems')).toEqual({
            mode: 'single',
            token: 'Cadence Design Systems',
            tickerPrefix: 'CADENCE DESIGN SYSTEMS',
            allowNameContains: true,
        });
    });

    it('handles mixed comma-separated tickers and company names via multi_terms', () => {
        expect(parseScreenerSearch('NVDA, Microsoft')).toEqual({
            mode: 'multi_terms',
            terms: [
                { raw: 'NVDA', ticker: 'NVDA' },
                { raw: 'Microsoft', ticker: null },
            ],
        });
    });

    it('avoids company-name substring noise for 1-2 letter alphabetic tickers like MU and V', () => {
        expect(parseScreenerSearch('MU')).toEqual({
            mode: 'single',
            token: 'MU',
            tickerPrefix: 'MU',
            allowNameContains: false,
        });
        expect(parseScreenerSearch('v')).toEqual({
            mode: 'single',
            token: 'v',
            tickerPrefix: 'V',
            allowNameContains: false,
        });
        // Digit-led short names like "3M" still match company name
        expect(parseScreenerSearch('3M')).toEqual({
            mode: 'single',
            token: '3M',
            tickerPrefix: '3M',
            allowNameContains: true,
        });
        // 3+ letter tokens allow both symbol startsWith and company name contains
        expect(parseScreenerSearch('NVDA')).toEqual({
            mode: 'single',
            token: 'NVDA',
            tickerPrefix: 'NVDA',
            allowNameContains: true,
        });
    });

    it('removes an individual ticker cleanly from a multi-ticker search query', () => {
        expect(removeTickerFromSearchQuery('NVDA, AVGO, MU', 'AVGO')).toBe('NVDA, MU');
        expect(removeTickerFromSearchQuery('MU SNDK', 'mu')).toBe('SNDK');
        expect(removeTickerFromSearchQuery('$NVDA', 'NVDA')).toBe('');
    });
});

describe('screener formatting & CSV export helpers', () => {
    it('formats ordinal percentiles correctly (no 2th/3th)', () => {
        expect(formatOrdinal(1)).toBe('1st');
        expect(formatOrdinal(2)).toBe('2nd');
        expect(formatOrdinal(3)).toBe('3rd');
        expect(formatOrdinal(4)).toBe('4th');
        expect(formatOrdinal(11)).toBe('11th');
        expect(formatOrdinal(12)).toBe('12th');
        expect(formatOrdinal(13)).toBe('13th');
        expect(formatOrdinal(21)).toBe('21st');
        expect(formatOrdinal(22)).toBe('22nd');
        expect(formatOrdinal(23)).toBe('23rd');
        expect(formatOrdinal(2.4)).toBe('2nd');
    });

    it('formats stock prices with thousands separators', () => {
        expect(formatStockPrice(882000)).toBe('$882,000.00');
        expect(formatStockPrice(1349.81)).toBe('$1,349.81');
        expect(formatStockPrice(279.62)).toBe('$279.62');
    });

    it('accepts excludeEtfs=1 in saved screen params validation', () => {
        expect(isValidScreenParams('excludeEtfs=1&q=MU%2C+SNDK')).toBe(true);
    });

    it('builds RFC-4180 CSV omitting non-tabular visual columns', () => {
        const mockRow = {
            symbol: 'MU',
            sparkline: [100, 110],
            overallScore: 90.2,
            fcfMargin: 0.245,
            metrics: { peRatio: 18.45, grossMargin: 42.1 },
            ticker: { name: 'Micron Technology, Inc.', lastPrice: 1234.5, lastMarketCap: 138.2 },
        } as unknown as ScreenerResult;

        const csv = buildScreenerCsv([mockRow], [
            { key: 'ticker.name', label: 'Company' },
            { key: 'sparkline', label: '1Y Chart' },
            { key: 'ticker.lastPrice', label: 'Price' },
            { key: 'metrics.peRatio', label: 'P/E' },
            { key: 'fcfMargin', label: 'FCF Margin' },
            { key: 'overallScore', label: 'Overall' },
        ]);

        const lines = csv.split('\n');
        expect(lines[0]).toBe('Symbol,Company,Price,P/E,FCF Margin,Overall');
        expect(lines[1]).toBe('MU,"Micron Technology, Inc.",1234.5,18.45,24.5,90.2');
    });
});
