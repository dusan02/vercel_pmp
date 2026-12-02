/**
 * Heatmap Metric Chips — compact single-row selector for the most-used
 * metrics + a "More metrics" popover grouping all 26 metrics by family.
 *
 * Keeps the header uncluttered and frees vertical space for the heatmap
 * canvas while keeping every metric 2 clicks away.
 */

'use client';

import React, { useState, useEffect, useRef } from 'react';
import type { HeatmapMetric } from '@/lib/heatmap/types';
import { HEATMAP_METRICS, HEATMAP_METRIC_GROUPS } from '@/lib/heatmap/metricValue';
import { event } from '@/lib/ga';

const PRIMARY_METRIC_IDS: HeatmapMetric[] = ['percent', 'week', 'ytd', 'pe', 'health', 'valuation'];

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
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const isDark = variant === 'dark';
  const isVertical = orientation === 'vertical';

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen]);

  if (!mounted) {
    const placeholderH = isVertical ? 'h-7' : 'h-[26px]';
    return (
      <div className={`${placeholderH} rounded-lg animate-pulse ${isDark ? 'bg-slate-800/60' : 'bg-slate-200 dark:bg-slate-800/60'} ${className}`} aria-hidden="true" />
    );
  }

  const handleSelect = (id: HeatmapMetric) => {
    setPopoverOpen(false);
    if (id === metric) return;
    onMetricChange(id);
    event('heatmap_change', { metric: id, timeframe: 'day' });
  };

  const chipClass = (active: boolean) =>
    `flex-shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold transition-colors ${
      active
        ? 'bg-green-600 border-green-600 text-white'
        : isDark
          ? 'border-gray-700 text-gray-300 hover:border-gray-400 hover:text-white bg-gray-900/60'
          : 'border-slate-300 text-slate-600 hover:border-slate-500 hover:text-slate-900 bg-white dark:bg-transparent dark:border-gray-600 dark:text-gray-300 dark:hover:border-gray-400 dark:hover:text-white'
    }`;

  const renderGroup = (group: (typeof HEATMAP_METRIC_GROUPS)[number]) => (
    <div key={group} className="flex flex-col gap-1">
      <span className={`text-[9px] uppercase tracking-wider font-semibold select-none ${isDark ? 'text-gray-400' : 'text-slate-400'}`}>
        {group}
      </span>
      <div className="flex flex-wrap gap-1">
        {HEATMAP_METRICS.filter((m) => m.group === group).map((m) => {
          const active = m.id === metric;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelect(m.id)}
              aria-pressed={active}
              title={m.label}
              className={chipClass(active)}
            >
              {m.short ?? m.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  if (!isVertical) {
    const primaryMetrics = PRIMARY_METRIC_IDS
      .map((id) => HEATMAP_METRICS.find((m) => m.id === id))
      .filter((m): m is (typeof HEATMAP_METRICS)[number] => !!m);
    const activeExtra = !PRIMARY_METRIC_IDS.includes(metric)
      ? HEATMAP_METRICS.find((m) => m.id === metric) ?? null
      : null;

    return (
      <div className={`relative flex items-center gap-1.5 flex-wrap sm:flex-nowrap ${className}`} role="group" aria-label="Heatmap metric">
        <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap scrollbar-none">
          {primaryMetrics.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelect(m.id)}
              aria-pressed={m.id === metric}
              title={m.label}
              className={chipClass(m.id === metric)}
            >
              {m.short ?? m.label}
            </button>
          ))}
          {activeExtra && (
            <button
              key={activeExtra.id}
              type="button"
              onClick={() => setPopoverOpen((v) => !v)}
              aria-pressed={true}
              title={activeExtra.label}
              className={chipClass(true)}
            >
              {activeExtra.short ?? activeExtra.label}
            </button>
          )}
        </div>

        <div ref={popoverRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            aria-expanded={popoverOpen}
            className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold transition-colors ${
              popoverOpen
                ? 'border-gray-400 text-white bg-gray-800'
                : isDark
                  ? 'border-gray-700 text-gray-300 hover:border-gray-400 hover:text-white bg-gray-900/60'
                  : 'border-slate-300 text-slate-600 hover:border-slate-500 hover:text-slate-900 bg-white dark:bg-transparent dark:border-gray-600 dark:text-gray-300'
            }`}
          >
            <span>More</span>
            <span className="text-[9px] opacity-75" aria-hidden="true">{popoverOpen ? '▴' : '▾'}</span>
          </button>

          {popoverOpen && (
            <div
              className={`absolute left-0 top-full mt-1.5 w-[320px] sm:w-[440px] max-h-[70vh] overflow-y-auto rounded-lg border p-3 shadow-2xl z-[250] flex flex-col gap-2.5 ${
                isDark
                  ? 'bg-gray-950/98 border-gray-700 text-white'
                  : 'bg-white dark:bg-gray-950 border-slate-200 dark:border-gray-700'
              }`}
            >
              {HEATMAP_METRIC_GROUPS.map(renderGroup)}
            </div>
          )}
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
