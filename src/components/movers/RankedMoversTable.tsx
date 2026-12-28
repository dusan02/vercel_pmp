'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';
import {
  formatCompactNumber,
  formatMarketCapDiff,
  formatPercent,
  formatPrice,
} from '@/lib/utils/heatmapFormat';
import { formatSectorName } from '@/lib/utils/format';
import { shortName } from '@/lib/seo/metadata';
import type { AssetClass } from '@/lib/universe/assetClassification';

export interface RankedMoverRow {
  symbol: string;
  name?: string | undefined;
  sector?: string | undefined;
  assetClass: AssetClass;
  price?: number | undefined;
  changePct?: number | undefined;
  marketCapDiff?: number | undefined;
  volume?: number | null;
  rvol?: number | null;
}

type AssetTab = 'stocks' | 'etfs' | 'all';

interface RankedMoversTableProps {
  rows: RankedMoverRow[];
  eligibleSymbols: string[];
  direction: 'gainers' | 'losers';
}

export function RankedMoversTable({
  rows,
  eligibleSymbols,
  direction,
}: RankedMoversTableProps) {
  const [assetTab, setAssetTab] = useState<AssetTab>('stocks');
  const [query, setQuery] = useState('');

  const eligibleSet = useMemo(() => new Set(eligibleSymbols), [eligibleSymbols]);

  const counts = useMemo(() => {
    let stocks = 0;
    let etfs = 0;
    for (const r of rows) {
      if (r.assetClass === 'ETF' || r.assetClass === 'LEVERAGED_ETF') etfs++;
      else stocks++;
    }
    return { stocks, etfs, all: rows.length };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const isEtf = r.assetClass === 'ETF' || r.assetClass === 'LEVERAGED_ETF';
      if (assetTab === 'stocks' && isEtf) return false;
      if (assetTab === 'etfs' && !isEtf) return false;
      if (q) {
        const symMatch = r.symbol.toLowerCase().includes(q);
        const nameMatch = (r.name ?? '').toLowerCase().includes(q);
        if (!symMatch && !nameMatch) return false;
      }
      return true;
    });
  }, [rows, assetTab, query]);

  const pctColor =
    direction === 'gainers'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-rose-600 dark:text-rose-400';

  return (
    <div className="space-y-3">
      {/* Asset-class segmented control (Stocks / ETFs / All) + quick ticker filter */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Filter by asset type"
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5 text-xs"
        >
          {(
            [
              ['stocks', `Stocks (${counts.stocks})`],
              ['etfs', `ETFs (${counts.etfs})`],
              ['all', `All (${counts.all})`],
            ] as [AssetTab, string][]
          ).map(([key, label]) => {
            const active = assetTab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setAssetTab(key)}
                className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter ticker or company…"
          aria-label="Filter ticker or company"
          className="w-full sm:w-56 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        />
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950">
              <tr className="text-left text-xs text-slate-600 dark:text-slate-400">
                <th className="px-3 sm:px-4 py-2.5">Ticker</th>
                <th className="px-4 py-2.5 hidden sm:table-cell">Company</th>
                <th className="px-4 py-2.5 hidden md:table-cell">Sector</th>
                <th className="px-3 sm:px-4 py-2.5 text-right">Price</th>
                <th className="px-3 sm:px-4 py-2.5 text-right">% Change</th>
                <th className="px-3 sm:px-4 py-2.5 text-right">Vol</th>
                <th className="px-4 py-2.5 text-right hidden sm:table-cell">MCap Δ</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => {
                const pct = r.changePct ?? 0;
                const sector = r.sector || 'Other';
                const isLevEtf = r.assetClass === 'LEVERAGED_ETF';
                const isEtf = r.assetClass === 'ETF' || isLevEtf;

                return (
                  <tr
                    key={r.symbol}
                    className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-950/60"
                  >
                    <td className="px-3 sm:px-4 py-2.5 font-semibold">
                      <div className="flex items-center gap-2">
                        <CompanyLogo ticker={r.symbol} size={22} className="rounded shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {eligibleSet.has(r.symbol) ? (
                              <Link
                                className="hover:underline text-slate-900 dark:text-slate-100"
                                href={`/analysis/${r.symbol}`}
                              >
                                {r.symbol}
                              </Link>
                            ) : (
                              <span className="text-slate-900 dark:text-slate-100">{r.symbol}</span>
                            )}
                            {isEtf && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60">
                                {isLevEtf ? 'Lev ETF' : 'ETF'}
                              </span>
                            )}
                          </div>
                          {r.name && (
                            <div className="sm:hidden text-[11px] font-normal text-slate-400 truncate max-w-[130px]">
                              {shortName(r.name)}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 hidden sm:table-cell">
                      {r.name ? shortName(r.name) : ''}
                    </td>
                    <td className="px-4 py-2.5 hidden md:table-cell">
                      <Link
                        className="text-slate-700 dark:text-slate-300 hover:underline"
                        href={`/sectors/${encodeURIComponent(sector)}`}
                      >
                        {formatSectorName(sector)}
                      </Link>
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatPrice(r.price)}
                    </td>
                    <td className={`px-3 sm:px-4 py-2.5 text-right tabular-nums font-bold whitespace-nowrap ${pctColor}`}>
                      {formatPercent(pct)}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {r.volume ? formatCompactNumber(r.volume) : '—'}
                      {r.rvol != null && r.rvol >= 1.5 && (
                        <span className="ml-1 text-[10px] font-semibold text-blue-500 dark:text-blue-400">
                          {r.rvol.toFixed(1)}×
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300 hidden sm:table-cell whitespace-nowrap">
                      {formatMarketCapDiff(r.marketCapDiff)}
                    </td>
                  </tr>
                );
              })}

              {filteredRows.length === 0 && (
                <tr>
                  <td className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400" colSpan={7}>
                    {rows.length === 0
                      ? 'No data available yet.'
                      : `No ${assetTab === 'etfs' ? 'ETFs' : assetTab === 'stocks' ? 'stocks' : 'tickers'} match your current filter.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
