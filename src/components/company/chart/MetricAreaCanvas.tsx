'use client';

import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Area,
  ReferenceLine,
  ReferenceDot,
  Brush,
  AreaChart,
} from 'recharts';
import { CHART_FONT } from '@/components/charts/chartTheme';
import {
  FWD_CONS,
  PE_FAIR,
  PE_LINE,
  fmtMetric,
  formatDailyXTick,
  formatXTick,
  type ChartPoint,
  type MetricDef,
  type MetricField,
  type MetricStats,
} from './priceChartMath';
import { MetricTooltip, ValuationLegendStrip } from './PriceChartPrimitives';
import type { PeHeadlineState } from './PriceChartToolbar';

export interface MetricAreaCanvasProps {
  ticker: string;
  metric: MetricField;
  activeMetric: MetricDef;
  metricStats: MetricStats;
  metricSeries: ChartPoint[];
  peEpoch: number;
  peDomain: [number, number];
  peYTicks: number[];
  pePeriodStart: number;
  peUseDayTicks: boolean;
  peHeadline: PeHeadlineState | null;
  fwdPeNow: number | null;
  fwdPeAsOf: string | null;
  narrow: boolean;
  fullscreen: boolean;
  reduceMotion: boolean;
  onBrushChange: (brush: { startIndex: number; endIndex: number }) => void;
}

/**
 * Dedicated Valuation Multiple & Fundamental TTM Area Canvas.
 * Uses crisp `stepAfter` transitions for SEC-reported fundamentals and
 * smooth `monotone` curves for daily-priced valuation multiples.
 */
export function MetricAreaCanvas({
  ticker,
  metric,
  activeMetric,
  metricStats,
  metricSeries,
  peEpoch,
  peDomain,
  peYTicks,
  pePeriodStart,
  peUseDayTicks,
  peHeadline,
  fwdPeNow,
  fwdPeAsOf,
  narrow,
  fullscreen,
  reduceMotion,
  onBrushChange,
}: MetricAreaCanvasProps) {
  const curveType = activeMetric.category === 'fundamental' ? 'stepAfter' : 'monotone';
  const chartHeight = fullscreen ? 560 : narrow ? 380 : 440;

  return (
    <>
      <ValuationLegendStrip
        activeMetric={activeMetric}
        stats={metricStats}
        currentValue={peHeadline?.peLive ?? null}
        avg1y={peHeadline?.avg1y ?? null}
        fwdPeNow={fwdPeNow}
      />
      <ResponsiveContainer width="100%" height={chartHeight}>
        <ComposedChart
          key={`pe-${ticker}-${metric}-${peEpoch}`}
          data={metricSeries}
          margin={{ top: 8, right: narrow ? 4 : 16, left: narrow ? 0 : 8, bottom: 4 }}
        >
          <defs>
            <linearGradient id="peAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={PE_LINE} stopOpacity={0.30} />
              <stop offset="100%" stopColor={PE_LINE} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
          <XAxis
            dataKey="date"
            scale="band"
            tickFormatter={peUseDayTicks ? formatDailyXTick : formatXTick}
            minTickGap={40}
            tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
            className="text-gray-500 dark:text-gray-400"
            tickLine={false}
            axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
          />
          <YAxis
            domain={peDomain}
            {...(peYTicks.length > 0 ? { ticks: peYTicks } : {})}
            orientation="right"
            tickFormatter={(v: number) => fmtMetric(v, activeMetric.unit, 0)}
            tick={{ fontSize: CHART_FONT.axis, fill: 'currentColor' }}
            className="text-gray-500 dark:text-gray-400"
            tickLine={false}
            axisLine={false}
            width={narrow ? 42 : 54}
          />
          <Tooltip content={<MetricTooltip metric={metric} stats={metricStats} />} isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="band"
            stroke="none"
            fill={PE_LINE}
            fillOpacity={0.08}
            isAnimationActive={false}
            connectNulls={false}
            dot={false}
            activeDot={false}
          />
          <Area
            type={curveType}
            dataKey={activeMetric.field}
            stroke={PE_LINE}
            strokeWidth={1.8}
            fill="url(#peAreaGrad)"
            isAnimationActive={false}
            connectNulls={false}
            dot={false}
          />
          <ReferenceLine
            y={metricStats.median}
            stroke={PE_FAIR}
            strokeDasharray="6 4"
            label={{
              value: `median ${fmtMetric(metricStats.median, activeMetric.unit)}`,
              position: 'insideTopLeft',
              fontSize: 10,
              fill: PE_FAIR,
            }}
          />
          {metric === 'peFwd' && fwdPeNow != null && metricSeries.length > 0 && (
            <ReferenceDot
              x={metricSeries[metricSeries.length - 1]!.date}
              y={fwdPeNow}
              r={4}
              fill={FWD_CONS}
              stroke="#fff"
              strokeWidth={1.5}
              label={{
                value: `${fmtMetric(fwdPeNow, '×')} cons.`,
                position: 'top',
                fontSize: 10,
                fill: FWD_CONS,
                fontWeight: 600,
              }}
              ifOverflow="extendDomain"
            />
          )}
          <Brush
            dataKey="date"
            height={26}
            stroke={PE_LINE}
            travellerWidth={8}
            startIndex={pePeriodStart}
            endIndex={Math.max(0, metricSeries.length - 1)}
            ariaLabel={`Select ${activeMetric.label} date range`}
            onChange={(b: { startIndex?: number; endIndex?: number } | null) => {
              if (b?.startIndex != null && b?.endIndex != null) {
                onBrushChange({ startIndex: b.startIndex, endIndex: b.endIndex });
              }
            }}
            tickFormatter={(v: unknown) =>
              typeof v === 'string' && v.includes('-')
                ? (peUseDayTicks ? formatDailyXTick(v) : formatXTick(v))
                : ''
            }
          >
            <AreaChart>
              <Area
                type={curveType}
                dataKey={activeMetric.field}
                stroke={PE_LINE}
                strokeWidth={1}
                fill={PE_LINE}
                fillOpacity={0.15}
                isAnimationActive={false}
                dot={false}
                activeDot={false}
              />
            </AreaChart>
          </Brush>
        </ComposedChart>
      </ResponsiveContainer>
      {peHeadline && peHeadline.peLive != null && (
        <div className="mt-1.5 text-[11px] text-gray-500 dark:text-gray-400 tabular-nums">
          {metric === 'peFwd' ? (
            <>
              NTM P/E (realized) = close ÷ next 4 quarters&apos; reported EPS
              {peHeadline.isConsensus && (
                <>
                  {' · now '}
                  <span className="font-semibold" style={{ color: FWD_CONS }}>
                    {fmtMetric(fwdPeNow!, '×')} consensus
                  </span>
                  {fwdPeAsOf && <> (Finnhub, {fwdPeAsOf})</>}
                </>
              )}
              {` · median ${fmtMetric(metricStats.median, activeMetric.unit)}`}
            </>
          ) : (
            <>
              {activeMetric.label} {fmtMetric(peHeadline.peLive, activeMetric.unit)} ={' '}
              {(metric === 'pe' || metric === 'ps' || metric === 'pb') && peHeadline.perShare != null
                ? `$${peHeadline.price.toFixed(2)} close ÷ $${peHeadline.perShare.toFixed(2)} ${
                    metric === 'pe' ? 'TTM EPS' : metric === 'ps' ? 'TTM rev/sh' : 'book/sh'
                  }`
                : activeMetric.formula}
              {peHeadline.avg1y != null && <> · 1Y avg {fmtMetric(peHeadline.avg1y, activeMetric.unit)}</>}
              {` · median ${fmtMetric(metricStats.median, activeMetric.unit)}`}
            </>
          )}
        </div>
      )}
    </>
  );
}
