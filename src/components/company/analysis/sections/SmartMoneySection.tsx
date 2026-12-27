import Link from 'next/link';
import type { InsiderTransactionData } from './InsiderTransactionsSection';
import {
  InsiderActivitySummary,
  InsiderSentimentStrip,
  InsiderTransactionsBody,
} from './InsiderTransactionsSection';
import { ShortInterestCard } from './ShortInterestCard';
import type { MarketPositioningData } from '@/lib/analysis/marketPositioning';
import type { InsiderTxLike } from '@/lib/utils/analysisMath';

interface SmartMoneySectionProps {
  insiderTransactions?: InsiderTransactionData[] | null;
  insiderActivity?: InsiderTxLike[] | null;
  positioning?: MarketPositioningData | null;
}

/**
 * Standalone "Smart Money & Positioning" card (SEC Form 4 Insider Transactions,
 * MSPR Insider Sentiment, FINRA Short Interest & Daily Short Volume).
 * Extracted out of KeyMetricsTable so fundamental ratios and market positioning
 * live in clean, discoverable sections.
 */
export function SmartMoneySection({
  insiderTransactions,
  insiderActivity,
  positioning,
}: SmartMoneySectionProps) {
  const insiderTxs = insiderTransactions ?? [];
  const insiderSentiment = positioning?.insiderSentiment ?? null;
  const shortInterest = positioning?.shortInterest ?? null;
  const shortVolume = positioning?.shortVolume ?? null;

  const hasInsiders = insiderTxs.length > 0 || insiderSentiment != null;
  const hasShort = shortInterest != null || shortVolume != null;
  if (!hasInsiders && !hasShort) return null;

  const sideBySide = hasInsiders && hasShort;

  return (
    <div
      className={
        sideBySide
          ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-4 items-stretch'
          : 'space-y-4'
      }
    >
      {hasInsiders && (
        <div className="min-w-0 flex flex-col rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 bg-gray-50/90 dark:bg-gray-800/50 border-b border-gray-100 dark:border-gray-800/60">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-700 dark:text-gray-200">
              Insider Transactions
            </h3>
            <div className="flex items-center gap-3">
              <Link
                href="/screener/insider-buying"
                className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Top Insider Buying →
              </Link>
              <span className="text-[10px] text-gray-500 dark:text-gray-400 tabular-nums">
                Form 4 · {insiderTxs.length} recent
                {insiderActivity && insiderActivity.length > insiderTxs.length
                  ? ` (${insiderActivity.length} / 90d)`
                  : ''}
              </span>
            </div>
          </div>
          {insiderActivity != null && <InsiderActivitySummary rows={insiderActivity} compact={sideBySide} />}
          {insiderSentiment != null && <InsiderSentimentStrip sentiment={insiderSentiment} compact={sideBySide} />}
          {insiderTxs.length > 0 && <InsiderTransactionsBody transactions={insiderTxs} compact={sideBySide} />}
        </div>
      )}

      {hasShort && (
        <div className="min-w-0 flex flex-col rounded-xl bg-white dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <ShortInterestCard shortInterest={shortInterest} shortVolume={shortVolume} compact={sideBySide} />
        </div>
      )}
    </div>
  );
}
