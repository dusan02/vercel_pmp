import type { ScreenerResult } from './screener';

/** Escape a single cell per RFC-4180 CSV rules. */
function csvCell(value: unknown): string {
    if (value === null || value === undefined || value === '') return '';
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

/** Extract a raw numeric/string value from a ScreenerResult for a given column key. */
export function extractScreenerCsvValue(r: ScreenerResult, key: string): string | number | null {
    switch (key) {
        case 'ticker.name': return r.ticker?.name ?? '';
        case 'ticker.sector': return r.ticker?.sector ?? '';
        case 'ticker.employees': return r.ticker?.employees ?? null;
        case 'ticker.lastPrice': return r.ticker?.lastPrice != null ? Number(r.ticker.lastPrice.toFixed(2)) : null;
        case 'ticker.lastChangePct': return r.ticker?.lastChangePct != null ? Number(r.ticker.lastChangePct.toFixed(2)) : null;
        case 'ticker.lastMarketCap': return r.ticker?.lastMarketCap != null ? Number(r.ticker.lastMarketCap.toFixed(2)) : null;
        case 'ticker.lastMarketCapDiff': return r.ticker?.marketCapDiff != null ? Number(r.ticker.marketCapDiff.toFixed(2)) : null;
        case 'ticker.latestMoversRVOL': return r.ticker?.latestMoversRVOL != null ? Number(r.ticker.latestMoversRVOL.toFixed(2)) : null;
        case 'ticker.stdDevReturn20d': return r.ticker?.stdDevReturn20d != null ? Number(r.ticker.stdDevReturn20d.toFixed(2)) : null;
        case 'analyst.buy': {
            const a = r.analysts;
            if (!a) return null;
            const tot = (a.strongBuy ?? 0) + (a.buy ?? 0) + (a.hold ?? 0) + (a.sell ?? 0) + (a.strongSell ?? 0);
            return tot > 0 ? Math.round((((a.strongBuy ?? 0) + (a.buy ?? 0)) / tot) * 100) : null;
        }
        case 'insider.netBuyValue90d': return r.insiderNetBuyValue90d ?? null;
        case 'insider.largestBuyValue90d': return r.insiderLargestBuyValue90d ?? null;
        case 'insider.largestSellValue90d': return r.insiderLargestSellValue90d ?? null;
        case 'insider.uniqueSellers14d': return r.insiderUniqueSellers14d ?? null;
        case 'fcfMargin': return r.fcfMargin != null ? Number((r.fcfMargin * 100).toFixed(2)) : null;
        case 'fcfConversion': return r.fcfConversion != null ? Number((r.fcfConversion * 100).toFixed(1)) : null;
        case 'marginStability': return r.marginStability != null ? Number((r.marginStability * 100).toFixed(2)) : null;
        case 'trendSignal': return r.trendSignal?.qualified ? 'Yes' : 'No';
        case 'sparkline':
        case 'screens':
            return null;
        default: {
            if (key.startsWith('metrics.')) {
                const metricKey = key.slice('metrics.'.length) as keyof NonNullable<ScreenerResult['metrics']>;
                const val = r.metrics?.[metricKey];
                return typeof val === 'number' ? Number(val.toFixed(2)) : null;
            }
            const direct = (r as unknown as Record<string, unknown>)[key];
            if (typeof direct === 'number') return Number(direct.toFixed(2));
            if (typeof direct === 'string') return direct;
            return null;
        }
    }
}

/**
 * Serialize visible screener rows into RFC-4180 CSV (always prepending Symbol).
 * Non-tabular visual keys (`sparkline`, `screens`) are automatically omitted.
 */
export function buildScreenerCsv(
    rows: ScreenerResult[],
    columns: { key: string; label: string }[],
): string {
    const exportCols = columns.filter((c) => c.key !== 'sparkline' && c.key !== 'screens');
    const headers = ['Symbol', ...exportCols.map((c) => c.label)];
    const lines = [headers.map(csvCell).join(',')];
    for (const row of rows) {
        const vals = [row.symbol, ...exportCols.map((c) => extractScreenerCsvValue(row, c.key))];
        lines.push(vals.map(csvCell).join(','));
    }
    return lines.join('\n');
}
