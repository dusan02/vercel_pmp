'use client';

import React from 'react';
import {
    ComposedChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    ReferenceLine,
    Area,
} from 'recharts';
import type { RatioStats } from './types';
import { CHART_FONT } from '@/components/charts/chartTheme';
import { GROWTH_CAP, PE_DERATING_THRESHOLD, PE_DERATING_PREMIUM } from './scenarioLab/format';
import { useScenarioModel } from './scenarioLab/useScenarioModel';
import { ScenarioTooltip } from './scenarioLab/ScenarioTooltip';
import { GrowthSlider, StatCard, HorizonSlider } from './scenarioLab/controls';
import { fmtMoney, fmtCompact, fmtPct, fmtPe } from './scenarioLab/format';

interface ScenarioLabProps {
    ticker: string;
    currentEps: number;
    currentPe: number;
    currentPrice: number;
    priceHistory?: { date: string; price: number }[];
    forwardPe?: number | null;
    forwardEps?: number | null;
    forwardImpliedGrowth?: number | null;
    peStats?: RatioStats | null;
    epsCagr3y?: number | null;
    epsCagr5y?: number | null;
    marketCap?: number | null;
    /** When true (dedicated Scenario Lab tab), renders Data-Driven & Manual Scenario side-by-side with both open. */
    splitLayout?: boolean;
}

type ScenarioChartPoint = {
    date: string;
    timestamp: number;
    historical: number | null;
    projection: number | null;
    bear: number | null;
    base: number | null;
    bull: number | null;
    projected: boolean;
};

function ScenarioProjectionChart({
    data,
    variant,
    height = 220,
    gradPrefix,
}: {
    data: ScenarioChartPoint[];
    variant: 'dataDriven' | 'manual';
    height?: number;
    gradPrefix: string;
}) {
    if (data.length <= 2) return null;
    const allPrices = data
        .flatMap((d) => [d.historical, d.projection, d.bear, d.base, d.bull])
        .filter((v): v is number => v != null && v > 0);
    const yMin = allPrices.length > 0 ? Math.floor(Math.min(...allPrices) * 0.85) : 0;
    const yMax = allPrices.length > 0 ? Math.ceil(Math.max(...allPrices) * 1.1) : 100;
    const ts = data.map((d) => d.timestamp);
    const minY = new Date(Math.min(...ts)).getUTCFullYear();
    const maxY = new Date(Math.max(...ts)).getUTCFullYear();
    const yearTicks: number[] = [];
    for (let y = minY; y <= maxY; y++) yearTicks.push(Date.UTC(y, 0, 1));
    const bridgeX =
        data.find((d) => d.projection !== null && d.historical !== null)?.timestamp ??
        data.find((d) => d.bear !== null && d.historical !== null)?.timestamp ??
        '';
    const bullGradId = `${gradPrefix}-bull`;
    const projGradId = `${gradPrefix}-proj`;

    return (
        <div className="w-full" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <defs>
                        <linearGradient id={projGradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.1} />
                            <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id={bullGradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#22C55E" stopOpacity={0.08} />
                            <stop offset="95%" stopColor="#22C55E" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" className="dark:stroke-gray-700" />
                    <XAxis
                        dataKey="timestamp"
                        type="number"
                        scale="time"
                        domain={['dataMin', 'dataMax']}
                        ticks={yearTicks}
                        tickFormatter={(val) => new Date(val).getUTCFullYear().toString()}
                        tick={{ fontSize: CHART_FONT.axis, fill: '#9CA3AF' }}
                        axisLine={false}
                        tickLine={false}
                        minTickGap={45}
                    />
                    <YAxis
                        tick={{ fontSize: CHART_FONT.axis, fill: '#9CA3AF' }}
                        axisLine={false}
                        tickLine={false}
                        width={50}
                        domain={[yMin, yMax]}
                        tickFormatter={(v: number) => fmtCompact(v)}
                    />
                    <Tooltip content={<ScenarioTooltip />} />
                    <ReferenceLine
                        x={bridgeX}
                        stroke="#9CA3AF"
                        strokeDasharray="3 3"
                        label={{ value: 'Today', fontSize: CHART_FONT.annotation, fill: '#9CA3AF', position: 'insideTopLeft' }}
                    />
                    <Line type="monotone" dataKey="historical" stroke="#6B7280" strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
                    {variant === 'manual' ? (
                        <>
                            <Line type="monotone" dataKey="projection" stroke="#3B82F6" strokeWidth={2.3} strokeDasharray="8 4" dot={{ r: 3, fill: '#3B82F6', strokeWidth: 1.5, stroke: '#fff' }} connectNulls={false} isAnimationActive={false} />
                            <Area type="monotone" dataKey="projection" fill={`url(#${projGradId})`} stroke="none" connectNulls={false} isAnimationActive={false} />
                        </>
                    ) : (
                        <>
                            <Line type="monotone" dataKey="bull" stroke="#22C55E" strokeWidth={2} strokeDasharray="6 3" dot={{ r: 2.5, fill: '#22C55E', strokeWidth: 1, stroke: '#fff' }} connectNulls={false} isAnimationActive={false} />
                            <Line type="monotone" dataKey="base" stroke="#3B82F6" strokeWidth={2.2} strokeDasharray="8 4" dot={{ r: 3, fill: '#3B82F6', strokeWidth: 1.5, stroke: '#fff' }} connectNulls={false} isAnimationActive={false} />
                            <Line type="monotone" dataKey="bear" stroke="#EF4444" strokeWidth={2} strokeDasharray="6 3" dot={{ r: 2.5, fill: '#EF4444', strokeWidth: 1, stroke: '#fff' }} connectNulls={false} isAnimationActive={false} />
                            <Area type="monotone" dataKey="bull" fill={`url(#${bullGradId})`} stroke="none" connectNulls={false} isAnimationActive={false} />
                        </>
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

export function ScenarioLab({
    ticker,
    currentEps,
    currentPe,
    currentPrice,
    priceHistory: propPriceHistory,
    forwardPe,
    forwardEps,
    forwardImpliedGrowth,
    peStats,
    epsCagr3y,
    epsCagr5y,
    marketCap,
    splitLayout = false,
}: ScenarioLabProps) {
    const m = useScenarioModel({
        ticker, currentEps, currentPe, currentPrice,
        priceHistory: propPriceHistory,
        forwardPe, forwardEps, forwardImpliedGrowth, peStats, epsCagr3y, epsCagr5y, marketCap,
    });

    const cagrColor = (cagr: number | null) => {
        if (cagr === null) return 'text-gray-500';
        if (cagr > 15) return 'text-green-500';
        if (cagr > 0) return 'text-blue-500';
        return 'text-red-500';
    };

    const hasChart = m.chartData.length > 2;

    if (splitLayout) {
        return (
            <div className="space-y-3.5">
                {m.isNegativePe && (
                    <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg px-4 py-2.5 text-xs text-yellow-800 dark:text-yellow-400">
                        ⚠️ Company has negative or no P/E (loss-making). Projections use assumed exit P/E — treat results as speculative.
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
                    {/* LEFT CARD: Data-Driven Valuation (Bear / Base / Bull) */}
                    <div className="min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">
                                    Data-Driven Valuation
                                </h3>
                                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                    {m.targetYear} Bear / Base / Bull model from {m.ddBaseIsForward ? 'Forward EPS' : 'Current EPS'} &amp; {m.peWasNormalized ? 'mean-reverted' : '5Y'} P/E
                                </p>
                            </div>
                            {m.hasConfidenceWarning && (
                                <span className="shrink-0 text-[10px] uppercase tracking-wider bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                                    ⚠ High-growth
                                </span>
                            )}
                        </div>

                        {m.hasDataDrivenData ? (
                            <>
                                {/* Base-case headline + compact Bear/Base/Bull table */}
                                <div className="rounded-xl bg-gradient-to-br from-blue-50/70 to-indigo-50/50 dark:from-gray-900/60 dark:to-gray-800/50 p-3 border border-blue-100/90 dark:border-gray-800 space-y-2.5">
                                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                                        <div className="flex items-baseline gap-2.5 flex-wrap">
                                            <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                                                {fmtMoney(m.basePrice)}
                                            </span>
                                            {m.baseCagr !== null && (
                                                <span className={`text-sm font-bold tabular-nums ${cagrColor(m.baseCagr)}`}>
                                                    {fmtPct(m.baseCagr)} CAGR
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[10.5px] text-gray-400 dark:text-gray-500">
                                            Base-case model · not a price target
                                        </span>
                                    </div>

                                    <div className="overflow-x-auto rounded-lg bg-white/90 dark:bg-gray-900/75 border border-gray-200/70 dark:border-gray-700/70">
                                        <table className="w-full text-[11px] sm:text-xs tabular-nums">
                                            <thead>
                                                <tr className="border-b border-gray-200/80 dark:border-gray-700 text-[10px] uppercase tracking-wider">
                                                    <th className="text-left py-1.5 px-2.5 font-semibold text-gray-400">{m.targetYear}</th>
                                                    <th className="text-right py-1.5 px-2.5 font-semibold text-red-500">Bear</th>
                                                    <th className="text-right py-1.5 px-2.5 font-semibold text-blue-600 dark:text-blue-400">Base</th>
                                                    <th className="text-right py-1.5 px-2.5 font-semibold text-emerald-600 dark:text-emerald-400">Bull</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                                <tr>
                                                    <td className="py-1.5 px-2.5 text-gray-500 dark:text-gray-400">Growth · P/E</td>
                                                    <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.bearGrowth)} · {fmtPe(m.effectiveBearPe)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.baseGrowth)} · {fmtPe(m.effectiveBasePe)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.bullGrowth)} · {fmtPe(m.effectiveBullPe)}</td>
                                                </tr>
                                                <tr className="bg-gray-50/70 dark:bg-gray-800/40 font-bold">
                                                    <td className="py-1.5 px-2.5 text-gray-700 dark:text-gray-200">Projected Price</td>
                                                    <td className="text-right py-1.5 px-2.5 text-red-500">{fmtMoney(m.bearPrice)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-blue-600 dark:text-blue-400">{fmtMoney(m.basePrice)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-emerald-600 dark:text-emerald-400">{fmtMoney(m.bullPrice)}</td>
                                                </tr>
                                                <tr className="font-semibold">
                                                    <td className="py-1.5 px-2.5 text-gray-500 dark:text-gray-400">Implied CAGR</td>
                                                    <td className="text-right py-1.5 px-2.5 text-red-500">{fmtPct(m.bearCagr)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-blue-600 dark:text-blue-400">{fmtPct(m.baseCagr)}</td>
                                                    <td className="text-right py-1.5 px-2.5 text-emerald-600 dark:text-emerald-400">{fmtPct(m.bullCagr)}</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* Compact 210px Data-Driven chart */}
                                <div className="mt-auto rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/40 p-2">
                                    <ScenarioProjectionChart data={m.ddChartData} variant="dataDriven" height={210} gradPrefix="split-dd" />
                                </div>

                                <div className="flex items-center justify-between text-[11px]">
                                    <span className="text-gray-400 dark:text-gray-500">
                                        {peStats ? `5Y P/E (${peStats.count.toLocaleString()} obs)` : 'Historical multiple range'}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => m.setShowMethodology(!m.showMethodology)}
                                        className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                    >
                                        {m.showMethodology ? '↑ Hide inputs & methodology' : '↓ Adjust Bear/Base/Bull & methodology'}
                                    </button>
                                </div>

                                {m.showMethodology && (
                                    <div className="space-y-4 bg-gray-50 dark:bg-gray-800/40 rounded-lg p-3.5 border border-gray-100 dark:border-gray-800">
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                            <StatCard label="Current EPS" value={fmtMoney(currentEps)} />
                                            <StatCard label="Forward P/E" value={fmtPe(forwardPe)} />
                                            <StatCard label="Fwd EPS" value={fmtMoney(forwardEps)} />
                                            <StatCard label="5Y CAGR" value={m.rawGrowth5y != null ? fmtPct(m.rawGrowth5y) : 'N/A'} />
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                            <GrowthSlider label="Bear Growth" value={m.bearGrowth} onChange={m.setBearGrowth} accentColor="red" />
                                            <GrowthSlider label="Base Growth" value={m.baseGrowth} onChange={m.setBaseGrowth} accentColor="blue" />
                                            <GrowthSlider label="Bull Growth" value={m.bullGrowth} onChange={m.setBullGrowth} accentColor="green" />
                                        </div>
                                        <HorizonSlider years={m.ddYears} onChange={m.setDdYears} />
                                        {m.hasConfidenceWarning && (
                                            <div className="bg-amber-50 dark:bg-amber-900/15 border border-amber-200 dark:border-amber-800/70 rounded-lg p-2.5 text-[11px] text-amber-700 dark:text-amber-400 space-y-1">
                                                {m.confidenceFlags.map((flag, i) => (
                                                    <div key={i}>⚠ {flag}</div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="bg-gray-50 dark:bg-gray-800/50 p-5 rounded-lg text-center border border-gray-100 dark:border-gray-700/50">
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Not enough historical P/E data for Data-Driven Valuation — use Manual Scenario on the right.
                                </p>
                            </div>
                        )}
                    </div>

                    {/* RIGHT CARD: Manual Scenario (Always open & visible!) */}
                    <div className="min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">
                                    Manual Scenario
                                </h3>
                                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                    Stress-test your own EPS growth, exit P/E &amp; holding horizon
                                </p>
                            </div>
                            {m.isMarketBeating && (
                                <span className="shrink-0 text-[10px] uppercase tracking-wider bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-full font-semibold">
                                    &gt;15% CAGR
                                </span>
                            )}
                        </div>

                        {/* Compact live summary strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2 border border-gray-100 dark:border-gray-800">
                                <div className="text-[10px] uppercase font-semibold text-gray-400">Now</div>
                                <div className="text-sm font-bold text-gray-900 dark:text-white">{fmtMoney(currentPrice)}</div>
                            </div>
                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2 border border-gray-100 dark:border-gray-800">
                                <div className="text-[10px] uppercase font-semibold text-gray-400">EPS (Y{m.years})</div>
                                <div className="text-sm font-bold text-gray-900 dark:text-white">{fmtMoney(m.projectedEps)}</div>
                            </div>
                            <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 px-2.5 py-2 border border-blue-100 dark:border-blue-900/40">
                                <div className="text-[10px] uppercase font-semibold text-blue-600 dark:text-blue-400">Target ({m.years}Y)</div>
                                <div className="text-sm font-bold text-gray-900 dark:text-white">{fmtMoney(m.targetPrice)}</div>
                            </div>
                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2 border border-gray-100 dark:border-gray-800">
                                <div className="text-[10px] uppercase font-semibold text-gray-400">CAGR</div>
                                <div className={`text-sm font-bold ${cagrColor(m.manualCagr)}`}>{fmtPct(m.manualCagr, 1)}</div>
                            </div>
                        </div>

                        {/* Sliders (always visible, compact) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-gray-50/70 dark:bg-gray-800/35 rounded-lg p-3 border border-gray-100 dark:border-gray-800">
                            <div>
                                <label className="flex justify-between text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                                    <span>Annual EPS Growth</span>
                                    <span className="tabular-nums font-bold text-blue-600 dark:text-blue-400">{fmtPct(m.epsGrowth)}</span>
                                </label>
                                <input
                                    type="range" min="-20" max="50" step="1" value={m.epsGrowth}
                                    onChange={(e) => m.setEpsGrowth(Number(e.target.value))}
                                    className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600"
                                />
                                <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                                    <span>-20%</span><span>0%</span><span>+50%</span>
                                </div>
                            </div>

                            <div>
                                <label className="flex justify-between text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                                    <span>Exit P/E Multiple</span>
                                    <span className="tabular-nums font-bold text-blue-600 dark:text-blue-400">{fmtPe(m.exitPe)}</span>
                                </label>
                                <input
                                    type="range" min="3" max="100" step="0.5" value={m.exitPe}
                                    onChange={(e) => m.setExitPe(Number(e.target.value))}
                                    className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600"
                                />
                                <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                                    <span>3×</span>
                                    <span className="text-blue-500 font-medium">Now: {fmtPe(currentPe)}</span>
                                    <span>100×</span>
                                </div>
                            </div>

                            <div className="sm:col-span-2 pt-1 border-t border-gray-200/70 dark:border-gray-700/60">
                                <HorizonSlider years={m.years} onChange={m.setYears} />
                            </div>
                        </div>

                        {/* Compact 210px Manual chart — aligned horizontally with Data-Driven chart on left */}
                        <div className="mt-auto rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/40 p-2">
                            <ScenarioProjectionChart data={m.manualChartData} variant="manual" height={210} gradPrefix="split-man" />
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Standard single-card layout (used on legacy / fallback routes)
    return (
        <div className="space-y-4">
            {/* Mode toggle */}
            <div className="flex gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-lg w-fit">
                <button
                    onClick={() => m.setMode('dataDriven')}
                    className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        m.mode === 'dataDriven'
                            ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                    }`}
                >
                    Data-Driven Valuation
                </button>
                <button
                    onClick={() => m.setMode('manual')}
                    className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        m.mode === 'manual'
                            ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                    }`}
                >
                    Manual Scenario
                </button>
            </div>

            {m.isNegativePe && (
                <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg px-4 py-3 text-sm text-yellow-800 dark:text-yellow-400">
                    ⚠️ Company has negative or no P/E (loss-making). Projection uses assumed exit P/E — treat results as speculative.
                </div>
            )}

            {/* ── DATA-DRIVEN MODE: Compact 2-col cockpit (Summary + Bear/Base/Bull table left | 220px chart right) ── */}
            {m.mode === 'dataDriven' && m.hasDataDrivenData && (
                <>
                    <div className={`grid grid-cols-1 ${hasChart ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : ''} gap-4 items-stretch`}>
                        {/* Left: Compact base-case headline + instant Bear/Base/Bull projection table */}
                        <div className="flex flex-col justify-between gap-3 rounded-xl bg-gradient-to-br from-blue-50/70 to-indigo-50/50 dark:from-gray-900/50 dark:to-gray-800/50 p-3.5 sm:p-4 border border-blue-100/90 dark:border-gray-800">
                            <div>
                                <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                                    <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                                        PMP {m.targetYear} base-case scenario <span className="text-gray-400 dark:text-gray-500">· model output, not a price target</span>
                                    </p>
                                    {m.hasConfidenceWarning && (
                                        <span className="inline-block text-[10px] uppercase tracking-wider bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                                            ⚠ High-growth
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-baseline gap-2.5 flex-wrap">
                                    <p className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white tabular-nums">
                                        {fmtMoney(m.basePrice)}
                                    </p>
                                    {m.baseCagr !== null && (
                                        <p className={`text-sm sm:text-base font-bold tabular-nums ${cagrColor(m.baseCagr)}`}>
                                            {fmtPct(m.baseCagr)} CAGR
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Instant compact Bear / Base / Bull summary table */}
                            <div className="overflow-x-auto rounded-lg bg-white/85 dark:bg-gray-900/70 border border-gray-200/70 dark:border-gray-700/70">
                                <table className="w-full text-[11px] sm:text-xs tabular-nums">
                                    <thead>
                                        <tr className="border-b border-gray-200/80 dark:border-gray-700 text-[10px] uppercase tracking-wider">
                                            <th className="text-left py-1.5 px-2.5 font-semibold text-gray-400">{m.targetYear}</th>
                                            <th className="text-right py-1.5 px-2.5 font-semibold text-red-500">Bear</th>
                                            <th className="text-right py-1.5 px-2.5 font-semibold text-blue-600 dark:text-blue-400">Base</th>
                                            <th className="text-right py-1.5 px-2.5 font-semibold text-emerald-600 dark:text-emerald-400">Bull</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                        <tr>
                                            <td className="py-1.5 px-2.5 text-gray-500 dark:text-gray-400">EPS Growth / P/E</td>
                                            <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.bearGrowth)} · {fmtPe(m.effectiveBearPe)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.baseGrowth)} · {fmtPe(m.effectiveBasePe)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-gray-700 dark:text-gray-300">{fmtPct(m.bullGrowth)} · {fmtPe(m.effectiveBullPe)}</td>
                                        </tr>
                                        <tr className="bg-gray-50/70 dark:bg-gray-800/40 font-bold">
                                            <td className="py-1.5 px-2.5 text-gray-700 dark:text-gray-200">Projected Price</td>
                                            <td className="text-right py-1.5 px-2.5 text-red-500">{fmtMoney(m.bearPrice)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-blue-600 dark:text-blue-400">{fmtMoney(m.basePrice)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-emerald-600 dark:text-emerald-400">{fmtMoney(m.bullPrice)}</td>
                                        </tr>
                                        <tr className="font-semibold">
                                            <td className="py-1.5 px-2.5 text-gray-500 dark:text-gray-400">Implied CAGR</td>
                                            <td className="text-right py-1.5 px-2.5 text-red-500">{fmtPct(m.bearCagr)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-blue-600 dark:text-blue-400">{fmtPct(m.baseCagr)}</td>
                                            <td className="text-right py-1.5 px-2.5 text-emerald-600 dark:text-emerald-400">{fmtPct(m.bullCagr)}</td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-gray-500 dark:text-gray-400">
                                <span>
                                    {m.ddBaseIsForward ? 'Forward EPS' : 'Current EPS'} + {m.peWasNormalized ? 'mean-reverted' : '5Y'} P/E.
                                </span>
                                <button
                                    type="button"
                                    onClick={() => m.setShowMethodology(!m.showMethodology)}
                                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                                >
                                    {m.showMethodology ? '↑ Hide sliders & inputs' : '↓ Adjust sliders & methodology'}
                                </button>
                            </div>
                        </div>

                        {/* Right: Compact 220px Historical + Projected Chart */}
                        {hasChart && (
                            <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900/50 p-2.5 flex flex-col justify-center">
                                <ScenarioProjectionChart data={m.ddChartData} variant="dataDriven" height={220} gradPrefix="single-dd" />
                            </div>
                        )}
                    </div>

                    {/* Methodology details */}
                    {m.showMethodology && (
                        <div className="space-y-5 bg-gray-50 dark:bg-gray-900/30 rounded-xl p-4 sm:p-5 border border-gray-100 dark:border-gray-800">
                            {/* Market assumptions */}
                            <div>
                                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2.5">Market Assumptions</p>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    <StatCard label="Current EPS" value={fmtMoney(currentEps)} />
                                    <StatCard label="Forward P/E" value={fmtPe(forwardPe)} />
                                    <StatCard label="Implied Forward EPS" value={fmtMoney(forwardEps)} />
                                    <StatCard label="Current Price" value={fmtMoney(currentPrice)} />
                                </div>
                            </div>

                            {/* EPS growth inputs */}
                            <div>
                                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2.5">EPS Growth Inputs</p>
                                <div className="grid grid-cols-3 gap-2.5 mb-3">
                                    <StatCard label="Historical 3Y CAGR" value={m.rawGrowth3y != null ? fmtPct(m.rawGrowth3y) : 'N/A'} />
                                    <StatCard label="Historical 5Y CAGR" value={m.rawGrowth5y != null ? fmtPct(m.rawGrowth5y) : 'N/A'} />
                                    <StatCard label="Market-Implied 1Y (context)" value={m.fwdImplied != null ? fmtPct(m.fwdImplied) : 'N/A'} />
                                </div>
                                {m.growthWasCapped && (
                                    <p className="text-xs text-amber-600 dark:text-amber-400 mb-3">
                                        ⚠ Historical growth ({fmtPct(m.cappedRawGrowth)}) exceeds {GROWTH_CAP}% cap — sustained growth at this rate over 5 years is economically unrealistic. Base scenario uses {GROWTH_CAP}%.
                                    </p>
                                )}
                            </div>

                            {/* 5Y Historical P/E with normalization */}
                            <div>
                                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2.5">
                                    5Y Historical P/E Distribution {peStats ? `(${peStats.count.toLocaleString()} obs)` : ''}
                                </p>
                                <div className="grid grid-cols-3 gap-2.5">
                                    <div className="text-center bg-red-50 dark:bg-red-900/10 rounded-lg py-2.5 border border-red-100 dark:border-red-900/20">
                                        <p className="text-xs text-red-400 mb-1">Bear (P25)</p>
                                        <p className="tabular-nums font-semibold text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBearPe)}</p>
                                        {m.peWasNormalized && m.rawBearPe !== m.effectiveBearPe && (
                                            <p className="text-[10px] text-gray-500 mt-0.5">raw: {fmtPe(m.rawBearPe)}</p>
                                        )}
                                    </div>
                                    <div className="text-center bg-blue-50 dark:bg-blue-900/10 rounded-lg py-2.5 ring-1 ring-blue-200 dark:ring-blue-800 border border-blue-100 dark:border-blue-900/20">
                                        <p className="text-xs text-blue-400 mb-1">Base (Median)</p>
                                        <p className="tabular-nums font-semibold text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBasePe)}</p>
                                        {m.peWasNormalized && m.rawBasePe !== m.effectiveBasePe && (
                                            <p className="text-[10px] text-gray-500 mt-0.5">raw: {fmtPe(m.rawBasePe)}</p>
                                        )}
                                    </div>
                                    <div className="text-center bg-green-50 dark:bg-green-900/10 rounded-lg py-2.5 border border-green-100 dark:border-green-900/20">
                                        <p className="text-xs text-green-400 mb-1">Bull (P75)</p>
                                        <p className="tabular-nums font-semibold text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBullPe)}</p>
                                        {m.peWasNormalized && m.rawBullPe !== m.effectiveBullPe && (
                                            <p className="text-[10px] text-gray-500 mt-0.5">raw: {fmtPe(m.rawBullPe)}</p>
                                        )}
                                    </div>
                                </div>
                                {m.peWasNormalized && (
                                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                                        ⚠ P/E normalized: 5Y median ({fmtPe(m.rawBasePe)}) is {PE_DERATING_THRESHOLD}×+ higher than forward P/E ({fmtPe(forwardPe)}), indicating market expects valuation de-rating. Using forward P/E × {PE_DERATING_PREMIUM} as base.
                                    </p>
                                )}
                            </div>

                            {/* Scenario growth sliders */}
                            <div>
                                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">Scenario EPS Growth (adjustable)</p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <GrowthSlider label="Bear Growth" value={m.bearGrowth} onChange={m.setBearGrowth} accentColor="red" />
                                    <GrowthSlider label="Base Growth" value={m.baseGrowth} onChange={m.setBaseGrowth} accentColor="blue" />
                                    <GrowthSlider label="Bull Growth" value={m.bullGrowth} onChange={m.setBullGrowth} accentColor="green" />
                                </div>
                                <div className="flex justify-between text-xs text-gray-500 mt-1.5 px-1">
                                    <span>-20%</span><span>0%</span><span>+50%</span>
                                </div>
                            </div>

                            {/* Horizon */}
                            <HorizonSlider years={m.ddYears} onChange={m.setDdYears} />

                            {/* Bear/Base/Bull projection table */}
                            <div className="overflow-x-auto">
                                <table className="pmp-clean-table w-full text-xs sm:text-sm">
                                    <thead>
                                        <tr className="border-b-2 border-gray-200 dark:border-gray-700">
                                            <th className="text-left py-2.5 px-3 text-xs font-semibold text-gray-500 dark:text-gray-500 uppercase tracking-wider"></th>
                                            <th className="text-right py-2.5 px-3 text-xs font-semibold text-red-400 uppercase tracking-wider">Bear</th>
                                            <th className="text-right py-2.5 px-3 text-xs font-semibold text-blue-400 uppercase tracking-wider">Base</th>
                                            <th className="text-right py-2.5 px-3 text-xs font-semibold text-green-400 uppercase tracking-wider">Bull</th>
                                        </tr>
                                    </thead>
                                    <tbody className="tabular-nums">
                                        <tr className="border-b border-gray-100 dark:border-gray-800">
                                            <td className="py-2.5 px-3 text-xs text-gray-500 dark:text-gray-400 font-sans">EPS Growth</td>
                                            <td className="text-right py-2.5 px-3 text-red-500">{fmtPct(m.bearGrowth)}</td>
                                            <td className="text-right py-2.5 px-3 text-blue-500">{fmtPct(m.baseGrowth)}</td>
                                            <td className="text-right py-2.5 px-3 text-green-500">{fmtPct(m.bullGrowth)}</td>
                                        </tr>
                                        <tr className="border-b border-gray-100 dark:border-gray-800">
                                            <td className="py-2.5 px-3 text-xs text-gray-500 dark:text-gray-400 font-sans">{m.targetYear} EPS</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtMoney(m.bearProjEps)}</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtMoney(m.baseProjEps)}</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtMoney(m.bullProjEps)}</td>
                                        </tr>
                                        <tr className="border-b border-gray-100 dark:border-gray-800">
                                            <td className="py-2.5 px-3 text-xs text-gray-500 dark:text-gray-400 font-sans">P/E Multiple</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBearPe)}</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBasePe)}</td>
                                            <td className="text-right py-2.5 px-3 text-gray-900 dark:text-gray-100">{fmtPe(m.effectiveBullPe)}</td>
                                        </tr>
                                        <tr className="border-b-2 border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30">
                                            <td className="py-2.5 px-3 text-xs text-gray-600 dark:text-gray-300 font-sans font-semibold">{m.targetYear} Price</td>
                                            <td className="text-right py-2.5 px-3 font-bold text-red-500">{fmtMoney(m.bearPrice)}</td>
                                            <td className="text-right py-2.5 px-3 font-bold text-blue-500">{fmtMoney(m.basePrice)}</td>
                                            <td className="text-right py-2.5 px-3 font-bold text-green-500">{fmtMoney(m.bullPrice)}</td>
                                        </tr>
                                        <tr>
                                            <td className="py-2.5 px-3 text-xs text-gray-500 dark:text-gray-400 font-sans">Expected CAGR</td>
                                            <td className={`text-right py-2.5 px-3 font-semibold ${m.bearCagr !== null && m.bearCagr > 0 ? 'text-red-500' : 'text-red-400'}`}>
                                                {fmtPct(m.bearCagr)}
                                            </td>
                                            <td className={`text-right py-2.5 px-3 font-semibold ${m.baseCagr !== null && m.baseCagr > 0 ? 'text-blue-500' : 'text-blue-400'}`}>
                                                {fmtPct(m.baseCagr)}
                                            </td>
                                            <td className={`text-right py-2.5 px-3 font-semibold ${m.bullCagr !== null && m.bullCagr > 0 ? 'text-green-500' : 'text-green-400'}`}>
                                                {fmtPct(m.bullCagr)}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            {/* Confidence / evidence details */}
                            {m.hasConfidenceWarning && (
                                <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-lg p-3.5">
                                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider mb-2">Evidence Level</p>
                                    <ul className="space-y-1.5">
                                        {m.confidenceFlags.map((flag, i) => (
                                            <li key={i} className="text-xs text-amber-600 dark:text-amber-400 flex items-start gap-2">
                                                <span className="mt-0.5 shrink-0">⚠</span>
                                                <span>{flag}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-2.5 italic">
                                        Projection relies on normalization of extreme inputs — treat as directional, not precise.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {/* Data-Driven mode but insufficient data */}
            {m.mode === 'dataDriven' && !m.hasDataDrivenData && (
                <div className="bg-gray-50 dark:bg-gray-800/50 p-6 rounded-lg text-center border border-gray-100 dark:border-gray-700/50">
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        Not enough data for Data-Driven Valuation. Need valid EPS and historical P/E stats.
                        Switch to Manual Scenario to set assumptions manually.
                    </p>
                </div>
            )}

            {/* ── MANUAL MODE ── */}
            {m.mode === 'manual' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Inputs */}
                    <div className="space-y-5">
                        <HorizonSlider years={m.years} onChange={m.setYears} />

                        <div>
                            <label className="flex justify-between text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                <span>Expected Annual EPS Growth</span>
                                <span className="tabular-nums text-blue-600 dark:text-blue-400">{fmtPct(m.epsGrowth)}</span>
                            </label>
                            <input
                                type="range" min="-20" max="50" step="1" value={m.epsGrowth}
                                onChange={(e) => m.setEpsGrowth(Number(e.target.value))}
                                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600"
                            />
                            <div className="flex justify-between text-xs text-gray-500 mt-1">
                                <span>-20%</span><span>0%</span><span>+50%</span>
                            </div>
                        </div>

                        <div>
                            <label className="flex justify-between text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                <span>Exit P/E Multiple</span>
                                <span className="tabular-nums text-blue-600 dark:text-blue-400">{fmtPe(m.exitPe)}</span>
                            </label>
                            <input
                                type="range" min="3" max="100" step="0.5" value={m.exitPe}
                                onChange={(e) => m.setExitPe(Number(e.target.value))}
                                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600"
                            />
                            <div className="flex justify-between text-xs text-gray-500 mt-1">
                                <span>3×</span>
                                <span className="text-blue-400 font-semibold">Current: {fmtPe(currentPe)}</span>
                                <span>100×</span>
                            </div>
                        </div>
                    </div>

                    {/* Results */}
                    <div className="bg-gray-50 dark:bg-gray-900/50 rounded-xl p-5 sm:p-6 border border-gray-100 dark:border-gray-800 flex flex-col justify-center">
                        <div className="grid grid-cols-2 gap-4 mb-5">
                            <div>
                                <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mb-1">Current Price</p>
                                <p className="text-lg sm:text-xl font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{fmtMoney(currentPrice)}</p>
                            </div>
                            <div>
                                <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mb-1">Projected EPS (Y{m.years})</p>
                                <p className="text-lg sm:text-xl font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{fmtMoney(m.projectedEps)}</p>
                            </div>
                        </div>

                        <div className="border-t border-gray-200 dark:border-gray-700 pt-5">
                            <div className="flex justify-between items-end mb-2">
                                <p className="text-sm font-medium text-gray-600 dark:text-gray-400">Target Price in {m.years}Y</p>
                                <p className="text-3xl sm:text-4xl font-bold text-gray-900 dark:text-white tabular-nums">{fmtMoney(m.targetPrice)}</p>
                            </div>
                            <div className="flex justify-between items-center mt-3">
                                <p className="text-xs sm:text-sm font-medium text-gray-500 dark:text-gray-400">Annual Return (CAGR)</p>
                                <p className={`text-xl sm:text-2xl font-bold flex items-center gap-2 tabular-nums ${m.manualCagr === null ? 'text-gray-500' : m.manualCagr > 15 ? 'text-green-500' : m.manualCagr > 0 ? 'text-blue-500' : 'text-red-500'}`}>
                                    {fmtPct(m.manualCagr, 2)}
                                    {m.isMarketBeating && (
                                        <span className="text-[10px] uppercase tracking-wider bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 px-2 py-0.5 rounded-full font-semibold">
                                            Market Beating
                                        </span>
                                    )}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Chart for Manual Mode (Data-Driven renders its compact 220px chart side-by-side above) */}
            {hasChart && m.mode === 'manual' && (
                <ScenarioProjectionChart data={m.manualChartData} variant="manual" height={225} gradPrefix="single-man" />
            )}
        </div>
    );
}
