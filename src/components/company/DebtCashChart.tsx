import React, { useState, useMemo } from 'react';
import {
    ComposedChart,
    Bar,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    ReferenceLine
} from 'recharts';
import { FinancialStatement } from './analysis/types';
import { filterStatementsByViewMode, formatChartYAxis, buildPeriodLabel } from '@/lib/utils/chartUtils';
import { ChartViewToggle } from './shared/ChartViewToggle';
import { ChartQuarterTick } from './shared/ChartQuarterTick';
import { CHART_FONT } from '@/components/charts/chartTheme';
import { ChartTooltip } from './shared/ChartTooltip';
import { ChartBody, ChartControls, ChartPlot, ChartFootnote } from './shared/ChartFrame';
import { MetricToggleButtons, toggleMetric as toggle } from './shared/MetricToggleButtons';

interface DebtCashChartProps {
    statements: FinancialStatement[];
    viewMode?: 'annual' | 'quarterly';
    onViewModeChange?: (mode: 'annual' | 'quarterly') => void;
}

const METRICS = [
    { key: 'cash', label: 'Liquidity (Cash & ST. Inv)', color: '#10B981' },
    { key: 'totalDebt', label: 'Total Debt', color: '#EF4444' },
    { key: 'netDebt', label: 'Net Debt', color: '#8B5CF6' },
] as const;

export default function DebtCashChart({ statements, viewMode: controlledViewMode, onViewModeChange }: DebtCashChartProps) {
    const [viewModeState, setViewModeState] = useState<'annual' | 'quarterly'>('annual');
    const viewMode = controlledViewMode ?? viewModeState;
    const setViewMode = (m: 'annual' | 'quarterly') => {
        setViewModeState(m);
        onViewModeChange?.(m);
    };
    const [selectedMetrics, setSelectedMetrics] = useState<string[]>(['cash', 'totalDebt']);

    const chartData = useMemo(() => {
        if (!statements || statements.length === 0) return [];
        const filtered = filterStatementsByViewMode(statements, viewMode);
        const sorted = [...filtered].sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());
        return sorted.map(s => {
            // Missing balance-sheet data must stay null — coercing to 0 made
            // empty periods look like real zeros and corrupted netDebt.
            const hasCash = s.cashAndEquivalents != null;
            const hasDebt = s.totalDebt != null;
            const cashVal = hasCash ? s.cashAndEquivalents! / 1e6 : null;
            const debtVal = hasDebt ? s.totalDebt! / 1e6 : null;
            const netDebtVal = (hasDebt && hasCash) ? debtVal! - cashVal! : null;
            const label = buildPeriodLabel(s.fiscalPeriod, s.fiscalYear);
            return { name: label, date: label, cash: cashVal, totalDebt: debtVal, netDebt: netDebtVal };
        });
    }, [statements, viewMode]);

    const yMin = useMemo(() => {
        const allVals = chartData.flatMap(d => {
            const vals: (number | null)[] = [];
            // Only include the netDebt series when it is actually displayed —
            // a hidden series must not stretch the axis.
            if (selectedMetrics.includes('netDebt')) vals.push(d.netDebt);
            if (selectedMetrics.includes('cash')) vals.push(d.cash);
            if (selectedMetrics.includes('totalDebt')) vals.push(d.totalDebt);
            return vals;
        }).filter((v): v is number => v != null);
        const min = Math.min(0, ...allVals);
        return min < 0 ? Math.floor(min * 1.1) : 0;
    }, [chartData, selectedMetrics]);

    if (!statements || statements.length === 0) {
        return <div className="text-gray-500 text-sm">No balance sheet data available.</div>;
    }

    if (chartData.length === 0) {
        return (
            <div className="text-gray-500 text-sm p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                <p className="font-medium">No {viewMode} debt/cash data available</p>
                <p className="text-xs mt-1">Try switching to {viewMode === 'annual' ? 'quarterly' : 'annual'} view or click Refresh Analysis.</p>
            </div>
        );
    }

    const latestData = chartData[chartData.length - 1];
    // Both values must exist for a meaningful net-cash statement
    const isNetCash = !!(latestData && latestData.cash != null && latestData.totalDebt != null && latestData.cash > latestData.totalDebt);

    return (
        <ChartBody>
            <ChartControls className="justify-between">
                <div className="flex items-center gap-2">
                    <ChartViewToggle viewMode={viewMode} onChange={setViewMode} />
                    {isNetCash && (
                        <span
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            title={`Cash exceeded financial debt in ${latestData.name}. Switch to Quarterly for the most recent interim balance sheet.`}
                        >
                            Net Cash ({latestData.name})
                        </span>
                    )}
                </div>
                <MetricToggleButtons
                    metrics={METRICS}
                    selected={selectedMetrics}
                    onToggle={k => setSelectedMetrics(prev => toggle(prev, k))}
                />
            </ChartControls>

            <ChartPlot>
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                        data={chartData}
                        margin={{ top: 10, right: 10, left: 10, bottom: viewMode === 'quarterly' ? 8 : 5 }}
                        barGap={2}
                    >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" className="dark:stroke-gray-700" />
                        <XAxis
                            dataKey="date"
                            tick={viewMode === 'quarterly' ? <ChartQuarterTick chartData={chartData} /> : { fontSize: CHART_FONT.axis, fill: '#6B7280', fontWeight: 500 }}
                            axisLine={false}
                            tickLine={false}
                            interval="preserveStartEnd"
                            dy={viewMode === 'annual' ? 6 : 0}
                            height={viewMode === 'quarterly' ? 44 : 24}
                        />
                        <YAxis
                            tickFormatter={formatChartYAxis}
                            tick={{ fontSize: CHART_FONT.axis, fill: '#6B7280' }}
                            axisLine={false}
                            tickLine={false}
                            width={55}
                            domain={[yMin, 'auto']}
                        />
                        <Tooltip content={<ChartTooltip metrics={METRICS} />} cursor={{ fill: 'rgba(107, 114, 128, 0.05)' }} />
                        <ReferenceLine y={0} stroke="#9CA3AF" />

                        <Bar
                            dataKey="cash"
                            name="Liquidity"
                            fill="#10B981"
                            radius={[2, 2, 0, 0]}
                            maxBarSize={40}
                            hide={!selectedMetrics.includes('cash')}
                            isAnimationActive={false}
                        />
                        <Bar
                            dataKey="totalDebt"
                            name="Total Debt"
                            fill="#EF4444"
                            radius={[2, 2, 0, 0]}
                            maxBarSize={40}
                            hide={!selectedMetrics.includes('totalDebt')}
                            isAnimationActive={false}
                        />
                        <Line
                            type="monotone"
                            dataKey="netDebt"
                            name="Net Debt"
                            stroke="#8B5CF6"
                            strokeWidth={2}
                            strokeDasharray="4 2"
                            dot={{ r: 3, fill: '#8B5CF6' }}
                            isAnimationActive={false}
                            hide={!selectedMetrics.includes('netDebt')}
                        />
                    </ComposedChart>
                </ResponsiveContainer>
            </ChartPlot>
            <ChartFootnote />
        </ChartBody>
    );
}
