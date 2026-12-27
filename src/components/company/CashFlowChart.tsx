import React, { useState, useMemo, useEffect } from 'react';
import {
    BarChart,
    Bar,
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

interface CashFlowChartProps {
    statements: FinancialStatement[];
    viewMode?: 'annual' | 'quarterly';
    onViewModeChange?: (mode: 'annual' | 'quarterly') => void;
}

const METRICS = [
    { key: 'operatingCF', label: 'Operating CF', color: '#F59E0B' },
    { key: 'capex', label: 'CapEx', color: '#64748B' },
    { key: 'freeCF', label: 'Free Cash Flow', color: '#3B82F6' },
    { key: 'netIncome', label: 'Net Income', color: '#10B981' },
    { key: 'sbc', label: 'SBC', color: '#EC4899' },
] as const;

export default function CashFlowChart({ statements, viewMode: controlledViewMode, onViewModeChange }: CashFlowChartProps) {
    const [viewModeState, setViewModeState] = useState<'annual' | 'quarterly'>('annual');
    const viewMode = controlledViewMode ?? viewModeState;
    const setViewMode = (m: 'annual' | 'quarterly') => {
        setViewModeState(m);
        onViewModeChange?.(m);
    };

    // Determine which metrics have data
    const availableMetrics = useMemo(() => {
        const hasOperatingCF = statements.some(s => s.operatingCashFlow !== null);
        const hasCapex = statements.some(s => s.capex !== null);
        const hasSbc = statements.some(s => s.sbc !== null && s.sbc !== 0);
        const result: string[] = ['netIncome'];
        if (hasOperatingCF) result.push('operatingCF');
        if (hasCapex) result.push('capex');
        // Only show freeCF if we have BOTH operating CF and capex
        if (hasOperatingCF && hasCapex) result.push('freeCF');
        if (hasSbc) result.push('sbc');
        return result;
    }, [statements]);

    // CapEx defaults ON — it's the visible bridge between OCF and FCF
    // (same component the paired sankey decomposes).
    const [selectedMetrics, setSelectedMetrics] = useState<string[]>(['operatingCF', 'capex', 'freeCF', 'netIncome']);

    // Sync selectedMetrics with availableMetrics on mount / when availability changes
    useEffect(() => {
        setSelectedMetrics(prev => {
            const filtered = prev.filter(m => availableMetrics.includes(m));
            // If nothing selected, default to all available
            return filtered.length > 0 ? filtered : [...availableMetrics];
        });
    }, [availableMetrics]);

    const chartData = useMemo(() => {
        if (!statements || statements.length === 0) return [];
        const filtered = filterStatementsByViewMode(statements, viewMode);
        const sorted = [...filtered].sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());
        return sorted.map(s => {
            const ocf = s.operatingCashFlow !== null ? s.operatingCashFlow / 1e6 : null;
            const capex = s.capex !== null ? Math.abs(s.capex) / 1e6 : null;
            // freeCF is null if either component is null — don't show 0 for missing data
            const fcf = (ocf !== null && capex !== null) ? ocf - capex : null;
            const ni = s.netIncome !== null ? s.netIncome / 1e6 : null;
            const sbc = s.sbc !== null ? s.sbc / 1e6 : null;
            const label = buildPeriodLabel(s.fiscalPeriod, s.fiscalYear);
            return { name: label, date: label, operatingCF: ocf, capex, freeCF: fcf, netIncome: ni, sbc };
        });
    }, [statements, viewMode]);

    const yMin = useMemo(() => {
        const allVals = chartData.flatMap(d => {
            const vals: number[] = [];
            if (selectedMetrics.includes('operatingCF') && d.operatingCF != null) vals.push(d.operatingCF);
            if (selectedMetrics.includes('capex') && d.capex != null) vals.push(d.capex);
            if (selectedMetrics.includes('freeCF') && d.freeCF != null) vals.push(d.freeCF);
            if (selectedMetrics.includes('netIncome') && d.netIncome != null) vals.push(d.netIncome);
            if (selectedMetrics.includes('sbc') && d.sbc != null) vals.push(d.sbc);
            return vals;
        });
        const min = Math.min(0, ...allVals);
        return min < 0 ? Math.floor(min * 1.1) : 0;
    }, [chartData, selectedMetrics]);

    if (!statements || statements.length === 0 || chartData.length === 0) {
        return (
            <div className="text-gray-500 text-sm p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                <p className="font-medium">No cash flow data available</p>
                <p className="text-xs mt-1">Click Refresh Analysis to fetch data.</p>
            </div>
        );
    }

    // Filter METRICS to only show ones with data
    const visibleMetrics = METRICS.filter(m => availableMetrics.includes(m.key));

    return (
        <ChartBody>
            <ChartControls className="justify-between">
                <ChartViewToggle viewMode={viewMode} onChange={setViewMode} />
                <MetricToggleButtons
                    metrics={visibleMetrics}
                    selected={selectedMetrics}
                    onToggle={k => setSelectedMetrics(prev => toggle(prev, k))}
                />
            </ChartControls>
            <ChartPlot>
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: 10, bottom: viewMode === 'quarterly' ? 8 : 5 }} barGap={2}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" className="dark:stroke-gray-700" />
                        <XAxis dataKey="date" tick={viewMode === 'quarterly' ? <ChartQuarterTick chartData={chartData} /> : { fontSize: CHART_FONT.axis, fill: '#6B7280', fontWeight: 500 }}
                            axisLine={false} tickLine={false} interval="preserveStartEnd" dy={viewMode === 'annual' ? 6 : 0} height={viewMode === 'quarterly' ? 44 : 24} />
                        <YAxis tickFormatter={formatChartYAxis} tick={{ fontSize: CHART_FONT.axis, fill: '#6B7280' }} axisLine={false} tickLine={false} width={55} domain={[yMin, 'auto']} />
                        <Tooltip content={<ChartTooltip metrics={METRICS} />} cursor={{ fill: 'rgba(107, 114, 128, 0.05)' }} />
                        <ReferenceLine y={0} stroke="#9CA3AF" />
                        <Bar dataKey="operatingCF" name="Operating CF" fill="#F59E0B" radius={[2, 2, 0, 0]} maxBarSize={40}
                            hide={!selectedMetrics.includes('operatingCF')} isAnimationActive={false} />
                        <Bar dataKey="capex" name="CapEx" fill="#64748B" radius={[2, 2, 0, 0]} maxBarSize={40}
                            hide={!selectedMetrics.includes('capex')} isAnimationActive={false} />
                        <Bar dataKey="freeCF" name="Free Cash Flow" fill="#3B82F6" radius={[2, 2, 0, 0]} maxBarSize={40}
                            hide={!selectedMetrics.includes('freeCF')} isAnimationActive={false} />
                        <Bar dataKey="netIncome" name="Net Income" fill="#10B981" radius={[2, 2, 0, 0]} maxBarSize={40}
                            hide={!selectedMetrics.includes('netIncome')} isAnimationActive={false} />
                        <Bar dataKey="sbc" name="SBC" fill="#EC4899" radius={[2, 2, 0, 0]} maxBarSize={40}
                            hide={!selectedMetrics.includes('sbc')} isAnimationActive={false} />
                    </BarChart>
                </ResponsiveContainer>
            </ChartPlot>
            <ChartFootnote />
        </ChartBody>
    );
}
