'use client';

import React, { useEffect, useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ResponsiveMarketHeatmap from '@/components/ResponsiveMarketHeatmap';
import type { CompanyNode } from '@/lib/heatmap/types';
import { useHeatmapMetric } from '@/hooks/useHeatmapMetric';
import { useAnalysisPrefetch } from '@/hooks/useAnalysisPrefetch';
import { HeatmapMetricChips } from '@/components/HeatmapMetricChips';
import { HeatmapLegend } from '@/components/HeatmapLegend';
import { HEATMAP_METRICS, isHeatmapMetric } from '@/lib/heatmap/metricValue';
import { METRIC_PAGES } from '@/lib/heatmap/metricPages';
import { HeatmapMethodology } from '@/components/HeatmapMethodology';
import { AnalysisStockSearch } from '@/components/AnalysisStockSearch';
import { logger } from '@/lib/utils/logger';
import { event } from '@/lib/ga';

interface HeatmapClientProps {
  initialHeatmapData?: any[];
}

/**
 * Interactive full-page heatmap client shell (hydrated with SSR top-cap rows).
 */
export default function HeatmapClient({ initialHeatmapData }: HeatmapClientProps) {
  const router = useRouter();
  // Timeframe je fixne nastavený na 'day'
  const timeframe = 'day';

  // Metrika heat mapy (Percent vs Mcap) - state lifting
  const { metric, setMetric } = useHeatmapMetric();
  // Locate-on-heatmap spotlight + Top 500 vs All universe toggle
  const [locateQuery, setLocateQuery] = useState('');
  const [universe, setUniverse] = useState<'all' | 'top500'>('all');
  const locatedSymbol = locateQuery.trim().toUpperCase() || null;

  // ?metric= z URL má prednosť pred localStorage — shareable linky
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('metric');
    if (fromUrl && isHeatmapMetric(fromUrl)) setMetric(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync metriky do URL cez replaceState — /heatmap?metric=pe je zdielateľný
  // (canonical ostáva /heatmap, SEO landing pages sú /heatmap/[slug])
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('metric') === metric) return;
    url.searchParams.set('metric', metric);
    window.history.replaceState(null, '', url.toString());
  }, [metric]);

  // Ensure heatmap page has normal font size
  useEffect(() => {
    document.body.classList.add('heatmap-page-wrapper');
    return () => {
      document.body.classList.remove('heatmap-page-wrapper');
    };
  }, []);

  // Handler pre exit fullscreen (návrat na homepage)
  const handleExitFullscreen = useCallback(() => {
    event('heatmap_fullscreen_toggle', { enabled: false });
    router.push('/');
  }, [router]);

  const handleTileClick = useCallback((company: CompanyNode) => {
    logger.debug('Heatmap tile clicked', { symbol: company.symbol });
    event('ticker_click', { ticker: company.symbol, click_source: 'heatmap' });
    router.push(`/analysis/${company.symbol.toUpperCase()}`);
  }, [router]);

  // Prefetch /analysis/[ticker] route (RSC + chunks) on tile hover
  const handleTileHover = useAnalysisPrefetch();

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-hidden bg-black text-white flex flex-col"
      suppressHydrationWarning
    >
      {/* 1. Interactive Heatmap Canvas Viewport */}
      <div className="h-[92vh] min-h-[580px] w-full flex flex-col flex-shrink-0 border-b border-gray-800">
        <div className="relative px-2 py-1.5 z-[100] text-white flex-shrink-0 flex items-center justify-between gap-2 sm:gap-4 bg-black border-b border-gray-800" style={{ pointerEvents: 'auto' }}>
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold mb-0 leading-tight truncate">
                Heatmap<span className="text-green-500">.{HEATMAP_METRICS.find(m => m.id === metric)?.label ?? 'Day change %'}</span>
              </h1>
              <p className="text-[9px] text-gray-400 hidden sm:block">
                Interactive US stock market visualization
              </p>
            </div>

            {/* Score methodology — ⓘ opens floating panel */}
            <details className="relative group shrink-0">
              <summary
                className="list-none cursor-pointer w-5 h-5 flex items-center justify-center rounded-full border border-gray-600 text-gray-400 hover:text-white hover:border-gray-400 transition-colors text-[10px] font-bold italic"
                title="How are the scores calculated?"
                aria-label="How are the scores calculated?"
              >
                i
              </summary>
              <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-14 sm:top-full sm:mt-2 sm:w-[400px] max-h-[70vh] overflow-y-auto bg-gray-900 border border-gray-700 rounded-lg p-3 shadow-xl z-[200]">
                <HeatmapMethodology />
              </div>
            </details>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* Global ticker search */}
            <div className="w-28 sm:w-64 min-w-0">
              <AnalysisStockSearch variant="dark" placeholder="Search…" />
            </div>

            {/* Exit fullscreen button */}
            <button
              onClick={handleExitFullscreen}
              className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg transition-colors duration-200 text-sm font-semibold shadow-md relative z-10 shrink-0"
              style={{ pointerEvents: 'auto' }}
              title="Exit fullscreen (back to homepage)"
              aria-label="Exit fullscreen"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
        </div>

        {/* Compact single-row toolbar: metrics + locate + universe + inline legend */}
        <div className="px-2 py-1.5 flex-shrink-0 bg-black border-b border-gray-800 flex items-center justify-between gap-2 flex-wrap z-[90] max-w-full overflow-x-hidden">
          <HeatmapMetricChips metric={metric} onMetricChange={setMetric} variant="dark" className="lg:w-auto lg:flex-1" />

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {/* Locate ticker directly on the heatmap (desktop + mobile) */}
            <div className="relative flex items-center">
              <input
                id="heatmap-locate"
                name="locate"
                type="text"
                value={locateQuery}
                onChange={(e) => setLocateQuery(e.target.value.toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 8))}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setLocateQuery('');
                  if (e.key === 'Enter' && locatedSymbol) router.push(`/analysis/${locatedSymbol}`);
                }}
                placeholder="Locate…"
                aria-label="Locate ticker on heatmap"
                className="w-24 sm:w-28 bg-gray-900 border border-gray-700 focus:border-yellow-400/80 rounded-full px-2.5 py-0.5 text-[11px] text-white placeholder-gray-500 outline-none transition-colors"
              />
              {locateQuery && (
                <button
                  type="button"
                  onClick={() => setLocateQuery('')}
                  aria-label="Clear located ticker"
                  className="absolute right-1.5 text-gray-400 hover:text-white text-xs leading-none"
                >
                  ×
                </button>
              )}
            </div>

            {/* Universe toggle: Top 500 vs All */}
            <div className="hidden md:inline-flex items-center rounded-full border border-gray-700 bg-gray-900/70 p-0.5 text-[10px] font-semibold" role="group" aria-label="Heatmap universe">
              <button
                type="button"
                onClick={() => setUniverse('top500')}
                aria-pressed={universe === 'top500'}
                className={`px-2 py-0.5 rounded-full transition-colors ${universe === 'top500' ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                Top 500
              </button>
              <button
                type="button"
                onClick={() => setUniverse('all')}
                aria-pressed={universe === 'all'}
                className={`px-2 py-0.5 rounded-full transition-colors ${universe === 'all' ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                All
              </button>
            </div>

            {/* Inline color legend (never covers tiles) */}
            <div className="hidden lg:flex items-center pl-1 border-l border-gray-800">
              <HeatmapLegend timeframe={timeframe} metric={metric} variant="inline" />
            </div>
          </div>
        </div>

        {/* Heatmap canvas */}
        <div
          className="flex-1 min-h-0 relative w-full"
          style={{ overflow: 'hidden', width: '100%' }}
        >
          <ResponsiveMarketHeatmap
            sectorLabelVariant="full"
            apiEndpoint="/api/heatmap"
            onTileClick={handleTileClick}
            onTileHover={handleTileHover}
            autoRefresh={true}
            refreshInterval={60000}
            initialTimeframe={timeframe}
            controlledMetric={metric}
            onMetricChange={setMetric}
            hideMetricButtons={true}
            hideMobileHeader={true}
            showLegend={false}
            highlightedSymbol={locatedSymbol}
            maxCompanies={universe === 'top500' ? 500 : null}
            initialHeatmapData={initialHeatmapData}
            initialFetchDelayMs={250}
          />
        </div>

        {/* Compact bottom legend bar on mobile/tablet (never covers tiles) */}
        <div className="flex lg:hidden items-center justify-center py-1 px-2 flex-shrink-0 bg-black border-t border-gray-800">
          <HeatmapLegend timeframe={timeframe} metric={metric} variant="inline" />
        </div>
      </div>

      {/* 2. Visible SEO Guide & FAQ Section (eliminates Google Soft 404) */}
      <section className="bg-gray-950 text-gray-300 py-10 px-4 sm:px-6 lg:px-8 border-t border-gray-800">
        <div className="max-w-7xl mx-auto space-y-10">
          <div>
            <h2 className="text-2xl font-bold text-white mb-3">US Stock Market Heatmap Guide</h2>
            <p className="text-gray-400 text-sm leading-relaxed max-w-4xl">
              An interactive visual map of 1,000+ US publicly traded companies across all major S&amp;P 500 sectors:
              Technology, Healthcare, Financial Services, Consumer Cyclical, Industrials, Energy, Communication Services,
              Consumer Defensive, Utilities, Real Estate, and Basic Materials.
              Tile size reflects market capitalization, while color reveals relative strength across 27 fundamental and performance metrics.
            </p>
          </div>

          {/* Metric Landing Pages */}
          <div>
            <h3 className="text-base font-semibold text-white mb-3">27 Performance &amp; Valuation Views</h3>
            <div className="flex flex-wrap gap-2">
              {METRIC_PAGES.map((p) => (
                <Link
                  key={p.slug}
                  href={`/heatmap/${p.slug}`}
                  className="px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-800 text-xs font-medium text-gray-300 hover:text-white hover:border-gray-600 transition-colors"
                >
                  {p.h1}
                </Link>
              ))}
            </div>
          </div>

          {/* FAQ matching JSON-LD Schema */}
          <div>
            <h3 className="text-base font-semibold text-white mb-4">Frequently Asked Questions</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-white mb-1">What is a stock market heatmap?</h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  A market heatmap is a treemap visualization where each tile is a publicly traded company, sized by market capitalization and colored by a selected metric — such as daily % change, weekly/monthly performance, valuation multiples, or financial health scores.
                </p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-white mb-1">What metrics can the heatmap display?</h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  The heatmap supports 27 metrics including price performance (day, week, month, YTD, 1-year change), valuation ratios (P/E, forward P/E, P/S, P/B, PEG, EV/EBITDA), fundamental scores (Altman Z, Piotroski F-score, Beneish M-score), and activity signals (relative volume, movers Z-score).
                </p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-white mb-1">How often is the heatmap data updated?</h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Prices refresh roughly every minute during pre-market (4:00 AM – 9:30 AM ET), regular trading hours, and after-hours sessions. Fundamental metrics and financial statement scores are updated daily from SEC EDGAR filings.
                </p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-white mb-1">What does tile color mean?</h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Green tiles indicate a favorable value for the selected metric (e.g. positive return, high health score, or attractive valuation), red tiles indicate an unfavorable value, and neutral dark tiles indicate that the metric is not applicable or unavailable.
                </p>
              </div>
            </div>
          </div>

          {/* Quick links to top stocks */}
          <div>
            <h3 className="text-sm font-semibold text-white mb-2">Track Top S&amp;P 500 Companies</h3>
            <div className="flex flex-wrap gap-2 text-xs text-gray-400">
              {['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'JPM', 'UNH', 'XOM', 'V', 'JNJ', 'WMT', 'PG', 'AMD', 'COST', 'BAC', 'CRM'].map((sym) => (
                <Link
                  key={sym}
                  href={`/analysis/${sym}`}
                  className="hover:text-blue-400 underline decoration-gray-700"
                >
                  {sym} Analysis
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
