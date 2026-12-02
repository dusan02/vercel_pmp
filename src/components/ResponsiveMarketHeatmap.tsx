'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { CompanyNode, HeatmapMetric } from '@/lib/heatmap/types';
import { useElementResize } from '@/hooks/useElementResize';
import { useHeatmapData } from '@/hooks/useHeatmapData';
import { useHeatmapMetric } from '@/hooks/useHeatmapMetric';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { HeatmapMetricButtons } from './HeatmapMetricButtons';

// Dynamic import for new mobile treemap (client-side only)
const MobileTreemapNew = dynamic(
  () => import('@/components/MobileTreemapNew').then(mod => ({ default: mod.MobileTreemapNew })),
  { 
    ssr: false,
    loading: () => (
      <div className="h-full w-full bg-black flex items-center justify-center">
        <div className="text-white text-sm">Loading mobile heatmap...</div>
      </div>
    )
  }
);

// Desktop heatmap is heavy (D3, tooltip, canvas). Load it only when needed so mobile bundle stays lean.
const DesktopMarketHeatmap = dynamic(
  () => import('@/components/MarketHeatmap').then((mod) => ({ default: mod.MarketHeatmap })),
  {
    ssr: false,
    loading: () => (
      <div className="absolute inset-0 flex items-center justify-center bg-black text-white text-sm">
        Loading desktop heatmap...
      </div>
    ),
  }
);

export type ResponsiveMarketHeatmapProps = {
  /** API endpoint pre načítanie dát (default: /api/heatmap) */
  apiEndpoint?: string;
  /** Callback pri kliknutí na dlaždicu */
  onTileClick?: (company: CompanyNode) => void;
  /** Callback pri hover na dlaždicu (null pri odchode) — používa sa na prefetch analysis dát */
  onTileHover?: (company: CompanyNode | null) => void;
  /** Automatické obnovovanie dát */
  autoRefresh?: boolean;
  /** Interval obnovovania v ms (default: 30000 = 30s) */
  refreshInterval?: number;
  /** Počiatočný timeframe */
  initialTimeframe?: 'day' | 'week' | 'month';
  /** Počiatočný metric (ak je poskytnutý, prepíše default z hooku) */
  initialMetric?: HeatmapMetric;
  /** Kontrolovaný metric (ak je poskytnutý, prepíše vnútorný state) - DEPRECATED: use initialMetric */
  controlledMetric?: HeatmapMetric;
  /** Callback pri zmene metriky (ak je poskytnutý, volá sa pri každej zmene) */
  onMetricChange?: (metric: HeatmapMetric) => void;
  /** Skryť buttony pre prepínanie metriky (ak sú kontrolované zvonka) */
  hideMetricButtons?: boolean;
  /** Hide the inner MobileHeatmapHeader when the parent route already renders a header */
  hideMobileHeader?: boolean;
  /** Variant sector labels: 'compact' for homepage, 'full' for heatmap page */
  sectorLabelVariant?: 'compact' | 'full';
  /** Signalizuje, či je heatmap aktívny view (pre automatické zatvorenie sheetu) */
  activeView?: string | undefined;
  /** SSR pre-fetched heatmap data (compact rows format from API) */
  initialHeatmapData?: any[] | undefined;
  /** Delay (ms) before background refresh when initial/cached data is present */
  initialFetchDelayMs?: number | undefined;
  /** Whether to show the floating color-scale legend inside the canvas (default: true). */
  showLegend?: boolean | undefined;
  /** Optional ticker symbol highlighted via "Locate on heatmap". */
  highlightedSymbol?: string | null | undefined;
  /** Optional cap on number of companies displayed (e.g. 500 for "Top 500" mode). */
  maxCompanies?: number | null | undefined;
};

/**
 * Wrapper komponent, ktorý poskytuje responzívnu veľkosť
 * a načítava dáta z API pomocou useHeatmapData hooku
 */
export const ResponsiveMarketHeatmap: React.FC<ResponsiveMarketHeatmapProps> = ({
  apiEndpoint = '/api/heatmap',
  onTileClick,
  onTileHover,
  autoRefresh = true,
  refreshInterval = 60000,
  initialTimeframe = 'day',
  initialMetric,
  controlledMetric,
  onMetricChange,
  hideMetricButtons = false,
  hideMobileHeader = false,
  sectorLabelVariant = 'compact',
  activeView,
  initialHeatmapData,
  initialFetchDelayMs,
  showLegend = true,
  highlightedSymbol,
  maxCompanies,
}) => {
  // Resize hook
  const { ref, size } = useElementResize();
  const width = size.width;
  const height = size.height;

  const [isMounted, setIsMounted] = useState(false);

  // Use hook for reliable desktop/mobile detection (consistent with other components)
  const isMobile = useMediaQuery('(max-width: 767px)');

  // Centralized metric state management
  // Use controlledMetric if provided (for external control), otherwise use hook.
  // When a caller specifies controlledMetric or initialMetric, don't let localStorage
  // overwrite the intended route/embed metric on hydration.
  const hasExplicitMetric = controlledMetric !== undefined || initialMetric !== undefined;
  const { metric: centralizedMetric, setMetric: setMetricInternal } = useHeatmapMetric(
    controlledMetric ?? initialMetric ?? 'percent',
    {
      useStoredPreference: !hasExplicitMetric,
      persistPreference: !hasExplicitMetric,
    },
  );

  // Data fetching hook
  // OPTIMIZATION: On mobile, use same refresh interval but ensure minimum 30s for battery
  const mobileRefreshInterval = isMobile ? Math.max(refreshInterval, 60000) : refreshInterval; // Min 60s on mobile (battery)

  const {
    data,
    loading,
    error,
    lastUpdated,
    timeframe,
    refetch
  } = useHeatmapData({
    apiEndpoint,
    refreshInterval: mobileRefreshInterval,
    initialTimeframe,
    autoRefresh: autoRefresh && isMounted, // Only auto-refresh after mount
    initialHeatmapData,
    initialFetchDelayMs,
    // Keep-alive tabs stay mounted while hidden — pause polling then.
    // undefined activeView (e.g. /heatmap page) = always active.
    active: activeView === undefined || activeView === 'heatmap',
  });

  // Eagerly start downloading the active heatmap bundle on mount rather than
  // waiting for ResizeObserver to resolve non-zero dimensions first.
  useEffect(() => {
    if (process.env.JEST_WORKER_ID) return;
    if (isMobile) {
      void import('@/components/MobileTreemapNew');
    } else {
      void import('@/components/MarketHeatmap');
    }
  }, [isMobile]);

  // Single source of truth: controlled prop, else the centralized (localStorage) hook
  const metric = controlledMetric ?? centralizedMetric;

  // Handle metric change — update centralized state (when uncontrolled) and notify parent
  const setMetric = (newMetric: HeatmapMetric) => {
    if (controlledMetric === undefined) {
      setMetricInternal(newMetric);
    }
    if (onMetricChange) {
      onMetricChange(newMetric);
    }
  };

  // Zabezpeč, že komponent je mounted (hydration safety)
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Vypočítaj vek dát pre zobrazenie
  const getDataAgeDisplay = (): string | null => {
    if (!lastUpdated) return null;

    // Check if lastUpdated is a valid date string
    const date = new Date(lastUpdated);
    if (isNaN(date.getTime())) return null;

    const ageMs = Date.now() - date.getTime();
    const ageMinutes = Math.floor(ageMs / 60000);
    if (ageMinutes < 1) return 'just now';
    if (ageMinutes === 1) return '1 min ago';
    return `${ageMinutes} min ago`;
  };

  const dataAgeDisplay = getDataAgeDisplay();
  const isDataStale = lastUpdated ? (Date.now() - new Date(lastUpdated).getTime()) > 10 * 60 * 1000 : false;

  // Render content logic
  const renderContent = () => {
    // DESKTOP ONLY: Don't render until we have valid dimensions.
    // On mobile, skip this gate entirely — MobileTreemapNew handles its own
    // dimension measurement. When the mobile-app-screen is hidden (display:none),
    // useElementResize returns 0x0 which would block rendering indefinitely.
    const minDimension = 50;

    if (!isMobile && (!width || !height || width < minDimension || height < minDimension)) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 z-40 bg-white dark:bg-transparent">
          <div className="animate-pulse text-sm text-gray-400">
            Measuring container...
          </div>
        </div>
      );
    }

    // Show loading only when we genuinely have no data yet
    // Cache is now read synchronously so data is usually available on first render
    const hasNoData = !data || data.length === 0;
    const shouldShowLoading = loading && hasNoData;

    if (shouldShowLoading) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-40 bg-white dark:bg-transparent">
          <div className="animate-spin rounded-full border-b-2 border-blue-600 w-8 h-8" />
          <span className="text-base font-semibold text-gray-900 dark:text-white">
            Loading heatmap data...
          </span>
          <span className="text-sm text-center max-w-xs text-gray-500 dark:text-gray-400">
            This may take up to 30 seconds on first load
          </span>
        </div>
      );
    }

    // Error state
    if (error && (!data || data.length === 0)) {
      return (
        <div className="absolute inset-0 flex items-center justify-center text-red-500 bg-white dark:bg-black z-40">
          <div className="text-center">
            <p className="mb-2 font-bold">Error loading heatmap</p>
            <p className="text-sm text-gray-500 mb-4">{error}</p>
            <button
              onClick={() => refetch()}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }

    // No data state - REFAKTOROVANÝ
    if (!data || data.length === 0) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-40 bg-white dark:bg-transparent">
          <div className="text-6xl mb-2 opacity-50 grayscale">
            📈
          </div>
          <span className="text-base font-semibold text-gray-900 dark:text-white">
            Data are loading
          </span>
          <span className="text-sm text-gray-500 dark:text-gray-400">
            Heatmap data is loading...
          </span>
        </div>
      );
    }

    // Mobile: MobileTreemapNew | Desktop: MarketHeatmap
    if (isMobile) {
      return (
        <MobileTreemapNew
          data={data || []}
          timeframe={timeframe}
          metric={metric}
          highlightedSymbol={highlightedSymbol}
          onMetricChange={setMetric}
          {...(onTileClick ? { onTileClick } : {})}
          activeView={activeView}
          hideHeader={hideMobileHeader}
        />
      );
    }

    // Desktop: Always show Heatmap (removed sector list for mobile per user request)
    return (
      <>
        {/* Metric selector - top left overlay (only if not hidden, and not on mobile - mobile has it in header) */}
        {!hideMetricButtons && !isMobile && (
          <div className="absolute top-2 left-2 z-50 flex gap-2">
            <div className="bg-black/70 backdrop-blur-sm rounded-lg p-1">
              <HeatmapMetricButtons
                metric={metric}
                onMetricChange={setMetric}
              />
            </div>
          </div>
        )}

        {/* Heatmap */}
        <DesktopMarketHeatmap
          data={maxCompanies && maxCompanies > 0 ? data.slice(0, maxCompanies) : data}
          width={width}
          height={height}
          {...(onTileClick ? { onTileClick } : {})}
          {...(onTileHover ? { onTileHover } : {})}
          timeframe={timeframe}
          metric={metric}
          sectorLabelVariant={sectorLabelVariant}
          zoomedSector={null}
          showLegend={showLegend}
          highlightedSymbol={highlightedSymbol}
        />

        {/* Last updated indicator - only on desktop (mobile has it in header or can be added) */}

      </>
    );
  };

  // Fallback: If dimensions are still 0 after mount, try to get from parent
  useEffect(() => {
    if (ref.current && (width === 0 || height === 0)) {
      const element = ref.current;
      const parent = element.parentElement;
      if (parent) {
        const parentRect = parent.getBoundingClientRect();
        if (parentRect.width > 0 && parentRect.height > 0) {
          // Force a re-measure by triggering a resize
          window.dispatchEvent(new Event('resize'));
        }
      }
    }
  }, [width, height]);

  return (
    <div
      ref={ref}
      className="h-full w-full relative mobile-heatmap-wrapper"
      style={{
        margin: 0,
        padding: 0,
        boxSizing: 'border-box',
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: isMobile ? '0px' : '400px', // Ensure minimum height for desktop, fill available on mobile
        // CRITICAL: Remove overflow from outer container - let MarketHeatmap handle scrolling
        // This prevents double scrollbars (one here, one in MarketHeatmap)
        overflow: 'hidden', // Always hidden - MarketHeatmap handles its own scrolling
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {renderContent()}
    </div>
  );
};

export default ResponsiveMarketHeatmap;
