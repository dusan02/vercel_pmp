import type React from 'react';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { formatPrice, formatPercent, formatMarketCap, formatOrdinal } from '@/lib/utils/format';
import { isPeDistorted } from '@/lib/analysis/peDistortion';
import { AddToWatchlist } from '@/components/company/AddToWatchlist';
import { MoveAlertButton } from '@/components/notifications/MoveAlertButton';
import { AnalystConsensusStrip } from '@/components/company/analysis/sections/AnalystConsensusSection';
import type { PriceTargetData, RecommendationData } from '@/components/company/analysis/sections/AnalystConsensusSection';
import { HeroFearGreedMini, HeroFearGreedPill } from '@/components/company/analysis/sections/StockFearGreedGauge';
import type { StockFearGreedResult } from '@/lib/analysis/stockSentiment';

interface AnalysisHeroProps {
  ticker: string;
  companyName: string;
  price: number | null;
  /** Live % change (meaningful only while a session is open) */
  changePct: number | null;
  marketCap: number | null;
  sector: string | null;
  industry: string | null;
  /** 'closed' = weekend/holiday — live changePct is a frozen 0.00 in that case */
  marketSession: 'pre' | 'live' | 'after' | 'closed';
  /** Close of the session before the last one — used to compute the last real move when closed */
  prevClose: number | null;
  /** Today's pre-market session result (SessionPrice 'pre' row, updated live
   *  4:00–9:30 AM ET). During 'pre' the headline price already is the
   *  pre-market price; outside it this renders as a dedicated line. */
  premarket?: { lastPrice: number; changePct: number; lastTs: Date } | null;
  /** Key ratios for the hero stat strip (from finnhubMetrics) */
  peRatio?: number | null;
  dividendYield?: number | null;
  roe?: number | null;
  /** 52-week closing range (daily regularClose min/max) */
  week52Low?: number | null;
  week52High?: number | null;
  /** P/E vs own multi-year history (percentile tooltip data) — hero chip */
  peHistory?: {
    current: number | null;
    min: number | null;
    max: number | null;
    median: number | null;
    percentile: number | null;
    years: number | null;
  } | null;
  /** Next earnings date (YYYY-MM-DD) + days until it */
  earningsDate?: string | null;
  earningsDays?: number | null;
  verdict?: string | null;

  /** Unified 5-Pillar Overall Score (0–100) — matches Peers table, Screener & Compare */
  overallScore?: number | null;
  /** Early Winners composite snapshot — compact rank badge in the stats strip */
  ewScore?: {
    totalScore: number | null;
    maxPossible: number | null;
    rank: number | null;
  } | null;
  /** Analyst consensus — rendered as a compact strip right of the sector line */
  priceTarget?: PriceTargetData | null;
  recommendation?: RecommendationData | null;
  /** Latest reported balance sheet — cash vs debt bar under the 52w range */
  cashVsDebt?: { cash: number; debt: number; label: string } | null;
  /** Optional today's primary move driver / catalyst — shown right under price */
  moversReason?: string | null;
  moversCategory?: string | null;
  /** Optional company profile overview integrated into the hero footer */
  description?: string | null;
  headquarters?: string | null;
  employees?: number | null;
  websiteUrl?: string | null;
  /** Optional "In screens:" chips rendered inside the hero footer to save vertical space */
  screenBadges?: React.ReactNode;
  /** Top 2-3 direct rival comparison links (/compare/[pair]) for 1-click internal discovery */
  comparePeers?: Array<{ ticker: string; href: string }>;
  /** Whether to show StockCV company-résumé links (false for ETFs and 0-statement tickers). */
  showStockCv?: boolean;
  /** Optional stock-specific Fear & Greed composite displayed as a mini speedometer in top-right Hero */
  sentiment?: StockFearGreedResult | null;
  /** Optional embedded PMP Verdict & Thesis panel rendered in the right half of the Hero cockpit on xl+ */
  verdictPanel?: React.ReactNode;
}


/**
 * Strip noisy SEC share-class suffixes ("Class A Common Stock", "Ordinary Shares",
 * "American Depositary Shares", "par value ...") from the visible Hero headline
 * while keeping the clean company name ("Meta Platforms, Inc.", "NVIDIA Corporation").
 */
export function formatHeroCompanyName(name: string): string {
  let s = name.trim();
  s = s.replace(/\s*American Depositary[\s\S]*$/i, '');
  s = s.replace(/[\s,]+par value[\s\S]*$/i, '');
  s = s.replace(/\s*\([^)]*(?:Share|Stock|Ordinary|Unit|Depositary|Class\s+[A-Z])[^)]*\)\s*/gi, ' ');
  s = s.replace(
    /[\s,]+(?:Class\s+[A-Z0-9]+\s+)?(?:(?:Common|Capital|Preferred)\s+(?:Stock|Units?|Shares?)|Ordinary\s+Shares?|Depositary\s+Shares?|Depositary\s+Units?)\s*$/i,
    ''
  );
  s = s.replace(/[\s,]+$/, '').trim();
  return s.length >= 2 ? s : name.trim();
}

export function AnalysisHero({
  ticker,
  companyName,
  price,
  changePct,
  marketCap,
  sector,
  industry,
  marketSession,
  prevClose,
  peRatio,
  dividendYield,
  roe,
  week52Low,
  week52High,
  peHistory,
  earningsDate,
  earningsDays,
  overallScore,
  ewScore,
  priceTarget,
  recommendation,
  cashVsDebt,
  moversReason,
  moversCategory,
  description,
  headquarters,
  employees,
  websiteUrl,
  screenBadges,
  comparePeers,
  showStockCv = true,
  sentiment = null,
  verdictPanel,
}: AnalysisHeroProps) {
  const isClosed = marketSession === 'closed';
  const isPre = marketSession === 'pre';
  const earningsLabel =
    earningsDate && earningsDays != null
      ? earningsDays === 0
        ? 'today'
        : earningsDays === 1
          ? 'tomorrow'
          : `in ${earningsDays}d`
      : earningsDate
        ? new Date(earningsDate + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
        : null;

  // When the market is closed the API freezes changePct at 0.00 — compute the
  // last session's real move from the previous close instead. Without a
  // prevClose there is NO honest number to show (the frozen 0.00 would lie).
  const lastSessionPct =
    isClosed && price != null && price > 0 && prevClose != null && prevClose > 0
      ? (price / prevClose - 1) * 100
      : null;
  const displayPct = isClosed ? lastSessionPct : changePct;
  const hasStats = overallScore != null || ewScore?.rank != null
    || marketCap != null || peRatio != null
    || (dividendYield != null && dividendYield > 0) || roe != null
    || earningsLabel != null;

  const hasPeRangeBar =
    peHistory != null &&
    peHistory.current != null &&
    peHistory.min != null &&
    peHistory.max != null &&
    peHistory.max > peHistory.min &&
    !isPeDistorted(peHistory.current, peHistory.median);

  const displayName = formatHeroCompanyName(companyName);
  const hasVerdict = Boolean(verdictPanel);

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-1 shrink-0 max-w-full">
      {showStockCv && (
        <a
          href={`https://stockcv.com/${ticker}`}
          target="_blank"
          rel="noopener noreferrer"
          title={`Check full company CV & fundamentals of ${companyName} (${ticker}) on StockCV`}
          className={`group inline-flex items-center gap-1 rounded-lg border border-indigo-200 dark:border-indigo-800/80 bg-gradient-to-r from-indigo-50/90 to-blue-50/70 dark:from-indigo-950/40 dark:to-blue-950/30 text-indigo-900 dark:text-indigo-200 hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-sm transition-all ${
            hasVerdict ? 'px-2 py-0.5' : 'px-2.5 py-1 sm:py-1.5'
          }`}
        >
          <div className="w-3.5 h-3.5 rounded bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:scale-110 transition-transform">
            <FileText className="w-2.5 h-2.5" />
          </div>
          <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
            StockCV ↗
          </span>
        </a>
      )}
      <AddToWatchlist ticker={ticker} compact={hasVerdict} />
      <MoveAlertButton symbol={ticker} compact={hasVerdict} />
    </div>
  );

  return (
    <div
      className={`h-full min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)] px-4 py-3 sm:px-4 sm:py-3.5 ${
        hasVerdict
          ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] gap-3.5 xl:gap-0'
          : 'flex flex-col gap-3'
      }`}
    >
      <div className={`min-w-0 flex flex-col gap-2.5 ${hasVerdict ? 'xl:pr-4' : ''}`}>
      {/* Tier 1: Borderless Logo (left) + 3-row Stack (center) + Mini Fear & Greed Gauge (right) */}
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-14 h-14 sm:w-[68px] sm:h-[68px] shrink-0 rounded-xl dark:bg-white/95 dark:p-1 flex items-center justify-center overflow-hidden">
            <img
              src={`/api/logo/${encodeURIComponent(ticker)}?s=128&prefer=icon`}
              alt={`${displayName} (${ticker}) logo`}
              width={68}
              height={68}
              className="w-full h-full object-contain rounded-xl"
              loading="eager"
            />
          </div>

          <div className="min-w-0 flex-1 flex flex-col gap-1">
            {/* Row 1 (full width): Clean company name + ticker badge — never wraps ticker alone on long names */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
              <h1
                title={companyName !== displayName ? companyName : undefined}
                className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white tracking-tight leading-tight"
              >
                {displayName}
              </h1>
              <span className="inline-flex items-center rounded-md border border-gray-200/80 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-gray-700 dark:text-gray-200 shrink-0">
                {ticker}
              </span>
            </div>

            {/* Row 2: Price & session badge */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              {price != null ? (
                <div className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className="text-xl font-bold text-gray-900 dark:text-white tabular-nums leading-none">
                    ${formatPrice(price)}
                  </span>
                  {displayPct != null && (
                    <span
                      className={`text-sm font-bold tabular-nums leading-none ${
                        displayPct > 0
                          ? 'text-green-600 dark:text-green-400'
                          : displayPct < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      {formatPercent(displayPct)}
                    </span>
                  )}
                  {isClosed && (
                    <span
                      className="self-center inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                      title="Market is closed — showing the last completed session"
                    >
                      Market Closed
                    </span>
                  )}
                  {isPre && (
                    <span
                      className="self-center inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300"
                      title="Pre-market session (4:00–9:30 AM ET) — the headline price is the live pre-market price"
                    >
                      Pre-market
                    </span>
                  )}
                </div>
              ) : (
                <span />
              )}

              {/* When there is no Fear & Greed gauge (e.g. ETFs), keep action buttons here */}
              {!sentiment && actionButtons}
            </div>

            {/* Row 3: Sector · Industry + optional P/E note */}
            {((sector || industry) || (peHistory?.current != null && peHistory?.percentile != null && (isPeDistorted(peHistory.current, peHistory.median) || !hasPeRangeBar))) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400">
                {(sector || industry) && (
                  <div className="flex flex-wrap items-center gap-x-1.5">
                    {sector && (
                      <Link
                        href={`/screener?sector=${encodeURIComponent(sector)}`}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                        title={`All ${sector} stocks in the screener`}
                      >
                        {sector}
                      </Link>
                    )}
                    {industry && (
                      <>
                        {sector && <span aria-hidden="true">·</span>}
                        <Link
                          href={`/screener?industry=${encodeURIComponent(industry)}`}
                          className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          title={`All ${industry} stocks in the screener`}
                        >
                          {industry}
                        </Link>
                      </>
                    )}
                  </div>
                )}
                {peHistory?.current != null && peHistory?.percentile != null && isPeDistorted(peHistory.current, peHistory.median) && (
                  <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                    P/E {formatPrice(peHistory.current)}× (TTM earnings depressed)
                  </span>
                )}
                {!hasPeRangeBar && peHistory?.current != null && peHistory?.percentile != null && !isPeDistorted(peHistory.current, peHistory.median) && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    P/E {formatPrice(peHistory.current)}× ({formatOrdinal(peHistory.percentile)} pct)
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Top-right Hero slot: Mini Stock Fear & Greed Speedometer */}
        {sentiment && (
          <div className="hidden sm:block shrink-0">
            <HeroFearGreedMini ticker={ticker} sentiment={sentiment} />
          </div>
        )}
      </div>

      {/* Tier 2: Key stats strip + Analyst consensus + Action CTAs (StockCV / Save) filling the empty right side */}
      {(hasStats || priceTarget || recommendation || sentiment) && (
        <div className="rounded-lg border border-gray-200/80 dark:border-gray-700/70 bg-gray-50/80 dark:bg-gray-800/60 px-2.5 py-1.5 flex flex-col gap-1.5 text-xs">
          {hasStats && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {overallScore != null && (
                <span
                  className="text-gray-600 dark:text-gray-400"
                  title="PMP Score (0–100) — equal-weight analytical composite of 5 core pillars (Valuation, Growth, Profitability, Health, Quality). Moat is scored separately as the 6th axis. Analytical model only, not investment advice."
                >
                  <span className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">PMP Score </span>
                  <strong className="font-semibold text-gray-900 dark:text-white tabular-nums">
                    {Math.round(overallScore)}/100
                  </strong>
                  <span className="ml-1 text-[10px] text-gray-400 dark:text-gray-500">(5-pillar)</span>
                </span>
              )}
              {ewScore?.rank != null && (
                <span
                  className="text-gray-600 dark:text-gray-400"
                  title={
                    ewScore.totalScore != null && ewScore.maxPossible != null
                      ? `Early Winners momentum-quality universe rank (#${ewScore.rank}; raw model ${ewScore.totalScore.toFixed(0)}/${ewScore.maxPossible.toFixed(0)})`
                      : `Early Winners momentum-quality universe rank (#${ewScore.rank})`
                  }
                >
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Alpha Rank </span>
                  <strong className="font-semibold text-gray-900 dark:text-white tabular-nums">
                    #{ewScore.rank}
                  </strong>
                </span>
              )}
              {marketCap != null && (
                <span className="text-gray-600 dark:text-gray-400">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Mkt Cap </span>
                  <strong className="font-semibold text-gray-900 dark:text-white">{formatMarketCap(marketCap)}</strong>
                </span>
              )}
              {peRatio != null && (
                <span className="text-gray-600 dark:text-gray-400">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">P/E </span>
                  <strong className="font-semibold text-gray-900 dark:text-white">{peRatio.toFixed(1)}</strong>
                </span>
              )}
              {dividendYield != null && dividendYield > 0 && (
                <span className="text-gray-600 dark:text-gray-400">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Div Yield </span>
                  <strong className="font-semibold text-gray-900 dark:text-white">{dividendYield.toFixed(2)}%</strong>
                </span>
              )}
              {roe != null && (
                <span className="text-gray-600 dark:text-gray-400">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">ROE </span>
                  <strong className="font-semibold text-gray-900 dark:text-white">{roe.toFixed(1)}%</strong>
                </span>
              )}
              {earningsLabel && (
                <span className="text-gray-600 dark:text-gray-400" title={earningsDate ? `Next earnings report: ${earningsDate}` : undefined}>
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Earnings </span>
                  <strong className="font-semibold text-indigo-600 dark:text-indigo-400">{earningsLabel}</strong>
                </span>
              )}
            </div>
          )}
          {(priceTarget || recommendation || sentiment) && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <AnalystConsensusStrip
                  priceTarget={priceTarget ?? null}
                  recommendation={recommendation ?? null}
                  fallbackPrice={price}
                />
                {sentiment && (
                  <span className="sm:hidden">
                    <HeroFearGreedPill ticker={ticker} sentiment={sentiment} />
                  </span>
                )}
              </div>
              {sentiment && <div className="ml-auto">{actionButtons}</div>}
            </div>
          )}
        </div>
      )}

      {/* Tier 3: Valuation & Balance-Sheet bars — stacked in narrow left zone when Verdict is beside it */}
      {((week52Low != null && week52High != null && price != null && price > 0) || cashVsDebt != null) && (
        <div className={`grid w-full gap-x-5 gap-y-2 ${hasVerdict ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-1' : 'sm:grid-cols-2'}`}>
            {peHistory != null && peHistory.current != null && peHistory.min != null && peHistory.max != null && peHistory.max > peHistory.min && !isPeDistorted(peHistory.current, peHistory.median) ? (
              (() => {
                const min = peHistory.min!, max = peHistory.max!;
                const span = max - min;
                const pos = Math.min(100, Math.max(0, ((peHistory.current! - min) / span) * 100));
                const medPos = peHistory.median != null && peHistory.median > min && peHistory.median < max
                  ? Math.min(100, Math.max(0, ((peHistory.median - min) / span) * 100))
                  : null;
                const ord = peHistory.percentile != null ? formatOrdinal(peHistory.percentile) : null;
                return (
                  <div title={`P/E range over ~${peHistory.years != null ? Math.round(peHistory.years) : 'several'} years of daily history`}>
                    <div className="relative h-1.5 rounded-full bg-gradient-to-r from-emerald-200/80 via-gray-200 to-red-200/80 dark:from-emerald-900/40 dark:via-gray-700 dark:to-red-900/40">
                      {medPos != null && (
                        <span
                          className="absolute top-1/2 h-2.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gray-400 dark:bg-gray-500"
                          style={{ left: `${medPos}%` }}
                          aria-hidden
                        />
                      )}
                      <span
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-gray-900 bg-blue-700 shadow"
                        style={{ left: `${pos}%` }}
                        aria-hidden
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                      <span>Low {min.toFixed(1)}×</span>
                      <span className="font-semibold text-gray-800 dark:text-gray-200">{peHistory.current!.toFixed(1)}×</span>
                      <span>High {max.toFixed(1)}×</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                      P/E {peHistory.current!.toFixed(1)}×{ord != null ? ` sits at the ${ord} percentile` : ''} of its{peHistory.years != null ? ` ${Math.round(peHistory.years)}-year` : ''} history.
                    </p>
                  </div>
                );
              })()
            ) : week52Low != null && week52High != null && price != null && price > 0 ? (
              <div title="52-week range over daily closes">
                <div className="relative h-1.5 rounded-full bg-gradient-to-r from-emerald-200/80 via-gray-200 to-red-200/80 dark:from-emerald-900/40 dark:via-gray-700 dark:to-red-900/40">
                  <span
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-gray-900 bg-blue-700 shadow"
                    style={{
                      left: `${Math.min(100, Math.max(0, week52High > week52Low ? ((price - week52Low) / (week52High - week52Low)) * 100 : 50))}%`,
                    }}
                    aria-hidden
                  />
                </div>
                <div className="mt-1 flex justify-between text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                  <span>Low ${formatPrice(week52Low)}</span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">${formatPrice(price)}</span>
                  <span>High ${formatPrice(week52High)}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                  Price is {Math.round(week52High > week52Low ? ((price - week52Low) / (week52High - week52Low)) * 100 : 50)}% of the way from the year&apos;s low to its high.
                </p>
              </div>
            ) : null}
            {cashVsDebt != null && cashVsDebt.debt >= 0 && (
              <div title={`Cash $${formatMarketCap(cashVsDebt.cash)} vs financial debt $${formatMarketCap(cashVsDebt.debt)} (excl. operating leases) — latest reported balance sheet (${cashVsDebt.label})`}>
                <div
                  className={`flex h-1.5 overflow-hidden rounded-full ${
                    cashVsDebt.debt > 0 && cashVsDebt.cash < cashVsDebt.debt
                      ? 'bg-red-200/80 dark:bg-red-900/40'
                      : 'bg-emerald-500 dark:bg-emerald-400'
                  }`}
                >
                  {cashVsDebt.debt > 0 && (
                    cashVsDebt.cash >= cashVsDebt.debt ? (
                      <span
                        className="ml-auto bg-red-400/80 dark:bg-red-500/70"
                        style={{ width: `${Math.min(100, cashVsDebt.cash > 0 ? (cashVsDebt.debt / cashVsDebt.cash) * 100 : 100)}%` }}
                        aria-hidden
                      />
                    ) : (
                      <span
                        className="bg-emerald-500 dark:bg-emerald-400"
                        style={{ width: `${(cashVsDebt.cash / cashVsDebt.debt) * 100}%` }}
                        aria-hidden
                      />
                    )
                  )}
                </div>
                <div className="mt-1 flex justify-between text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                  <span>Cash ${formatMarketCap(cashVsDebt.cash)}</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      cashVsDebt.debt - cashVsDebt.cash <= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-gray-800 dark:text-gray-200'
                    }`}
                  >
                    {cashVsDebt.debt - cashVsDebt.cash <= 0
                      ? `Net cash $${formatMarketCap(cashVsDebt.cash - cashVsDebt.debt)}`
                      : `Net debt $${formatMarketCap(cashVsDebt.debt - cashVsDebt.cash)}`}
                  </span>
                  <span>Debt ${formatMarketCap(cashVsDebt.debt)}</span>
                </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                  {cashVsDebt.debt > 0
                    ? `Cash covers ${Math.round((cashVsDebt.cash / cashVsDebt.debt) * 100)}% of debt`
                    : 'No reported debt'}
                  {cashVsDebt.label ? ` · ${cashVsDebt.label}` : ''}.
                </p>
              </div>
            )}
        </div>
      )}
      {/* Integrated Company Overview, Screen Badges & Quick Deep-Dive Links Footer */}
      {(() => {
        const hasOverview = !!(description || headquarters || employees != null || websiteUrl);
        const websiteHref = websiteUrl
          ? (websiteUrl.startsWith('http://') || websiteUrl.startsWith('https://') ? websiteUrl : `https://${websiteUrl}`)
          : null;
        // Show 1 concise sentence when Verdict sits alongside (compact height), 2 sentences otherwise
        const sentenceMatches = description?.match(/[^.!?]+[.!?]+/g) ?? [];
        const maxSentences = hasVerdict ? 1 : 2;
        const previewText =
          sentenceMatches.length > 0
            ? sentenceMatches.slice(0, maxSentences).join(' ').trim()
            : (description?.trim() ?? null);
        const rest =
          previewText && description && description.trim().length > previewText.length
            ? description.trim().slice(previewText.length).trim()
            : '';
        const hasMeta = !!(headquarters || employees != null || websiteHref);
        const expandable = !!rest || hasMeta;

        return (
          <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800 flex flex-col gap-2">
            {hasOverview && (
              <details className="group text-xs">
                <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-start justify-between gap-2 text-gray-600 dark:text-gray-300 leading-relaxed">
                  <span className="min-w-0 flex-1">
                    <span className="font-bold uppercase tracking-wider text-[10px] text-gray-400 dark:text-gray-500 mr-1.5">
                      About:
                    </span>
                    {previewText ?? companyName}
                    {expandable && (
                      <span className="ml-1.5 text-blue-600 dark:text-blue-400 font-medium group-open:hidden">
                        More ▾
                      </span>
                    )}
                  </span>
                </summary>
                {expandable && (
                  <div className="mt-1.5 text-xs text-gray-600 dark:text-gray-400 leading-relaxed space-y-1 pl-0.5">
                    {rest && <p>{rest}</p>}
                    {hasMeta && (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        {headquarters && <>HQ: <strong className="font-medium text-gray-700 dark:text-gray-300">{headquarters}</strong></>}
                        {employees != null && <>{headquarters && ' · '}Employees: <strong className="font-medium text-gray-700 dark:text-gray-300">{employees.toLocaleString('en-US')}</strong></>}
                        {websiteHref && (
                          <>
                            {(headquarters || employees != null) && ' · '}
                            <a href={websiteHref} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline font-medium">
                              Official Website ↗
                            </a>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                )}
              </details>
            )}

            <div className="flex flex-col gap-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mr-0.5">
                  Reports:
                </span>
                <a
                  href="#price-chart"
                  className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30 dark:hover:text-blue-400 font-medium transition-colors"
                >
                  Valuation &amp; P/E
                </a>
                <a
                  href="#financial-charts"
                  className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30 dark:hover:text-blue-400 font-medium transition-colors"
                >
                  Financials
                </a>
                <Link
                  href={`/premarket/${ticker}`}
                  className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30 dark:hover:text-blue-400 font-medium transition-colors"
                >
                  Premarket
                </Link>
                <Link
                  href="/capex-tracker"
                  className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30 dark:hover:text-blue-400 font-medium transition-colors"
                >
                  Capex Tracker
                </Link>
              </div>
              {comparePeers && comparePeers.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mr-0.5">
                    Compare:
                  </span>
                  {comparePeers.map((cp) => (
                    <Link
                      key={cp.ticker}
                      href={cp.href}
                      prefetch={false}
                      className="px-2 py-0.5 rounded-md bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 hover:border-blue-400 font-semibold transition-colors whitespace-nowrap"
                    >
                      vs {cp.ticker}
                    </Link>
                  ))}
                </div>
              )}
              {screenBadges}
            </div>
          </div>
        );
      })()}
      </div>

      {/* Right Zone (xl+): Integrated PMP Verdict & Thesis panel */}
      {verdictPanel && (
        <div className="min-w-0 pt-3 border-t border-gray-100 dark:border-gray-800 xl:pt-0 xl:border-t-0 xl:border-l xl:border-gray-100 xl:dark:border-gray-800 xl:pl-4">
          {verdictPanel}
        </div>
      )}
    </div>
  );
}
