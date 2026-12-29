'use client';

import React, { useEffect, useImperativeHandle, useState } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Bar,
  Line,
  Cell,
  ReferenceLine,
  useXAxisScale,
  useYAxisScale,
  usePlotArea,
} from 'recharts';
import { CHART_FONT } from '@/components/charts/chartTheme';
import { event as gaEvent } from '@/lib/ga';
import type { NavDimension, NavNeighbor } from '@/lib/analysis/tickerNav';
import { formatFairDollar } from '@/lib/valuation/fairValue';
import {
  type ChartPoint,
  type ChartStyle,
  type MetricDef,
  type MetricField,
  type MetricStats,
  type IndKey,
  METRIC_BY_KEY,
  classifyValuationZone,
  fmtMetric,
  impliedPerShare,
  fmtVol,
  UP,
  DOWN,
  FWD_CONS,
  DUAL_COLOR,
  MA20,
  MA50,
  MA200,
  FAIR_COLOR,
  PE_FAIR,
  PE_LINE,
  VOL_SPIKE,
  BB_COLOR,
  RSI_COLOR,
  MACD_COLOR,
} from './priceChartMath';

interface LineLabelProps {
  index?: number | undefined;
  value?: string | number | boolean | null | undefined;
  x?: number | string | undefined;
  y?: number | string | undefined;
}

/** Compare-mode line-end tag rendered at the last valid data point. */
export function lineEndTag(text: string, color: string, endIdx: number, dy: number) {
  return function LineEndTag(props: LineLabelProps) {
    if (
      props.index !== endIdx ||
      props.value == null ||
      typeof props.x !== 'number' ||
      typeof props.y !== 'number'
    ) {
      return null;
    }
    return (
      <text
        x={props.x + 6}
        y={props.y + dy}
        fontSize={10}
        fontWeight={700}
        fill={color}
        stroke="none"
        style={{ pointerEvents: 'none' }}
      >
        {text}
      </text>
    );
  };
}

/** Custom candlestick + volume bar rendered via Recharts 3 axis/plot hooks. */
export function CandleShape({
  x,
  width,
  payload,
  volFrac,
  maxVolume,
  showVolSpike,
  fallbackDomain,
  fallbackPlotHeight,
}: {
  x?: number;
  width?: number;
  payload?: ChartPoint;
  volFrac: number;
  maxVolume: number;
  showVolSpike: boolean;
  fallbackDomain: [number, number];
  fallbackPlotHeight: number;
}) {
  const ys = useYAxisScale();
  const plot = usePlotArea();
  const d = payload;
  if (!d || x == null || width == null) return null;

  const top = plot?.y ?? 8;
  const plotHeight = plot?.height ?? fallbackPlotHeight;
  const [minY, maxY] = fallbackDomain;
  const range = maxY - minY;
  const getY = (val: number) => {
    if (ys) {
      const py = ys(val);
      if (typeof py === 'number' && Number.isFinite(py)) return py;
    }
    if (range === 0) return top + plotHeight / 2;
    return top + plotHeight * (1 - (val - minY) / range);
  };

  const cx = x + width / 2;
  const up = d.c >= d.o;
  const color = up ? UP : DOWN;

  const yHigh = getY(d.h);
  const yLow = getY(d.l);
  const yOpen = getY(d.o);
  const yClose = getY(d.c);
  const bodyTop = Math.min(yOpen, yClose);
  const bodyH = Math.max(1, Math.abs(yClose - yOpen));

  const volTop = top + plotHeight * (1 - volFrac);
  const yBottom = top + plotHeight;
  const vH = maxVolume > 0 ? ((d.v || 0) / maxVolume) * (yBottom - volTop) : 0;

  const bodyW = Math.max(1, Math.min(width * 0.7, 14));
  const spike = showVolSpike && d.volSpike;

  return (
    <g key={d.t}>
      <rect
        x={cx - bodyW / 2}
        y={yBottom - vH}
        width={bodyW}
        height={vH}
        fill={spike ? VOL_SPIKE : color}
        opacity={spike ? 0.55 : 0.18}
      />
      <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1} />
      <rect x={cx - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} />
    </g>
  );
}

/** Green (price <= fair) and red (price > fair) stepAfter zone fills. */
export function FairValueZoneLayer({ data }: { data: ChartPoint[] }) {
  const xs = useXAxisScale();
  const ys = useYAxisScale();
  if (!xs || !ys || data.length < 2) return null;

  const xOf = (date: string): number | null => {
    const px = xs(date, { position: 'middle' });
    return typeof px === 'number' && Number.isFinite(px) ? px : null;
  };
  const yOf = (v: number): number | null => {
    const py = ys(v);
    return typeof py === 'number' && Number.isFinite(py) ? py : null;
  };

  const buyParts: string[] = [];
  const sellParts: string[] = [];
  const pushPoly = (dest: string[], pts: [number, number][]) => {
    dest.push(`M${pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join('L')}Z`);
  };

  for (let i = 0; i < data.length - 1; i++) {
    const d0 = data[i]!;
    const d1 = data[i + 1]!;
    if (d0.fv == null || !(d0.fv > 0) || d1.fv == null || !(d1.fv > 0)) continue;
    const x0 = xOf(d0.date);
    const x1 = xOf(d1.date);
    const yFv = yOf(d0.fv);
    const y0 = yOf(d0.c);
    const y1 = yOf(d1.c);
    if (x0 == null || x1 == null || yFv == null || y0 == null || y1 == null) continue;

    const diff0 = d0.c - d0.fv;
    const diff1 = d1.c - d1.fv;
    if (diff0 <= 0 && diff1 <= 0) {
      pushPoly(buyParts, [[x0, yFv], [x0, y0], [x1, y1], [x1, yFv]]);
    } else if (diff0 >= 0 && diff1 >= 0) {
      pushPoly(sellParts, [[x0, yFv], [x0, y0], [x1, y1], [x1, yFv]]);
    } else {
      const frac = Math.abs(diff0) / (Math.abs(diff0) + Math.abs(diff1));
      const xMid = x0 + frac * (x1 - x0);
      pushPoly(diff0 < 0 ? buyParts : sellParts, [[x0, yFv], [x0, y0], [xMid, yFv]]);
      pushPoly(diff1 < 0 ? buyParts : sellParts, [[xMid, yFv], [x1, y1], [x1, yFv]]);
    }
  }

  return (
    <g style={{ pointerEvents: 'none' }} data-testid="fair-value-zones">
      {buyParts.length > 0 && <path d={buyParts.join('')} fill={UP} fillOpacity={0.14} stroke="none" />}
      {sellParts.length > 0 && <path d={sellParts.join('')} fill={DOWN} fillOpacity={0.12} stroke="none" />}
    </g>
  );
}

interface MetricTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  metric: MetricField;
  stats: MetricStats | null;
}

/** Valuation-metric view tooltip — shows multiple value, denominator, and median delta. */
export function MetricTooltip({ active, payload, metric, stats }: MetricTooltipProps) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const m: MetricDef = METRIC_BY_KEY[metric];
  const raw = p[m.field];
  const val = raw != null && (m.allowNegative || raw > 0) ? raw : null;
  const ps = val != null ? impliedPerShare(p, m.field) : null;

  const denomRows: { label: string; text: string }[] = [];
  if (val != null) {
    if (metric === 'pe' && ps != null) denomRows.push({ label: 'TTM EPS', text: `$${ps.toFixed(2)}` });
    if (metric === 'peFwd' && ps != null) denomRows.push({ label: 'NTM EPS', text: `$${ps.toFixed(2)} (realized)` });
    if (metric === 'ps' && ps != null) denomRows.push({ label: 'TTM rev/sh', text: `$${ps.toFixed(2)}` });
    if (metric === 'pb' && ps != null) denomRows.push({ label: 'Book/sh', text: `$${ps.toFixed(2)}` });
    if (metric === 'evEbit' && p.mcap != null) denomRows.push({ label: 'Mkt cap', text: `$${fmtVol(p.mcap)}` });
    if (metric === 'fcfYield' && p.mcap != null) denomRows.push({ label: 'TTM FCF', text: `$${fmtVol(val * p.mcap)}` });
  }
  const cons = metric === 'peFwd' && p.peCons != null && p.peCons > 0 ? p.peCons : null;
  const seriesLabel = m.seriesLabel ?? m.label;

  const betterVsMedian = val != null && stats
    ? (m.lowerIsBetter ? val <= stats.median : val >= stats.median)
    : null;

  const zoneKind = classifyValuationZone(val, stats, m);
  const valZone = zoneKind
    ? zoneKind === 'cheap'
      ? {
          text: `Undervalued zone (${m.lowerIsBetter ? '≤ P25' : '≥ P75'})`,
          cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
        }
      : zoneKind === 'rich'
        ? {
            text: `Overvalued zone (${m.lowerIsBetter ? '≥ P75' : '≤ P25'})`,
            cls: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
          }
        : {
            text: 'Fair zone (P25–P75)',
            cls: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
          }
    : null;

  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 shadow-lg text-xs min-w-[175px]">
      <div className="text-gray-500 dark:text-gray-400 mb-2 font-medium">
        {new Date(p.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
        {val != null ? (
          <>
            <span style={{ color: PE_LINE }}>{seriesLabel}</span>
            <span className="text-right font-semibold text-gray-900 dark:text-white">{fmtMetric(val, m.unit)}</span>
          </>
        ) : (
          <>
            <span className="text-gray-500 dark:text-gray-400">{seriesLabel}</span>
            <span className="text-right text-gray-400 dark:text-gray-500">n/m</span>
          </>
        )}
        {cons != null && (
          <>
            <span style={{ color: FWD_CONS }}>Consensus fwd P/E</span>
            <span className="text-right font-medium" style={{ color: FWD_CONS }}>{fmtMetric(cons, '×')}</span>
          </>
        )}
        {denomRows.map(r => (
          <React.Fragment key={r.label}>
            <span className="text-gray-500 dark:text-gray-400">{r.label}</span>
            <span className="text-right text-gray-700 dark:text-gray-300">{r.text}</span>
          </React.Fragment>
        ))}
        {val != null && stats && (
          <>
            <span className="text-gray-500 dark:text-gray-400">vs median</span>
            <span className="text-right" style={{ color: betterVsMedian ? UP : DOWN }}>
              {((val - stats.median) / Math.abs(stats.median)) * 100 >= 0 ? '+' : ''}
              {(((val - stats.median) / Math.abs(stats.median)) * 100).toFixed(0)}%
            </span>
          </>
        )}
      </div>
      {valZone && (
        <div className={`mt-2 text-center text-[10px] font-bold rounded px-2 py-0.5 ${valZone.cls}`}>
          {valZone.text}
        </div>
      )}
    </div>
  );
}

const NAV_ARROW_CLS =
  'inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-xs font-bold text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/60 hover:text-gray-800 dark:hover:text-gray-100 transition-colors';

/** Prev/next stepper for the in-chart ticker slider. */
export function ChartNavArrow({ direction, neighbor, navMode, fromTicker }: {
  direction: 'previous' | 'next';
  neighbor: NavNeighbor | null;
  navMode: NavDimension;
  fromTicker: string;
}) {
  const arrow = direction === 'previous' ? '←' : '→';
  const word = direction === 'previous' ? 'Previous' : 'Next';
  if (!neighbor) {
    return (
      <span className={`${NAV_ARROW_CLS} opacity-30 cursor-not-allowed`} aria-disabled="true" title={`No ${word.toLowerCase()} stock`}>
        <span aria-hidden="true">{arrow}</span>
      </span>
    );
  }
  return (
    <Link
      href={`/analysis/${neighbor.symbol}?nav=${navMode}`}
      scroll={false}
      prefetch
      title={`${word} stock${neighbor.name ? ` — ${neighbor.name}` : ''}`}
      aria-label={`${word} stock: ${neighbor.symbol}`}
      onClick={() => gaEvent('stock_navigator_click', { ticker_from: fromTicker, ticker_to: neighbor.symbol, dimension: navMode, direction, location: 'chart' })}
      className={NAV_ARROW_CLS}
    >
      {direction === 'previous'
        ? <><span aria-hidden="true">{arrow}</span><span>{neighbor.symbol}</span></>
        : <><span>{neighbor.symbol}</span><span aria-hidden="true">{arrow}</span></>}
    </Link>
  );
}

/** Labeled group of similar-ticker chips (cap peers / sector / industry). */
export function SimilarChips({ label, dim, items, from }: {
  label: string;
  dim: NavDimension;
  items: NavNeighbor[];
  from: string;
}) {
  if (!items.length) return null;
  return (
    <span className="flex items-center gap-0.5 flex-wrap min-w-0">
      <span className="font-semibold text-gray-400 dark:text-gray-500 mr-0.5 shrink-0">{label}:</span>
      {items.map((n) => (
        <Link
          key={n.symbol}
          href={`/analysis/${n.symbol}?nav=${dim}`}
          scroll={false}
          prefetch
          title={n.name ?? n.symbol}
          onClick={() => gaEvent('stock_navigator_click', { ticker_from: from, ticker_to: n.symbol, dimension: dim, direction: 'similar', location: 'chart' })}
          className="px-1 py-0.5 rounded font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors"
        >
          {n.symbol}
        </Link>
      ))}
    </span>
  );
}

export interface PriceReadoutStripHandle {
  setHoverIndex: (idx: number | null) => void;
}

/** TradingView-style OHLC / benchmark / indicator readout strip above the plot. */
export const PriceReadoutStrip = React.forwardRef<
  PriceReadoutStripHandle,
  {
    data?: ChartPoint[] | undefined;
    hd: ChartPoint | undefined;
    ticker: string;
    bmActive: boolean;
    bmLabel: string;
    inds: Set<IndKey>;
    medianPe: number | null;
    chartStyle?: ChartStyle;
    isCloseOnly?: boolean;
    dualDef?: MetricDef | null;
    onOpenPe?: (() => void) | undefined;
  }
>(function PriceReadoutStrip({
  data,
  hd,
  ticker,
  bmActive,
  bmLabel,
  inds,
  medianPe,
  chartStyle = 'candles',
  isCloseOnly = false,
  dualDef = null,
  onOpenPe,
}, ref) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [data, ticker]);

  useImperativeHandle(
    ref,
    () => ({
      setHoverIndex: (idx) => setHoverIdx((prev) => (prev === idx ? prev : idx)),
    }),
    [],
  );

  const isHovering = hoverIdx != null && data?.[hoverIdx] != null;
  const activeIdx = isHovering ? hoverIdx! : (data ? data.length - 1 : -1);
  const point = (isHovering ? data?.[hoverIdx!] : undefined) ?? hd;
  if (!point) return null;
  const prevClose = isCloseOnly && data && activeIdx > 0 ? data[activeIdx - 1]!.c : point.o;
  const up = point.c >= prevClose;
  const chg = prevClose > 0 ? ((point.c - prevClose) / prevClose) * 100 : 0;

  return (
    <div
      className={`mb-1 flex ${isHovering ? 'flex-wrap' : 'flex-nowrap overflow-x-auto whitespace-nowrap'} sm:flex-nowrap items-center gap-x-2 gap-y-0.5 sm:overflow-x-auto sm:whitespace-nowrap text-[11px] tabular-nums text-gray-500 dark:text-gray-400 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
    >
      <span
        className={`font-medium transition-colors ${
          isHovering
            ? 'px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
            : 'text-gray-600 dark:text-gray-300'
        }`}
      >
        {new Date(point.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
      </span>
      {bmActive ? (
        <span className="flex items-center gap-x-2.5 border-l border-gray-200 dark:border-gray-700 pl-2">
          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: (point.chgPct ?? 0) >= 0 ? UP : DOWN }}>
            <span className="w-2.5 border-t-2" style={{ borderColor: (point.chgPct ?? 0) >= 0 ? UP : DOWN }} />
            {ticker} {(point.chgPct ?? 0) >= 0 ? '+' : ''}{(point.chgPct ?? 0).toFixed(1)}%
          </span>
          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: '#0ea5e9' }}>
            <span className="w-2.5 border-t-2" style={{ borderColor: '#0ea5e9' }} />
            {bmLabel} {(point.bmPct ?? 0) >= 0 ? '+' : ''}{(point.bmPct ?? 0).toFixed(1)}%
          </span>
          {point.chgPct != null && point.bmPct != null && (
            <span className="text-gray-600 dark:text-gray-300 font-medium">
              Δ {(point.chgPct - point.bmPct) >= 0 ? '+' : ''}{(point.chgPct - point.bmPct).toFixed(1)}pp
            </span>
          )}
        </span>
      ) : chartStyle === 'drawdown' ? (
        <span className="flex items-center gap-x-2.5 border-l border-gray-200 dark:border-gray-700 pl-2">
          <span className="font-semibold text-rose-600 dark:text-rose-400">
            Drawdown {(point.ddPct ?? 0).toFixed(1)}%
          </span>
          <span className="text-gray-600 dark:text-gray-300">
            Close <b className="font-semibold text-gray-900 dark:text-white">${point.c.toFixed(2)}</b>
          </span>
          {point.ddPeak != null && point.ddPeak > 0 && (
            <span className="text-gray-500 dark:text-gray-400">
              Peak ${point.ddPeak.toFixed(2)}
            </span>
          )}
        </span>
      ) : (
        <>
          {isCloseOnly ? (
            <span className="flex items-center gap-x-2 border-l border-gray-200 dark:border-gray-700 pl-2">
              <span>
                <span className="text-gray-400 dark:text-gray-500 mr-1">Close</span>
                <b className="font-semibold" style={{ color: up ? UP : DOWN }}>
                  ${point.c.toFixed(2)} ({chg >= 0 ? '+' : ''}{chg.toFixed(2)}%)
                </b>
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-x-2 border-l border-gray-200 dark:border-gray-700 pl-2">
              <span className={isHovering ? 'inline' : 'hidden sm:inline'}><span className="text-gray-400 dark:text-gray-500 mr-0.5">O</span><span className="text-gray-800 dark:text-gray-200 font-medium">${point.o.toFixed(2)}</span></span>
              <span className={isHovering ? 'inline' : 'hidden sm:inline'}><span className="text-gray-400 dark:text-gray-500 mr-0.5">H</span><span className="text-gray-800 dark:text-gray-200 font-medium">${point.h.toFixed(2)}</span></span>
              <span className={isHovering ? 'inline' : 'hidden sm:inline'}><span className="text-gray-400 dark:text-gray-500 mr-0.5">L</span><span className="text-gray-800 dark:text-gray-200 font-medium">${point.l.toFixed(2)}</span></span>
              <span>
                <span className={`${isHovering ? 'inline' : 'hidden sm:inline'} text-gray-400 dark:text-gray-500 mr-0.5`}>C</span>
                <b className="font-semibold" style={{ color: up ? UP : DOWN }}>${point.c.toFixed(2)} ({chg >= 0 ? '+' : ''}{chg.toFixed(2)}%)</b>
              </span>
            </span>
          )}
          {point.v > 0 && (
            <span className={`${isHovering ? 'inline' : 'hidden sm:inline'} border-l border-gray-200 dark:border-gray-700 pl-2`}>
              <span className="text-gray-500 dark:text-gray-400 mr-0.5">Vol</span>
              <span className="text-gray-700 dark:text-gray-300 font-medium">{fmtVol(point.v)}</span>
              {point.volSpike ? ' ⚡' : ''}
            </span>
          )}
          {dualDef && point.dualVal != null && (
            <span className="border-l border-gray-200 dark:border-gray-700 pl-2 font-semibold" style={{ color: DUAL_COLOR }}>
              {dualDef.label} {fmtMetric(point.dualVal, dualDef.unit)}
            </span>
          )}
          {point.pe != null && point.pe > 0 && (
            onOpenPe ? (
              <button
                type="button"
                onClick={onOpenPe}
                title="Switch to P/E history chart"
                className="border-l border-gray-200 dark:border-gray-700 pl-2 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
              >
                <span className="text-gray-400 dark:text-gray-500 mr-0.5">P/E</span>
                <span className="text-gray-800 dark:text-gray-200 font-medium">{point.pe.toFixed(1)}×</span>
                {medianPe != null && medianPe !== 0 && (
                  <span style={{ color: point.pe >= medianPe ? DOWN : UP }}>
                    {' '}({((point.pe - medianPe) / medianPe) * 100 >= 0 ? '+' : ''}{(((point.pe - medianPe) / medianPe) * 100).toFixed(0)}% vs med)
                  </span>
                )}
              </button>
            ) : (
              <span className="border-l border-gray-200 dark:border-gray-700 pl-2">
                <span className="text-gray-400 dark:text-gray-500 mr-0.5">P/E</span>
                <span className="text-gray-800 dark:text-gray-200 font-medium">{point.pe.toFixed(1)}×</span>
                {medianPe != null && medianPe !== 0 && (
                  <span style={{ color: point.pe >= medianPe ? DOWN : UP }}>
                    {' '}({((point.pe - medianPe) / medianPe) * 100 >= 0 ? '+' : ''}{(((point.pe - medianPe) / medianPe) * 100).toFixed(0)}% vs med)
                  </span>
                )}
              </span>
            )
          )}
          {(inds.has('ma20') || inds.has('ma50') || inds.has('ma200') || inds.has('bb') || (inds.has('fair') && point.fv != null)) && (
            <span className="flex items-center gap-x-2 border-l border-gray-200 dark:border-gray-700 pl-2">
              {inds.has('ma20') && point.sma20 != null && (
                <span className="inline-flex items-center gap-1 font-medium" style={{ color: MA20 }}>
                  <span className="w-2 border-t-2" style={{ borderColor: MA20 }} />
                  MA20 ${point.sma20.toFixed(2)}
                </span>
              )}
              {inds.has('ma50') && point.sma50 != null && (
                <span className="inline-flex items-center gap-1 font-medium" style={{ color: MA50 }}>
                  <span className="w-2 border-t-2" style={{ borderColor: MA50 }} />
                  MA50 ${point.sma50.toFixed(2)}
                </span>
              )}
              {inds.has('ma200') && point.sma200 != null && (
                <span className="inline-flex items-center gap-1 font-medium" style={{ color: MA200 }}>
                  <span className="w-2 border-t-2" style={{ borderColor: MA200 }} />
                  MA200 ${point.sma200.toFixed(2)}
                </span>
              )}
              {inds.has('bb') && point.bbLo != null && point.bbUp != null && (
                <span className="inline-flex items-center gap-1" style={{ color: BB_COLOR }}>
                  <span className="w-2 border-t border-dashed" style={{ borderColor: BB_COLOR }} />
                  BB ${point.bbLo.toFixed(0)}–${point.bbUp.toFixed(0)}
                </span>
              )}
              {inds.has('fair') && point.fv != null && (
                <span className="inline-flex items-center gap-1 font-medium" style={{ color: FAIR_COLOR }}>
                  <span className="w-2.5 border-t-2 border-dashed" style={{ borderColor: FAIR_COLOR }} />
                  Fair {formatFairDollar(point.fv)}
                  {point.fvBear != null && point.fvBull != null && ` (${formatFairDollar(point.fvBear)}–${formatFairDollar(point.fvBull)})`}
                  {(() => {
                    const uv = ((point.fv - point.c) / point.fv) * 100;
                    return (
                      <span style={{ color: uv >= 0 ? UP : DOWN }}>
                        {' '}({Math.abs(uv) < 1 ? 'fair' : uv > 0 ? `${uv.toFixed(0)}% under` : `${Math.abs(uv).toFixed(0)}% over`})
                      </span>
                    );
                  })()}
                </span>
              )}
              {inds.has('fair') && point.fvChanged && <span style={{ color: FAIR_COLOR }}>↑ earnings update</span>}
            </span>
          )}
        </>
      )}
    </div>
  );
});

/** Inline legend strip above the valuation-multiple chart so line, median, IQR band, and consensus dot are self-explanatory. */
export function ValuationLegendStrip({
  activeMetric,
  stats,
  currentValue,
  avg1y,
  fwdPeNow,
}: {
  activeMetric: MetricDef;
  stats: MetricStats;
  currentValue: number | null;
  avg1y: number | null;
  fwdPeNow: number | null;
}) {
  const seriesLabel = activeMetric.seriesLabel ?? activeMetric.label;
  return (
    <div className="mb-1 flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
      <span className="inline-flex items-center gap-1.5">
        <span className="w-3 border-t-2" style={{ borderColor: PE_LINE }} />
        <span className="font-semibold text-gray-800 dark:text-gray-200">{seriesLabel}</span>
        {currentValue != null && (
          <span className="font-semibold" style={{ color: PE_LINE }}>
            {fmtMetric(currentValue, activeMetric.unit)}
          </span>
        )}
        {(() => {
          const z = classifyValuationZone(currentValue, stats, activeMetric);
          if (!z) return null;
          const badge = z === 'cheap'
            ? { label: 'Undervalued zone', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' }
            : z === 'rich'
              ? { label: 'Overvalued zone', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' }
              : { label: 'Fair zone', cls: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' };
          return (
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${badge.cls}`}>
              {badge.label}
            </span>
          );
        })()}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-3 border-t-2 border-dashed" style={{ borderColor: PE_FAIR }} />
        <span>
          Median <b className="font-semibold text-gray-700 dark:text-gray-200">{fmtMetric(stats.median, activeMetric.unit)}</b>
        </span>
      </span>
      {activeMetric.category === 'valuation' ? (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-sm inline-block bg-emerald-500/25 border border-emerald-500/50" />
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Undervalued ({activeMetric.lowerIsBetter ? `≤ ${fmtMetric(stats.p25, activeMetric.unit)}` : `≥ ${fmtMetric(stats.p75, activeMetric.unit)}`})
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-sm inline-block bg-rose-500/20 border border-rose-500/50" />
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              Overvalued ({activeMetric.lowerIsBetter ? `≥ ${fmtMetric(stats.p75, activeMetric.unit)}` : `≤ ${fmtMetric(stats.p25, activeMetric.unit)}`})
            </span>
          </span>
        </>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2.5 rounded-sm inline-block" style={{ backgroundColor: PE_LINE, opacity: 0.16, border: `1px solid ${PE_LINE}44` }} />
          <span>
            Typical (25th–75th): {fmtMetric(stats.p25, activeMetric.unit)}–{fmtMetric(stats.p75, activeMetric.unit)}
          </span>
        </span>
      )}
      {avg1y != null && (
        <span className="border-l border-gray-200 dark:border-gray-700 pl-2.5">
          1Y avg <b className="font-medium text-gray-700 dark:text-gray-200">{fmtMetric(avg1y, activeMetric.unit)}</b>
        </span>
      )}
      {activeMetric.field === 'peFwd' && fwdPeNow != null && (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: FWD_CONS }} />
          <span className="font-semibold" style={{ color: FWD_CONS }}>
            Consensus {fmtMetric(fwdPeNow, '×')}
          </span>
        </span>
      )}
    </div>
  );
}

/** Synchronized RSI(14) and MACD(12,26,9) panes under the price chart. */
export function PriceOscillatorPanes({
  data,
  narrow,
  showRsi,
  showMacd,
}: {
  data: ChartPoint[];
  narrow: boolean;
  showRsi: boolean;
  showMacd: boolean;
}) {
  const lastRsi = showRsi ? [...data].reverse().find((d) => d.rsi14 != null)?.rsi14 ?? null : null;
  const lastMacdPt = showMacd ? [...data].reverse().find((d) => d.macdL != null) ?? null : null;

  return (
    <>
      {showRsi && (
        <div className="relative mt-1 pt-1 border-t border-gray-100 dark:border-gray-800">
          <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex items-center gap-2 text-[10px] tabular-nums">
            <span className="font-semibold text-gray-500 dark:text-gray-400">RSI (14)</span>
            {lastRsi != null && (
              <span
                className="font-semibold"
                style={{ color: lastRsi >= 70 ? DOWN : lastRsi <= 30 ? UP : RSI_COLOR }}
              >
                {lastRsi.toFixed(1)}
                {lastRsi >= 70 ? ' Overbought' : lastRsi <= 30 ? ' Oversold' : ''}
              </span>
            )}
          </div>
          <ResponsiveContainer width="100%" height={80}>
            <ComposedChart data={data} syncId="pmp-price" margin={{ top: 14, right: narrow ? 4 : 16, left: narrow ? 0 : 8, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
              <XAxis dataKey="date" scale="band" hide />
              <YAxis domain={[0, 100]} orientation="right" ticks={[30, 50, 70]}
                tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
                className="text-gray-500 dark:text-gray-500" tickLine={false} axisLine={false}
                width={narrow ? 44 : 56} />
              <Tooltip content={() => null} cursor={{ stroke: 'rgba(148,163,184,0.4)' }} isAnimationActive={false} />
              <ReferenceLine y={70} stroke={DOWN} strokeDasharray="3 3" strokeOpacity={0.5} />
              <ReferenceLine y={50} stroke="rgba(148,163,184,0.35)" strokeDasharray="3 3" />
              <ReferenceLine y={30} stroke={UP} strokeDasharray="3 3" strokeOpacity={0.5} />
              <Line type="monotone" dataKey="rsi14" name="RSI 14" stroke={RSI_COLOR} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      {showMacd && (
        <div className="relative mt-1 pt-1 border-t border-gray-100 dark:border-gray-800">
          <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex items-center gap-2 text-[10px] tabular-nums">
            <span className="font-semibold text-gray-500 dark:text-gray-400">MACD (12, 26, 9)</span>
            {lastMacdPt?.macdL != null && (
              <span className="font-medium" style={{ color: MACD_COLOR }}>
                {lastMacdPt.macdL.toFixed(2)}
              </span>
            )}
            {lastMacdPt?.macdS != null && (
              <span className="font-medium" style={{ color: '#f59e0b' }}>
                Sig {lastMacdPt.macdS.toFixed(2)}
              </span>
            )}
            {lastMacdPt?.macdH != null && (
              <span className="font-medium" style={{ color: lastMacdPt.macdH >= 0 ? UP : DOWN }}>
                Hist {lastMacdPt.macdH >= 0 ? '+' : ''}{lastMacdPt.macdH.toFixed(2)}
              </span>
            )}
          </div>
          <ResponsiveContainer width="100%" height={80}>
            <ComposedChart data={data} syncId="pmp-price" margin={{ top: 14, right: narrow ? 4 : 16, left: narrow ? 0 : 8, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
              <XAxis dataKey="date" scale="band" hide />
              <YAxis orientation="right" tickFormatter={(v: number) => v.toFixed(1)}
                tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
                className="text-gray-500 dark:text-gray-500" tickLine={false} axisLine={false}
                width={narrow ? 44 : 56} />
              <Tooltip content={() => null} cursor={{ stroke: 'rgba(148,163,184,0.4)' }} isAnimationActive={false} />
              <ReferenceLine y={0} stroke="rgba(148,163,184,0.4)" />
              <Bar dataKey="macdH" isAnimationActive={false}>
                {data.map((d, i) => (
                  <Cell key={i} fill={(d.macdH ?? 0) >= 0 ? UP : DOWN} fillOpacity={0.45} />
                ))}
              </Bar>
              <Line type="monotone" dataKey="macdL" name="MACD" stroke={MACD_COLOR} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
              <Line type="monotone" dataKey="macdS" name="Signal" stroke="#f59e0b" strokeWidth={1.2} dot={false} isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}
