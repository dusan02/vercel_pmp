'use client';

import { useState } from 'react';
import { formatCompactNumber } from '@/lib/utils/heatmapFormat';
import { summarizeInsiderActivity, type InsiderTxLike } from '@/lib/utils/analysisMath';
import type { InsiderSentimentData } from '@/lib/analysis/marketPositioning';

export interface InsiderTransactionData {
  change: number;
  filingDate: string;
  transactionDate: string;
  transactionCode: string;
  name?: string | null;
  share?: number | null;
  transactionPrice?: number | null;
}

export interface InsiderRowMetrics {
  tradeValue: number | null;
  stakeDeltaPct: number | null;
  isNewPosition: boolean;
  remainingShares: number | null;
  remainingValue: number | null;
}

/**
 * Derive dollar value, percentage of the insider's own stake bought/sold,
 * and remaining holdings from Form 4 `change`, `share` (post-tx balance),
 * and `transactionPrice`. Pure helper — handles missing/zero fields safely.
 */
export function computeInsiderRowMetrics(tx: InsiderTransactionData): InsiderRowMetrics {
  const price =
    tx.transactionPrice != null && Number.isFinite(tx.transactionPrice) && tx.transactionPrice > 0
      ? tx.transactionPrice
      : null;
  const tradeValue = price != null && tx.change !== 0 ? Math.abs(tx.change) * price : null;

  const remainingShares =
    tx.share != null && Number.isFinite(tx.share) && tx.share >= 0 ? tx.share : null;

  let stakeDeltaPct: number | null = null;
  let isNewPosition = false;
  if (remainingShares != null && tx.change !== 0) {
    const priorShares = remainingShares - tx.change;
    if (tx.change > 0 && priorShares <= 0) {
      isNewPosition = true;
    } else if (priorShares > 0) {
      const pct = (tx.change / priorShares) * 100;
      if (Number.isFinite(pct)) {
        stakeDeltaPct = pct;
      }
    }
  }

  const remainingValue =
    remainingShares != null && remainingShares > 0 && price != null
      ? remainingShares * price
      : null;

  return { tradeValue, stakeDeltaPct, isNewPosition, remainingShares, remainingValue };
}

interface InsiderTransactionsSectionProps {
  transactions: InsiderTransactionData[];
  /** Tighter 6-column layout when paired side-by-side with Short Interest */
  compact?: boolean;
}

// SEC Form 4 transaction codes → human label + direction.
const CODE_LABELS: Record<string, { label: string; direction: 'buy' | 'sell' | 'neutral' }> = {
  P: { label: 'Open market buy', direction: 'buy' },
  S: { label: 'Open market sale', direction: 'sell' },
  A: { label: 'Grant / award', direction: 'neutral' },
  M: { label: 'Option exercise', direction: 'neutral' },
  F: { label: 'Tax withholding', direction: 'neutral' },
  G: { label: 'Gift', direction: 'neutral' },
  D: { label: 'Disposition', direction: 'sell' },
};

const MAX_ROWS = 5;

const fmtUsd = (v: number): string =>
  v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B`
  : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M`
  : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}K`
  : `$${v.toFixed(0)}`;

const fmtPrice = (v: number): string =>
  v >= 100 ? `$${v.toFixed(2)}` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toFixed(4)}`;

const fmtSignedCompact = (n: number): string => {
  if (!Number.isFinite(n) || n === 0) return '0';
  const prefix = n > 0 ? '+' : '-';
  return `${prefix}${formatCompactNumber(Math.abs(n))}`;
};

const fmtStakePct = (pct: number): string => {
  const abs = Math.abs(pct);
  const sign = pct > 0 ? '+' : '';
  if (abs >= 100) return `${sign}${pct.toFixed(0)}%`;
  if (abs >= 10) return `${sign}${pct.toFixed(1)}%`;
  if (abs >= 0.1) return `${sign}${pct.toFixed(1)}%`;
  return `${sign}${pct.toFixed(2)}%`;
};

const fmtShortTradeDate = (iso: string): string => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit', timeZone: 'UTC' });
};

function TransactionsTable({
  transactions,
  label,
  compact = false,
}: InsiderTransactionsSectionProps & { label: string }) {
  return (
    <table className="pmp-clean-table w-full table-fixed text-left">
      <caption className="sr-only">{label}</caption>
      <colgroup>
        {compact ? (
          <>
            <col className="w-[33%] md:w-[14%]" />
            <col className="hidden md:table-column md:w-[24%]" />
            <col className="w-[35%] md:w-[23%]" />
            <col className="w-[32%] md:w-[12%]" />
            <col className="hidden md:table-column md:w-[14%]" />
            <col className="hidden md:table-column md:w-[13%]" />
          </>
        ) : (
          <>
            <col className="w-[34%] md:w-[13%]" />
            <col className="hidden md:table-column md:w-[21%]" />
            <col className="w-[34%] md:w-[20%]" />
            <col className="w-[32%] md:w-[11%]" />
            <col className="hidden md:table-column md:w-[13%]" />
            <col className="hidden md:table-column md:w-[12%]" />
            <col className="hidden lg:table-column lg:w-[10%]" />
          </>
        )}
      </colgroup>
      <thead className="bg-gray-50 dark:bg-gray-900/40 text-[11px] text-gray-500 dark:text-gray-400">
        <tr className="border-b border-gray-100 dark:border-gray-700">
          <th scope="col" className="px-2.5 py-2 font-medium whitespace-nowrap">{compact ? 'Date' : 'Trade date'}</th>
          <th scope="col" className="hidden md:table-cell px-2.5 py-2 font-medium">Insider</th>
          <th scope="col" className="px-2.5 py-2 font-medium">Transaction</th>
          <th scope="col" className="px-2.5 py-2 font-medium text-right">Shares</th>
          <th scope="col" className="hidden md:table-cell px-2.5 py-2 font-medium text-right">Value</th>
          <th scope="col" className="hidden md:table-cell px-2.5 py-2 font-medium text-right">Stake</th>
          {!compact && (
            <th scope="col" className="hidden lg:table-cell px-2.5 py-2 font-medium text-right">Filed</th>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-700/70">
        {transactions.map((tx, i) => {
          // Keep desktop columns aligned across the initial and expanded rows.
          // On mobile, insider, value, stake and filing date stack neatly.
          const meta = CODE_LABELS[tx.transactionCode];
          // Known neutral codes (grant, option exercise, tax withholding,
          // gift) keep the neutral badge even when the share delta is
          // non-zero — withholding shares isn't an open-market sale.
          // The `change` sign is only a fallback for codes we don't know.
          const direction = meta
            ? meta.direction
            : tx.change > 0 ? 'buy' : tx.change < 0 ? 'sell' : 'neutral';
          const labelText = meta?.label ?? tx.transactionCode;
          const badge =
            direction === 'buy'
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
              : direction === 'sell'
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300';

          const rowMetrics = computeInsiderRowMetrics(tx);
          const stakeColor =
            direction === 'buy'
              ? 'text-emerald-600 dark:text-emerald-400'
              : direction === 'sell'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-gray-600 dark:text-gray-300';
          const stakeText = rowMetrics.isNewPosition
            ? 'New'
            : rowMetrics.stakeDeltaPct != null
              ? fmtStakePct(rowMetrics.stakeDeltaPct)
              : null;
          const remainingTip =
            rowMetrics.remainingShares != null
              ? `Post-trade balance: ${rowMetrics.remainingShares.toLocaleString('en-US')} shares` +
                (rowMetrics.remainingValue != null ? ` (~${fmtUsd(rowMetrics.remainingValue)})` : '')
              : undefined;

          return (
            <tr key={`${tx.transactionDate}-${i}`} className="text-xs text-gray-600 dark:text-gray-300 even:bg-gray-50/50 dark:even:bg-gray-900/20 hover:bg-gray-50 dark:hover:bg-gray-900/40">
              <td
                className="px-2.5 py-2 align-top md:align-middle"
                title={tx.filingDate ? `Trade ${tx.transactionDate} · Filed ${tx.filingDate}` : undefined}
              >
                <time dateTime={tx.transactionDate} className="tabular-nums whitespace-nowrap">
                  {compact ? fmtShortTradeDate(tx.transactionDate) : tx.transactionDate}
                </time>
                <div className="md:hidden mt-0.5 font-medium text-gray-800 dark:text-gray-200 break-words">{tx.name || '—'}</div>
                <div className={`${compact ? 'md:hidden' : 'lg:hidden'} mt-0.5 text-[10px] text-gray-400 dark:text-gray-500`}>
                  Filed <time dateTime={tx.filingDate} className="tabular-nums">{tx.filingDate}</time>
                </div>
              </td>
              <td className="hidden md:table-cell px-2.5 py-2 font-medium text-gray-800 dark:text-gray-200 truncate" title={tx.name || undefined}>
                {tx.name || '—'}
              </td>
              <td className="px-2.5 py-2 align-top md:align-middle">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] leading-4 font-semibold uppercase ${badge}`}>
                    {direction === 'buy' ? 'Buy' : direction === 'sell' ? 'Sell' : labelText}
                  </span>
                  {direction !== 'neutral' && (
                    <span className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                      {compact ? 'Open mkt' : labelText}
                    </span>
                  )}
                </div>
              </td>
              <td className={`px-2.5 py-2 align-top md:align-middle text-right whitespace-nowrap font-semibold tabular-nums ${direction === 'buy' ? 'text-emerald-600 dark:text-emerald-400' : direction === 'sell' ? 'text-rose-600 dark:text-rose-400' : 'text-gray-600 dark:text-gray-300'}`}>
                <div>{fmtSignedCompact(tx.change)}</div>
                {(rowMetrics.tradeValue != null || stakeText != null) && (
                  <div className="md:hidden mt-0.5 text-[10px] font-normal text-gray-500 dark:text-gray-400">
                    {rowMetrics.tradeValue != null && <span>{fmtUsd(rowMetrics.tradeValue)}</span>}
                    {rowMetrics.tradeValue != null && stakeText != null && <span> · </span>}
                    {stakeText != null && <span>{stakeText}</span>}
                  </div>
                )}
              </td>
              <td className="hidden md:table-cell px-2.5 py-2 text-right whitespace-nowrap tabular-nums">
                {rowMetrics.tradeValue != null ? (
                  <>
                    <div className="font-medium text-gray-800 dark:text-gray-200">{fmtUsd(rowMetrics.tradeValue)}</div>
                    {tx.transactionPrice != null && (
                      <div className="text-[10px] text-gray-400 dark:text-gray-500">@ {fmtPrice(tx.transactionPrice)}</div>
                    )}
                  </>
                ) : (
                  <span className="text-gray-400 dark:text-gray-500">—</span>
                )}
              </td>
              <td className="hidden md:table-cell px-2.5 py-2 text-right whitespace-nowrap tabular-nums" title={remainingTip}>
                {stakeText != null ? (
                  <>
                    <div className={`font-semibold ${stakeColor}`}>{stakeText}</div>
                    {rowMetrics.remainingShares != null && (
                      <div className="text-[10px] text-gray-400 dark:text-gray-500">
                        {rowMetrics.remainingShares === 0
                          ? 'Exited'
                          : rowMetrics.remainingValue != null
                            ? `${fmtUsd(rowMetrics.remainingValue)} left`
                            : `${formatCompactNumber(rowMetrics.remainingShares)} left`}
                      </div>
                    )}
                  </>
                ) : rowMetrics.remainingShares != null ? (
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">
                    {formatCompactNumber(rowMetrics.remainingShares)} left
                  </span>
                ) : (
                  <span className="text-gray-400 dark:text-gray-500">—</span>
                )}
              </td>
              {!compact && (
                <td className="hidden lg:table-cell px-2.5 py-2 text-right text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap">
                  <time dateTime={tx.filingDate}>{tx.filingDate}</time>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 90-day activity summary — separates discretionary open-market trades
 * (P buys / S sells, the directional signal) from compensation-mechanical
 * filings (grants, option exercises, tax withholding, gifts). Honest about
 * the data limit: Form 4 doesn't flag 10b5-1 plans, so scheduled sales
 * appear inside "open-market sells".
 */
export function InsiderActivitySummary({ rows, compact = false }: { rows: InsiderTxLike[]; compact?: boolean }) {
  const s = summarizeInsiderActivity(rows);

  const signal = s.signal === 'buy'
    ? { label: 'Net open-market buying', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' }
    : s.signal === 'sell'
      ? { label: 'Net open-market selling', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' }
      : s.signal === 'mixed'
        ? { label: 'Mixed open-market activity', cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' }
        : { label: 'No open-market trades', cls: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400' };

  const tradeText = (value: number, shares: number, count: number) => {
    if (count === 0) return '—';
    const amount = value > 0 ? fmtUsd(value) : `${formatCompactNumber(shares)} sh`;
    return `${amount} (${count})`;
  };

  return (
    <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-700 text-[11px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-600 dark:text-gray-300">
        <span className="font-semibold text-gray-800 dark:text-gray-200">Open-market · 90d</span>
        <span className="text-emerald-600 dark:text-emerald-400">Buy {tradeText(s.buyValue, s.buyShares, s.buyCount)}</span>
        <span className="text-rose-600 dark:text-rose-400">Sell {tradeText(s.sellValue, s.sellShares, s.sellCount)}</span>
        {s.otherCount > 0 && (
          <span className="text-gray-500 dark:text-gray-400">Other {s.otherCount}</span>
        )}
        <span className={`ml-auto inline-flex px-1.5 py-0.5 rounded text-[10px] leading-4 font-semibold ${signal.cls}`}>
          {signal.label}
        </span>
      </div>
      {!compact && (s.buyCount > 0 || s.sellCount > 0 || s.otherCount > 0) && (
        <p className="mt-1 leading-snug text-gray-400 dark:text-gray-500">
          P/S codes are the directional signal; grants, option exercises and tax withholding carry none.
          Form 4 doesn&apos;t flag 10b5-1 plans — scheduled sales may appear within open-market sells.
        </p>
      )}
    </div>
  );
}

/**
 * 12-month Finnhub Insider Sentiment (MSPR — Monthly Share Purchase Ratio)
 * diverging bar chart. Pure CSS/HTML so it stays SSR-friendly with zero
 * client chart-bundle overhead.
 */
export function InsiderSentimentStrip({ sentiment, compact = false }: { sentiment: InsiderSentimentData; compact?: boolean }) {
  if (!sentiment.months.length) return null;

  const signalBadge =
    sentiment.signal === 'bullish'
      ? { label: 'Bullish MSPR', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' }
      : sentiment.signal === 'bearish'
        ? { label: 'Bearish MSPR', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' }
        : { label: 'Neutral MSPR', cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' };

  const fmtMspr = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  const latestCls =
    sentiment.latestMspr > 0
      ? 'text-emerald-600 dark:text-emerald-400'
      : sentiment.latestMspr < 0
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-gray-600 dark:text-gray-300';

  return (
    <div className="px-3 py-2.5 border-b border-gray-100 dark:border-gray-700 bg-gray-50/40 dark:bg-gray-900/20">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] mb-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="font-semibold text-gray-800 dark:text-gray-200">
            Insider Sentiment (MSPR · {sentiment.months.length}M)
          </span>
          <span className={`font-semibold tabular-nums ${latestCls}`}>
            Latest {fmtMspr(sentiment.latestMspr)}
          </span>
          {sentiment.avg3mMspr != null && (
            <span className="text-gray-500 dark:text-gray-400 tabular-nums">
              3M avg {fmtMspr(sentiment.avg3mMspr)}
            </span>
          )}
          <span className="text-gray-500 dark:text-gray-400 tabular-nums">
            Net {fmtSignedCompact(sentiment.netShares12m)} sh
          </span>
        </div>
        <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] leading-4 font-semibold ${signalBadge.cls}`}>
          {signalBadge.label}
        </span>
      </div>

      {/* Diverging bar chart: positive MSPR grows up from center, negative grows down */}
      <div
        className="relative flex items-stretch gap-1 h-14 px-1"
        role="img"
        aria-label={`Monthly insider sentiment MSPR over the last ${sentiment.months.length} months, latest ${fmtMspr(sentiment.latestMspr)}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 right-0 top-1/2 border-t border-dashed border-gray-300 dark:border-gray-600"
        />
        {sentiment.months.map((m) => {
          const isPos = m.mspr > 0;
          const isNeg = m.mspr < 0;
          const heightPct = Math.max(isPos || isNeg ? 8 : 0, Math.min(100, Math.abs(m.mspr)));
          const tip = `${m.label}: MSPR ${fmtMspr(m.mspr)} (${fmtSignedCompact(m.change)} sh)`;
          return (
            <div
              key={`${m.year}-${m.month}`}
              title={tip}
              className="flex-1 min-w-0 flex flex-col items-center justify-center group"
            >
              <div className="w-full h-1/2 flex items-end justify-center pb-px">
                {isPos && (
                  <div
                    className="w-full max-w-[22px] rounded-t-sm bg-emerald-500/85 dark:bg-emerald-400/85 group-hover:bg-emerald-600 dark:group-hover:bg-emerald-300 transition-colors"
                    style={{ height: `${heightPct}%` }}
                  />
                )}
              </div>
              <div className="w-full h-1/2 flex items-start justify-center pt-px">
                {isNeg && (
                  <div
                    className="w-full max-w-[22px] rounded-b-sm bg-rose-500/85 dark:bg-rose-400/85 group-hover:bg-rose-600 dark:group-hover:bg-rose-300 transition-colors"
                    style={{ height: `${heightPct}%` }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact X-axis month labels */}
      <div className="flex items-center gap-1 px-1 mt-1">
        {sentiment.months.map((m, idx) => {
          const showLabel =
            sentiment.months.length <= 6 ||
            idx === 0 ||
            idx === sentiment.months.length - 1 ||
            idx % 2 === 0;
          return (
            <span
              key={`${m.year}-${m.month}-lbl`}
              className="flex-1 min-w-0 text-center text-[9px] tabular-nums text-gray-400 dark:text-gray-500 truncate"
            >
              {showLabel ? m.label.split(' ')[0] : ''}
            </span>
          );
        })}
      </div>

      {!compact && (
        <p className="mt-1 text-[10px] leading-snug text-gray-400 dark:text-gray-500">
          MSPR (Monthly Share Purchase Ratio) scales from -100 (all insider selling) to +100 (all buying) across monthly Form 4 filings.
        </p>
      )}
    </div>
  );
}

/** Table + "show more" disclosure without the section card chrome — lets
 *  Key Metrics embed insider filings as one of its own sub-blocks. */
export function InsiderTransactionsBody({ transactions, compact = false }: InsiderTransactionsSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const remaining = Math.max(0, transactions.length - MAX_ROWS);
  const displayed = expanded ? transactions : transactions.slice(0, MAX_ROWS);
  const hasOptionExercise = transactions.some((tx) => tx.transactionCode === 'M');

  return (
    <div className="flex flex-col flex-1">
      <TransactionsTable transactions={displayed} label="Recent insider transactions" compact={compact} />
      {remaining > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex w-full min-h-10 items-center justify-center gap-2 border-t border-gray-100 dark:border-gray-700 px-3 py-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-gray-50 dark:hover:bg-gray-900/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
        >
          <span>
            {expanded
              ? 'Show fewer filings'
              : `Show ${remaining} more ${remaining === 1 ? 'filing' : 'filings'}`}
          </span>
          <svg
            className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
          </svg>
        </button>
      )}
      {hasOptionExercise && (
        <p className="mt-auto px-3 py-2 border-t border-gray-100 dark:border-gray-700 text-[10.5px] leading-snug text-gray-400 dark:text-gray-500">
          Option exercise (M) rows report a derivative leg, not an open-market sale. P/S codes carry directional signal (Form 4 doesn&apos;t flag 10b5-1 plans).
        </p>
      )}
    </div>
  );
}

export function InsiderTransactionsSection({
  transactions,
  sentiment,
}: InsiderTransactionsSectionProps & { sentiment?: InsiderSentimentData | null }) {
  if (transactions.length === 0 && !sentiment) return null;

  return (
    <section aria-label="Insider transactions" className="min-w-0 bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
        <h2 className="text-base font-bold text-gray-900 dark:text-white tracking-tight">Insider Transactions</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400">Recent SEC Form 4 filings · {transactions.length} records</p>
      </div>
      {/* Compact columns keep dates, insider names, transaction types and
          share counts together; mobile rows stack secondary details rather
          than spreading each transaction across half the page. */}
      <div className="overflow-hidden rounded-xl border border-gray-200/80 dark:border-gray-700">
        {sentiment && <InsiderSentimentStrip sentiment={sentiment} />}
        {transactions.length > 0 && <InsiderTransactionsBody transactions={transactions} />}
      </div>
    </section>
  );
}
