'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import type { DipIdeaItem, SemaforStatus } from '@/lib/tradingIdeas/dipEngine';
import { GaussianBellCurveChart } from '@/components/tradingIdeas/GaussianBellCurveChart';
import { ExternalLink, Info } from 'lucide-react';

interface TechnicalDipSectionProps {
  ticker: string;
  initialItem?: DipIdeaItem | null | undefined;
  /** Wide 2-column layout when rendered inside the full-width Research Workspace tab. */
  wide?: boolean;
}

const BADGE_STYLES: Record<SemaforStatus, string> = {
  BUY_TRANCHE_1: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  WAIT_RETEST: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
  BROKEN_200W_NO_CAPITULATION: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40',
  WATCH_APPROACHING: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40',
  TAKE_PROFIT_HEDGE: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40',
  NEUTRAL_WAIT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300 border-gray-300 dark:border-gray-700',
};

const SHORT_HEADLINE: Record<SemaforStatus, string> = {
  BUY_TRANCHE_1: 'Buy Tranche 1',
  WAIT_RETEST: 'Wait Retest',
  BROKEN_200W_NO_CAPITULATION: 'Below 200W SMA',
  WATCH_APPROACHING: 'Approaching Dip',
  TAKE_PROFIT_HEDGE: 'Take Profit / Hedge',
  NEUTRAL_WAIT: 'Neutral Zone',
};

export function TechnicalDipSection({ ticker, initialItem = null, wide = false }: TechnicalDipSectionProps) {
  const [item, setItem] = useState<DipIdeaItem | null>(initialItem ?? null);
  const [loading, setLoading] = useState<boolean>(!initialItem);
  const [showInfo, setShowInfo] = useState<boolean>(false);
  const [useLeveragedPlan, setUseLeveragedPlan] = useState<boolean>(false);

  useEffect(() => {
    if (initialItem && initialItem.queriedSymbol === ticker.toUpperCase()) {
      setItem(initialItem);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/trading-ideas/${encodeURIComponent(ticker)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json?.success && json?.data) {
          setItem(json.data);
        } else {
          setItem(null);
        }
      })
      .catch(() => {
        if (!cancelled) setItem(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, initialItem]);

  if (loading) {
    return (
      <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 animate-pulse">
        <div className="h-4 w-44 bg-gray-200 dark:bg-gray-800 rounded mb-3" />
        <div className="h-36 bg-gray-100 dark:bg-gray-800/60 rounded-lg" />
      </section>
    );
  }

  if (!item) return null;

  const badgeCls = BADGE_STYLES[item.semafor.status];
  const hasSlaveOption = Boolean(item.pair.slaveSymbol && item.queriedRole !== 'slave');
  // Default to underlying spot prices when viewing a stock (e.g. META); allow 1-click toggle to leveraged 2x ETF
  const activePlan =
    item.queriedRole === 'slave'
      ? item.tranchePlanSlave
      : useLeveragedPlan && item.pair.slaveSymbol
        ? item.tranchePlanSlave
        : item.tranchePlanMaster;

  const isActionable =
    item.semafor.status === 'BUY_TRANCHE_1' ||
    item.semafor.status === 'WAIT_RETEST' ||
    item.semafor.status === 'WATCH_APPROACHING';

  const explainerBox = (
    <div className="rounded-lg border border-gray-200/70 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/35 p-3 space-y-2">
      <div className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300">
        How to read Gaussian RSI &amp; Dip
      </div>
      <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-300">
        Maps today&apos;s RSI (or distance from the 200-week / 200-day SMA) onto a ~10-year bell curve to measure how statistically rare the current price move is — shown in standard deviations (<strong className="font-semibold text-gray-800 dark:text-gray-100">Z-Score σ</strong>) and historical percentile.
      </p>
      <ul className="space-y-1 text-[11.5px] leading-snug text-gray-600 dark:text-gray-300">
        <li className="flex items-start gap-1.5">
          <span className="mt-1 h-2 w-2 rounded-xs bg-emerald-500 shrink-0" />
          <span><strong className="font-semibold text-gray-900 dark:text-white">Green left tail (≤ −2.1σ · &lt;2%):</strong> Rare oversold dip zones (<strong className="font-semibold">T1 / T2 / T3</strong>) where staged entries have historically offered asymmetric upside.</span>
        </li>
        <li className="flex items-start gap-1.5">
          <span className="mt-1 h-2 w-2 rounded-xs bg-slate-400 shrink-0" />
          <span><strong className="font-semibold text-gray-900 dark:text-white">Center (−1σ to +1σ):</strong> Normal trading range — no statistical timing edge.</span>
        </li>
        <li className="flex items-start gap-1.5">
          <span className="mt-1 h-2 w-2 rounded-xs bg-rose-500 shrink-0" />
          <span><strong className="font-semibold text-gray-900 dark:text-white">Red right tail (≥ +2.0σ · &gt;98.5%):</strong> Stretched euphoria — elevated pullback risk (trim or hedge zone).</span>
        </li>
      </ul>
      <p className="text-[10.5px] text-gray-400 dark:text-gray-500 pt-1 border-t border-gray-200/60 dark:border-gray-700/60">
        Purely statistical price-timing model — completely separate from the fundamental PMP Score.
      </p>
    </div>
  );

  const signalAndTrancheBlock = (
    <div className="space-y-2.5">
      {/* Actionable summary line */}
      <div className="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 px-3 py-2">
        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-0.5">
          Current Signal
        </div>
        <p className="text-xs leading-relaxed text-gray-700 dark:text-gray-200">
          <strong className="font-semibold text-gray-900 dark:text-white">
            {item.semafor.actionSk}
          </strong>
          {item.masterTechnicals.weeklySma200 != null && (
            <span className="text-gray-500 dark:text-gray-400">
              {' '}· 200W SMA: ${item.masterTechnicals.weeklySma200.toFixed(2)} (
              {item.masterTechnicals.distWeeklySma200Pct != null &&
              item.masterTechnicals.distWeeklySma200Pct >= 0
                ? '+'
                : ''}
              {item.masterTechnicals.distWeeklySma200Pct?.toFixed(1)}%)
            </span>
          )}
        </p>
      </div>

      {/* Compact 3-Column Tranche Strip */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-gray-400 dark:text-gray-500 mb-1.5">
          <div className="flex items-center gap-1.5">
            <span
              className="font-bold uppercase tracking-wider"
              title={
                activePlan.instrumentSymbol !== ticker
                  ? `Entry levels shown for leveraged ETF ${activePlan.instrumentSymbol} (${item.pair.leverage}× daily target tracking ${ticker}), not ${ticker} share price.`
                  : undefined
              }
            >
              3-Tranche Plan ({activePlan.instrumentSymbol})
            </span>
            {hasSlaveOption && item.pair.slaveSymbol && (
              <div className="inline-flex rounded border border-gray-200 dark:border-gray-700 bg-gray-100/80 dark:bg-gray-800 p-0.5 text-[9.5px] font-semibold">
                <button
                  type="button"
                  onClick={() => setUseLeveragedPlan(false)}
                  className={`px-1.5 py-0.5 rounded-xs transition-colors ${!useLeveragedPlan ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}
                >
                  {item.pair.masterSymbol}
                </button>
                <button
                  type="button"
                  onClick={() => setUseLeveragedPlan(true)}
                  className={`px-1.5 py-0.5 rounded-xs transition-colors ${useLeveragedPlan ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-xs' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}
                >
                  {item.pair.slaveSymbol} {item.pair.leverage}×
                </button>
              </div>
            )}
          </div>
          <Link
            href={`/trading-ideas?ticker=${encodeURIComponent(ticker)}`}
            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Tranche Calculator</span>
            <ExternalLink size={10} />
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {activePlan.levels.map((lvl) => (
            <div
              key={lvl.trancheNumber}
              className="rounded-lg bg-gray-50 dark:bg-gray-800/50 px-2 py-2 border border-gray-200/70 dark:border-gray-700/60"
            >
              <div className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 whitespace-nowrap truncate">
                T{lvl.trancheNumber} <span className="hidden sm:inline">({lvl.weightPct}%) </span>· {lvl.shortLabel ?? (lvl.trancheNumber === 1 ? '50W' : lvl.trancheNumber === 2 ? 'Sup' : 'Deep Sup')}
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1 text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                <span className="whitespace-nowrap">${lvl.slaveEntryPrice.toFixed(2)}</span>
                <span className="text-[10px] font-normal text-gray-400 whitespace-nowrap">
                  {lvl.slaveDropFromCurrentPct.toFixed(0)}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <section
      aria-label="Gaussian RSI & Dip Timing"
      className="flex-1 flex flex-col justify-between rounded-xl border border-gray-200/80 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      {/* Top header */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">
              Gaussian RSI &amp; Dip Timing
            </h3>
            {!wide && (
              <button
                type="button"
                onClick={() => setShowInfo((v) => !v)}
                aria-expanded={showInfo}
                aria-label="How to read Gaussian RSI & Dip"
                title="How to read Gaussian RSI & Dip"
                className={`inline-flex items-center justify-center w-4 h-4 rounded-full transition-colors ${
                  showInfo
                    ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300'
                    : 'text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                <Info size={13} />
              </button>
            )}
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            10-year statistical extremes &amp; phased dip-buying model
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap shrink-0 ${badgeCls}`}
          >
            <span>{item.semafor.emoji}</span>
            <span>{SHORT_HEADLINE[item.semafor.status]}</span>
          </span>
          <Link
            href={`/trading-ideas?ticker=${encodeURIComponent(ticker)}`}
            title="Open in Trading Ideas & 3-Tranche Calculator"
            className="p-1 rounded-md text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            <ExternalLink size={13} />
          </Link>
        </div>
      </div>

      {!wide && showInfo && (
        <div className="mb-2.5">{explainerBox}</div>
      )}

      {wide ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start">
          {/* Left: Compact Gaussian Bell Curve (constrained ≤210px height) */}
          <div className="min-w-0">
            <GaussianBellCurveChart
              symbol={ticker}
              masterSymbol={item.pair.masterSymbol}
              distributions={item.gaussian}
              compact
            />
          </div>

          {/* Right: Signal + 3-Tranche Plan + Concise Explanation */}
          <div className="min-w-0 space-y-3">
            {signalAndTrancheBlock}
            {explainerBox}
          </div>
        </div>
      ) : (
        <div className="flex flex-col justify-between gap-2.5 flex-1">
          <GaussianBellCurveChart
            symbol={ticker}
            masterSymbol={item.pair.masterSymbol}
            distributions={item.gaussian}
            compact
          />
          {signalAndTrancheBlock}
        </div>
      )}
    </section>
  );
}

