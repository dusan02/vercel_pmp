'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import FinancialChart from './FinancialChart';
import DebtCashChart from './DebtCashChart';
import CashFlowChart from './CashFlowChart';
import ShareDilutionChart from './ShareDilutionChart';
import { CorrelationChart } from './CorrelationChart';
import { ValuationHistoryChart } from './ValuationHistoryChart';
import { ScenarioLab } from './analysis/ScenarioLab';
import { ChartSection } from './shared/ChartSection';
import { ChartErrorBoundary } from './shared/ChartErrorBoundary';
import { SankeyCell, hasFlowData } from './analysis/sections/FinancialFlowsClient';
import { FinancialStatementsTable } from './analysis/FinancialStatementsTable';
import type { FlowPeriods } from './analysis/sections/FinancialFlowsSection';
import type { AnalysisData } from './analysis/types';

const ValuationCharts = lazy(() => import('./ValuationCharts'));

interface AnalysisChartsProps {
    ticker: string;
    data: AnalysisData;
    flowPeriods?: FlowPeriods | null | undefined;
}

const suspenseFallback = (color: string) => (
    <div className="flex justify-center items-center h-52">
        <div className={`animate-spin rounded-full h-5 w-5 border-b-2 ${color}`} />
    </div>
);

/**
 * Progressively mounts below-the-fold charts as the user scrolls (or after
 * a short idle fallback) so multiple Recharts trees don't block initial hydration.
 */
function DeferredChartSlot({
    children,
    minHeight = 290,
    className,
}: {
    children: React.ReactNode;
    minHeight?: number | undefined;
    className?: string | undefined;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [visible, setVisible] = useState(
        () => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined',
    );

    useEffect(() => {
        if (visible) return;
        const el = ref.current;
        if (!el || typeof IntersectionObserver === 'undefined') {
            setVisible(true);
            return;
        }
        const io = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    setVisible(true);
                    io.disconnect();
                }
            },
            { rootMargin: '450px 0px' },
        );
        io.observe(el);
        const fallbackId = setTimeout(() => setVisible(true), 1200);
        return () => {
            io.disconnect();
            clearTimeout(fallbackId);
        };
    }, [visible]);

    return (
        <div ref={ref} className={className} style={visible ? undefined : { minHeight }}>
            {visible ? (
                children
            ) : (
                <div
                    className="w-full rounded-xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 animate-pulse"
                    style={{ height: minHeight }}
                />
            )}
        </div>
    );
}

type ChartTab = 'all' | 'income-cf' | 'balance-shares' | 'valuation' | 'statements-table';

export function AnalysisCharts({ ticker, data, flowPeriods }: AnalysisChartsProps) {
    const [tab, setTab] = useState<ChartTab>('all');
    const hasStatements = !!(data.statements && data.statements.length > 0);
    const hasIncomeFlow = hasFlowData('income', flowPeriods?.annual, flowPeriods?.quarterly);
    const hasCashFlow = hasFlowData('cashflow', flowPeriods?.annual, flowPeriods?.quarterly);
    const hasBalanceFlow = hasFlowData('balance', flowPeriods?.annual, flowPeriods?.quarterly);
    const hasValuationHistory = !!(data.valuationHistory?.length || data.valuationHistoryPE?.length || data.valuationHistoryPS?.length);
    const hasScenarioData = !!(
        data.metrics?.currentEps != null &&
        data.metrics.currentEps > 0 &&
        data.metrics?.currentPe != null &&
        data.metrics.currentPe > 0
    );

    const incomeCount = 2 + (hasIncomeFlow ? 1 : 0) + (hasCashFlow ? 1 : 0);
    const balanceCount = 2 + (hasBalanceFlow ? 1 : 0);
    const valuationNonScenarioCount = 3;
    const allNonScenarioCount = incomeCount + balanceCount + valuationNonScenarioCount;
    const totalChartCount = allNonScenarioCount + 1; // + Scenario Lab

    // Keep the 3-column desktop grid flush without trailing orphan gaps:
    // - 10 charts before Scenario Lab (rem 1): Scenario Lab takes 2 cols → 4 flush rows of 3.
    // - 9 charts before Scenario Lab (rem 0, e.g. banks without CF Sankey): Scenario Lab takes full 3 cols.
    // - 8 charts before Scenario Lab (rem 2): Scenario Lab takes 3 cols on its own row, and Correlation takes 2 cols.
    const showAll = tab === 'all';
    const rem = showAll ? allNonScenarioCount % 3 : 0;
    const scenarioSpanClass = showAll
        ? rem === 1
            ? 'md:col-span-2 xl:col-span-2'
            : 'md:col-span-2 xl:col-span-3'
        : 'md:col-span-2 xl:col-span-3';
    const correlationSpanClass = showAll && rem === 2 ? 'md:col-span-2 xl:col-span-2' : '';

    const tabs: { id: ChartTab; label: string; count: number }[] = [
        { id: 'all', label: 'All Charts', count: totalChartCount },
        { id: 'income-cf', label: 'Income & CF', count: incomeCount },
        { id: 'balance-shares', label: 'Balance & Shares', count: balanceCount },
        { id: 'valuation', label: 'Valuation', count: valuationNonScenarioCount + 1 },
        { id: 'statements-table', label: 'Statements', count: 3 },
    ];

    const showIncome = tab === 'all' || tab === 'income-cf';
    const showBalance = tab === 'all' || tab === 'balance-shares';
    const showValuation = tab === 'all' || tab === 'valuation';

    return (
        <div className="space-y-3">
            {/* Compact header bar — All Charts is default so users see every chart without tab switching */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="min-w-0">
                    <h2 className="text-base font-bold tracking-tight text-gray-900 dark:text-white leading-tight">
                        Financials, Sankey &amp; Deep-Dive
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                        Statements, cash-flow structure, balance sheet &amp; scenario projections
                    </p>
                </div>
                <div
                    role="tablist"
                    aria-label="Financial chart categories"
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-gray-100 dark:bg-gray-800 p-1 w-full sm:w-auto"
                >
                    {tabs.map((t) => {
                        const active = tab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => setTab(t.id)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors inline-flex items-center gap-1.5 ${
                                    active
                                        ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-sm'
                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                                }`}
                            >
                                <span>{t.label}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 leading-none rounded-full tabular-nums ${
                                    active
                                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                                        : 'bg-gray-200/70 dark:bg-gray-700/70 text-gray-500 dark:text-gray-400'
                                }`}>
                                    {t.count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {tab === 'statements-table' ? (
                <FinancialStatementsTable
                    ticker={ticker}
                    statements={data.statements ?? []}
                />
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-3.5">
                    {showIncome && (
                        <>
                            {/* Income Statement History */}
                            <ChartErrorBoundary>
                                <ChartSection
                                    compact
                                    iconBgClass="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                                    icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
                                    title="Income Statement History"
                                    subtitle="Revenue, Net Income & EBIT Trends"
                                    hasData={hasStatements}
                                    emptyMessage="No financial statement data available for this ticker. Click Refresh Analysis to fetch data."
                                >
                                    <FinancialChart statements={data.statements ?? []} />
                                </ChartSection>
                            </ChartErrorBoundary>

                            {/* Income Statement Sankey — omitted automatically when no valid flow data */}
                            {hasIncomeFlow && (
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                                        icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
                                        title="Income Flow"
                                        subtitle="Where the revenue goes — latest period"
                                    >
                                        <SankeyCell kind="income" annual={flowPeriods?.annual ?? null} quarterly={flowPeriods?.quarterly ?? null} ticker={ticker} />
                                    </ChartSection>
                                </ChartErrorBoundary>
                            )}

                            {/* Cash Flow Analysis */}
                            <ChartErrorBoundary>
                                <ChartSection
                                    compact
                                    iconBgClass="bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                                    icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" /></svg>}
                                    title="Cash Flow Analysis"
                                    subtitle="Operating CF, CapEx, Free Cash Flow & Net Income"
                                    hasData={hasStatements}
                                    emptyMessage="No cash flow data available. Click Refresh Analysis to fetch data."
                                >
                                    <CashFlowChart statements={data.statements ?? []} />
                                </ChartSection>
                            </ChartErrorBoundary>

                            {/* Cash Flow Sankey — automatically hidden for banks/financials with no CapEx/FCF flow */}
                            {hasCashFlow && (
                                <DeferredChartSlot>
                                    <ChartErrorBoundary>
                                        <ChartSection
                                            compact
                                            iconBgClass="bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                                            icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" /></svg>}
                                            title="Cash Flow Breakdown"
                                            subtitle="OCF → CapEx → FCF → True FCF — latest period"
                                        >
                                            <SankeyCell kind="cashflow" annual={flowPeriods?.annual ?? null} quarterly={flowPeriods?.quarterly ?? null} ticker={ticker} />
                                        </ChartSection>
                                    </ChartErrorBoundary>
                                </DeferredChartSlot>
                            )}
                        </>
                    )}

                    {showBalance && (
                        <>
                            {/* Debt vs Cash */}
                            <DeferredChartSlot>
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"
                                        icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" /></svg>}
                                        title="Debt vs Cash"
                                        subtitle="Total Debt, Liquidity & Net Debt History"
                                        hasData={hasStatements}
                                        emptyMessage="No balance sheet data available for this ticker. Click Refresh Analysis to fetch data."
                                    >
                                        <DebtCashChart statements={data.statements ?? []} />
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>

                            {/* Balance Sheet Sankey */}
                            {hasBalanceFlow && (
                                <DeferredChartSlot>
                                    <ChartErrorBoundary>
                                        <ChartSection
                                            compact
                                            iconBgClass="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"
                                            icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" /></svg>}
                                            title="Balance Sheet Breakdown"
                                            subtitle="Assets → Liabilities + Equity — latest period"
                                        >
                                            <SankeyCell kind="balance" annual={flowPeriods?.annual ?? null} quarterly={flowPeriods?.quarterly ?? null} ticker={ticker} />
                                        </ChartSection>
                                    </ChartErrorBoundary>
                                </DeferredChartSlot>
                            )}

                            {/* Shares Outstanding & Buybacks */}
                            <DeferredChartSlot>
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400"
                                        icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 8v8m-4-5v5m-4-2v2m-2 4h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>}
                                        title="Shares Outstanding & Buybacks"
                                        subtitle="YoY change % per period (bars) & cumulative drift (line)"
                                        hasData={hasStatements}
                                        emptyMessage="No share data available. Click Refresh Analysis to fetch data."
                                    >
                                        <ShareDilutionChart statements={data.statements ?? []} />
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>
                        </>
                    )}

                    {showValuation && (
                        <>
                            {/* Valuation History (Intrinsic vs Price + 6Q Forecast) */}
                            <DeferredChartSlot>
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
                                            valuationHistory={data.valuationHistory ?? []}
                                            valuationHistoryPE={data.valuationHistoryPE ?? []}
                                            valuationHistoryPS={data.valuationHistoryPS ?? []}
                                            valuationBasis={data.valuationBasis ?? null}
                                            fairValueMethod={data.fairValueMethod ?? null}
                                            valuationForecast={data.valuationForecast ?? []}
                                            valuationForecastPE={data.valuationForecastPE ?? []}
                                            valuationForecastPS={data.valuationForecastPS ?? []}
                                            summary={data.valuationSummary ?? null}
                                            summaryPE={data.valuationSummaryPE ?? null}
                                            summaryPS={data.valuationSummaryPS ?? null}
                                            stats={data.valuationStats ?? null}
                                            trendSignal={data.trendSignal ?? null}
                                            ticker={ticker}
                                        />
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>

                            {/* Historical Valuation Charts (P/E & P/S Bands) */}
                            <DeferredChartSlot>
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                                        icon={<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>}
                                        title="Historical Valuation Bands"
                                        subtitle="Historical P/E & P/S Multiples vs. Percentile Regime"
                                    >
                                        <Suspense fallback={suspenseFallback('border-blue-500')}>
                                            <ValuationCharts
                                                ticker={ticker}
                                                peHistory={data.peHistory ?? []}
                                                psHistory={data.psHistory ?? []}
                                                current={{ pe: data.metrics.currentPe, ps: data.metrics.psRatio }}
                                                stats={data.valuationStats ?? null}
                                            />
                                        </Suspense>
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>

                            {/* Correlation Analysis */}
                            <DeferredChartSlot className={correlationSpanClass}>
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400"
                                        icon={<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3v18h18" /></svg>}
                                        title="Price vs Fundamentals"
                                        subtitle="Co-movement of price with revenue- and EPS-implied value"
                                        hasData={!!(data.priceHistory && data.priceHistory.length > 0)}
                                        emptyMessage="No price history available for correlation analysis"
                                    >
                                        <CorrelationChart
                                            priceHistory={data.priceHistory ?? []}
                                            impliedPS={data.impliedPricePS ?? []}
                                            impliedPE={data.impliedPricePE ?? []}
                                            corrPS={data.correlation?.priceVsImpliedPS ?? null}
                                            corrPE={data.correlation?.priceVsImpliedPE ?? null}
                                        />
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>

                            {/* Scenario Lab — interactive tool gets 2 or 3 cols so grid rows end flush */}
                            <DeferredChartSlot className={scenarioSpanClass}>
                                <ChartErrorBoundary>
                                    <ChartSection
                                        compact
                                        iconBgClass="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                                        icon={<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>}
                                        title="Scenario Lab"
                                        subtitle="Investment Projection — Data-Driven & Manual Scenarios"
                                    >
                                        {hasScenarioData ? (
                                            <ScenarioLab
                                                ticker={ticker}
                                                currentEps={data.metrics.currentEps || 0}
                                                currentPe={data.metrics.currentPe || 0}
                                                currentPrice={Math.max(0, data.ticker?.lastPrice || data.ticker?.latestPrevClose || (data.metrics.currentEps || 0) * (data.metrics.currentPe || 0))}
                                                priceHistory={data.priceHistory ?? []}
                                                forwardPe={data.metrics.forwardPe ?? null}
                                                forwardEps={data.metrics.forwardEps ?? null}
                                                forwardImpliedGrowth={data.metrics.forwardImpliedGrowth ?? null}
                                                peStats={data.valuationStats?.pe ?? null}
                                                epsCagr3y={data.epsCagr3y ?? null}
                                                epsCagr5y={data.epsCagr5y ?? null}
                                                marketCap={data.ticker?.lastMarketCap != null ? data.ticker.lastMarketCap * 1e9 : null}
                                            />
                                        ) : (
                                            <div className="bg-gray-50 dark:bg-gray-800/50 p-6 rounded-lg text-center border border-gray-100 dark:border-gray-700/50">
                                                <p className="text-xs text-gray-500 dark:text-gray-400">Not enough data available to run scenarios. Missing valid EPS or P/E Ratio (must be positive).</p>
                                            </div>
                                        )}
                                    </ChartSection>
                                </ChartErrorBoundary>
                            </DeferredChartSlot>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
