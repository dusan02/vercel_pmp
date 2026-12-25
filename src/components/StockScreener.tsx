'use client';

import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Download, GitCompare, SlidersHorizontal, ArrowUp } from 'lucide-react';
import { UniversalTable, type ColumnDef } from './UniversalTable';
import { useScreener } from '@/hooks/useScreener';
import { useSavedScreens, MAX_SAVED_SCREENS } from '@/hooks/useSavedScreens';
import {
  type ScreenerResult,
  type PeMedianWindowId,
  SORT_OPTIONS,
  SECTORS,
  MARKET_CAP_PRESETS,
  MARKET_RANGE_FILTERS,
  METRIC_FILTERS,
  INSIDER_RANGE_FILTERS,
  ANALYSIS_RANGE_FILTERS,
  PE_MEDIAN_WINDOWS,
  PRESET_GROUPS,
  ADVANCED_FILTERS,
} from '@/lib/utils/screener';
import { buildScreenerCsv } from '@/lib/utils/screenerCsv';
import VerdictMatrix from './VerdictMatrix';
import {
  COLUMN_VIEWS,
  type ColumnViewId,
  FILTER_DRAWER_TABS,
  type FilterTabId,
  PINNED_COLUMN,
  PRESET_OPTIONS,
  buildScreenerColumns,
  columnLabel,
  ScreenerMobileCard,
} from './screener/screenerColumns';
import { ScreenerFilterDrawer, ScreenerActiveChips } from './screener/ScreenerFilterDrawer';
import { ScreenerColumnPicker } from './screener/ScreenerColumnPicker';

const OVERVIEW_KEYS = COLUMN_VIEWS.find((v) => v.id === 'overview')?.keys ?? [];
const PAGE_SIZES = [25, 50, 100] as const;

interface StockScreenerProps {
  initialData?: ScreenerResult[] | undefined;
  initialTotal?: number | undefined;
  initialIndustries?: string[] | undefined;
  initialIndustriesBySector?: Record<string, string[]> | undefined;
}

export default function StockScreener({ initialData, initialTotal, initialIndustries, initialIndustriesBySector }: StockScreenerProps) {
  const router = useRouter();
  const screener = useScreener({
    initialLimit: 25,
    defaultMinHealth: 0,
    defaultMinProfit: 0,
    defaultMinValue: 0,
    initialData,
    initialTotal,
    initialIndustries,
    initialIndustriesBySector,
  });
  const {
    results, pagination, loading, page, setPage, limit, setPageSize,
    scoreRanges, setScoreRange,
    advanced, setAdvancedValue,
    selectedSector, setSelectedSector,
    selectedIndustry, setSelectedIndustry,
    searchQuery, setSearchQuery,
    industries,
    marketCapPreset, setMarketCapPreset,
    trendConfirmed, setTrendConfirmed,
    excludeEtfs, setExcludeEtfs,
    verdictFilters, setVerdictFilter,
    metricRanges, setMetricRange,
    sortField, sortOrder, handleSort, setSort,
    resetFilters, clearConditions, hasActiveFilters, applyPreset,
    buildParamsString, restoreFromParams, isPresetActive,
  } = screener;
  const savedScreens = useSavedScreens();
  const [screenName, setScreenName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  // Mobile UX state: collapse Matrix + Universe controls by default on < lg so
  // stock results appear near the first fold; top segmented Cards | Table switch.
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileDisplayMode, setMobileDisplayMode] = useState<'cards' | 'table'>('cards');

  // 1v1 Compare selection (max 2 checkboxes, or auto-ready when exactly 2 results match)
  const [comparePicked, setComparePicked] = useState<string[]>([]);
  const compareSelectedSet = useMemo(() => new Set(comparePicked), [comparePicked]);
  const toggleComparePick = useCallback((symbol: string) => {
    setComparePicked((prev) => {
      if (prev.includes(symbol)) return prev.filter((s) => s !== symbol);
      if (prev.length >= 2) return prev;
      return [...prev, symbol];
    });
  }, []);

  const comparePair: [string, string] | null = useMemo(() => {
    if (comparePicked.length === 2) return [comparePicked[0]!, comparePicked[1]!];
    if (comparePicked.length === 0 && results.length === 2) return [results[0]!.symbol, results[1]!.symbol];
    return null;
  }, [comparePicked, results]);

  const handleTickerClick = (ticker: string) => {
    router.push(`/analysis/${ticker}`);
  };

  const allColumns = useMemo(
    () => buildScreenerColumns(sortField, sortOrder, { selected: compareSelectedSet, onToggle: toggleComparePick }),
    [sortField, sortOrder, compareSelectedSet, toggleComparePick],
  );
  const allColumnKeys = useMemo(() => allColumns.map((c) => c.key), [allColumns]);

  const [columnView, setColumnView] = useState<ColumnViewId>('overview');
  const [customCols, setCustomCols] = useState<string[]>([]);
  const [showColPicker, setShowColPicker] = useState(false);
  const [activeFilterTab, setActiveFilterTab] = useState<FilterTabId | null>(null);
  const [peMedWindow, setPeMedWindow] = useState<PeMedianWindowId>('3y');

  const activePeMedWindow = PE_MEDIAN_WINDOWS.find((w) => metricRanges[w.key] !== undefined)
    ?? PE_MEDIAN_WINDOWS.find((w) => w.key === sortField);
  useEffect(() => {
    if (activePeMedWindow && activePeMedWindow.id !== peMedWindow) setPeMedWindow(activePeMedWindow.id);
  }, [activePeMedWindow, peMedWindow]);

  const peMedDef = PE_MEDIAN_WINDOWS.find((w) => w.id === peMedWindow) ?? PE_MEDIAN_WINDOWS[1];
  const changePeMedWindow = (id: PeMedianWindowId) => {
    const next = PE_MEDIAN_WINDOWS.find((w) => w.id === id);
    if (!next || next.id === peMedDef.id) return;
    const r = metricRanges[peMedDef.key];
    if (r) { setMetricRange(peMedDef.key, undefined); setMetricRange(next.key, r); }
    if (sortField === peMedDef.key) setSort(next.key, sortOrder);
    setPeMedWindow(id);
  };

  const advancedActiveCount = ADVANCED_FILTERS.filter((d) => d.active(advanced[d.key])).length;
  const METRIC_KEY_SET = useMemo(
    () => new Set<string>([...MARKET_RANGE_FILTERS, ...METRIC_FILTERS, ...INSIDER_RANGE_FILTERS, ...ANALYSIS_RANGE_FILTERS].map((d) => d.key)),
    [],
  );
  const metricsActiveCount = Object.keys(metricRanges).filter((k) => METRIC_KEY_SET.has(k)).length;
  const metricsActive = metricsActiveCount > 0;
  const scoreActiveCount = Object.keys(scoreRanges).length;
  const nonSearchConditionCount =
    scoreActiveCount +
    metricsActiveCount +
    advancedActiveCount +
    (selectedSector ? 1 : 0) +
    (selectedIndustry ? 1 : 0) +
    (marketCapPreset !== 'all' ? 1 : 0) +
    (trendConfirmed ? 1 : 0) +
    (excludeEtfs ? 1 : 0) +
    Object.keys(verdictFilters).length;

  const tabActiveCount = (tab: (typeof FILTER_DRAWER_TABS)[number]): number => {
    let n = tab.keys.filter((k) => metricRanges[k] !== undefined).length;
    if ('includesScores' in tab && tab.includesScores) n += scoreActiveCount;
    if ('includesAdvanced' in tab && tab.includesAdvanced) n += advancedActiveCount;
    return n;
  };

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const fromUrl = sp.get('view') as ColumnViewId | null;
    const fromStore = localStorage.getItem('screener-column-view') as ColumnViewId | null;
    const initial = fromUrl ?? fromStore;
    if (initial && COLUMN_VIEWS.some((v) => v.id === initial)) setColumnView(initial);
    const colsParam = sp.get('cols');
    const stored = localStorage.getItem('screener-custom-cols');
    try {
      if (colsParam) setCustomCols(colsParam.split(',').map((s) => s.trim()).filter(Boolean));
      else if (stored) setCustomCols(JSON.parse(stored) as string[]);
    } catch { /* ignore malformed stored state */ }
  }, []);

  useEffect(() => {
    localStorage.setItem('screener-column-view', columnView);
    if (window.location.pathname !== '/screener') return;
    const sp = new URLSearchParams(window.location.search);
    if (columnView === 'overview') sp.delete('view'); else sp.set('view', columnView);
    const qs = sp.toString();
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }, [columnView]);

  useEffect(() => {
    if (customCols.length > 0) localStorage.setItem('screener-custom-cols', JSON.stringify(customCols));
    if (window.location.pathname !== '/screener') return;
    const sp = new URLSearchParams(window.location.search);
    if (columnView === 'custom' && customCols.length > 0) sp.set('cols', customCols.join(','));
    else sp.delete('cols');
    const qs = sp.toString();
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }, [customCols, columnView]);

  const columnMap = useMemo(() => new Map(allColumns.map((c) => [c.key, c])), [allColumns]);
  const effectiveCols = useMemo<string[]>(() => {
    if (customCols.length > 0) return customCols;
    const view = COLUMN_VIEWS.find((v) => v.id === columnView);
    // Custom view seeds from Overview (12 clean columns) instead of dumping all 74 columns at once.
    if (!view || view.keys === null) return [...OVERVIEW_KEYS];
    return [...view.keys];
  }, [customCols, columnView]);

  const columns = useMemo(() => {
    if (columnView === 'custom') {
      const keys = effectiveCols.filter((k) => columnMap.has(k));
      const withPin = keys.includes(PINNED_COLUMN) ? keys : [PINNED_COLUMN, ...keys];
      const resolved = withPin.map((k) => columnMap.get(k)!).filter(Boolean);
      return resolved.length > 0 ? resolved : allColumns;
    }
    const view = COLUMN_VIEWS.find((v) => v.id === columnView);
    if (!view || view.keys === null) return allColumns;
    return (view.keys as readonly string[])
      .map((k) => columnMap.get(k === 'peVsMedian3yPct' ? peMedDef.key : k))
      .filter((c): c is ColumnDef<ScreenerResult> => !!c);
  }, [allColumns, columnMap, columnView, effectiveCols, peMedDef.key]);

  const applyCustomCols = (next: string[]) => {
    const deduped = [PINNED_COLUMN, ...next.filter((k) => k !== PINNED_COLUMN && columnMap.has(k))];
    setCustomCols(deduped);
    setColumnView('custom');
  };
  const toggleColumn = (key: string) => {
    if (key === PINNED_COLUMN) return;
    applyCustomCols(effectiveCols.includes(key) ? effectiveCols.filter((k) => k !== key) : [...effectiveCols, key]);
  };
  const moveColumn = (key: string, dir: -1 | 1) => {
    const i = effectiveCols.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= effectiveCols.length) return;
    const next = [...effectiveCols];
    [next[i], next[j]] = [next[j]!, next[i]!];
    applyCustomCols(next);
  };

  const handleSelectColumnView = (nextId: ColumnViewId) => {
    if (nextId === 'custom' && customCols.length === 0) {
      // Seed Custom from the current view's columns (or Overview) rather than all 74 columns
      const curView = COLUMN_VIEWS.find((v) => v.id === columnView);
      const seed = curView && curView.keys ? [...curView.keys] : [...OVERVIEW_KEYS];
      setCustomCols(seed);
      setShowColPicker(true);
    }
    setColumnView(nextId);
  };

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const csvCols = columns.map((c) => ({ key: c.key, label: columnLabel(c.key) }));
    const csv = buildScreenerCsv(results, csvCols);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `premarketprice-screener-${columnView}-p${page}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const totalPages = pagination?.totalPages || 1;
  const total = pagination?.total || 0;
  const activePresetIdx = PRESET_OPTIONS.findIndex((s) => isPresetActive(s.preset));
  const pageSize = pagination?.limit || limit;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  const emptyMessageNode =
    searchQuery.trim() && nonSearchConditionCount > 0 ? (
      <div className="flex flex-col items-center gap-2">
        <span>None of the entered tickers match the active filter conditions.</span>
        <button
          type="button"
          onClick={clearConditions}
          className="text-xs font-semibold px-3 py-1.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:border-blue-400 transition-colors"
        >
          Clear conditions (keep tickers)
        </button>
      </div>
    ) : (
      'No companies match the selected filters.'
    );

  return (
    <div className="space-y-2.5">
      {/* Mobile Compact Bar — always keeps Search + Filters toggle above the fold on < lg */}
      <div className="lg:hidden bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
            <input
              id="screener-search-mobile"
              name="search-mobile"
              type="text"
              aria-label="Tickers or company name search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="NVDA, AVGO, MU…"
              className="w-full h-9 pl-8 pr-7 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md text-xs text-gray-700 dark:text-gray-200 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[24px] min-h-[24px] flex items-center justify-center text-xs text-gray-400 hover:text-gray-600"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            aria-expanded={mobileFiltersOpen}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-semibold border transition-colors shrink-0 ${
              mobileFiltersOpen || nonSearchConditionCount > 0
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                : 'bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span>Filters &amp; Matrix</span>
            {nonSearchConditionCount > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-blue-600 text-white">
                {nonSearchConditionCount}
              </span>
            )}
            {mobileFiltersOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
        {!mobileFiltersOpen && hasActiveFilters && (
          <ScreenerActiveChips
            scoreRanges={scoreRanges}
            setScoreRange={setScoreRange}
            metricRanges={metricRanges}
            setMetricRange={setMetricRange}
            advanced={advanced}
            setAdvancedValue={setAdvancedValue}
            selectedSector={selectedSector}
            setSelectedSector={setSelectedSector}
            selectedIndustry={selectedIndustry}
            setSelectedIndustry={setSelectedIndustry}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            marketCapPreset={marketCapPreset}
            setMarketCapPreset={setMarketCapPreset}
            trendConfirmed={trendConfirmed}
            setTrendConfirmed={setTrendConfirmed}
            excludeEtfs={excludeEtfs}
            setExcludeEtfs={setExcludeEtfs}
            verdictFilters={verdictFilters}
            setVerdictFilter={setVerdictFilter}
          />
        )}
      </div>

      {/* Filter Card — always open on desktop (lg:block), collapsible on mobile */}
      <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} lg:block bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-3 sm:p-3.5`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-4 items-stretch">
          <div className="lg:col-span-5 lg:pr-4 lg:border-r lg:border-gray-100 lg:dark:border-slate-700/80">
            <VerdictMatrix verdictFilters={verdictFilters} setVerdictFilter={setVerdictFilter} />
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider">
                Universe &amp; Quick Screens
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setExcludeEtfs((v) => !v)}
                  aria-pressed={excludeEtfs}
                  title="Hide ETFs and leveraged ETFs (show individual equities only)"
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                    excludeEtfs
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'border-gray-200 dark:border-slate-600 text-gray-500 dark:text-gray-400 hover:border-blue-400 hover:text-blue-600'
                  }`}
                >
                  {excludeEtfs ? '✓ Stocks only' : 'Exclude ETFs'}
                </button>
                {savedScreens.isAuthenticated && (
                  <>
                    {savedScreens.screens.map((s) => (
                      <span key={s.id} className="inline-flex items-center rounded-full border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => restoreFromParams(new URLSearchParams(s.params))}
                          title={s.params}
                          className="text-[10px] px-2 py-0.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                        >
                          {s.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => savedScreens.deleteScreen(s.id)}
                          title="Delete saved screen"
                          className="text-[10px] px-1.5 py-0.5 text-emerald-500/70 hover:text-red-500 transition-colors"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {showSaveInput ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          autoFocus
                          value={screenName}
                          onChange={(e) => setScreenName(e.target.value)}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter' && screenName.trim()) {
                              if (await savedScreens.saveScreen(screenName.trim(), buildParamsString())) {
                                setScreenName(''); setShowSaveInput(false);
                              }
                            } else if (e.key === 'Escape') { setShowSaveInput(false); }
                          }}
                          placeholder="Screen name…"
                          maxLength={40}
                          className="h-6 w-28 px-2 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md text-[11px] text-gray-700 dark:text-gray-300 outline-none focus:border-blue-400"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (screenName.trim() && await savedScreens.saveScreen(screenName.trim(), buildParamsString())) {
                              setScreenName(''); setShowSaveInput(false);
                            }
                          }}
                          disabled={savedScreens.loading || !screenName.trim()}
                          className="text-[10px] px-2 py-0.5 rounded-md bg-blue-600 text-white disabled:opacity-40"
                        >
                          Save
                        </button>
                        <button type="button" onClick={() => setShowSaveInput(false)} className="text-[11px] text-gray-400 hover:text-gray-600">×</button>
                      </span>
                    ) : savedScreens.canSave ? (
                      <button
                        type="button"
                        onClick={() => setShowSaveInput(true)}
                        disabled={!hasActiveFilters}
                        title={hasActiveFilters ? `Save current filters (${savedScreens.screens.length}/${MAX_SAVED_SCREENS})` : 'Set some filters first'}
                        className="text-[10px] px-2 py-0.5 rounded-full border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        + Save ({savedScreens.screens.length}/{MAX_SAVED_SCREENS})
                      </button>
                    ) : null}
                  </>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Reset all
                  </button>
                )}
                {loading && (
                  <div className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-gray-200 dark:border-gray-600 border-t-blue-500" />
                )}
              </div>
            </div>

            {/* 12-col Control Grid: wider Tickers/Search on row 1, balanced 3-up selects on row 2 */}
            <div className="grid grid-cols-2 sm:grid-cols-12 gap-x-2.5 gap-y-2">
              <div className="col-span-2 sm:col-span-5 flex flex-col gap-1">
                <label htmlFor="screener-search" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Tickers / Search</label>
                <div className="relative">
                  <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
                  <input
                    id="screener-search"
                    name="search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="NVDA, AVGO, MU or name…"
                    title="Filter by one or more tickers (comma or space separated, e.g. NVDA, AVGO, MU) or company name. Combines mutually with all active filters."
                    className="w-full h-8 pl-8 pr-7 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md text-xs text-gray-700 dark:text-gray-200 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[24px] min-h-[24px] flex items-center justify-center rounded text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                      title="Clear search"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              <div className="col-span-1 sm:col-span-4 flex flex-col gap-1">
                <label htmlFor="screener-preset" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Preset Screen</label>
                <select
                  id="screener-preset"
                  name="preset"
                  value={activePresetIdx >= 0 ? String(activePresetIdx) : ''}
                  onChange={(e) => {
                    if (e.target.value === '') { clearConditions(); return; }
                    const s = PRESET_OPTIONS[Number(e.target.value)];
                    if (s) applyPreset(s.preset);
                  }}
                  className="h-8 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md px-2 text-xs text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all cursor-pointer truncate"
                >
                  <option value="">All stocks (no preset)</option>
                  {PRESET_GROUPS.filter((g) => g.id !== 'verdict').map((g) => (
                    <optgroup key={g.id} label={g.label}>
                      {PRESET_OPTIONS.map((s, i) => (s.group === g.id ? <option key={s.label} value={i}>{s.label}</option> : null))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div className="col-span-1 sm:col-span-3 flex flex-col gap-1">
                <label htmlFor="screener-sort" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Sort By</label>
                <select
                  id="screener-sort"
                  name="sort"
                  value={`${sortField}:${sortOrder}`}
                  onChange={(e) => {
                    const parts = e.target.value.split(':');
                    const f = parts[0] ?? 'healthScore';
                    const o = (parts[1] === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc';
                    setSort(f, o);
                  }}
                  className="h-8 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md px-2 text-xs text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all cursor-pointer truncate"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>

              <div className="col-span-1 sm:col-span-4 flex flex-col gap-1">
                <label htmlFor="screener-sector" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Sector</label>
                <select
                  id="screener-sector"
                  name="sector"
                  value={selectedSector}
                  onChange={(e) => setSelectedSector(e.target.value)}
                  className="h-8 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md px-2 text-xs text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all cursor-pointer truncate"
                >
                  <option value="">All Sectors</option>
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div className="col-span-1 sm:col-span-4 flex flex-col gap-1">
                <label htmlFor="screener-industry" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Industry{selectedSector ? ` (${industries.length})` : ''}
                </label>
                <select
                  id="screener-industry"
                  name="industry"
                  value={selectedIndustry}
                  onChange={(e) => setSelectedIndustry(e.target.value)}
                  className="h-8 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md px-2 text-xs text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all cursor-pointer truncate"
                >
                  <option value="">{selectedSector ? `All ${selectedSector}` : 'All Industries'}</option>
                  {industries.map((ind) => (
                    <option key={ind} value={ind}>{ind}</option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 sm:col-span-4 flex flex-col gap-1">
                <label htmlFor="screener-mcap" className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Market Cap</label>
                <select
                  id="screener-mcap"
                  name="mcap"
                  value={marketCapPreset}
                  onChange={(e) => setMarketCapPreset(e.target.value)}
                  className="h-8 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md px-2 text-xs text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 outline-none transition-all cursor-pointer truncate"
                >
                  {MARKET_CAP_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Finviz-style Filter Category Tab Strip — single scrollable row on mobile, compact single row on desktop */}
        <div className="mt-2.5 pt-2 border-t border-gray-100 dark:border-slate-700/80 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500 mr-0.5 shrink-0">
            Filters:
          </span>
          {FILTER_DRAWER_TABS.map((t) => {
            const active = activeFilterTab === t.id;
            const cnt = tabActiveCount(t);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveFilterTab((prev) => (prev === t.id ? null : t.id))}
                aria-expanded={active}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : cnt > 0
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:border-blue-400'
                      : 'bg-gray-50 dark:bg-gray-900/70 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                <span>{t.label}</span>
                {cnt > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-blue-100 dark:bg-blue-900/70 text-blue-700 dark:text-blue-200'}`}>
                    {cnt}
                  </span>
                )}
                {active ? <ChevronUp size={12} /> : <ChevronDown size={12} className="opacity-60" />}
              </button>
            );
          })}
          {activeFilterTab !== null && (
            <button
              type="button"
              onClick={() => setActiveFilterTab(null)}
              className="text-[11px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 whitespace-nowrap shrink-0"
            >
              Hide ▴
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5 shrink-0 pl-2">
            <button
              type="button"
              onClick={() => {
                setMetricRange('rsi14', { max: 27 });
                setColumnView('technical');
                setSort('rsi14', 'asc');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 hover:border-emerald-400 transition-colors"
              title="Filter stocks in 1st Capitulation Wave (Daily RSI ≤ 27) and sort by most oversold"
            >
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              <span>Dip-Buy (RSI ≤ 27)</span>
            </button>
            <a
              href="/trading-ideas"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 hover:border-blue-400 transition-colors"
              title="Open contrarian Dip-Buying Engine (Weekly RSI, 200W SMA, Master/Slave ETF & 3-Tranche Calculator)"
            >
              <span>Trading Ideas →</span>
            </a>
          </div>
        </div>

        {activeFilterTab !== null && (
          <ScreenerFilterDrawer
            activeFilterTab={activeFilterTab}
            peMedDef={peMedDef}
            changePeMedWindow={changePeMedWindow}
            scoreRanges={scoreRanges}
            setScoreRange={setScoreRange}
            metricRanges={metricRanges}
            setMetricRange={setMetricRange}
            advanced={advanced}
            setAdvancedValue={setAdvancedValue}
            metricsActive={metricsActive}
          />
        )}

        <ScreenerActiveChips
          scoreRanges={scoreRanges}
          setScoreRange={setScoreRange}
          metricRanges={metricRanges}
          setMetricRange={setMetricRange}
          advanced={advanced}
          setAdvancedValue={setAdvancedValue}
          selectedSector={selectedSector}
          setSelectedSector={setSelectedSector}
          selectedIndustry={selectedIndustry}
          setSelectedIndustry={setSelectedIndustry}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          marketCapPreset={marketCapPreset}
          setMarketCapPreset={setMarketCapPreset}
          trendConfirmed={trendConfirmed}
          setTrendConfirmed={setTrendConfirmed}
          excludeEtfs={excludeEtfs}
          setExcludeEtfs={setExcludeEtfs}
          verdictFilters={verdictFilters}
          setVerdictFilter={setVerdictFilter}
        />
      </div>

      {/* Results Table Card */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
        {/* Toolbar Row 1: Column View Tabs (horizontally scrollable on mobile) + Right Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 px-3 py-1.5 border-b border-gray-100 dark:border-slate-700 bg-gray-50/40 dark:bg-slate-800/60">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5 sm:pb-0" role="tablist" aria-label="Column views">
            {COLUMN_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={columnView === v.id}
                onClick={() => handleSelectColumnView(v.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  columnView === v.id
                    ? 'text-blue-700 dark:text-blue-300 bg-blue-100/80 dark:bg-blue-950/70 font-semibold'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-700/50'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="sm:ml-auto flex flex-wrap items-center gap-2 shrink-0">
            {comparePair && (
              <button
                type="button"
                onClick={() => {
                  const [first, second] = comparePair[0].toLowerCase() < comparePair[1].toLowerCase()
                    ? [comparePair[0].toLowerCase(), comparePair[1].toLowerCase()]
                    : [comparePair[1].toLowerCase(), comparePair[0].toLowerCase()];
                  router.push(`/compare/${first}-vs-${second}`);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                title={`Open full side-by-side SEC comparison for ${comparePair[0]} vs ${comparePair[1]}`}
              >
                <GitCompare size={12} />
                <span>Compare {comparePair[0]} vs {comparePair[1]}</span>
              </button>
            )}
            {comparePicked.length > 0 && (
              <button
                type="button"
                onClick={() => setComparePicked([])}
                className="text-[11px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                title="Clear compare selection"
              >
                {comparePicked.length === 1 ? `${comparePicked[0]} picked (pick 1 more)` : 'Clear'} ×
              </button>
            )}

            <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap">
              {loading && results.length === 0 ? 'Searching…' : total > 0 ? `${rangeStart}–${rangeEnd} of ${total}` : '0 results'}
            </span>

            {/* Mobile Cards | Table top switch */}
            <div className="lg:hidden inline-flex items-center rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden text-[11px]">
              <button
                type="button"
                onClick={() => setMobileDisplayMode('cards')}
                aria-pressed={mobileDisplayMode === 'cards'}
                className={`px-2 py-0.5 font-medium transition-colors ${mobileDisplayMode === 'cards' ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-300'}`}
              >
                Cards
              </button>
              <button
                type="button"
                onClick={() => setMobileDisplayMode('table')}
                aria-pressed={mobileDisplayMode === 'table'}
                className={`px-2 py-0.5 font-medium transition-colors ${mobileDisplayMode === 'table' ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-300'}`}
              >
                Table
              </button>
            </div>

            {totalPages > 1 && (
              <div className="inline-flex items-center rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1 || loading}
                  className="p-1 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 disabled:opacity-30"
                  aria-label="Previous page"
                  title="Previous page"
                >
                  <ChevronLeft size={13} />
                </button>
                <span className="px-1.5 text-[11px] tabular-nums text-gray-600 dark:text-gray-300">
                  {page}/{totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages || loading}
                  className="p-1 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 disabled:opacity-30"
                  aria-label="Next page"
                  title="Next page"
                >
                  <ChevronRight size={13} />
                </button>
              </div>
            )}

            <select
              id="screener-limit"
              name="limit"
              aria-label="Rows per page"
              value={limit}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="hidden sm:block h-7 px-1.5 text-[11px] rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-600 dark:text-gray-300 cursor-pointer outline-none focus:border-blue-400"
              title="Rows per page"
            >
              {PAGE_SIZES.map((sz) => (
                <option key={sz} value={sz}>{sz} rows</option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={results.length === 0}
              title="Download visible table as CSV"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-300 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Download size={12} />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setShowColPicker((v) => !v)}
              title="Customize columns (pick + reorder)"
              aria-expanded={showColPicker}
              className={`px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                showColPicker
                  ? 'text-blue-600 dark:text-blue-400 border-blue-400 bg-blue-50/60 dark:bg-blue-950/40'
                  : 'text-gray-500 dark:text-gray-400 border-gray-200 dark:border-slate-700 hover:text-gray-700 dark:hover:text-gray-200 bg-white dark:bg-slate-900'
              }`}
            >
              ⚙ Columns
            </button>
          </div>
        </div>

        {showColPicker && (
          <ScreenerColumnPicker
            allColumnKeys={allColumnKeys}
            activeKeys={effectiveCols}
            onToggle={toggleColumn}
            onMove={moveColumn}
            onResetOverview={() => {
              setCustomCols([...OVERVIEW_KEYS]);
              setColumnView('overview');
            }}
            onClearAll={() => {
              setCustomCols([PINNED_COLUMN, 'ticker.lastPrice', 'ticker.lastMarketCap']);
              setColumnView('custom');
            }}
            onClose={() => setShowColPicker(false)}
          />
        )}

        <UniversalTable
          data={results}
          columns={columns}
          keyExtractor={(r) => r.symbol}
          isLoading={loading}
          emptyMessage={emptyMessageNode}
          sortKey={sortField}
          ascending={sortOrder === 'asc'}
          onSort={(key) => handleSort(key as string)}
          onRowClick={(r) => handleTickerClick(r.symbol)}
          forceTable={mobileDisplayMode === 'table'}
          stickyFirst
          compact
          hideDefaultSortIcon
          renderMobileCard={(r) => (
            <ScreenerMobileCard r={r} columnView={columnView} onSelect={handleTickerClick} />
          )}
        />

        {(totalPages > 1 || total > 0) && (
          <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 border-t border-gray-200 dark:border-slate-700 gap-2">
            <div className="flex items-center gap-2">
              {totalPages > 1 && (
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1 || loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs sm:text-sm border border-gray-200 dark:border-slate-600 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={15} /> Prev
                </button>
              )}
            </div>
            <span className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 tabular-nums">
              {totalPages > 1 ? `Page ${page} of ${totalPages}` : `${total} results`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="lg:hidden inline-flex items-center gap-1 px-2 py-1.5 text-xs border border-gray-200 dark:border-slate-600 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
                aria-label="Scroll to top"
              >
                <ArrowUp size={13} /> Top
              </button>
              {totalPages > 1 && (
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages || loading}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs sm:text-sm border border-gray-200 dark:border-slate-600 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Next <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
