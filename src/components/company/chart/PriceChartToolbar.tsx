'use client';

import React from 'react';
import { Ruler, TrendingUp, Eraser, Minus, Square, ArrowUpRight, Percent, Save, Check, CloudOff, Pencil, MoveRight, Type } from 'lucide-react';
import { event as gaEvent } from '@/lib/ga';
import type { DrawTool } from './ChartDrawTools';
import { formatFairDollar, formatFairStatus, type FairMethod } from '@/lib/valuation/fairValue';
import {
  METRICS,
  INDICATORS,
  TOOL_LABEL,
  FWD_CONS,
  FAIR_COLOR,
  PE_LINE,
  BM_LINE,
  fmtMetric,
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
  inds: Set<IndKey>;
  openMenu: 'metric' | 'overlays' | 'compare' | 'draw' | 'tools' | null;
  setOpenMenu: React.Dispatch<React.SetStateAction<'metric' | 'overlays' | 'compare' | 'draw' | 'tools' | null>>;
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
  inds,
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
          {peHeadline.premVsMedian != null && (
            <span
              className={`text-sm font-semibold ${(activeMetric.lowerIsBetter ? peHeadline.premVsMedian <= 0 : peHeadline.premVsMedian >= 0) ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
              title={`${activeMetric.label} vs its own median over the stored history — ${activeMetric.lowerIsBetter ? 'above median = more expensive than usual' : 'above median = richer yield than usual'}`}
            >
              {peHeadline.premVsMedian >= 0 ? '+' : ''}{peHeadline.premVsMedian.toFixed(1)}% vs median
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
        {/* Primary chart mode switcher: Price Candles vs Valuation Multiples (P/E, P/S, ...) */}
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
            title="Weekly candlestick price chart"
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              mode === 'price'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            Price
          </button>
          <div className="relative">
            <button
              type="button"
              disabled={!Object.keys(valStats).length}
              aria-pressed={mode === 'pe'}
              aria-haspopup="listbox"
              aria-expanded={openMenu === 'metric'}
              onClick={() => {
                if (mode !== 'pe') {
                  setOpenMenu(null);
                  animatedSet(() => { setMode('pe'); gaEvent('chart_mode', { mode: 'valuation', ticker }); });
                } else {
                  setOpenMenu((m) => (m === 'metric' ? null : 'metric'));
                }
              }}
              title={
                Object.keys(valStats).length
                  ? mode === 'pe'
                    ? 'Select valuation multiple (P/E, P/E NTM, P/S, P/B, EV/EBIT, FCF yield)'
                    : `View historical ${activeMetric.label} & valuation multiples`
                  : 'Valuation history not available'
              }
              className={`px-2.5 py-1 text-xs rounded-md transition-colors flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ${
                mode === 'pe'
                  ? 'bg-white dark:bg-gray-900 font-bold shadow-sm'
                  : 'font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
              style={mode === 'pe' ? { color: PE_LINE } : undefined}
            >
              <span>{activeMetric.label}</span>
              <span className="text-[9px] opacity-60">{openMenu === 'metric' ? '▴' : '▾'}</span>
            </button>
            {openMenu === 'metric' && (
              <div
                role="listbox"
                className="absolute left-0 top-full mt-1 z-50 min-w-[160px] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1"
              >
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Valuation Multiple
                </div>
                {METRICS.map((m) => {
                  const has = !!valStats[m.field];
                  const active = metric === m.field;
                  return (
                    <button
                      key={m.field}
                      type="button"
                      role="option"
                      aria-selected={active}
                      disabled={!has}
                      onClick={() => {
                        setOpenMenu(null);
                        animatedSet(() => { setMetric(m.field); gaEvent('chart_metric', { metric: m.field, ticker }); });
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
            )}
          </div>
        </div>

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
                  className="absolute left-0 top-full mt-1 z-50 min-w-[175px] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1"
                >
                  {INDICATORS.map((ind) => (
                    <button
                      key={ind.key}
                      type="button"
                      onClick={() => toggleInd(ind.key)}
                      title={
                        ind.key === 'volspike'
                          ? 'Highlight weeks with volume > 2× the 20-week average'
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
                className="absolute right-0 top-full mt-1 z-50 min-w-[175px] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xl py-1"
              >
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Compare Benchmark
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
              className={`flex-1 sm:flex-none px-1.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold rounded-md transition-colors text-center ${
                activePeriod === p.label
                  ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              {p.label}
            </button>
          ))}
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
