'use client';

import React, { useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Bar,
  Line,
  Area,
  ReferenceLine,
} from 'recharts';
import { CHART_FONT } from '@/components/charts/chartTheme';
import { ChartDrawLayer, type Drawing, type DrawTool } from './ChartDrawTools';
import { ChartEventMarkers } from './ChartEventMarkers';
import {
  UP,
  DOWN,
  MA20,
  MA50,
  MA200,
  FAIR_COLOR,
  REF52,
  BM_LINE,
  BB_COLOR,
  DUAL_COLOR,
  fmtMetric,
  formatDailyXTick,
  formatPriceTick,
  formatXTick,
  niceTicks,
  type ChartEventBundle,
  type ChartPoint,
  type ChartStyle,
  type IndKey,
  type MetricDef,
  type PeriodLabel,
} from './priceChartMath';
import {
  CandleShape,
  FairValueZoneLayer,
  PriceOscillatorPanes,
  PriceReadoutStrip,
  lineEndTag,
  type PriceReadoutStripHandle,
} from './PriceChartPrimitives';
import { ChartDrawingRail, type PriceStatsState } from './PriceChartToolbar';

export interface PriceCandleCanvasProps {
  ticker: string;
  data: ChartPoint[];
  stats: PriceStatsState | null;
  activePeriod: PeriodLabel;
  useDaily: boolean;
  chartStyle: ChartStyle;
  useLog: boolean;
  bmActive: boolean;
  bmLabel: string;
  cmpEndIdx: { tk: number; bm: number };
  inds: Set<IndKey>;
  medianPe: number | null;
  hiLo52: { hi: number; lo: number } | null;
  dualDef: MetricDef | null;
  events: ChartEventBundle | null;
  yDomain: [number, number];
  yTicks: number[];
  volFrac: number;
  maxVolume: number;
  narrow: boolean;
  compactHeader: boolean;
  fullscreen: boolean;
  showDrawRail: boolean;
  drawTool: DrawTool;
  setDrawTool: React.Dispatch<React.SetStateAction<DrawTool>>;
  drawings: Drawing[];
  addDrawing: (d: Drawing) => void;
  updateDrawing: (idx: number, d: Drawing) => void;
  deleteDrawing: (idx: number) => void;
  clearDrawings: () => void;
  readoutRef: React.RefObject<PriceReadoutStripHandle | null>;
  onOpenPe?: (() => void) | undefined;
}

/**
 * Dedicated Price Mode Canvas:
 * - Candles | Line/Area | Drawdown %
 * - Optional Log Y-scale
 * - Optional Dual-Axis Overlay (Price + P/E / ROIC / Margin on left Y-axis)
 * - Earnings ("E") & Insider ("I") event markers
 * - Collapsible Drawing Rail + ChartDrawLayer
 * - Benchmark comparison (ETF or any stock ticker) + RSI/MACD panes
 */
export function PriceCandleCanvas({
  ticker,
  data,
  stats,
  activePeriod,
  useDaily,
  chartStyle,
  useLog,
  bmActive,
  bmLabel,
  cmpEndIdx,
  inds,
  medianPe,
  hiLo52,
  dualDef,
  events,
  yDomain,
  yTicks,
  volFrac,
  maxVolume,
  narrow,
  compactHeader,
  fullscreen,
  showDrawRail,
  drawTool,
  setDrawTool,
  drawings,
  addDrawing,
  updateDrawing,
  deleteDrawing,
  clearDrawings,
  readoutRef,
  onOpenPe,
}: PriceCandleCanvasProps) {
  const isCloseOnly = useMemo(
    () => data.length > 1 && data.filter((d) => d.h === d.l && d.o === d.c).length / data.length > 0.9,
    [data],
  );
  const isDrawdown = !bmActive && chartStyle === 'drawdown';
  // On narrow mobile screens (non-fullscreen), 150–260+ weekly candles squash into 1px slivers;
  // switch automatically to a crisp Area curve for 3Y/5Y/All while keeping candles on 3M/6M/1Y, fullscreen & desktop.
  const autoLineOnMobile = narrow && !fullscreen && data.length > 140;
  const isArea = !bmActive && (chartStyle === 'area' || (chartStyle === 'candles' && (isCloseOnly || autoLineOnMobile)));
  const isCandles = !bmActive && chartStyle === 'candles' && !isCloseOnly && !autoLineOnMobile;
  const effectiveLog = useLog && !bmActive && !isDrawdown && yDomain[0] > 0;
  const chartHeight = fullscreen ? 540 : narrow ? 235 : compactHeader ? 355 : 420;
  const showVolSpike = inds.has('volspike');
  const dualActive = !bmActive && !isDrawdown && dualDef != null && data.some((d) => d.dualVal != null);

  const ddDomain = useMemo((): [number, number] => {
    if (!isDrawdown) return [-50, 0];
    let minDd = 0;
    for (const d of data) {
      if (d.ddPct != null && d.ddPct < minDd) minDd = d.ddPct;
    }
    const floor = Math.min(-5, Math.floor((minDd * 1.12) / 5) * 5);
    return [floor, 0];
  }, [isDrawdown, data]);

  const ddTicks = useMemo(
    () => (isDrawdown ? niceTicks(ddDomain[0], 0, 5) : []),
    [isDrawdown, ddDomain],
  );

  const dualDomain = useMemo((): [number, number] => {
    if (!dualActive) return [0, 1];
    const vals = data
      .map((d) => d.dualVal)
      .filter((v): v is number => v != null && Number.isFinite(v));
    if (!vals.length) return [0, 1];
    const mn = Math.min(...vals);
    const mx = Math.max(...vals);
    const span = Math.max(mx - mn, dualDef?.unit === '%' ? 0.04 : 2);
    const lo = mn >= 0 ? Math.max(0, mn - span * 0.15) : mn - span * 0.15;
    const hi = mx + span * 0.15;
    return [lo, hi];
  }, [dualActive, data, dualDef]);

  const effectiveDomain: [number, number] = isDrawdown
    ? ddDomain
    : effectiveLog
      ? [Math.max(0.01, yDomain[0]), Math.max(0.02, yDomain[1])]
      : yDomain;

  const renderCandleShape = useCallback(
    (props: { x?: number; width?: number; payload?: ChartPoint; index?: number }) => (
      <CandleShape
        key={props.payload?.t ?? props.index}
        {...(props.x !== undefined ? { x: props.x } : {})}
        {...(props.width !== undefined ? { width: props.width } : {})}
        {...(props.payload !== undefined ? { payload: props.payload } : {})}
        volFrac={volFrac}
        maxVolume={maxVolume}
        showVolSpike={showVolSpike}
        fallbackDomain={effectiveDomain}
        fallbackPlotHeight={chartHeight - 6 - 34}
      />
    ),
    [volFrac, maxVolume, showVolSpike, effectiveDomain, chartHeight],
  );

  const renderFairDot = useCallback((props: { cx?: number; cy?: number; payload?: ChartPoint }) => {
    const { cx, cy, payload } = props;
    if (cx == null || cy == null || !payload?.fvChanged || payload?.fv == null) {
      return <g key={payload?.t ?? cx ?? 0} />;
    }
    return (
      <circle
        key={payload.t}
        cx={cx}
        cy={cy}
        r={3.2}
        fill={FAIR_COLOR}
        stroke="#fff"
        strokeWidth={1.2}
      />
    );
  }, []);

  const lineUp = (stats?.changePct ?? 0) >= 0;
  const areaStroke = lineUp ? UP : DOWN;

  return (
    <>
      <PriceReadoutStrip
        ref={readoutRef}
        data={data}
        hd={data[data.length - 1]}
        ticker={ticker}
        bmActive={bmActive}
        bmLabel={bmLabel}
        inds={inds}
        medianPe={medianPe}
        chartStyle={chartStyle}
        isCloseOnly={isCloseOnly}
        dualDef={dualActive ? dualDef : null}
        onOpenPe={onOpenPe}
      />
      <div className="flex flex-col sm:flex-row items-stretch gap-1.5">
        {!bmActive && !isDrawdown && showDrawRail && (
          <ChartDrawingRail
            ticker={ticker}
            drawTool={drawTool}
            setDrawTool={setDrawTool}
            drawingsCount={drawings.length}
            clearDrawings={clearDrawings}
          />
        )}
        <div className="flex-1 min-w-0 -mx-3 sm:mx-0">
          <ResponsiveContainer width="100%" height={chartHeight}>
            <ComposedChart
              data={data}
              syncId="pmp-price"
              margin={{ top: 6, right: narrow ? 2 : 16, left: dualActive ? 2 : narrow ? 2 : 8, bottom: 4 }}
              onMouseMove={(s: { activeTooltipIndex?: unknown }) =>
                readoutRef.current?.setHoverIndex(typeof s?.activeTooltipIndex === 'number' ? s.activeTooltipIndex : null)
              }
              onMouseLeave={() => readoutRef.current?.setHoverIndex(null)}
            >
              <defs>
                <linearGradient id="pmpPriceAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={areaStroke} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={areaStroke} stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="pmpDrawdownGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={DOWN} stopOpacity={0.06} />
                  <stop offset="100%" stopColor={DOWN} stopOpacity={0.32} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
              <XAxis
                dataKey="date"
                scale="band"
                tickFormatter={
                  useDaily && (activePeriod === '3M' || activePeriod === '6M' || activePeriod === 'YTD')
                    ? formatDailyXTick
                    : formatXTick
                }
                minTickGap={useDaily ? 72 : 40}
                tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
                className="text-gray-500 dark:text-gray-400"
                tickLine={false}
                axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
              />
              <YAxis
                scale={effectiveLog ? 'log' : 'auto'}
                allowDataOverflow={effectiveLog}
                domain={effectiveDomain}
                {...(!effectiveLog && (isDrawdown ? ddTicks : yTicks).length > 0
                  ? { ticks: isDrawdown ? ddTicks : yTicks }
                  : {})}
                orientation="right"
                tickFormatter={
                  bmActive
                    ? (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%`
                    : isDrawdown
                      ? (v: number) => `${v.toFixed(0)}%`
                      : formatPriceTick
                }
                tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
                className="text-gray-500 dark:text-gray-400"
                tickLine={false}
                axisLine={false}
                width={narrow ? 46 : 64}
              />
              {dualActive && dualDef && (
                <YAxis
                  yAxisId="dual"
                  orientation="left"
                  domain={dualDomain}
                  tickFormatter={(v: number) => fmtMetric(v, dualDef.unit, 0)}
                  tick={{ fontSize: CHART_FONT.axis, fill: DUAL_COLOR }}
                  tickLine={false}
                  axisLine={false}
                  width={narrow ? 42 : 50}
                />
              )}
              <Tooltip
                content={() => null}
                cursor={{ fill: 'rgba(148,163,184,0.08)', stroke: 'rgba(100,116,139,0.35)', strokeDasharray: '3 3' }}
                isAnimationActive={false}
              />

              {(bmActive || isDrawdown) && (
                <ReferenceLine y={0} stroke="rgba(148,163,184,0.45)" strokeDasharray="3 3" />
              )}

              {!bmActive && !isDrawdown && stats && (
                <ReferenceLine
                  y={stats.headline}
                  stroke={stats.up ? UP : DOWN}
                  strokeDasharray="2 3"
                  strokeOpacity={0.5}
                  label={(props: { viewBox?: { x?: number; y?: number; width?: number } }) => {
                    const vb = props.viewBox;
                    if (!vb || typeof vb.x !== 'number' || typeof vb.y !== 'number' || typeof vb.width !== 'number') return null;
                    const text = `$${stats.headline.toFixed(2)}`;
                    const pillW = narrow
                      ? Math.max(42, text.length * 5.2 + 6)
                      : Math.max(48, text.length * 6.0 + 10);
                    const px = vb.x + vb.width + (narrow ? 2 : 4);
                    const py = Math.max(2, vb.y - 9);
                    const color = stats.up ? UP : DOWN;
                    return (
                      <g style={{ pointerEvents: 'none' }}>
                        <rect x={px} y={py} width={pillW} height={18} rx={4} fill={color} />
                        <text
                          x={px + pillW / 2}
                          y={py + 12.5}
                          textAnchor="middle"
                          fontSize={narrow ? 9.5 : 10}
                          fontWeight={700}
                          fill="#ffffff"
                        >
                          {text}
                        </text>
                      </g>
                    );
                  }}
                />
              )}

              {!bmActive && !isDrawdown && inds.has('fair') && <FairValueZoneLayer data={data} />}

              {isCandles && (
                <Bar dataKey="c" isAnimationActive={false} shape={renderCandleShape} />
              )}

              {isArea && (
                <Area
                  type="monotone"
                  dataKey="c"
                  stroke={areaStroke}
                  strokeWidth={2}
                  fill="url(#pmpPriceAreaGrad)"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {isDrawdown && (
                <Area
                  type="monotone"
                  dataKey="ddPct"
                  stroke={DOWN}
                  strokeWidth={1.8}
                  fill="url(#pmpDrawdownGrad)"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {!bmActive && !isDrawdown && inds.has('ma20') && (
                <Line type="monotone" dataKey="sma20" stroke={MA20} strokeWidth={1.5} dot={false} isAnimationActive={false} />
              )}
              {!bmActive && !isDrawdown && inds.has('ma50') && (
                <Line type="monotone" dataKey="sma50" stroke={MA50} strokeWidth={2} dot={false} isAnimationActive={false} />
              )}
              {!bmActive && !isDrawdown && inds.has('ma200') && (
                <Line type="monotone" dataKey="sma200" stroke={MA200} strokeWidth={1.5} dot={false} isAnimationActive={false} />
              )}
              {!bmActive && !isDrawdown && inds.has('bb') && (
                <>
                  <Line type="monotone" dataKey="bbUp" stroke={BB_COLOR} strokeWidth={1} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="bbLo" stroke={BB_COLOR} strokeWidth={1} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                </>
              )}

              {dualActive && dualDef && (
                <Line
                  yAxisId="dual"
                  type={dualDef.category === 'fundamental' ? 'stepAfter' : 'monotone'}
                  dataKey="dualVal"
                  stroke={DUAL_COLOR}
                  strokeWidth={1.8}
                  strokeOpacity={0.9}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              )}

              {bmActive && (
                <>
                  <Area
                    type="monotone"
                    dataKey="bandG"
                    stroke="none"
                    fill={UP}
                    fillOpacity={0.14}
                    isAnimationActive={false}
                    connectNulls={false}
                    dot={false}
                    activeDot={false}
                    legendType="none"
                  />
                  <Area
                    type="monotone"
                    dataKey="bandR"
                    stroke="none"
                    fill={DOWN}
                    fillOpacity={0.12}
                    isAnimationActive={false}
                    connectNulls={false}
                    dot={false}
                    activeDot={false}
                    legendType="none"
                  />
                  <Line
                    type="monotone"
                    dataKey="bmPct"
                    stroke={BM_LINE}
                    strokeWidth={1.8}
                    dot={false}
                    activeDot={{ r: 3, fill: BM_LINE, stroke: 'none' }}
                    connectNulls
                    isAnimationActive={false}
                    label={lineEndTag(bmLabel, BM_LINE, cmpEndIdx.bm, 3)}
                  />
                  <Line
                    type="monotone"
                    dataKey="chgUp"
                    stroke={UP}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 3, fill: UP, stroke: 'none' }}
                    connectNulls={false}
                    isAnimationActive={false}
                    label={lineEndTag(ticker, UP, cmpEndIdx.tk, 3)}
                  />
                  <Line
                    type="monotone"
                    dataKey="chgDn"
                    stroke={DOWN}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 3, fill: DOWN, stroke: 'none' }}
                    connectNulls={false}
                    isAnimationActive={false}
                    label={lineEndTag(ticker, DOWN, cmpEndIdx.tk, 3)}
                  />
                </>
              )}

              {!bmActive && !isDrawdown && inds.has('fair') && (
                <Line
                  type="stepAfter"
                  dataKey="fv"
                  stroke={FAIR_COLOR}
                  strokeWidth={2}
                  strokeDasharray="6 3"
                  dot={renderFairDot}
                  activeDot={{ r: 3.5, fill: FAIR_COLOR, stroke: '#fff', strokeWidth: 1.5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}

              {!bmActive && !isDrawdown && inds.has('w52') && hiLo52 && (
                <>
                  <ReferenceLine
                    y={hiLo52.hi}
                    stroke={REF52}
                    strokeDasharray="4 4"
                    label={{ value: `52W hi $${hiLo52.hi.toFixed(0)}`, position: 'insideTopRight', fontSize: 10, fill: REF52 }}
                  />
                  <ReferenceLine
                    y={hiLo52.lo}
                    stroke={REF52}
                    strokeDasharray="4 4"
                    label={{ value: `52W lo $${hiLo52.lo.toFixed(0)}`, position: 'insideBottomRight', fontSize: 10, fill: REF52 }}
                  />
                </>
              )}

              {!bmActive && inds.has('events') && events && (
                <ChartEventMarkers data={data} events={events} />
              )}

              {!bmActive && !isDrawdown && (showDrawRail || drawings.length > 0) && (
                <ChartDrawLayer
                  tool={drawTool}
                  drawings={drawings}
                  onAdd={addDrawing}
                  onUpdate={updateDrawing}
                  onDelete={deleteDrawing}
                  dates={data.map((d) => d.date)}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
          {!bmActive && !isDrawdown && (inds.has('rsi') || inds.has('macd')) && (
            <PriceOscillatorPanes
              data={data}
              narrow={narrow}
              showRsi={inds.has('rsi')}
              showMacd={inds.has('macd')}
            />
          )}
        </div>
      </div>
    </>
  );
}
