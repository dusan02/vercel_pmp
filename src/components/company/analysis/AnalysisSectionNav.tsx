'use client';

import { useEffect, useRef, useState } from 'react';

export interface SectionNavItem {
  id: string;
  label: string;
}

export type AnalysisViewMode = 'all' | 'investor' | 'trader';

const VIEW_MODES: { id: AnalysisViewMode; label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Show full analysis (fundamental + technical)' },
  { id: 'investor', label: 'Investor', title: 'Focus on valuation, financials, Sankey, earnings & peers' },
  { id: 'trader', label: 'Trader', title: 'Focus on price action, dip curve, intraday VWAP & catalysts' },
];

export function AnalysisSectionNav({
  ticker,
  formattedPrice,
  items,
}: {
  ticker: string;
  formattedPrice: string | null;
  items: SectionNavItem[];
}) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? 'price-chart');
  const [viewMode, setViewMode] = useState<AnalysisViewMode>('all');
  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem('pmp:analysis-view');
      if (saved === 'investor' || saved === 'trader' || saved === 'all') {
        setViewMode(saved);
        document.documentElement.dataset.analysisView = saved;
      }
    } catch {}
    return () => {
      delete document.documentElement.dataset.analysisView;
    };
  }, []);

  const handleViewMode = (mode: AnalysisViewMode) => {
    setViewMode(mode);
    document.documentElement.dataset.analysisView = mode;
    try {
      localStorage.setItem('pmp:analysis-view', mode);
    } catch {}
  };

  // Keep the active pill centered inside the horizontal sticky bar on mobile
  // without ever interfering with vertical page scrolling.
  useEffect(() => {
    const nav = navRef.current;
    const el = itemRefs.current[activeId];
    if (!nav || !el || nav.scrollWidth <= nav.clientWidth) return;
    const targetLeft = el.offsetLeft - nav.clientWidth / 2 + el.clientWidth / 2;
    nav.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (!elements.length) return;

    const ratios = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        // Pick the topmost section that is currently intersecting, or highest ratio
        let bestId: string | null = null;
        let bestRatio = 0;
        for (const el of elements) {
          const r = ratios.get(el.id) ?? 0;
          if (r > bestRatio) {
            bestRatio = r;
            bestId = el.id;
          }
        }
        if (bestId) setActiveId(bestId);
      },
      { rootMargin: '-80px 0px -55% 0px', threshold: [0, 0.1, 0.25, 0.5, 0.75] },
    );

    for (const el of elements) io.observe(el);
    return () => io.disconnect();
  }, [items]);

  return (
    <nav
      ref={navRef}
      aria-label="Analysis sections"
      className="sticky top-0 z-20 mb-4 -mx-4 px-4 sm:mx-0 sm:px-3 py-1.5 sm:py-2 bg-gray-50/95 dark:bg-gray-900/95 backdrop-blur-md border-b sm:border sm:rounded-xl border-gray-200/80 dark:border-gray-800/80 flex items-center justify-between gap-3 overflow-x-auto scrollbar-none shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-center gap-1 shrink-0">
        <span className="hidden sm:inline-flex items-center gap-1.5 pr-2.5 mr-1 border-r border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-800 dark:text-gray-100 tabular-nums">
          {ticker}
          {formattedPrice != null && (
            <span className="font-semibold text-gray-500 dark:text-gray-400">
              ${formattedPrice}
            </span>
          )}
        </span>
        {items.map((item) => {
          const active = activeId === item.id;
          return (
            <a
              key={item.id}
              ref={(node) => { itemRefs.current[item.id] = node; }}
              href={`#${item.id}`}
              onClick={() => setActiveId(item.id)}
              aria-current={active ? 'location' : undefined}
              className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 font-semibold shadow-sm'
                  : 'font-medium text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white/70 dark:hover:bg-gray-800/70'
              }`}
            >
              {item.label}
            </a>
          );
        })}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div
          role="group"
          aria-label="Analysis focus mode"
          className="inline-flex items-center rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-100/80 dark:bg-gray-800/80 p-0.5 text-[11px]"
        >
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleViewMode(m.id)}
              title={m.title}
              aria-pressed={viewMode === m.id}
              className={`px-2 py-0.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                viewMode === m.id
                  ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <a
          href="#top"
          className="hidden md:inline-flex items-center text-[11px] font-medium text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap shrink-0"
        >
          ↑ Top
        </a>
      </div>
    </nav>
  );
}
