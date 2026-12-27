'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChartSection } from '@/components/company/shared/ChartSection';
import { ChartErrorBoundary } from '@/components/company/shared/ChartErrorBoundary';
import { SankeyCell, hasFlowData } from '@/components/company/analysis/sections/FinancialFlowsClient';
import { FinancialStatementsTable } from '@/components/company/analysis/FinancialStatementsTable';
import { AnalysisControlsBar } from '@/components/company/analysis/AnalysisControlsBar';
import { LoadingSkeleton } from '@/components/company/analysis/LoadingSkeleton';
import { buildFlowPeriods, type FlowPeriods } from '@/components/company/analysis/sections/FinancialFlowsSection';
import { useAnalysis } from '@/hooks/useAnalysis';
import type { AnalysisData } from '@/components/company/analysis/types';
import FinancialChart from '@/components/company/FinancialChart';
import CashFlowChart from '@/components/company/CashFlowChart';
import DebtCashChart from '@/components/company/DebtCashChart';
import ShareDilutionChart from '@/components/company/ShareDilutionChart';
import { ValuationHistoryChart } from '@/components/company/ValuationHistoryChart';
import { CorrelationChart } from '@/components/company/CorrelationChart';
import { ScenarioLab } from '@/components/company/analysis/ScenarioLab';

export type WorkspaceTab =
  | 'income'
  | 'cashflow'
  | 'balance'
  | 'shares'
  | 'valuation'
  | 'scenarios'
  | 'earnings'
  | 'peers';

export interface FinancialResearchWorkspaceProps {
  ticker: string;
  initialAnalysisData: AnalysisData | null;
  /** Unified headline price from getAnalysisQuote() so Manual Scenario matches Hero */
  currentPrice?: number | null;
  initialHistoryData?: unknown;
  flowPeriods?: FlowPeriods | null | undefined;
  earningsSlot?: React.ReactNode;
  insidersSlot?: React.ReactNode;
  technicalSlot?: React.ReactNode;
  peersSlot?: React.ReactNode;
  hasEarnings?: boolean;
  hasInsiders?: boolean;
  hasTechnical?: boolean;
  hasPeers?: boolean;
}

const HASH_TO_TAB: Record<string, WorkspaceTab> = {
  '#tab-income': 'income',
  '#tab-cashflow': 'cashflow',
  '#tab-balance': 'balance',
  '#tab-shares': 'shares',
  '#tab-valuation': 'valuation',
  '#tab-scenarios': 'scenarios',
  '#tab-earnings': 'earnings',
  '#earnings-outlook': 'earnings',
  '#tab-insiders': 'earnings',
  '#smart-money': 'earnings',
  '#tab-technical': 'earnings',
  '#technical-dip': 'earnings',
  '#tab-peers': 'peers',
  '#market-profile': 'peers',
};

/**
 * Unified Financial Research Workspace for /analysis/[ticker]:
 *   Financials & Valuation: Income | Cash Flow | Balance | Shares & SBC | Valuation
 *   Catalysts & Signals:    Earnings | Insiders | RSI & Dip
 *
 * Every tab pairs visual charts on top with the exact matching SEC table below,
 * with synchronized Annual/Quarterly toggling between charts and tables.
 * Server-rendered slots stay in the SSR DOM (inactive panels hidden via CSS).
 */
export function FinancialResearchWorkspace({
  ticker,
  initialAnalysisData,
  currentPrice: propCurrentPrice = null,
  initialHistoryData,
  flowPeriods,
  earningsSlot,
  insidersSlot,
  technicalSlot,
  peersSlot,
  hasEarnings = false,
  hasInsiders = false,
  hasTechnical = false,
  hasPeers = false,
}: FinancialResearchWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<WorkspaceTab>('income');
  const [periodMode, setPeriodMode] = useState<'annual' | 'quarterly'>('annual');
  const {
    data,
    loading,
    analyzing,
    error,
    analysisStep,
    runDeepAnalysis,
  } = useAnalysis(ticker, initialAnalysisData, initialHistoryData, () => router.refresh());

  const effectiveData = data ?? initialAnalysisData;

  const effectiveFlowPeriods = useMemo(
    () =>
      flowPeriods ??
      (effectiveData?.statements?.length
        ? buildFlowPeriods(effectiveData.statements as unknown as Parameters<typeof buildFlowPeriods>[0])
        : null),
    [flowPeriods, effectiveData?.statements],
  );

  const financialTabs: { id: WorkspaceTab; label: string }[] = useMemo(
    () => [
      { id: 'income', label: 'Income' },
      { id: 'cashflow', label: 'Cash Flow' },
      { id: 'balance', label: 'Balance' },
      { id: 'shares', label: 'Shares & SBC' },
      { id: 'valuation', label: 'Valuation' },
      { id: 'scenarios', label: 'Scenario Lab' },
    ],
    [],
  );

  const signalTabs: { id: WorkspaceTab; label: string }[] = useMemo(() => {
    const list: { id: WorkspaceTab; label: string }[] = [];
    if ((hasEarnings && earningsSlot) || (hasInsiders && insidersSlot) || (hasTechnical && technicalSlot)) {
      list.push({ id: 'earnings', label: 'Earnings & Sentiment' });
    }
    if (hasPeers && peersSlot) {
      list.push({ id: 'peers', label: 'Peers & Div.' });
    }
    return list;
  }, [hasEarnings, earningsSlot, hasInsiders, insidersSlot, hasTechnical, technicalSlot, hasPeers, peersSlot]);

  const allTabIds = useMemo(
    () => [...financialTabs, ...signalTabs].map((t) => t.id),
    [financialTabs, signalTabs],
  );

  useEffect(() => {
    const pickFromHash = (scrollOnTabHash: boolean) => {
      const hash = window.location.hash;
      const target = HASH_TO_TAB[hash];
      if (target && allTabIds.includes(target)) {
        setTab(target);
        if (scrollOnTabHash && hash.startsWith('#tab-')) {
          requestAnimationFrame(() => {
            document.getElementById('financial-charts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      }
    };
    const onHashChange = () => pickFromHash(true);
    const onCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<WorkspaceTab>).detail;
      if (detail && allTabIds.includes(detail)) setTab(detail);
    };
    pickFromHash(false);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pmp:workspace-tab', onCustomEvent as EventListener);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pmp:workspace-tab', onCustomEvent as EventListener);
    };
  }, [allTabIds]);

  useEffect(() => {
    if (!allTabIds.includes(tab)) setTab('income');
  }, [allTabIds, tab]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('pmp:workspace-tab-active', { detail: tab }));
  }, [tab]);

  if (!effectiveData && (loading || analyzing)) {
    return <LoadingSkeleton analysisStep={analysisStep} />;
  }

  if (!effectiveData) {
    return (
      <div className="p-6 bg-white dark:bg-gray-900 rounded-xl border border-gray-200/80 dark:border-gray-800 text-center">
        <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1.5">
          {error ? 'Analysis Unavailable' : 'No Analysis Data'}
        </h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 max-w-md mx-auto">
          {error ?? `We haven't analyzed ${ticker} yet. Run a deep analysis to load financial statements and valuation history.`}
        </p>
        <button
          type="button"
          onClick={runDeepAnalysis}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
        >
          {error ? 'Retry Analysis' : 'Run Analysis'}
        </button>
      </div>
    );
  }

  const statements = effectiveData.statements ?? [];
  const hasStatements = statements.length > 0;
  const hasIncomeFlow = hasFlowData('income', effectiveFlowPeriods?.annual, effectiveFlowPeriods?.quarterly);
  const hasCashFlow = hasFlowData('cashflow', effectiveFlowPeriods?.annual, effectiveFlowPeriods?.quarterly);
  const hasBalanceFlow = hasFlowData('balance', effectiveFlowPeriods?.annual, effectiveFlowPeriods?.quarterly);
  const hasValuationHistory = !!(
    effectiveData.valuationHistory?.length ||
    effectiveData.valuationHistoryPE?.length ||
    effectiveData.valuationHistoryPS?.length
  );
  const hasScenarioData = !!(
    effectiveData.metrics?.currentEps != null &&
    effectiveData.metrics.currentEps > 0 &&
    effectiveData.metrics?.currentPe != null &&
    effectiveData.metrics.currentPe > 0
  );

  // Capital Allocation & Dilution KPI summary — exact same TTM/BS basis as Key Metrics
  const bs = effectiveData.balanceSheet;
  const ttm = effectiveData.ttm;
  const dil5y = bs?.dilution5y ?? null;
  const sbcNi = bs?.sbcRatio ?? null;
  const sbcRev =
    ttm?.sbc != null && ttm?.revenue != null && ttm.revenue > 0
      ? ttm.sbc / ttm.revenue
      : null;
  const trueFcfMargin =
    ttm?.operatingCashFlow != null &&
    ttm?.capex != null &&
    ttm?.revenue != null &&
    ttm.revenue > 0
      ? (ttm.operatingCashFlow - Math.abs(ttm.capex) - (ttm.sbc ?? 0)) / ttm.revenue
      : null;
  const dilutionVerdict =
    dil5y == null
      ? null
      : dil5y <= -5
        ? { label: 'Net Share Cannibal', tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60', note: 'Meaningfully shrinking share count after SBC — per-share ownership is rising.' }
        : dil5y <= 1
          ? { label: 'Disciplined / Flat', tone: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60', note: 'Buybacks roughly offset stock-based compensation over the 5-year window.' }
          : { label: 'Net Diluter', tone: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60', note: 'Share count expanded over 5 years — check SBC cost relative to FCF.' };

  const renderTabButton = (t: { id: WorkspaceTab; label: string }) => {
    const active = tab === t.id;
    return (
      <button
        key={t.id}
        type="button"
        role="tab"
        aria-selected={active}
        onClick={() => setTab(t.id)}
        className={`px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
          active
            ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-sm'
            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
        }`}
      >
        {t.label}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      {/* Unified workspace header with visually separated Financial vs Signals tab groups */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight text-gray-900 dark:text-white leading-tight">
            Financials, Sankey &amp; Deep-Dive
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Synced charts &amp; 10Y SEC statements by report — plus dilution, valuation, earnings &amp; signals
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Financial research modules"
          className="flex items-center gap-1 overflow-x-auto scrollbar-none rounded-lg bg-gray-100 dark:bg-gray-800 p-1 max-w-full"
        >
          {financialTabs.map(renderTabButton)}
          {signalTabs.length > 0 && (
            <>
              <span className="h-4 w-px bg-gray-300 dark:bg-gray-700 mx-0.5 shrink-0" aria-hidden="true" />
              {signalTabs.map(renderTabButton)}
            </>
          )}
        </div>
      </div>

      {/* ── TAB 1: INCOME (2-col Charts → Income Statement Table) ── */}
      {tab === 'income' && (
        <div className="space-y-3">
          <div className={`grid grid-cols-1 ${hasIncomeFlow ? 'lg:grid-cols-2' : ''} gap-3 sm:gap-3.5`}>
            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
                title="Income Statement History"
                subtitle="Revenue, Net Income & EBIT Trends"
                hasData={hasStatements}
                emptyMessage="No financial statement data available for this ticker."
              >
                <FinancialChart statements={statements} viewMode={periodMode} onViewModeChange={setPeriodMode} />
              </ChartSection>
            </ChartErrorBoundary>

            {hasIncomeFlow && (
              <ChartErrorBoundary>
                <ChartSection
                  compact
                  iconBgClass="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                  icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
                  title="Income Flow"
                  subtitle="Where the revenue goes — latest period"
                >
                  <SankeyCell
                    kind="income"
                    annual={effectiveFlowPeriods?.annual ?? null}
                    quarterly={effectiveFlowPeriods?.quarterly ?? null}
                    ticker={ticker}
                  />
                </ChartSection>
              </ChartErrorBoundary>
            )}
          </div>

          <FinancialStatementsTable
            ticker={ticker}
            statements={statements}
            lockedKind="income"
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
          />
        </div>
      )}

      {/* ── TAB 2: CASH FLOW (2-col Charts → Cash Flow Table) ── */}
      {tab === 'cashflow' && (
        <div className="space-y-3">
          <div className={`grid grid-cols-1 ${hasCashFlow ? 'lg:grid-cols-2' : ''} gap-3 sm:gap-3.5`}>
            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" /></svg>}
                title="Cash Flow Analysis"
                subtitle="Operating CF, CapEx, Free Cash Flow & Net Income"
                hasData={hasStatements}
                emptyMessage="No cash flow data available."
              >
                <CashFlowChart statements={statements} viewMode={periodMode} onViewModeChange={setPeriodMode} />
              </ChartSection>
            </ChartErrorBoundary>

            {hasCashFlow && (
              <ChartErrorBoundary>
                <ChartSection
                  compact
                  iconBgClass="bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                  icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" /></svg>}
                  title="Cash Flow Breakdown"
                  subtitle="OCF → CapEx → FCF → True FCF — latest period"
                >
                  <SankeyCell
                    kind="cashflow"
                    annual={effectiveFlowPeriods?.annual ?? null}
                    quarterly={effectiveFlowPeriods?.quarterly ?? null}
                    ticker={ticker}
                  />
                </ChartSection>
              </ChartErrorBoundary>
            )}
          </div>

          <FinancialStatementsTable
            ticker={ticker}
            statements={statements}
            lockedKind="cashflow"
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
          />
        </div>
      )}

      {/* ── TAB 3: BALANCE SHEET (Clean 2-col Debt/Cash + Wide Balance Sankey → Balance Sheet Table) ── */}
      {tab === 'balance' && (
        <div className="space-y-3">
          <div className={`grid grid-cols-1 ${hasBalanceFlow ? 'lg:grid-cols-2' : ''} gap-3 sm:gap-3.5`}>
            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"
                icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" /></svg>}
                title="Debt vs Cash"
                subtitle="Total Debt, Liquidity & Net Debt History"
                hasData={hasStatements}
                emptyMessage="No balance sheet data available."
              >
                <DebtCashChart statements={statements} viewMode={periodMode} onViewModeChange={setPeriodMode} />
              </ChartSection>
            </ChartErrorBoundary>

            {hasBalanceFlow && (
              <ChartErrorBoundary>
                <ChartSection
                  compact
                  iconBgClass="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"
                  icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" /></svg>}
                  title="Balance Sheet Breakdown"
                  subtitle="Assets → Liabilities + Equity — latest period"
                >
                  <SankeyCell
                    kind="balance"
                    annual={effectiveFlowPeriods?.annual ?? null}
                    quarterly={effectiveFlowPeriods?.quarterly ?? null}
                    ticker={ticker}
                  />
                </ChartSection>
              </ChartErrorBoundary>
            )}
          </div>

          <FinancialStatementsTable
            ticker={ticker}
            statements={statements}
            lockedKind="balance"
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
          />
        </div>
      )}

      {/* ── TAB 4: SHARES & SBC (Dedicated Dilution & Buybacks Chart + Forensic KPI Card → 10Y Dilution Table) ── */}
      {tab === 'shares' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-3 sm:gap-3.5 items-stretch">
            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400"
                icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 8v8m-4-5v5m-4-2v2m-2 4h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>}
                title="Shares Outstanding & Buybacks"
                subtitle="YoY share count change % (bars) & cumulative drift (line)"
                hasData={hasStatements}
                emptyMessage="No share data available."
              >
                <ShareDilutionChart statements={statements} viewMode={periodMode} onViewModeChange={setPeriodMode} />
              </ChartSection>
            </ChartErrorBoundary>

            <div className="rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">
                      Dilution &amp; Capital Allocation
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Real share-count impact after stock-based compensation
                    </p>
                  </div>
                  {dilutionVerdict && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${dilutionVerdict.tone}`}>
                      {dilutionVerdict.label}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                  <div className="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      5Y Share Change
                    </div>
                    <div className={`mt-0.5 text-lg font-bold ${dil5y == null ? 'text-gray-400' : dil5y < -2 ? 'text-emerald-600 dark:text-emerald-400' : dil5y <= 2 ? 'text-gray-900 dark:text-white' : 'text-rose-600 dark:text-rose-400'}`}>
                      {dil5y != null ? `${dil5y > 0 ? '+' : ''}${dil5y.toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      SBC / Revenue
                    </div>
                    <div className={`mt-0.5 text-lg font-bold ${sbcRev == null ? 'text-gray-400' : sbcRev < 0.03 ? 'text-emerald-600 dark:text-emerald-400' : sbcRev < 0.08 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {sbcRev != null ? `${(sbcRev * 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      SBC / Net Income
                    </div>
                    <div className={`mt-0.5 text-lg font-bold ${sbcNi == null ? 'text-gray-400' : sbcNi < 10 ? 'text-emerald-600 dark:text-emerald-400' : sbcNi < 20 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {sbcNi != null ? `${sbcNi.toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      True FCF Margin
                    </div>
                    <div className={`mt-0.5 text-lg font-bold ${trueFcfMargin == null ? 'text-gray-400' : trueFcfMargin > 0.12 ? 'text-emerald-600 dark:text-emerald-400' : trueFcfMargin > 0.05 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {trueFcfMargin != null ? `${(trueFcfMargin * 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                </div>
              </div>

              {dilutionVerdict && (
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-2.5">
                  {dilutionVerdict.note}
                </p>
              )}
            </div>
          </div>

          <FinancialStatementsTable
            ticker={ticker}
            statements={statements}
            lockedKind="shares"
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
          />
        </div>
      )}

      {/* ── TAB 5: VALUATION (2 focused valuation charts side-by-side) ── */}
      {tab === 'valuation' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-3.5">
            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-200"
                icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3v18h18" /></svg>}
                title="Valuation History & 6Q Forecast"
                subtitle="Fair value vs Price (multiple + DCF)"
                hasData={hasValuationHistory}
                emptyMessage="No valuation history available"
              >
                <ValuationHistoryChart
                  valuationHistory={effectiveData.valuationHistory ?? []}
                  valuationHistoryPE={effectiveData.valuationHistoryPE ?? []}
                  valuationHistoryPS={effectiveData.valuationHistoryPS ?? []}
                  valuationBasis={effectiveData.valuationBasis ?? null}
                  fairValueMethod={effectiveData.fairValueMethod ?? null}
                  valuationForecast={effectiveData.valuationForecast ?? []}
                  valuationForecastPE={effectiveData.valuationForecastPE ?? []}
                  valuationForecastPS={effectiveData.valuationForecastPS ?? []}
                  summary={effectiveData.valuationSummary ?? null}
                  summaryPE={effectiveData.valuationSummaryPE ?? null}
                  summaryPS={effectiveData.valuationSummaryPS ?? null}
                  stats={effectiveData.valuationStats ?? null}
                  trendSignal={effectiveData.trendSignal ?? null}
                  ticker={ticker}
                />
              </ChartSection>
            </ChartErrorBoundary>

            <ChartErrorBoundary>
              <ChartSection
                compact
                iconBgClass="bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400"
                icon={<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3v18h18" /></svg>}
                title="Price vs Fundamentals"
                subtitle="Co-movement of price with revenue- and EPS-implied value"
                hasData={!!(effectiveData.priceHistory && effectiveData.priceHistory.length > 0)}
                emptyMessage="No price history available for correlation analysis"
              >
                <CorrelationChart
                  priceHistory={effectiveData.priceHistory ?? []}
                  impliedPS={effectiveData.impliedPricePS ?? []}
                  impliedPE={effectiveData.impliedPricePE ?? []}
                  corrPS={effectiveData.correlation?.priceVsImpliedPS ?? null}
                  corrPE={effectiveData.correlation?.priceVsImpliedPE ?? null}
                />
              </ChartSection>
            </ChartErrorBoundary>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200/70 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/60 px-4 py-2.5 text-xs">
            <span className="text-gray-600 dark:text-gray-400">
              Want to stress-test 5-year Bear / Base / Bull EPS growth or custom exit P/E multiples?
            </span>
            <button
              type="button"
              onClick={() => setTab('scenarios')}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Scenario Lab →
            </button>
          </div>
        </div>
      )}

      {/* ── TAB 6: SCENARIO LAB (Dedicated tab — Data-Driven & Manual Scenario open side-by-side) ── */}
      {tab === 'scenarios' && (
        <ChartErrorBoundary>
          {hasScenarioData ? (
            <ScenarioLab
              splitLayout
              ticker={ticker}
              currentEps={effectiveData.metrics.currentEps || 0}
              currentPe={effectiveData.metrics.currentPe || 0}
              currentPrice={Math.max(
                0,
                propCurrentPrice ||
                  effectiveData.ticker?.lastPrice ||
                  effectiveData.ticker?.latestPrevClose ||
                  (effectiveData.metrics.currentEps || 0) * (effectiveData.metrics.currentPe || 0),
              )}
              priceHistory={effectiveData.priceHistory ?? []}
              forwardPe={effectiveData.metrics.forwardPe ?? null}
              forwardEps={effectiveData.metrics.forwardEps ?? null}
              forwardImpliedGrowth={effectiveData.metrics.forwardImpliedGrowth ?? null}
              peStats={effectiveData.valuationStats?.pe ?? null}
              epsCagr3y={effectiveData.epsCagr3y ?? null}
              epsCagr5y={effectiveData.epsCagr5y ?? null}
              marketCap={effectiveData.ticker?.lastMarketCap != null ? effectiveData.ticker.lastMarketCap * 1e9 : null}
            />
          ) : (
            <div className="rounded-xl bg-white dark:bg-gray-900 p-6 text-center border border-gray-200/80 dark:border-gray-800">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Not enough data available to run scenarios. Missing valid EPS or P/E Ratio (must be positive).
              </p>
            </div>
          )}
        </ChartErrorBoundary>
      )}

      {/* ── TAB 7: EARNINGS, SENTIMENT, RSI/DIP & INSIDERS (ordered by investor decision flow; SSR-preserved) ── */}
      {((hasEarnings && earningsSlot) || (hasInsiders && insidersSlot) || (hasTechnical && technicalSlot)) && (
        <div
          id="earnings-outlook"
          className={tab === 'earnings' ? 'scroll-mt-16 space-y-3.5' : 'hidden'}
        >
          {hasEarnings && earningsSlot && <div>{earningsSlot}</div>}
          {hasTechnical && technicalSlot && (
            <div id="technical-dip" className="scroll-mt-16">
              {technicalSlot}
            </div>
          )}
          {hasInsiders && insidersSlot && (
            <div id="smart-money" className="scroll-mt-16">
              {insidersSlot}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 8: PEERS, ALPHA VS S&P 500 & DIVIDENDS (SSR-preserved in DOM) ── */}
      {hasPeers && peersSlot && (
        <div className={tab === 'peers' ? 'scroll-mt-16' : 'hidden'}>
          {peersSlot}
        </div>
      )}

      {/* Refresh & Last Updated footer */}
      <AnalysisControlsBar
        updatedAt={effectiveData.updatedAt ?? null}
        analyzing={analyzing}
        onRefresh={async () => {
          await runDeepAnalysis();
          router.refresh();
        }}
      />
    </div>
  );
}
