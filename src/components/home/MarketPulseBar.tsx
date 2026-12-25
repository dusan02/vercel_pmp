'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { TrendingUp, TrendingDown, Activity, Calendar, Flame } from 'lucide-react';
import type { StockData } from '@/lib/types';

interface HeatmapLikeRow {
  ticker?: string;
  symbol?: string;
  currentPrice?: number;
  percentChange?: number;
  marketCap?: number;
}

interface MarketPulseBarProps {
  stocks?: StockData[];
  heatmapRows?: HeatmapLikeRow[] | null;
}

export function MarketPulseBar({ stocks = [], heatmapRows = null }: MarketPulseBarProps) {
  const pulse = useMemo(() => {
    const items: Array<{ symbol: string; pct: number }> = [];

    if (heatmapRows && heatmapRows.length > 0) {
      for (const r of heatmapRows) {
        const sym = r.ticker ?? r.symbol;
        const pct = r.percentChange;
        if (sym && typeof pct === 'number' && Number.isFinite(pct) && (r.currentPrice ?? 1) > 0.01 && (r.marketCap ?? 1) > 0) {
          items.push({ symbol: sym, pct });
        }
      }
    } else if (stocks.length > 0) {
      for (const s of stocks) {
        if (s.ticker && typeof s.percentChange === 'number' && Number.isFinite(s.percentChange) && (s.currentPrice ?? 0) > 0.01 && (s.marketCap ?? 0) > 0) {
          items.push({ symbol: s.ticker, pct: s.percentChange });
        }
      }
    }

    if (items.length < 10) return null;

    let adv = 0;
    let dec = 0;
    let topGainer = items[0]!;
    let topLoser = items[0]!;

    for (const it of items) {
      if (it.pct > 0.05) adv++;
      else if (it.pct < -0.05) dec++;
      if (it.pct > topGainer.pct) topGainer = it;
      if (it.pct < topLoser.pct) topLoser = it;
    }

    return {
      adv,
      dec,
      topGainer: topGainer.pct > 0.05 ? topGainer : null,
      topLoser: topLoser.pct < -0.05 ? topLoser : null,
    };
  }, [stocks, heatmapRows]);

  if (!pulse) return null;

  const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;

  return (
    <div
      className="hidden lg:flex items-center justify-between gap-2 px-4 sm:px-6 py-1.5 border-b border-gray-200/80 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900/70 text-xs"
      aria-label="Market pulse quick links"
    >
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none min-w-0">
        <Link
          href="/brief"
          prefetch={false}
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors shrink-0"
          title="Open 60-second Premarket Brief"
        >
          <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span className="text-gray-500 dark:text-gray-400 font-medium">Breadth:</span>
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{pulse.adv} ↑</span>
          <span className="text-gray-300 dark:text-gray-600">/</span>
          <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{pulse.dec} ↓</span>
        </Link>

        {pulse.topGainer && (
          <Link
            href="/gainers"
            prefetch={false}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 hover:border-emerald-400 transition-colors shrink-0"
            title="View all top premarket gainers"
          >
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span className="text-gray-600 dark:text-gray-300 font-medium">Top Gainer:</span>
            <span className="font-bold text-gray-900 dark:text-white">{pulse.topGainer.symbol}</span>
            <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{fmtPct(pulse.topGainer.pct)}</span>
          </Link>
        )}

        {pulse.topLoser && (
          <Link
            href="/losers"
            prefetch={false}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 hover:border-rose-400 transition-colors shrink-0"
            title="View all top premarket losers"
          >
            <TrendingDown className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span className="text-gray-600 dark:text-gray-300 font-medium">Top Loser:</span>
            <span className="font-bold text-gray-900 dark:text-white">{pulse.topLoser.symbol}</span>
            <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{fmtPct(pulse.topLoser.pct)}</span>
          </Link>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/premarket-movers"
          prefetch={false}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 font-medium transition-colors"
        >
          <Flame className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
          Movers
        </Link>
        <Link
          href="/earnings"
          prefetch={false}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 font-medium transition-colors"
        >
          <Calendar className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
          Earnings
        </Link>
      </div>
    </div>
  );
}
