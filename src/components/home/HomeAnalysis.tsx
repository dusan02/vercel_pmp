'use client';

import React, { useState, useCallback, useEffect } from 'react';
import Link from 'next/link';
import AnalysisTab from '../company/AnalysisTab';
import { IntradayChart } from '../company/IntradayChart';
import { AnalysisStockSearch } from '../AnalysisStockSearch';
import { ExternalLink, ArrowRight } from 'lucide-react';
import { SectionIcon } from '../SectionIcon';
import { formatPrice, formatPercent, formatMarketCap } from '@/lib/utils/format';

interface HomeAnalysisProps {
    activeTicker?: string | null;
    onTickerChange?: (ticker: string) => void;
    /** Optional pre-fetched PMP overall scores keyed by uppercase symbol for the 24 landing tiles. */
    initialScores?: Record<string, number> | undefined;
}

interface TickerHeaderData {
    ticker: string;
    companyName: string | null;
    currentPrice: number | null;
    closePrice: number | null;
    percentChange: number | null;
    marketCap: number | null;
    sector: string | null;
    industry: string | null;
}

interface PeerChip {
    symbol: string;
    name: string | null;
    lastChangePct: number | null;
}

export const TOP_ANALYSIS_TILES: ReadonlyArray<{ symbol: string; name: string }> = [
    { symbol: 'NVDA', name: 'Nvidia' },
    { symbol: 'AAPL', name: 'Apple' },
    { symbol: 'MSFT', name: 'Microsoft' },
    { symbol: 'GOOGL', name: 'Alphabet' },
    { symbol: 'AMZN', name: 'Amazon' },
    { symbol: 'META', name: 'Meta' },
    { symbol: 'TSLA', name: 'Tesla' },
    { symbol: 'AVGO', name: 'Broadcom' },
    { symbol: 'BRK.B', name: 'Berkshire' },
    { symbol: 'LLY', name: 'Eli Lilly' },
    { symbol: 'JPM', name: 'JPMorgan' },
    { symbol: 'WMT', name: 'Walmart' },
    { symbol: 'V', name: 'Visa' },
    { symbol: 'MA', name: 'Mastercard' },
    { symbol: 'ORCL', name: 'Oracle' },
    { symbol: 'NFLX', name: 'Netflix' },
    { symbol: 'COST', name: 'Costco' },
    { symbol: 'AMD', name: 'AMD' },
    { symbol: 'PLTR', name: 'Palantir' },
    { symbol: 'CRM', name: 'Salesforce' },
    { symbol: 'JNJ', name: 'J&J' },
    { symbol: 'XOM', name: 'ExxonMobil' },
    { symbol: 'UNH', name: 'UnitedHealth' },
    { symbol: 'MU', name: 'Micron' },
];

const POPULAR_COMPARISONS: ReadonlyArray<{ slug: string; label: string }> = [
    { slug: 'amd-vs-nvda', label: 'AMD vs NVDA' },
    { slug: 'aapl-vs-msft', label: 'AAPL vs MSFT' },
    { slug: 'googl-vs-meta', label: 'GOOGL vs META' },
    { slug: 'ma-vs-v', label: 'MA vs V' },
    { slug: 'lly-vs-nvo', label: 'LLY vs NVO' },
    { slug: 'cost-vs-wmt', label: 'COST vs WMT' },
];

function tileScoreBadgeClass(score: number): string {
    if (score >= 75) {
        return 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60';
    }
    if (score >= 55) {
        return 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60';
    }
    return 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60';
}

export function HomeAnalysis({ activeTicker: propTicker, onTickerChange, initialScores }: HomeAnalysisProps) {
    // Same-sector competitors for the active ticker (clickable chips)
    const [peers, setPeers] = useState<PeerChip[]>([]);

    // Company header data (name, logo context, price) for the active ticker
    const [headerData, setHeaderData] = useState<TickerHeaderData | null>(null);
    const [headerLoading, setHeaderLoading] = useState(false);

    // The currently displayed ticker — null means "empty" (just search bar,
    // like Google's homepage). A ticker is set when navigating from Heatmap,
    // Screener, or searching.
    const activeTicker = propTicker || null;

    useEffect(() => {
        if (!activeTicker) return; // empty state — no fetch
        let cancelled = false;
        setHeaderLoading(true);
        setHeaderData(null);
        fetch(`/api/stocks?tickers=${encodeURIComponent(activeTicker)}`)
            .then(r => r.json())
            .then(d => {
                if (cancelled) return;
                const row = (d?.data ?? [])[0];
                setHeaderData(row ?? null);
            })
            .catch(() => { if (!cancelled) setHeaderData(null); })
            .finally(() => { if (!cancelled) setHeaderLoading(false); });
        return () => { cancelled = true; };
    }, [activeTicker]);

    // Competitor chips — cheap lookup, refetched per ticker switch
    useEffect(() => {
        if (!activeTicker) { setPeers([]); return; }
        let cancelled = false;
        fetch(`/api/analysis/peers?symbol=${encodeURIComponent(activeTicker)}`)
            .then(r => r.json())
            .then(d => { if (!cancelled) setPeers(Array.isArray(d?.peers) ? d.peers : []); })
            .catch(() => { if (!cancelled) setPeers([]); });
        return () => { cancelled = true; };
    }, [activeTicker]);

    const setTicker = useCallback((t: string) => {
        if (!t) return;
        if (onTickerChange) onTickerChange(t);
        // Also dispatch mobile-nav-change so the mobile/desktop router in HomePage stays in sync
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mobile-nav-change', {
                detail: { tab: 'analysis', ticker: t }
            }));
            try {
                const prev = JSON.parse(localStorage.getItem('pmp:recentTickers') ?? '[]');
                const next = [t, ...(Array.isArray(prev) ? prev : []).filter((x: string) => x !== t)].slice(0, 6);
                localStorage.setItem('pmp:recentTickers', JSON.stringify(next));
                setRecentTickers(next);
            } catch { /* storage unavailable — recents are best-effort */ }
        }
    }, [onTickerChange]);

    // Recently viewed tickers — back-fills the search bar with the user's own history.
    const [recentTickers, setRecentTickers] = useState<string[]>([]);
    useEffect(() => {
        try {
            const raw = JSON.parse(localStorage.getItem('pmp:recentTickers') ?? '[]');
            if (Array.isArray(raw)) setRecentTickers(raw.filter((x: unknown) => typeof x === 'string'));
        } catch { /* ignore */ }
    }, []);

    return (
        <div className="flex flex-col gap-6 animate-fade-in pb-20 lg:pb-0">
            {/* Compact Header Row: Icon + Title + Search bar inline */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 px-4 sm:px-6 py-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    {/* Title */}
                    <div className="flex items-center shrink-0">
                        <h2 className="flex items-center gap-3 text-2xl lg:text-3xl font-bold text-gray-900 dark:text-white m-0 relative -top-1.5">
                            <SectionIcon type="analysis" size={28} className="text-gray-900 dark:text-white shrink-0" />
                            <span>Analysis</span>
                        </h2>
                    </div>

                    {/* Inline Search — autocomplete over symbol + company name */}
                    <AnalysisStockSearch
                        onSelect={setTicker}
                        placeholder="Search ticker or company…"
                        className="flex-1 min-w-0"
                    />
                </div>

                {/* Pills: same-sector competitors once a ticker is selected,
                    or user's Recent searches on the empty state (no duplicate Trending row) */}
                {((activeTicker && peers.length > 0) || (!activeTicker && recentTickers.length > 0)) && (
                <div className="flex flex-wrap items-center gap-2 mt-3">
                    {activeTicker && peers.length > 0 ? (
                        <>
                            <span className="text-xs text-gray-400 mr-1">Competitors:</span>
                            {peers.map(p => (
                                <button
                                    key={p.symbol}
                                    onClick={() => setTicker(p.symbol)}
                                    title={p.name ?? p.symbol}
                                    className="text-xs px-3 py-1 rounded-full border bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-blue-400 transition-all"
                                >
                                    {p.symbol}
                                    {p.lastChangePct != null && (
                                        <span className={`ml-1 tabular-nums font-semibold ${p.lastChangePct > 0 ? 'text-emerald-600 dark:text-emerald-400' : p.lastChangePct < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}`}>
                                            {p.lastChangePct > 0 ? '+' : ''}{p.lastChangePct.toFixed(1)}%
                                        </span>
                                    )}
                                </button>
                            ))}
                        </>
                    ) : (
                        <>
                            <span className="text-xs text-gray-400 mr-1">Recent:</span>
                            {recentTickers.map(t => (
                                <button
                                    key={t}
                                    onClick={() => setTicker(t)}
                                    className="text-xs px-3 py-1 rounded-full border bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-all"
                                >
                                    {t}
                                </button>
                            ))}
                        </>
                    )}
                </div>
                )}
            </div>

            {/* Empty state — clean discovery surface: 24 top-company elevated logo tiles
                on a softly tinted surface + 1-row Popular Comparisons strip. */}
            {!activeTicker && (
                <div className="space-y-4">
                    {/* Top 24 Companies Logo Tile Grid (6x4 desktop, 4x6 tablet, 3x8 mobile) */}
                    <div className="bg-slate-100/80 dark:bg-gray-900/70 rounded-2xl border border-slate-200/80 dark:border-gray-800 p-4 sm:p-5">
                        <div className="flex items-center justify-between gap-2 mb-3.5">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">Top Companies</h3>
                                <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                                    Pick a company for its 6-pillar fundamental scorecard, 5Y valuation zones &amp; SEC financials
                                </p>
                            </div>
                            <Link
                                href="/stocks"
                                prefetch={false}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                            >
                                All stocks <ArrowRight size={12} />
                            </Link>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 sm:gap-3">
                            {TOP_ANALYSIS_TILES.map((t) => {
                                const score = initialScores?.[t.symbol];
                                return (
                                    <Link
                                        key={t.symbol}
                                        href={`/analysis/${t.symbol}`}
                                        prefetch={false}
                                        onClick={(e) => {
                                            e.preventDefault();
                                            setTicker(t.symbol);
                                        }}
                                        className="relative group flex flex-col items-center justify-center rounded-xl border border-slate-200/90 dark:border-gray-700/80 bg-white dark:bg-gray-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] px-2.5 py-4 hover:border-blue-400 dark:hover:border-blue-500 hover:shadow-md hover:-translate-y-0.5 transition-all text-center"
                                    >
                                        {score != null && (
                                            <span
                                                title={`PMP Overall Score: ${Math.round(score)}/100`}
                                                className={`absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums border leading-none ${tileScoreBadgeClass(score)}`}
                                            >
                                                {Math.round(score)}
                                            </span>
                                        )}
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={`/api/logo/${encodeURIComponent(t.symbol)}?s=64&prefer=icon`}
                                            alt={`${t.name} logo`}
                                            width={40}
                                            height={40}
                                            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg object-contain mb-2"
                                            loading="lazy"
                                        />
                                        <span className="text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                            {t.symbol}
                                        </span>
                                        <span className="text-[11px] text-slate-500 dark:text-gray-400 truncate max-w-full mt-0.5">
                                            {t.name}
                                        </span>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>

                    {/* Compact 1-row Popular Comparisons strip */}
                    <div className="flex flex-wrap items-center gap-2 px-1">
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-gray-500 mr-1">
                            Popular Comparisons:
                        </span>
                        {POPULAR_COMPARISONS.map((pair) => (
                            <Link
                                key={pair.slug}
                                href={`/compare/${pair.slug}`}
                                prefetch={false}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 text-slate-700 dark:text-gray-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                            >
                                <span>{pair.label}</span>
                                <span className="text-slate-400 text-[10px]">→</span>
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            {/* Full analysis — only when a ticker is selected */}
            {activeTicker && (
                <>
            {/* Company header — name, logo, price (the AnalysisTab below is
                charts-only; without this the tab shows no company context) */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 px-5 py-4">
                {headerLoading ? (
                    <div className="flex items-center gap-3 animate-pulse">
                        <div className="w-12 h-12 rounded-lg bg-gray-200 dark:bg-gray-700 shrink-0" />
                        <div className="flex-1">
                            <div className="h-5 w-48 bg-gray-200 dark:bg-gray-700 rounded mb-2" />
                            <div className="h-3 w-64 bg-gray-100 dark:bg-gray-800 rounded" />
                        </div>
                    </div>
                ) : headerData ? (
                    <div>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <img
                                    src={`/api/logo/${encodeURIComponent(activeTicker)}?s=64&prefer=icon`}
                                    alt={`${activeTicker} logo`}
                                    width={48}
                                    height={48}
                                    className="rounded shrink-0 bg-gray-100 dark:bg-gray-800"
                                    style={{ objectFit: 'contain' }}
                                    loading="eager"
                                />
                                <div className="min-w-0">
                                    <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white tracking-tight truncate">
                                        {headerData.companyName || activeTicker}{' '}
                                        <span className="text-gray-400 dark:text-gray-500 font-semibold">({activeTicker})</span>
                                    </h2>
                                    <p className="text-sm text-gray-500 dark:text-gray-400 flex flex-wrap items-center gap-x-1 mt-0.5">
                                        {headerData.currentPrice != null && <span className="font-semibold text-gray-900 dark:text-white">${formatPrice(headerData.currentPrice)}</span>}
                                        {headerData.percentChange != null && (
                                            <span className={headerData.percentChange > 0 ? 'text-green-600 dark:text-green-400' : headerData.percentChange < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}>
                                                {' · '}{formatPercent(headerData.percentChange)}
                                            </span>
                                        )}
                                        {headerData.marketCap != null && headerData.marketCap > 0 && (
                                            <span className="text-gray-500 dark:text-gray-400"> · Mkt Cap: ${formatMarketCap(headerData.marketCap)}</span>
                                        )}
                                    </p>
                                    {headerData.sector && (
                                        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                                            {headerData.sector}{headerData.industry ? ` · ${headerData.industry}` : ''}
                                        </p>
                                    )}
                                </div>
                                <Link
                                    href={`/analysis/${activeTicker}`}
                                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                                >
                                    Full analysis <ExternalLink size={14} />
                                </Link>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="flex items-center gap-3">
                        <img
                            src={`/api/logo/${encodeURIComponent(activeTicker)}?s=64&prefer=icon`}
                            alt={`${activeTicker} logo`}
                            width={48}
                            height={48}
                            className="rounded shrink-0 bg-gray-100 dark:bg-gray-800"
                            style={{ objectFit: 'contain' }}
                        />
                        <div>
                            <div className="text-lg font-bold text-gray-900 dark:text-white">{activeTicker}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                                Limited data available — see the{' '}
                                <Link href={`/analysis/${activeTicker}`} className="text-blue-600 dark:text-blue-400 hover:underline">full analysis page</Link>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Today's intraday — pre-market + regular (5-min bars) */}
            <IntradayChart ticker={activeTicker} />

            {/* Analysis Tab Content */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-xl min-h-[600px]">
                <div key={activeTicker} className="p-2 lg:p-4">
                    <AnalysisTab ticker={activeTicker} />
                </div>
            </div>
                </>
            )}
        </div>
    );
}
