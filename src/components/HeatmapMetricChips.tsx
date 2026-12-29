/**
 * Heatmap Metric Chips — all 26 metrics visible at a glance, organized into
 * 5 clearly framed group capsules (Performance, Scores, Valuation,
 * Fundamentals, Activity) across two compact rows.
 */

'use client';

import React, { useState, useEffect } from 'react';
import type { HeatmapMetric } from '@/lib/heatmap/types';
import { HEATMAP_METRICS, HEATMAP_METRIC_GROUPS } from '@/lib/heatmap/metricValue';
import { event } from '@/lib/ga';

interface HeatmapMetricChipsProps {
  metric: HeatmapMetric;
  onMetricChange: (metric: HeatmapMetric) => void;
  className?: string;
  variant?: 'light' | 'dark';
  orientation?: 'horizontal' | 'vertical';
}

export function HeatmapMetricChips({
  metric,
  onMetricChange,
  className = '',
  variant = 'light',
  orientation = 'horizontal',
}: HeatmapMetricChipsProps) {
  const [mounted, setMounted] = useState(false);
  const isDark = variant === 'dark';
  const isVertical = orientation === 'vertical';

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    const placeholderH = isVertical ? 'h-7' : 'h-[52px]';
    return (
      <div
        className={`${placeholderH} rounded-lg animate-pulse ${isDark ? 'bg-slate-800/60' : 'bg-slate-200 dark:bg-slate-800/60'} ${className}`}
        aria-hidden="true"
      />
    );
  }

  const handleSelect = (id: HeatmapMetric) => {
    if (id === metric) return;
    onMetricChange(id);
    event('heatmap_change', { metric: id, timeframe: 'day' });
  };

  const renderGroup = (group: (typeof HEATMAP_METRIC_GROUPS)[number]) => {
    const groupMetrics = HEATMAP_METRICS.filter((m) => m.group === group);
    const hasActive = groupMetrics.some((m) => m.id === metric);

    if (isVertical) {
      return (
        <div key={group} className="flex flex-col gap-1">
          <span className={`text-[9px] uppercase tracking-wider font-semibold select-none ${isDark ? 'text-gray-400' : 'text-slate-400'}`}>
            {group}
          </span>
          <div className="flex flex-wrap gap-1">
            {groupMetrics.map((m) => {
              const active = m.id === metric;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelect(m.id)}
                  aria-pressed={active}
                  title={m.label}
                  className={`flex-shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-green-600 text-white shadow-sm'
                      : isDark
                        ? 'text-gray-300 hover:bg-gray-800 hover:text-white'
                        : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white'
                  }`}
                >
                  {m.short ?? m.label}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div
        key={group}
        className={`inline-flex items-center gap-0.5 rounded-lg border px-1.5 py-0.5 flex-shrink-0 transition-colors ${
          isDark
            ? hasActive
              ? 'bg-gray-900/95 border-gray-700'
              : 'bg-gray-900/60 border-gray-800'
            : hasActive
              ? 'bg-slate-100 border-slate-300 dark:bg-gray-900/95 dark:border-gray-700'
              : 'bg-slate-50/90 border-slate-200/90 dark:bg-gray-900/60 dark:border-gray-800'
        }`}
      >
        <span
          className={`text-[9px] uppercase tracking-wider font-bold select-none pr-1.5 mr-0.5 border-r ${
            isDark
              ? 'text-gray-400 border-gray-800'
              : 'text-slate-400 border-slate-200 dark:text-gray-400 dark:border-gray-800'
          }`}
        >
          {group}
        </span>
        {groupMetrics.map((m) => {
          const active = m.id === metric;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelect(m.id)}
              aria-pressed={active}
              title={m.label}
              className={`flex-shrink-0 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold leading-tight transition-colors ${
                active
                  ? 'bg-green-600 text-white shadow-sm'
                  : isDark
                    ? 'text-gray-300 hover:bg-gray-800 hover:text-white'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white'
              }`}
            >
              {m.short ?? m.label}
            </button>
          );
        })}
      </div>
    );
  };

  if (!isVertical) {
    const ROW1 = HEATMAP_METRIC_GROUPS.slice(0, 2); // Performance, Scores
    const ROW2 = HEATMAP_METRIC_GROUPS.slice(2);    // Valuation, Fundamentals, Activity
    return (
      <div className={`flex flex-col gap-y-1 min-w-0 max-w-full w-full ${className}`} role="group" aria-label="Heatmap metric">
        <div className="flex items-center gap-x-2 min-w-0 max-w-full overflow-x-auto whitespace-nowrap scrollbar-none">
          {ROW1.map(renderGroup)}
        </div>
        <div className="flex items-center gap-x-2 min-w-0 max-w-full overflow-x-auto whitespace-nowrap scrollbar-none">
          {ROW2.map(renderGroup)}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-3 ${className}`} role="group" aria-label="Heatmap metric">
      {HEATMAP_METRIC_GROUPS.map(renderGroup)}
    </div>
  );
}
