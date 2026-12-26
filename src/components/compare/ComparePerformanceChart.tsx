'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { CompareColorChip, useComparePalette } from './ComparePaletteContext';

interface RawCandle {
  t: number;
  c: number;
  pe?: number | null;
  ps?: number | null;
  evEbit?: number | null;
  fcfYield?: number | null;
}

interface ComparePerformanceChartProps {
  symbolA: string;
  symbolB: string;
  nameA: string;
  nameB: string;
}

type PeriodKey = '3M' | '6M' | 'YTD' | '1Y' | '3Y' | '5Y' | 'ALL';
type ChartMode = 'perf' | 'pe' | 'ps' | 'evEbit' | 'fcfYield';

const PERIODS: PeriodKey[] = ['3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'ALL'];
const HORIZON_STRIP: Array<{ key: Exclude<PeriodKey, 'ALL'>; label: string }> = [
  { key: '3M', label: '3M' },
  { key: '6M', label: '6M' },
  { key: 'YTD', label: 'YTD' },
  { key: '1Y', label: '1Y' },
  { key: '3Y', label: '3Y' },
  { key: '5Y', label: '5Y' },
];

const MS_DAY = 24 * 60 * 60 * 1000;

function cutoffForPeriod(period: PeriodKey, latestTs: number): number {
  if (period === 'ALL') return 0;
  if (period === 'YTD') {
    const d = new Date(latestTs);
    return Date.UTC(d.getUTCFullYear(), 0, 1);
  }
  const days =
    period === '3M' ? 91
      : period === '6M' ? 182
        : period === '1Y' ? 365
          : period === '3Y' ? 365 * 3
            : 365 * 5;
  return latestTs - days * MS_DAY;
}

function fmtDateShort(ts: number, showYear: boolean): string {
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', showYear
    ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtDateFull(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const n = Math.abs(v) < 0.05 ? 0 : v;
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function fmtDollarGrowth(retPct: number | null): string | null {
  if (retPct == null || !Number.isFinite(retPct)) return null;
  const val = Math.max(0, 10000 * (1 + retPct / 100));
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

function weekKey(ts: number): number {
  const d = new Date(ts);
  const day = d.getUTCDay();
  const diffToMon = (day + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon);
}

function computeReturnPct(candles: RawCandle[], period: Exclude<PeriodKey, 'ALL'>): number | null {
  if (candles.length < 2) return null;
  const last = candles[candles.length - 1]!;
  if (!last.c || last.c <= 0) return null;
  const cutoff = cutoffForPeriod(period, last.t);
  if (candles[0]!.t > cutoff + 45 * MS_DAY) return null;
  const base = candles.find((c) => c.t >= cutoff && c.c > 0);
  if (!base || base.t === last.t || base.c <= 0) return null;
  return ((last.c - base.c) / base.c) * 100;
}

export function ComparePerformanceChart({
  symbolA,
  symbolB,
  nameA,
  nameB,
}: ComparePerformanceChartProps) {
  const { colorA, colorB } = useComparePalette();
  const [candlesA, setCandlesA] = useState<RawCandle[]>([]);
  const [candlesB, setCandlesB] = useState<RawCandle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>('1Y');
  const [mode, setMode] = useState<ChartMode>('perf');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);

    Promise.all([
      fetch(`/api/analysis/${encodeURIComponent(symbolA)}/candles`, { signal: controller.signal }).then((r) =>
        r.ok ? r.json() : null
      ),
      fetch(`/api/analysis/${encodeURIComponent(symbolB)}/candles`, { signal: controller.signal }).then((r) =>
        r.ok ? r.json() : null
      ),
    ])
      .then(([dataA, dataB]) => {
        if (controller.signal.aborted) return;
        const listA: RawCandle[] = Array.isArray(dataA?.candles) ? dataA.candles : [];
        const listB: RawCandle[] = Array.isArray(dataB?.candles) ? dataB.candles : [];
        setCandlesA(listA);
        setCandlesB(listB);
        if (listA.length === 0 && listB.length === 0) setError(true);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [symbolA, symbolB]);

  const hasPeData = useMemo(
    () => candlesA.some((c) => c.pe != null && c.pe > 0) && candlesB.some((c) => c.pe != null && c.pe > 0),
    [candlesA, candlesB]
  );
  const hasPsData = useMemo(
    () => candlesA.some((c) => c.ps != null && c.ps > 0) && candlesB.some((c) => c.ps != null && c.ps > 0),
    [candlesA, candlesB]
  );
  const hasEvEbitData = useMemo(
    () => candlesA.some((c) => c.evEbit != null && c.evEbit > 0) && candlesB.some((c) => c.evEbit != null && c.evEbit > 0),
    [candlesA, candlesB]
  );
  const hasFcfYieldData = useMemo(
    () => candlesA.some((c) => c.fcfYield != null) && candlesB.some((c) => c.fcfYield != null),
    [candlesA, candlesB]
  );

  const { series, latestA, latestB, showYear } = useMemo(() => {
    const mapA = new Map<number, RawCandle>();
    const mapB = new Map<number, RawCandle>();
    for (const c of candlesA) mapA.set(weekKey(c.t), c);
    for (const c of candlesB) mapB.set(weekKey(c.t), c);

    const sharedWeeks = Array.from(mapA.keys())
      .filter((wk) => mapB.has(wk))
      .sort((x, y) => x - y);

    if (sharedWeeks.length === 0) {
      return { series: [], latestA: null as number | null, latestB: null as number | null, showYear: true };
    }

    const latestTs = sharedWeeks[sharedWeeks.length - 1]!;
    const cutoff = cutoffForPeriod(period, latestTs);
    const filteredWeeks = sharedWeeks.filter((wk) => wk >= cutoff);
    const activeWeeks = filteredWeeks.length >= 2 ? filteredWeeks : sharedWeeks.slice(-2);

    const firstA = mapA.get(activeWeeks[0]!)!;
    const firstB = mapB.get(activeWeeks[0]!)!;
    const baseA = firstA.c;
    const baseB = firstB.c;

    const pts = activeWeeks.map((wk) => {
      const a = mapA.get(wk)!;
      const b = mapB.get(wk)!;

      let valA: number | null = null;
      let valB: number | null = null;

      if (mode === 'perf') {
        valA = baseA > 0 ? Number((((a.c - baseA) / baseA) * 100).toFixed(2)) : null;
        valB = baseB > 0 ? Number((((b.c - baseB) / baseB) * 100).toFixed(2)) : null;
      } else if (mode === 'pe') {
        valA = a.pe != null && a.pe > 0 && a.pe < 250 ? Number(a.pe.toFixed(2)) : null;
        valB = b.pe != null && b.pe > 0 && b.pe < 250 ? Number(b.pe.toFixed(2)) : null;
      } else if (mode === 'ps') {
        valA = a.ps != null && a.ps > 0 && a.ps < 150 ? Number(a.ps.toFixed(2)) : null;
        valB = b.ps != null && b.ps > 0 && b.ps < 150 ? Number(b.ps.toFixed(2)) : null;
      } else if (mode === 'evEbit') {
        valA = a.evEbit != null && a.evEbit > 0 && a.evEbit < 250 ? Number(a.evEbit.toFixed(2)) : null;
        valB = b.evEbit != null && b.evEbit > 0 && b.evEbit < 250 ? Number(b.evEbit.toFixed(2)) : null;
      } else {
        valA = a.fcfYield != null && a.fcfYield > -0.5 && a.fcfYield < 0.5 ? Number((a.fcfYield * 100).toFixed(2)) : null;
        valB = b.fcfYield != null && b.fcfYield > -0.5 && b.fcfYield < 0.5 ? Number((b.fcfYield * 100).toFixed(2)) : null;
      }

      return {
        t: wk,
        valA,
        valB,
        priceA: a.c,
        priceB: b.c,
      };
    });

    const lastWithA = [...pts].reverse().find((p) => p.valA != null)?.valA ?? null;
    const lastWithB = [...pts].reverse().find((p) => p.valB != null)?.valB ?? null;
    const spanDays = (activeWeeks[activeWeeks.length - 1]! - activeWeeks[0]!) / MS_DAY;

    return {
      series: pts,
      latestA: lastWithA,
      latestB: lastWithB,
      showYear: spanDays > 300,
    };
  }, [candlesA, candlesB, period, mode]);

  const horizons = useMemo(
    () =>
      HORIZON_STRIP.map((h) => ({
        ...h,
        retA: computeReturnPct(candlesA, h.key),
        retB: computeReturnPct(candlesB, h.key),
      })),
    [candlesA, candlesB]
  );

  const spread = latestA != null && latestB != null ? latestA - latestB : null;
  const growth10kA = mode === 'perf' ? fmtDollarGrowth(latestA) : null;
  const growth10kB = mode === 'perf' ? fmtDollarGrowth(latestB) : null;

  const formatMetricVal = (v: number | null) => {
    if (v == null) return '—';
    if (mode === 'perf') return fmtSignedPct(v);
    if (mode === 'fcfYield') return `${v.toFixed(1)}%`;
    return `${v.toFixed(1)}×`;
  };

  const titleLabel =
    mode === 'perf'
      ? `Stock Performance (${period})`
      : mode === 'pe'
        ? `Historical P/E Multiple (${period})`
        : mode === 'ps'
          ? `Historical P/S Multiple (${period})`
          : mode === 'evEbit'
            ? `Historical EV/EBIT (${period})`
            : `Historical FCF Yield (${period})`;

  return (
    <section
      aria-label={`Price performance comparison chart: ${symbolA} vs ${symbolB}`}
      className="h-full flex flex-col justify-between rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5"
    >
      <div>
        {/* Header: Title + Mode Switch + Period Pills */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 mb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {titleLabel}
              </h2>
              {spread != null && mode === 'perf' && (
                <span
                  className="text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums"
                  style={{
                    backgroundColor: spread >= 0 ? colorA.softBg : colorB.softBg,
                    color: spread >= 0 ? colorA.hex : colorB.hex,
                  }}
                >
                  {spread >= 0 ? symbolA : symbolB} +{Math.abs(spread).toFixed(1)}pp
                </span>
              )}
            </div>

            {/* Live headline values + clickable color chips */}
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold tabular-nums">
              <span className="inline-flex items-center gap-0.5">
                <CompareColorChip side="a" symbol={symbolA} name={nameA} />
                <span style={{ color: colorA.hex }}>{formatMetricVal(latestA)}</span>
              </span>
              <span className="inline-flex items-center gap-0.5">
                <CompareColorChip side="b" symbol={symbolB} name={nameB} />
                <span style={{ color: colorB.hex }}>{formatMetricVal(latestB)}</span>
              </span>
              {growth10kA && growth10kB && (
                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                  $10k → <strong style={{ color: colorA.hex }}>{growth10kA}</strong> vs{' '}
                  <strong style={{ color: colorB.hex }}>{growth10kB}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Metric mode segmented toggle */}
            <div className="inline-flex flex-wrap rounded-lg bg-gray-100 dark:bg-gray-900/70 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMode('perf')}
                className={`px-2 py-1 rounded-md transition-colors ${
                  mode === 'perf'
                    ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Return %
              </button>
              {hasPeData && (
                <button
                  type="button"
                  onClick={() => setMode('pe')}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    mode === 'pe'
                      ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  P/E
                </button>
              )}
              {hasPsData && (
                <button
                  type="button"
                  onClick={() => setMode('ps')}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    mode === 'ps'
                      ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  P/S
                </button>
              )}
              {hasEvEbitData && (
                <button
                  type="button"
                  onClick={() => setMode('evEbit')}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    mode === 'evEbit'
                      ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  EV/EBIT
                </button>
              )}
              {hasFcfYieldData && (
                <button
                  type="button"
                  onClick={() => setMode('fcfYield')}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    mode === 'fcfYield'
                      ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  FCF %
                </button>
              )}
            </div>

            {/* Period selector */}
            <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-900/70 p-0.5 text-[11px] font-semibold">
              {PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    period === p
                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {p === 'ALL' ? 'All' : p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chart Area */}
        <div className="h-[250px] sm:h-[270px] w-full">
          {loading ? (
            <div className="h-full w-full rounded-lg bg-gray-50 dark:bg-gray-900/50 animate-pulse flex items-center justify-center text-xs text-gray-400">
              Loading {symbolA} vs {symbolB} price history…
            </div>
          ) : error || series.length < 2 ? (
            <div className="h-full w-full rounded-lg border border-dashed border-gray-200 dark:border-gray-700 flex items-center justify-center text-xs text-gray-500 dark:text-gray-400">
              Historical chart data temporarily unavailable for this pair.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 2 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(ts: number) => fmtDateShort(ts, showYear)}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={38}
                />
                <YAxis
                  orientation="right"
                  tickFormatter={(v: number) =>
                    mode === 'perf'
                      ? `${v >= 0 ? '+' : ''}${Math.round(v)}%`
                      : mode === 'fcfYield'
                        ? `${v.toFixed(0)}%`
                        : `${v.toFixed(0)}×`
                  }
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                />
                {(mode === 'perf' || mode === 'fcfYield') && (
                  <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="4 4" strokeWidth={1} />
                )}
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0]?.payload as {
                      t: number;
                      valA: number | null;
                      valB: number | null;
                      priceA: number;
                      priceB: number;
                    };
                    if (!row) return null;
                    const diff =
                      row.valA != null && row.valB != null ? row.valA - row.valB : null;
                    return (
                      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-900/95 shadow-lg px-3 py-2 text-xs backdrop-blur-sm">
                        <div className="font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                          {fmtDateFull(row.t)}
                        </div>
                        <div className="space-y-1 tabular-nums">
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-bold" style={{ color: colorA.hex }}>{symbolA}</span>
                            <span className="font-bold text-gray-900 dark:text-white">
                              {mode === 'perf'
                                ? `${fmtSignedPct(row.valA)} ($${row.priceA.toFixed(2)})`
                                : formatMetricVal(row.valA)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-bold" style={{ color: colorB.hex }}>{symbolB}</span>
                            <span className="font-bold text-gray-900 dark:text-white">
                              {mode === 'perf'
                                ? `${fmtSignedPct(row.valB)} ($${row.priceB.toFixed(2)})`
                                : formatMetricVal(row.valB)}
                            </span>
                          </div>
                          {diff != null && mode === 'perf' && (
                            <div className="pt-1 mt-1 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-4 text-[11px] text-gray-500 dark:text-gray-400">
                              <span>Spread</span>
                              <span className="font-semibold text-gray-700 dark:text-gray-200">
                                {diff >= 0 ? symbolA : symbolB} +{Math.abs(diff).toFixed(1)}pp
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="valA"
                  name={symbolA}
                  stroke={colorA.hex}
                  strokeWidth={2.2}
                  dot={false}
                  activeDot={{ r: 4, fill: colorA.hex }}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="valB"
                  name={symbolB}
                  stroke={colorB.hex}
                  strokeWidth={2.2}
                  dot={false}
                  activeDot={{ r: 4, fill: colorB.hex }}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Multi-Horizon Return Comparison Strip */}
      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/70">
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          {horizons.map((h) => {
            const winA = h.retA != null && h.retB != null && h.retA > h.retB + 0.05;
            const winB = h.retA != null && h.retB != null && h.retB > h.retA + 0.05;
            const isSelected = period === h.key && mode === 'perf';
            return (
              <button
                key={h.key}
                type="button"
                onClick={() => {
                  setMode('perf');
                  setPeriod(h.key);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  isSelected
                    ? 'border-gray-900 dark:border-gray-300 bg-gray-50 dark:bg-gray-900/60'
                    : 'border-gray-200/80 dark:border-gray-700/70 bg-gray-50/50 dark:bg-gray-900/30 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
                  {h.label}
                </div>
                <div className="space-y-0.5 text-[11px] tabular-nums">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold" style={{ color: colorA.hex }}>{symbolA}</span>
                    <span
                      className={
                        winA
                          ? 'font-bold text-gray-900 dark:text-white underline decoration-emerald-500 decoration-2 underline-offset-2'
                          : 'font-semibold text-gray-600 dark:text-gray-400'
                      }
                    >
                      {fmtSignedPct(h.retA)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold" style={{ color: colorB.hex }}>{symbolB}</span>
                    <span
                      className={
                        winB
                          ? 'font-bold text-gray-900 dark:text-white underline decoration-emerald-500 decoration-2 underline-offset-2'
                          : 'font-semibold text-gray-600 dark:text-gray-400'
                      }
                    >
                      {fmtSignedPct(h.retB)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
