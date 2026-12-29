'use client';

import { useEffect, useState } from 'react';
import { KeyMetricsTable } from './KeyMetricsTable';
import { fetchAnalysisSingleFlight } from '@/hooks/useAnalysis';
import type { AnalysisData } from './types';
import type { InsiderTransactionData } from './sections/InsiderTransactionsSection';
import type { MarketPositioningData } from '@/lib/analysis/marketPositioning';
import type { InsiderTxLike } from '@/lib/utils/analysisMath';

interface KeyMetricsSectionProps {
  ticker: string;
  initialData: AnalysisData | null;
  insiderTransactions?: InsiderTransactionData[];
  insiderActivity?: InsiderTxLike[];
  positioning?: MarketPositioningData | null;
  hidePositioning?: boolean;
}

/**
 * Client hydration guard for KeyMetricsTable.
 * When SSR `prefetchAnalysisData` finishes within budget, renders immediately
 * with zero client fetch. When SSR times out on a cold Redis miss (client-side
 * navigation from Search), hydrates cleanly from `/api/analysis/[ticker]` so
 * `#key-metrics` never vanishes from the page.
 */
export function KeyMetricsSection({
  ticker,
  initialData,
  insiderTransactions,
  insiderActivity,
  positioning,
  hidePositioning = true,
}: KeyMetricsSectionProps) {
  const [data, setData] = useState<AnalysisData | null>(initialData);
  const [loading, setLoading] = useState<boolean>(!initialData);

  useEffect(() => {
    if (initialData) {
      setData(initialData);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchAnalysisSingleFlight(ticker)
      .then((res) => {
        if (!cancelled && res.ok && res.json && !res.json.error) {
          const payload = res.json.primary ?? res.json;
          setData(payload as AnalysisData);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, initialData]);

  if (!data) {
    if (!loading) return null;
    return (
      <div
        aria-busy="true"
        className="rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 animate-pulse space-y-3"
      >
        <div className="h-4 w-40 rounded bg-gray-200 dark:bg-gray-800" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-36 rounded-lg bg-gray-100 dark:bg-gray-800/60" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <KeyMetricsTable
      data={data}
      ticker={ticker}
      {...(insiderTransactions !== undefined ? { insiderTransactions } : {})}
      {...(insiderActivity !== undefined ? { insiderActivity } : {})}
      {...(positioning !== undefined ? { positioning } : {})}
      hidePositioning={hidePositioning}
    />
  );
}
