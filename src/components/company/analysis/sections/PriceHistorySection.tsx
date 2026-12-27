'use client';

import { useState } from 'react';
import { ChartSection } from '@/components/company/shared/ChartSection';
import { ChartErrorBoundary } from '@/components/company/shared/ChartErrorBoundary';
import { PriceCandlestickChart } from '@/components/company/PriceCandlestickChart';
import type { SimilarTickers, TickerNav } from '@/lib/analysis/tickerNav';

/**
 * The main price chart — 5Y weekly candlesticks rendered as a top-level,
 * full-width section (it was previously buried mid-page inside AnalysisTab).
 * `nav` feeds the in-chart prev/next ticker slider; `similar` fills the
 * similar-ticker chips; `companyName` labels the chart so the displayed
 * company is unambiguous.
 */
export function PriceHistorySection({ ticker, companyName, nav, similar, currentPrice, currentChangePct, changeLabel, embedded = false }: { ticker: string; companyName?: string | null; nav?: TickerNav | null; similar?: SimilarTickers | null; currentPrice?: number | null; currentChangePct?: number | null; changeLabel?: string; embedded?: boolean }) {
    // The chart reports its active benchmark or valuation mode so the subtitle
    // describes the view actually on screen.
    const [cmpLabel, setCmpLabel] = useState<string | null>(null);
    const [modeInfo, setModeInfo] = useState<{ mode: 'price' | 'pe'; metricLabel: string; granularity: 'daily' | 'weekly'; period: string; chartStyle?: 'candles' | 'area' | 'drawdown'; dualLabel?: string | null }>({
        mode: 'price',
        metricLabel: 'P/E',
        granularity: 'weekly',
        period: '5Y',
        chartStyle: 'candles',
        dualLabel: null,
    });
    const heading = modeInfo.mode === 'pe'
        ? `${modeInfo.metricLabel} History`
        : modeInfo.chartStyle === 'drawdown'
            ? 'Drawdown from Peak'
            : 'Price History';
    const subtitle = modeInfo.mode === 'pe'
        ? `Historical ${modeInfo.metricLabel} — ${modeInfo.period === 'All' ? 'All history' : `up to ${modeInfo.period}`}`
        : cmpLabel
            ? `Relative Performance vs ${cmpLabel}`
            : modeInfo.chartStyle === 'drawdown'
                ? `% decline from running peak — ${modeInfo.period}`
                : modeInfo.dualLabel
                    ? `Price + ${modeInfo.dualLabel} (2nd axis) — ${modeInfo.period}`
                    : modeInfo.granularity === 'daily'
                        ? `Daily ${modeInfo.chartStyle === 'area' ? 'Line' : 'Candlestick'} Chart — ${modeInfo.period}`
                        : `Weekly ${modeInfo.chartStyle === 'area' ? 'Line' : 'Candlestick'} Chart — up to ${modeInfo.period}`;
    const icon = (
        <div className="p-1.5 rounded-lg flex-shrink-0 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" /></svg>
        </div>
    );

    if (embedded) {
        return (
            <div className="h-full bg-white dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)] border border-gray-200/80 dark:border-gray-800 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3">
                <ChartErrorBoundary>
                    <PriceCandlestickChart
                        ticker={ticker}
                        companyName={companyName ?? null}
                        nav={nav ?? null}
                        similar={similar ?? null}
                        currentPrice={currentPrice ?? null}
                        currentChangePct={currentChangePct ?? null}
                        changeLabel={changeLabel ?? 'day'}
                        onCompareChange={setCmpLabel}
                        onModeChange={setModeInfo}
                        compactHeader
                        headerTitle={
                            <div className="flex items-center gap-2 min-w-0">
                                {icon}
                                <div className="min-w-0">
                                    <h2 className="text-base font-bold tracking-tight text-gray-900 dark:text-white leading-tight truncate">
                                        {heading}
                                    </h2>
                                    <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-tight truncate" title={subtitle}>
                                        {subtitle}
                                    </p>
                                </div>
                            </div>
                        }
                    />
                </ChartErrorBoundary>
            </div>
        );
    }

    return (
        <div className="mb-6">
            <ChartErrorBoundary>
                <ChartSection
                    iconBgClass="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                    icon={<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" /></svg>}
                    title={heading}
                    subtitle={subtitle}
                    as="h2"
                >
                    <PriceCandlestickChart ticker={ticker} companyName={companyName ?? null} nav={nav ?? null} similar={similar ?? null} currentPrice={currentPrice ?? null} currentChangePct={currentChangePct ?? null} changeLabel={changeLabel ?? 'day'} onCompareChange={setCmpLabel} onModeChange={setModeInfo} />
                </ChartSection>
            </ChartErrorBoundary>
        </div>
    );
}
