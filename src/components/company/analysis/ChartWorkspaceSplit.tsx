'use client';

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { event as gaEvent } from '@/lib/ga';

const STORAGE_KEY = 'pmp:analysis:chartExpanded';

interface ChartWorkspaceSplitProps {
  ticker: string;
  chart: React.ReactNode;
  sidebar: React.ReactNode;
}

/**
 * Desktop (lg+) split workspace for Row 2: Price History chart on the left,
 * Profile Radar + Gaussian RSI & Dip on the right, separated by a slim
 * vertical toggle handle that expands the chart to full width (and collapses
 * the sidebar) in one click.
 */
export function ChartWorkspaceSplit({ ticker, chart, sidebar }: ChartWorkspaceSplitProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === '1') setExpanded(true);
    } catch {
      /* ignore private mode */
    }
  }, []);

  const toggle = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore private mode */
      }
      gaEvent('chart_expand_toggle', { state: next ? 'expanded' : 'split', ticker });
      return next;
    });
  };

  return (
    <div
      className={`mb-4 grid grid-cols-1 gap-4 lg:gap-0 lg:items-stretch ${
        expanded
          ? 'lg:grid-cols-[minmax(0,1fr)_1.25rem]'
          : 'lg:grid-cols-[minmax(0,1fr)_1.25rem_23.5rem]'
      }`}
    >
      <div id="price-chart" className="scroll-mt-16 min-w-0 h-full">
        {chart}
      </div>

      {/* Slim vertical expand/collapse rail between Chart and Profile/Dip (desktop lg+ only) */}
      <div className="hidden lg:flex items-stretch justify-center px-0.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!expanded}
          aria-label={expanded ? 'Show Profile & RSI panel' : 'Expand Price History chart to full width'}
          title={expanded ? 'Show Profile & RSI panel' : 'Expand chart to full width'}
          className="group relative flex w-4 flex-col items-center justify-center rounded-lg text-gray-400 dark:text-gray-500 hover:bg-blue-50/90 dark:hover:bg-blue-950/40 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <span
            aria-hidden="true"
            className="w-px flex-1 bg-gray-200/70 dark:bg-gray-800 group-hover:bg-blue-300 dark:group-hover:bg-blue-700 transition-colors my-2"
          />
          <span className="flex h-12 w-4 items-center justify-center rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xs group-hover:border-blue-300 dark:group-hover:border-blue-700 group-hover:shadow-sm transition-all">
            {expanded ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
          <span
            aria-hidden="true"
            className="w-px flex-1 bg-gray-200/70 dark:bg-gray-800 group-hover:bg-blue-300 dark:group-hover:bg-blue-700 transition-colors my-2"
          />
        </button>
      </div>

      {/* Right sidebar — hidden on desktop when chart is expanded, always visible stacked on mobile */}
      <div className={`${expanded ? 'lg:hidden' : 'flex'} flex flex-col gap-4 min-w-0`}>
        {sidebar}
      </div>
    </div>
  );
}
