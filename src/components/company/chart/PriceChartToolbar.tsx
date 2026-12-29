'use client';

import React, { useState } from 'react';
import { Ruler, TrendingUp, Eraser, Minus, Square, ArrowUpRight, Percent, Save, Check, CloudOff, Pencil, MoveRight, Type, Download, Maximize2, Minimize2 } from 'lucide-react';
import { event as gaEvent } from '@/lib/ga';
import type { DrawTool } from './ChartDrawTools';
import { formatFairDollar, formatFairStatus, type FairMethod } from '@/lib/valuation/fairValue';
import {
  VALUATION_METRICS,
  FUNDAMENTAL_METRICS,
  DUAL_OVERLAY_FIELDS,
  METRIC_BY_KEY,
  INDICATORS,
  TOOL_LABEL,
  FWD_CONS,
  FAIR_COLOR,
  PE_LINE,
  BM_LINE,
  DUAL_COLOR,
  fmtMetric,
  formatDeltaVsMedian,
  type ChartStyle,
  type MetricDef,
  type MetricField,
  type MetricStats,
  type PeriodLabel,
  type IndKey,
  type ModeKey,
} from './priceChartMath';

export interface PeHeadlineState {
  peLive: number | null;
  chgPct: number | null;
  premVsMedian: number | null;
  eps: number | null;
  avg1y: number | null;
  price: number;
  date: string;
  perShare: number | null;
  isConsensus: boolean;
  lastRealized: number | null;
}

export interface PriceStatsState {
  last: number;
  date: string;
  headline: number;
  changePct: number;
  up: boolean;
}

export interface FairPremiumState {
  fair: number;
  bear: number | null;
  bull: number | null;
  method: FairMethod | null;
  undervalPct: number;
}

export interface PriceChartHeaderToolbarProps {
  ticker: string;
  mode: ModeKey;
  metric: MetricField;
  activeMetric: MetricDef;
  valStats: Partial<Record<MetricField, MetricStats>>;
  peHeadline: PeHeadlineState | null;
  fwdPeAsOf: string | null;
  stats: PriceStatsState | null;
  currentPrice?: number | null | undefined;
  currentChangePct?: number | null | undefined;
  changeLabel: string;
  activePeriod: PeriodLabel;
  periodChoices: { label: PeriodLabel; years: number }[];
  bmActive: boolean;
  bmSym: string | null;
  bmLabel: string;
  benchmarkChoices: { sym: string; label: string; title: string }[];
  peerCompareChoices?: { sym: string; label: string }[];
  inds: Set<IndKey>;
  chartStyle: ChartStyle;
  setChartStyle: React.Dispatch<React.SetStateAction<ChartStyle>>;
  useLog: boolean;
  setUseLog: React.Dispatch<React.SetStateAction<boolean>>;
  dualOverlay: MetricField | null;
  setDualOverlay: React.Dispatch<React.SetStateAction<MetricField | null>>;
  showDrawRail: boolean;
  setShowDrawRail: React.Dispatch<React.SetStateAction<boolean>>;
  fullscreen: boolean;
  setFullscreen: React.Dispatch<React.SetStateAction<boolean>>;
  onExportPng: () => void;
  openMenu: 'metric' | 'fundamentals' | 'overlays' | 'compare' | 'draw' | 'tools' | null;
  setOpenMenu: React.Dispatch<React.SetStateAction<'metric' | 'fundamentals' | 'overlays' | 'compare' | 'draw' | 'tools' | null>>;
  menuWrapRef: React.RefObject<HTMLDivElement | null>;
  drawTool: DrawTool;
  setDrawTool: React.Dispatch<React.SetStateAction<DrawTool>>;
  drawingsCount: number;
  drawDirty: boolean;
  drawSave: 'idle' | 'saving' | 'saved' | 'error';
  loggedIn: boolean;
  saveToAccount: () => void;
  fairPremium: FairPremiumState | null;
  fvInfoAnchor: 'top' | 'bottom' | null;
  toggleFvInfo: (anchor: 'top' | 'bottom') => void;
  animatedSet: (fn: () => void) => void;
  setMode: React.Dispatch<React.SetStateAction<ModeKey>>;
  setMetric: React.Dispatch<React.SetStateAction<MetricField>>;
  setPeriod: React.Dispatch<React.SetStateAction<PeriodLabel>>;
  setPeBrush: React.Dispatch<React.SetStateAction<{ startIndex: number; endIndex: number } | null>>;
  setPeEpoch: React.Dispatch<React.SetStateAction<number>>;
  setBmSym: React.Dispatch<React.SetStateAction<string | null>>;
  toggleInd: (k: IndKey) => void;
  /** When embedded right below AnalysisHero, omit duplicate price headline in price mode. */
  compactHeader?: boolean;
  /** Optional inline section title (icon + "Price History") rendered on the same row as the toolbar. */
  headerTitle?: React.ReactNode;
}

/** Price / valuation headline + overlays / tools / period controls for PriceCandlestickChart. */
export function PriceChartHeaderToolbar({
  ticker,
  compactHeader = false,
  headerTitle,
  mode,
  metric,
  activeMetric,
  valStats,
  peHeadline,
  fwdPeAsOf,
  stats,
  currentPrice,
  currentChangePct,
  changeLabel,
  activePeriod,
  periodChoices,
  bmActive,
  bmSym,
  bmLabel,
  benchmarkChoices,
  peerCompareChoices = [],
  inds,
  chartStyle,
  setChartStyle,
  useLog,
  setUseLog,
  dualOverlay,
  setDualOverlay,
  showDrawRail,
  setShowDrawRail,
  fullscreen,
  setFullscreen,
  onExportPng,
  openMenu,
  setOpenMenu,
  menuWrapRef,
  drawTool,
  setDrawTool,
  drawingsCount,
  drawDirty,
  drawSave,
  loggedIn,
  saveToAccount,
  fairPremium,
  fvInfoAnchor,
  toggleFvInfo,
  animatedSet,
  setMode,
  setMetric,
  setPeriod,
  setPeBrush,
  setPeEpoch,
  setBmSym,
  toggleInd,
}: PriceChartHeaderToolbarProps) {
  const [customCompare, setCustomCompare] = useState('');
  const metricStats = valStats[metric] ?? null;
  const headlineDelta =
    mode === 'pe' && peHeadline?.peLive != null && metricStats
      ? formatDeltaVsMedian(peHeadline.peLive, metricStats.median, activeMetric, 1)
      : null;
  const dualDef = dualOverlay ? METRIC_BY_KEY[dualOverlay] : null;
  const availableDualFields = DUAL_OVERLAY_FIELDS.filter((f) => !!valStats[f]);

  const submitCustomCompare = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customCompare.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');
    if (!cleaned || cleaned === ticker.toUpperCase()) return;
    setCustomCompare('');
    setOpenMenu(null);
    animatedSet(() => {
      setMode('price');
      setBmSym(cleaned);
      gaEvent('chart_compare', { symbol: cleaned, state: 'on', ticker });
    });
  };

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between ${compactHeader ? 'mb-1.5' : 'mb-3'} gap-2`}>
      {mode === 'pe' && peHeadline ? (
        <div key={metric} className="flex items-center gap-2.5 flex-wrap flex-1 min-w-0 pmp-fade-up">
          {headerTitle}
          <span className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {peHeadline.peLive != null ? fmtMetric(peHeadline.peLive, activeMetric.unit) : 'n/m'}
          </span>
          {peHeadline.isConsensus && (
            <span
              className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded"
              style={{ color: FWD_CONS, backgroundColor: 'rgba(217,119,6,0.12)' }}
              title={`Finnhub consensus forward P/E${fwdPeAsOf ? `, snapshot ${fwdPeAsOf}` : ''} — the realized series below uses earnings reported after each date`}
            >
              consensus
            </span>
          )}
          {headlineDelta && (
            <span
              className={`text-sm font-semibold tabular-nums ${headlineDelta.isBetter ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
              title={`${activeMetric.label} vs its own median over the stored history`}
            >
              {headlineDelta.text} vs median
            </span>
          )}
          {peHeadline.peLive == null && (
            <span className="text-xs text-gray-500 dark:text-gray-400">not meaningful</span>
          )}
        </div>
      ) : stats && (
        <div key="price" className="flex items-center gap-2.5 flex-wrap flex-1 min-w-0 pmp-fade-up">
          {headerTitle}
          {!compactHeader && (
            <>
              <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                ${stats.headline.toFixed(2)}
              </span>
              <span
                className={`text-sm font-semibold ${stats.up ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
              >
                {stats.changePct >= 0 ? '+' : ''}{stats.changePct.toFixed(2)}%{currentChangePct == null ? ` (${activePeriod})` : ` (${changeLabel})`}
              </span>
              {currentPrice != null && (
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  last candle ${stats.last.toFixed(2)} on {stats.date}
                </span>
              )}
            </>
          )}
          {!bmActive && fairPremium && (
            <button
              type="button"
              onClick={() => toggleFvInfo('top')}
              aria-expanded={fvInfoAnchor === 'top'}
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full tabular-nums transition-shadow hover:shadow-sm cursor-pointer ${
                Math.abs(fairPremium.undervalPct) < 1
                  ? 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                  : fairPremium.undervalPct > 0
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800'
                    : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800'
              }`}
              title="Click to see how Fair Value is calculated"
            >
              <span className="w-2.5 border-t-2 border-dashed" style={{ borderColor: FAIR_COLOR }} />
              <span>{formatFairStatus(fairPremium.undervalPct)}</span>
              <span className="font-medium opacity-75">· Fair {formatFairDollar(fairPremium.fair)}</span>
              <span className="text-[9px] opacity-70">{fvInfoAnchor === 'top' ? '▴' : '▾'}</span>
            </button>
          )}
        </div>
      )}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap sm:justify-end sm:ml-auto" ref={menuWrapRef}>
        {/* Primary chart mode switcher: Price Candles | Valuation Multiples | Fundamentals */}
        {(() => {
          const isValuationActive = mode === 'pe' && activeMetric.category === 'valuation';
          const isFundamentalActive = mode === 'pe' && activeMetric.category === 'fundamental';
          const hasAnyValuation = VALUATION_METRICS.some((m) => !!valStats[m.field]);
          const hasAnyFundamental = FUNDAMENTAL_METRICS.some((m) => !!valStats[m.field]);
          const firstValuation = VALUATION_METRICS.find((m) => !!valStats[m.field]) ?? VALUATION_METRICS[0]!;
          const valuationButtonLabel = isValuationActive ? activeMetric.label : firstValuation.label;
          const fundamentalButtonLabel = isFundamentalActive ? activeMetric.label : 'Margins & ROIC';
          const fundamentalGroups: Array<'Margins' | 'Returns' | 'Growth & Dilution'> = [
            'Margins',
            'Returns',
            'Growth & Dilution',
          ];

          return (
            <div
              role="group"
              aria-label="Chart view mode"
              className="flex items-center gap-0.5 bg-gray-100 dark:bg-gray-700/50 rounded-lg p-0.5"
            >
              <button
                type="button"
                aria-pressed={mode === 'price'}
                onClick={() => {
                  if (mode !== 'price') {
                    animatedSet(() => { setMode('price'); setOpenMenu(null); gaEvent('chart_mode', { mode: 'price', ticker }); });
                  }
                }}
                title="Price chart"
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  mode === 'price'
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                Price
              </button>

              {/* Valuation Multiples split-button: text switches to P/E (1 click), chevron always opens dropdown */}
              <div className="relative flex items-center">
                <div
                  className={`inline-flex items-center rounded-md transition-colors ${
                    isValuationActive
                      ? 'bg-white dark:bg-gray-900 shadow-sm'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={!hasAnyValuation}
                    aria-pressed={isValuationActive}
                    onClick={() => {
                      if (!isValuationActive) {
                        setOpenMenu(null);
                        animatedSet(() => {
                          if (activeMetric.category !== 'valuation') setMetric(firstValuation.field);
                          setMode('pe');
                          gaEvent('chart_mode', { mode: 'valuation', ticker });
                        });
                      } else {
                        setOpenMenu((m) => (m === 'metric' ? null : 'metric'));
                      }
                    }}
                    title={
                      hasAnyValuation
                        ? isValuationActive
                          ? 'Select valuation multiple (P/E, P/E NTM, P/S, P/B, EV/EBIT, FCF yield)'
                          : `Switch to ${valuationButtonLabel} chart (or click ▾ to choose multiple)`
                        : 'Valuation history not available'
                    }
                    className={`pl-2.5 pr-1 py-1 text-xs rounded-l-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      isValuationActive
                        ? 'font-bold'
                        : 'font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                    }`}
                    style={isValuationActive ? { color: PE_LINE } : undefined}
                  >
                    {valuationButtonLabel}
                  </button>
                  <button
                    type="button"
                    disabled={!hasAnyValuation}
                    aria-label="Choose valuation multiple"
                    aria-haspopup="listbox"
                    aria-expanded={openMenu === 'metric'}
                    onClick={() => setOpenMenu((m) => (m === 'metric' ? null : 'metric'))}
                    title="Choose valuation multiple (P/E, P/E NTM, P/S, P/B, EV/EBIT, FCF yield)"
                    className={`pr-2 pl-1 py-1 text-[10px] rounded-r-md transition-colors border-l border-gray-200/70 dark:border-gray-600/60 disabled:opacity-40 disabled:cursor-not-allowed ${
                      isValuationActive
                        ? 'opacity-80 hover:opacity-100'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100'
                    }`}
                    style={isValuationActive ? { color: PE_LINE } : undefined}
                  >
                    {openMenu === 'metric' ? '▴' : '▾'}
                  </button>
                </div>
                {openMenu === 'metric' && (
                  <div
                    role="listbox"
                    className="absolute left-0 top-full mt-1 z-50 min-w-[180px] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1"
                  >
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                      Valuation Multiple
                    </div>
                    {VALUATION_METRICS.map((m) => {
                      const has = !!valStats[m.field];
                      const active = mode === 'pe' && metric === m.field;
                      return (
                        <button
                          key={m.field}
                          type="button"
                          role="option"
                          aria-selected={active}
                          disabled={!has}
                          onClick={() => {
                            setOpenMenu(null);
                            animatedSet(() => {
                              setMetric(m.field);
                              setMode('pe');
                              gaEvent('chart_metric', { metric: m.field, ticker });
                            });
                          }}
                          title={has ? `${m.label} = ${m.formula}` : `${m.label} history not available`}
                          className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            active
                              ? 'text-gray-900 dark:text-white font-semibold'
                              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                          }`}
                        >
                          <span className="w-3 text-center">{active ? '✓' : ''}</span>
                          {m.label}
                        </button>
                      );
                    })}
                    {hasAnyFundamental && (
                      <div className="mt-1 pt-1 border-t border-gray-100 dark:border-gray-700">
                        <button
                          type="button"
                          onClick={() => setOpenMenu('fundamentals')}
                          className="flex items-center justify-between w-full px-3 py-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 transition-colors"
                        >
                          <span>Margins, ROIC &amp; ROE</span>
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Fundamentals dropdown (Margins, ROIC/ROE/ROA, Growth, SBC) */}
              {hasAnyFundamental && (
                <div className="relative">
                  <button
                    type="button"
                    aria-pressed={isFundamentalActive}
                    aria-haspopup="listbox"
                    aria-expanded={openMenu === 'fundamentals'}
                    onClick={() => {
                      setOpenMenu((m) => (m === 'fundamentals' ? null : 'fundamentals'));
                    }}
                    title="Plot historical Margins, ROIC, ROE, ROA, Revenue Growth & SBC"
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors flex items-center gap-1 whitespace-nowrap ${
                      isFundamentalActive
                        ? 'bg-white dark:bg-gray-900 font-bold shadow-sm'
                        : 'font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                    }`}
                    style={isFundamentalActive ? { color: PE_LINE } : undefined}
                  >
                    <span>{fundamentalButtonLabel}</span>
                    <span className="text-[9px] opacity-60">{openMenu === 'fundamentals' ? '▴' : '▾'}</span>
                  </button>
                  {openMenu === 'fundamentals' && (
                    <div
                      role="listbox"
                      className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1 z-50 min-w-[200px] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1"
                    >
                      {fundamentalGroups.map((grp, gi) => {
                        const items = FUNDAMENTAL_METRICS.filter((m) => m.group === grp);
                        return (
                          <div key={grp} className={gi > 0 ? 'mt-1 pt-1 border-t border-gray-100 dark:border-gray-700' : ''}>
                            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                              {grp}
                            </div>
                            {items.map((m) => {
                              const has = !!valStats[m.field];
                              const active = mode === 'pe' && metric === m.field;
                              return (
                                <button
                                  key={m.field}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  disabled={!has}
                                  onClick={() => {
                                    setOpenMenu(null);
                                    animatedSet(() => {
                                      setMetric(m.field);
                                      setMode('pe');
                                      gaEvent('chart_metric', { metric: m.field, ticker });
                                    });
                                  }}
                                  title={has ? `${m.label} = ${m.formula}` : `${m.label} history not available`}
                                  className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                    active
                                      ? 'text-gray-900 dark:text-white font-semibold'
                                      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                                  }`}
                                >
                                  <span className="w-3 text-center">{active ? '✓' : ''}</span>
                                  {m.label}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {mode === 'price' && (
          <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700/50 rounded-lg p-0.5">
            {!bmActive && (
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer select-none transition-colors ${
                  inds.has('fair')
                    ? 'bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
                title="Toggle Fair value blue line and green/red buy/sell zones"
              >
                <input
                  type="checkbox"
                  checked={inds.has('fair')}
                  onChange={() => toggleInd('fair')}
                  aria-label="Fair value"
                  className="h-3.5 w-3.5 rounded accent-blue-600 cursor-pointer"
                />
                <span className="w-2.5 border-t-2 border-dashed shrink-0" style={{ borderColor: FAIR_COLOR }} />
                <span>Fair value</span>
              </label>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'overlays' ? null : 'overlays'))}
                aria-haspopup="true"
                aria-expanded={openMenu === 'overlays'}
                title="Chart overlays — moving averages, Bollinger bands, 52-week range, RSI, MACD"
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
                  openMenu === 'overlays' || INDICATORS.some((i) => inds.has(i.key))
                    ? 'bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                {INDICATORS.some((i) => inds.has(i.key)) && (
                  <span className="flex items-center -space-x-0.5">
                    {INDICATORS.filter((i) => inds.has(i.key)).map((i) => (
                      <span key={i.key} className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: i.color }} />
                    ))}
                  </span>
                )}
                Overlays
                <span className="text-[9px] opacity-60">{openMenu === 'overlays' ? '▴' : '▾'}</span>
              </button>
              {openMenu === 'overlays' && (
                <div
                  role="menu"
                  className="absolute right-0 sm:right-0 sm:left-auto top-full mt-1 z-[120] min-w-[235px] max-w-[calc(100vw-1.5rem)] max-h-[55vh] sm:max-h-[75vh] overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1.5"
                >
                  {/* Chart Display Style: Candles | Line | Drawdown % */}
                  {!bmActive && (
                    <div className="px-2.5 pb-1.5 mb-1 border-b border-gray-100 dark:border-gray-700">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1">
                        Display Style
                      </div>
                      <div className="grid grid-cols-3 gap-1 bg-gray-100 dark:bg-gray-700/60 p-0.5 rounded-md">
                        {([
                          ['candles', 'Candles'],
                          ['area', 'Line'],
                          ['drawdown', 'Drawdown'],
                        ] as const).map(([st, lbl]) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              setChartStyle(st);
                              gaEvent('chart_style', { style: st, ticker });
                            }}
                            className={`px-1.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                              chartStyle === st
                                ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-xs'
                                : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Dual-Axis Overlay: Price + Valuation / Fundamental curve */}
                  {!bmActive && chartStyle !== 'drawdown' && availableDualFields.length > 0 && (
                    <div className="px-2.5 pb-1.5 mb-1 border-b border-gray-100 dark:border-gray-700">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                          2nd Axis Overlay
                        </span>
                        {dualOverlay && (
                          <button
                            type="button"
                            onClick={() => setDualOverlay(null)}
                            className="text-[10px] font-semibold text-rose-500 hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {availableDualFields.map((f) => {
                          const d = METRIC_BY_KEY[f];
                          const active = dualOverlay === f;
                          return (
                            <button
                              key={f}
                              type="button"
                              onClick={() => {
                                setDualOverlay(active ? null : f);
                                setOpenMenu(null);
                                gaEvent('chart_dual_overlay', { metric: active ? 'none' : f, ticker });
                              }}
                              className={`px-1.5 py-0.5 text-[10.5px] font-semibold rounded border transition-colors ${
                                active
                                  ? 'border-purple-400 bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300'
                                  : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-purple-300'
                              }`}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                    Indicators &amp; Events
                  </div>
                  {INDICATORS.map((ind) => (
                    <button
                      key={ind.key}
                      type="button"
                      onClick={() => toggleInd(ind.key)}
                      title={
                        ind.key === 'volspike'
                          ? 'Highlight weeks with volume > 2× the 20-week average'
                          : ind.key === 'events'
                            ? 'Show Earnings beat/miss (E) and Open-Market Insider (I) markers'
                            : undefined
                      }
                      className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 ${
                        inds.has(ind.key)
                          ? 'text-gray-900 dark:text-white font-semibold'
                          : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: inds.has(ind.key) ? ind.color : 'rgba(148,163,184,0.4)' }}
                      />
                      {ind.label}
                      {inds.has(ind.key) && <span className="ml-auto text-[10px]">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!bmActive && chartStyle !== 'drawdown' && (
              <button
                type="button"
                aria-pressed={useLog}
                onClick={() => { setUseLog((v) => !v); gaEvent('chart_log', { enabled: !useLog, ticker }); }}
                title="Toggle logarithmic price scale (ideal for multi-year compounders)"
                className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors ${
                  useLog
                    ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                Log
              </button>
            )}

            {!bmActive && chartStyle === 'drawdown' && (
              <button
                type="button"
                onClick={() => setChartStyle('candles')}
                title="Viewing Drawdown % from peak — click to return to candlesticks"
                className="px-2 py-1 text-[11px] font-bold rounded-md bg-white dark:bg-gray-900 text-rose-600 dark:text-rose-400 shadow-sm flex items-center gap-1"
              >
                <span>Drawdown</span>
                <span className="text-[10px] opacity-70">×</span>
              </button>
            )}

            {!bmActive && chartStyle !== 'drawdown' && dualDef && (
              <button
                type="button"
                onClick={() => setDualOverlay(null)}
                title={`2nd axis overlay: ${dualDef.label} — click to remove`}
                className="px-2 py-1 text-[11px] font-bold rounded-md bg-white dark:bg-gray-900 shadow-sm flex items-center gap-1"
                style={{ color: DUAL_COLOR }}
              >
                <span>+ {dualDef.label}</span>
                <span className="text-[10px] opacity-70">×</span>
              </button>
            )}

            {!bmActive && chartStyle !== 'drawdown' && (
              <button
                type="button"
                aria-pressed={showDrawRail}
                onClick={() => {
                  setShowDrawRail((v) => {
                    if (v) setDrawTool(null);
                    return !v;
                  });
                }}
                title={showDrawRail ? 'Hide drawing toolbar' : 'Show drawing tools (trendlines, Fibo, measure, notes)'}
                className={`${fullscreen || drawingsCount > 0 ? 'flex' : 'hidden sm:flex'} px-2 py-1 text-[11px] font-semibold rounded-md transition-colors items-center gap-1 ${
                  showDrawRail || drawTool
                    ? 'bg-white dark:bg-gray-900 text-violet-600 dark:text-violet-400 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                <Pencil size={12} />
                <span className="hidden md:inline">Draw</span>
                {drawingsCount > 0 && (
                  <span className="min-w-[14px] h-[14px] px-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold inline-flex items-center justify-center leading-none">
                    {drawingsCount}
                  </span>
                )}
              </button>
            )}

            {drawTool && !bmActive && (
              <button
                type="button"
                onClick={() => setDrawTool(null)}
                title="Active drawing tool — click to exit drawing mode"
                className="px-2 py-1 text-xs font-semibold rounded-md bg-white dark:bg-gray-900 shadow-sm text-violet-600 dark:text-violet-400 flex items-center gap-1"
              >
                <span>{TOOL_LABEL[drawTool] ?? 'Draw'}</span>
                <span className="text-[10px] opacity-70">×</span>
              </button>
            )}
            {(drawingsCount > 0 || drawSave === 'saved') && (
              <button
                type="button"
                onClick={saveToAccount}
                disabled={drawSave === 'saving'}
                title={loggedIn ? 'Save drawings to your account' : 'Sign in to save drawings to your account'}
                className={`px-2 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 disabled:opacity-50 ${
                  drawSave === 'saved'
                    ? 'bg-white dark:bg-gray-900 shadow-sm text-emerald-600 dark:text-emerald-400'
                    : drawDirty
                      ? 'bg-white dark:bg-gray-900 shadow-sm text-violet-600 dark:text-violet-400'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                {drawSave === 'saved' ? <Check size={12} /> : drawSave === 'error' ? <CloudOff size={12} /> : <Save size={12} />}
                <span>{drawSave === 'saving' ? 'Saving…' : drawSave === 'saved' ? 'Saved' : drawSave === 'error' ? 'Retry' : 'Save'}</span>
              </button>
            )}
          </div>
        )}

        {mode === 'price' && benchmarkChoices.length > 0 && (
          <div className="relative flex items-center bg-gray-100 dark:bg-gray-700/50 rounded-lg p-0.5">
            {bmSym ? (
              <>
                <button
                  type="button"
                  onClick={() => animatedSet(() => { setBmSym(null); gaEvent('chart_compare', { symbol: bmSym, state: 'off', ticker }); })}
                  title={`Comparing vs ${bmLabel} — click to exit comparison`}
                  className="px-2 py-1 text-xs font-semibold rounded-md bg-white dark:bg-gray-900 shadow-sm flex items-center gap-1"
                  style={{ color: BM_LINE }}
                >
                  <span>⇄ {bmLabel}</span>
                  <span className="text-[10px] opacity-70">×</span>
                </button>
                <button
                  type="button"
                  aria-label="Switch benchmark"
                  aria-haspopup="true"
                  aria-expanded={openMenu === 'compare'}
                  onClick={() => setOpenMenu((m) => (m === 'compare' ? null : 'compare'))}
                  className="px-1.5 py-1 text-[10px] text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100 rounded-md"
                >
                  {openMenu === 'compare' ? '▴' : '▾'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'compare' ? null : 'compare'))}
                aria-haspopup="true"
                aria-expanded={openMenu === 'compare'}
                title="Compare relative performance vs benchmark index"
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 ${
                  openMenu === 'compare'
                    ? 'bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                <span>Compare</span>
                <span className="text-[9px] opacity-60">{openMenu === 'compare' ? '▴' : '▾'}</span>
              </button>
            )}
            {openMenu === 'compare' && (
              <div
                role="menu"
                className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1 z-[120] min-w-[215px] max-w-[calc(100vw-2rem)] max-h-[55vh] sm:max-h-[75vh] overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1.5"
              >
                <form onSubmit={submitCustomCompare} className="px-2.5 pb-1.5 mb-1 border-b border-gray-100 dark:border-gray-700">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1">
                    Compare Any Ticker
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customCompare}
                      onChange={(e) => setCustomCompare(e.target.value)}
                      placeholder="e.g. GOOGL, NVDA"
                      aria-label="Compare with any ticker"
                      className="w-full min-w-0 px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white uppercase placeholder:normal-case focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 text-[11px] font-semibold rounded bg-blue-600 text-white hover:bg-blue-700 shrink-0"
                    >
                      Go
                    </button>
                  </div>
                </form>

                {peerCompareChoices.length > 0 && (
                  <div className="px-2.5 pb-1.5 mb-1 border-b border-gray-100 dark:border-gray-700">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1">
                      Peers
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {peerCompareChoices.map((p) => (
                        <button
                          key={p.sym}
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            animatedSet(() => { setMode('price'); setBmSym(p.sym); gaEvent('chart_compare', { symbol: p.sym, state: 'on', ticker }); });
                          }}
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors ${
                            bmSym === p.sym
                              ? 'border-sky-400 bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                              : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-sky-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Benchmarks
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    if (bmSym) animatedSet(() => { setBmSym(null); gaEvent('chart_compare', { symbol: bmSym, state: 'off', ticker }); });
                  }}
                  className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 ${
                    bmSym == null ? 'text-gray-900 dark:text-white font-semibold' : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  <span className="w-3 text-center">{bmSym == null ? '✓' : ''}</span>
                  None (candles only)
                </button>
                {benchmarkChoices.map((b) => (
                  <button
                    key={b.sym}
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      if (bmSym !== b.sym) {
                        animatedSet(() => { setMode('price'); setBmSym(b.sym); gaEvent('chart_compare', { symbol: b.sym, state: 'on', ticker }); });
                      }
                    }}
                    title={`${b.title} — relative performance rebased to range start`}
                    className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 ${
                      bmSym === b.sym ? 'text-gray-900 dark:text-white font-semibold' : 'text-gray-500 dark:text-gray-400'
                    }`}
                  >
                    <span className="w-3 text-center">{bmSym === b.sym ? '✓' : ''}</span>
                    {b.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center bg-gray-100 dark:bg-gray-700/50 rounded-lg p-0.5 gap-0.5 w-full sm:w-auto justify-between sm:justify-start">
          {periodChoices.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => animatedSet(() => { setPeriod(p.label); setPeBrush(null); setPeEpoch((e) => e + 1); gaEvent('chart_period', { period: p.label, ticker }); })}
              className={`flex-1 sm:flex-none px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-md transition-colors text-center ${
                activePeriod === p.label
                  ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Share PNG (desktop) + Fullscreen (mobile & desktop) quick buttons */}
        <div className="flex items-center gap-0.5 bg-gray-100 dark:bg-gray-700/50 rounded-lg p-0.5">
          <button
            type="button"
            onClick={onExportPng}
            aria-label="Export chart as PNG"
            title="Export high-resolution PNG share card"
            className="hidden sm:inline-flex p-1.5 rounded-md text-gray-500 dark:text-gray-400 hover:bg-white dark:hover:bg-gray-900 hover:text-gray-900 dark:hover:text-white transition-colors"
          >
            <Download size={13} />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen chart'}
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Expand chart fullscreen'}
            className="p-1.5 rounded-md text-gray-500 dark:text-gray-400 hover:bg-white dark:hover:bg-gray-900 hover:text-gray-900 dark:hover:text-white transition-colors"
          >
            {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ChartDrawingRailProps {
  ticker: string;
  drawTool: DrawTool;
  setDrawTool: (t: DrawTool) => void;
  drawingsCount: number;
  clearDrawings: () => void;
  disabled?: boolean;
}

const DRAW_TOOLS: Array<[DrawTool & string, string, React.ReactNode]> = [
  ['pen', 'Freehand pen (draw freely)', <Pencil key="p" size={14} />],
  ['measure', 'Measure move', <Ruler key="r" size={14} />],
  ['trend', 'Trendline', <TrendingUp key="t" size={14} />],
  ['ray', 'Ray', <ArrowUpRight key="a" size={14} />],
  ['arrow', 'Arrow callout', <MoveRight key="ar" size={14} />],
  ['hline', 'Horizontal price level', <Minus key="h" size={14} />],
  ['vline', 'Vertical date line', <Minus key="v" size={14} className="rotate-90" />],
  ['zone', 'Supply / demand zone', <Square key="z" size={14} />],
  ['fibo', 'Fib retracement', <Percent key="f" size={14} />],
  ['note', 'Text note', <Type key="n" size={14} />],
];

/**
 * Always-visible TradingView-style drawing rail for the Price History chart:
 * vertical icon strip on the left edge on desktop (sm+), compact horizontal
 * strip above the chart on mobile so users can draw with 1 click without
 * opening the Tools dropdown.
 */
export function ChartDrawingRail({
  ticker,
  drawTool,
  setDrawTool,
  drawingsCount,
  clearDrawings,
  disabled = false,
}: ChartDrawingRailProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div className="shrink-0 self-start sm:self-center max-w-full">
      {/* Mobile (<sm) compact toggle so 11 icons don't clip off-screen or eat vertical space */}
      <div className="flex sm:hidden items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
            mobileOpen || drawTool
              ? 'bg-violet-50 dark:bg-violet-950/40 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
              : 'bg-gray-50 dark:bg-gray-800/70 border-gray-200/80 dark:border-gray-700/60 text-gray-600 dark:text-gray-300'
          }`}
        >
          <Pencil size={12} />
          <span>{drawTool ? (TOOL_LABEL[drawTool] ?? 'Drawing') : 'Draw'}</span>
          {drawingsCount > 0 && (
            <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-violet-600 text-white text-[9px] font-bold inline-flex items-center justify-center leading-none">
              {drawingsCount}
            </span>
          )}
          <span className="text-[9px] opacity-60">{mobileOpen ? '▴' : '▾'}</span>
        </button>
        {drawingsCount > 0 && !mobileOpen && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => { setDrawTool(null); clearDrawings(); }}
            aria-label={`Clear drawings (${drawingsCount})`}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-gray-200/80 dark:border-gray-700/60 text-gray-500 hover:text-rose-600"
          >
            <Eraser size={12} />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Tool strip: wrapped cleanly on mobile when open, always-visible vertical rail on sm+ */}
      <div
        role="toolbar"
        aria-label="Chart drawing tools"
        className={`${mobileOpen ? 'mt-1.5 flex flex-wrap' : 'hidden'} sm:flex sm:flex-col items-center gap-1 sm:gap-0.5 p-1 rounded-lg bg-gray-50/90 dark:bg-gray-800/70 border border-gray-200/80 dark:border-gray-700/60`}
      >
        {DRAW_TOOLS.map(([k, label, icon]) => {
          const active = drawTool === k;
          return (
            <button
              key={k}
              type="button"
              disabled={disabled}
              aria-label={label}
              aria-pressed={active}
              title={active ? `${label} (active — click to exit)` : label}
              onClick={() => {
                setDrawTool(active ? null : k);
                gaEvent('chart_draw', { tool: k, ticker });
              }}
              className={`w-9 h-9 sm:w-7 sm:h-6 flex items-center justify-center rounded-md transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                active
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-white dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-gray-100'
              }`}
            >
              {icon}
            </button>
          );
        })}

        <div className="w-px h-5 sm:w-5 sm:h-px bg-gray-200 dark:bg-gray-700 mx-0.5 sm:my-0.5 shrink-0" />

        <button
          type="button"
          disabled={disabled || drawingsCount === 0}
          aria-label={drawingsCount ? `Clear drawings (${drawingsCount})` : 'Clear drawings'}
          title={drawingsCount ? `Clear drawings (${drawingsCount})` : 'No drawings to clear'}
          onClick={() => {
            setDrawTool(null);
            clearDrawings();
          }}
          className="relative w-9 h-9 sm:w-7 sm:h-6 flex items-center justify-center rounded-md text-gray-500 dark:text-gray-400 hover:bg-white dark:hover:bg-gray-700 hover:text-rose-600 dark:hover:text-rose-400 transition-colors shrink-0 disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Eraser size={14} />
          {drawingsCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center leading-none">
              {drawingsCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
