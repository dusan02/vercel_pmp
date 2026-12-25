import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { generateCompanyMetadata, generateBreadcrumbSchema } from '@/lib/seo/metadata';
import { getCompanyName } from '@/lib/companyNames';
import { AnalysisTabClient } from '@/components/company/AnalysisTabClient';
import { getEarningsForTicker } from '@/lib/seo/earningsSSR';
import { summarizeLossYears } from '@/lib/utils/analysisMath';
import { formatPrice, formatFiscalPeriodLabel } from '@/lib/utils/format';
import {
  getTickerData,
  getAnalysisQuote,
  getRecentSignificantMoves,
  getFinancialFlowsData,
  get52WeekRange,
  getInsiderActivity90d,
  getTodayPremarket,
  prefetchAnalysisData,
  prefetchHistoryData,
  prefetchTopNews,
  prefetchDipData,
  prefetchMarketProfile,
  raceWithTimeout,
} from '@/lib/analysis/pageData';
import { buildStockSchema } from '@/lib/seo/analysisSchemas';
import { buildCompareSlug } from '@/lib/seo/comparePairs';
import { RecentTickersBar } from '@/components/RecentTickersBar';
import { buildFlowPeriods, type StatementRow } from '@/components/company/analysis/sections/FinancialFlowsSection';
import { AnalysisHero } from '@/components/company/analysis/sections/AnalysisHero';
import { TickerNavigator } from '@/components/company/analysis/TickerNavigator';
import { AnalysisSectionNav, type SectionNavItem } from '@/components/company/analysis/AnalysisSectionNav';
import { getTickerNav, getSimilarTickers } from '@/lib/analysis/tickerNav';
import { TrackPageEvent } from '@/components/analytics/TrackPageEvent';
import { KeyInsightsSection } from '@/components/company/analysis/sections/KeyInsightsSection';
import { MoverInsightSection } from '@/components/company/analysis/sections/MoverInsightSection';
import PillarsRadar, { PillarChips } from '@/components/company/analysis/PillarsRadar';
import type { PillarScores } from '@/services/analysis/pillars';
import { getPeerPillars } from '@/lib/analysis/peerPillars';
import { EarningsSection } from '@/components/company/analysis/sections/EarningsSection';
import { EarningsBanner } from '@/components/company/analysis/sections/EarningsBanner';
import { RecentMovesSection } from '@/components/company/analysis/sections/RecentMovesSection';
import { RelatedOpportunities } from '@/components/company/analysis/sections/RelatedOpportunities';
import { getRelatedOpportunities, type RelatedOpportunities as RelatedOpportunitiesData } from '@/lib/analysis/relatedOpportunities';
import { PriceHistorySection } from '@/components/company/analysis/sections/PriceHistorySection';
import { getCandlesPayload } from '@/lib/analysis/candlesData';
import { KeyMetricsTable } from '@/components/company/analysis/KeyMetricsTable';
import { AnalysisFaqSection, buildAnalysisFaq, buildFaqSchema } from '@/components/company/analysis/sections/AnalysisFaqSection';
import { AnalysisCrossLinks } from '@/components/company/analysis/sections/AnalysisCrossLinks';
import { SeoTextSection } from '@/components/company/SeoTextSection';
import { AnalysisStockSearch } from '@/components/AnalysisStockSearch';
import { PmpVerdict } from '@/components/company/analysis/sections/PmpVerdict';
import { getMatchedScreens } from '@/lib/analysis/matchedScreens';
import { renderPresetIcon } from '@/lib/utils/screenerIcons';
import { TechnicalDipSection } from '@/components/company/analysis/sections/TechnicalDipSection';
import { SmartMoneySection } from '@/components/company/analysis/sections/SmartMoneySection';
import { EtfBasketSection } from '@/components/company/analysis/sections/EtfBasketSection';
import { getEtfBasket } from '@/lib/analysis/etfBaskets';
import { MarketProfileSection } from '@/components/company/analysis/sections/MarketProfileSection';
import { getMarketPositioning } from '@/lib/analysis/marketPositioning';
import { sanitizeCashAndEquivalents } from '@/services/analysis/financialsExtraction';

// Lazy client chunks — keeps recharts/finnhub-fetch code out of the initial bundle
const IntradayChart = dynamic(() => import('@/components/company/IntradayChart').then((m) => m.IntradayChart));
const NewsSection = dynamic(() => import('@/components/company/analysis/NewsSection').then((m) => m.NewsSection));

export const revalidate = 60;

/**
 * An EMPTY generateStaticParams is what actually makes this dynamic route
 * ISR-eligible in Next 15/16: without it, [ticker] renders via streaming SSR
 * on EVERY request (no-store, absent from the ISR manifest). Returning []
 * prerenders nothing at build time — all params render on demand against the
 * live DB and are then ISR-cached for `revalidate` seconds.
 * The list stays empty deliberately: this is the heaviest page (6 parallel
 * data fetches incl. 2 HTTP self-calls); prerendering ~200 tickers at build
 * time made the build fragile (Next retries 3× at 60 s per page).
 */
export async function generateStaticParams() {
  return [];
}

interface PageProps {
  params: Promise<{ ticker: string }>;
}

const baseUrl = 'https://premarketprice.com';

// JSON-LD must escape "</" so a company name/description containing
// "</script>" cannot break out of the script tag (XSS vector).
const toJsonLd = (schema: object) => JSON.stringify(schema).replace(/</g, '\\u003c');

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { ticker } = await params;
  const tickerUpper = ticker.toUpperCase();
  const data = await getTickerData(tickerUpper);
  const companyName = data?.name || getCompanyName(tickerUpper);
  const quote = getAnalysisQuote(data);

  const metadata = generateCompanyMetadata({
    ticker: tickerUpper,
    companyName,
    ...(quote.price != null ? { price: quote.price } : {}),
    ...(quote.changePct != null ? { percentChange: quote.changePct } : {}),
    ...(data?.lastMarketCap != null ? { marketCap: data.lastMarketCap } : {}),
    ...(data?.sector ? { sector: data.sector } : {}),
    ...(data?.industry ? { industry: data.industry } : {}),
  });

  // Thin-content guard: tickers without AnalysisCache have no fundamental
  // analysis data. The analysis tab is client-rendered (ssr:false), so without
  // AnalysisCache the server-rendered HTML is minimal. → noindex to avoid
  // wasting crawl budget on empty pages.
  const hasCache = data?.analysisCache != null;
  if (!hasCache) {
    return {
      ...metadata,
      robots: { index: false, follow: true },
    };
  }

  return metadata;
}

export default async function AnalysisPage({ params }: PageProps) {
  const { ticker } = await params;
  const tickerUpper = ticker.toUpperCase();
  const data = await getTickerData(tickerUpper);

  if (!data) {
    notFound();
  }

  const companyName = data?.name || getCompanyName(tickerUpper) || tickerUpper;
  const isEtf = data?.assetType === 'ETF' || data?.assetType === 'LEVERAGED_ETF';
  // Non-blocking warm-up so candles + SQLite annotations are ready in cache or
  // joined in-flight before the client chart finishes mounting.
  if (!isEtf) void getCandlesPayload(tickerUpper).catch(() => {});

  // Reuse metadata already fetched by getTickerData() instead of re-querying
  // prisma.ticker.findUnique across helper modules.
  const navSeed = {
    lastMarketCap: data.lastMarketCap ?? null,
    sector: data.sector ?? null,
    industry: data.industry ?? null,
    hasAnalysisCache: data.analysisCache != null,
  };
  const relatedSeed = {
    sector: data.sector ?? null,
    industry: data.industry ?? null,
    overallScore: data.analysisCache?.overallScore ?? null,
    valuationScore: data.analysisCache?.valuationScore ?? null,
  };
  const profileSeed = {
    name: data.name ?? null,
    assetType: data.assetType ?? null,
    sector: data.sector ?? null,
    industry: data.industry ?? null,
    payoutRatio: data.finnhubMetrics?.payoutRatio ?? null,
  };

  const relatedFallback: RelatedOpportunitiesData = {
    sector: data?.sector ?? null,
    industry: data?.industry ?? null,
    groups: [],
  };
  const withBudget = <T,>(promise: Promise<T>, fallback: T, ms = 2000): Promise<T> =>
    raceWithTimeout(promise, ms).then((res) => res ?? fallback);

  const sharesForShort =
    data.sharesOutstanding ??
    (data.lastMarketCap && data.lastPrice && data.lastPrice > 0
      ? (data.lastMarketCap * 1e9) / data.lastPrice
      : null);

  // Fetch everything in parallel (independent queries).
  // Includes SSR pre-fetch of analysis API + history + dipData for instant hydration.
  const [earningsData, recentMoves, relatedOpps, analysisData, historyData, week52, topNews, matchedScreens, tickerNav, similarTickers, insiderActivity, premarketData, dipData, etfBasket, peerPillars, marketProfile, positioning] = await Promise.all([
    isEtf ? Promise.resolve({ upcoming: [], recent: [] }) : withBudget(getEarningsForTicker(tickerUpper), { upcoming: [], recent: [] }),
    withBudget(getRecentSignificantMoves(tickerUpper), []),
    withBudget(getRelatedOpportunities(tickerUpper, relatedSeed), relatedFallback),
    isEtf ? Promise.resolve(null) : prefetchAnalysisData(tickerUpper),
    isEtf ? Promise.resolve(null) : prefetchHistoryData(tickerUpper),
    get52WeekRange(tickerUpper),
    prefetchTopNews(tickerUpper, companyName),
    getMatchedScreens(tickerUpper),
    raceWithTimeout(getTickerNav(tickerUpper, navSeed), 2000),
    raceWithTimeout(getSimilarTickers(tickerUpper, navSeed), 2000),
    isEtf ? Promise.resolve([]) : withBudget(getInsiderActivity90d(tickerUpper), []),
    getTodayPremarket(tickerUpper),
    prefetchDipData(tickerUpper),
    isEtf ? raceWithTimeout(getEtfBasket(tickerUpper), 1500) : Promise.resolve(null),
    isEtf ? Promise.resolve(null) : raceWithTimeout(getPeerPillars(data?.sector ?? null, data?.industry ?? null), 2000),
    prefetchMarketProfile(tickerUpper, profileSeed),
    isEtf ? Promise.resolve(null) : withBudget(getMarketPositioning(tickerUpper, sharesForShort), null, 1200),
  ]);

  // Reuse statements already loaded by prefetchAnalysisData; only hit the DB
  // when analysisData is absent (e.g. unanalyzed ticker).
  const flowStatements: StatementRow[] = isEtf
    ? []
    : analysisData?.statements?.length
      ? (analysisData.statements as StatementRow[]).filter((s) => (s.revenue ?? 0) > 0).slice(0, 16)
      : await getFinancialFlowsData(tickerUpper);

  const peersCount = relatedOpps.groups.reduce((n, g) => n + g.items.length, 0)
    || (analysisData?.peers?.length ?? 0);

  const { price: displayPrice, changePct: displayChangePct, marketSession } = getAnalysisQuote(data);

  // One price truth: the headline % shown next to the live price must match
  // the hero. When the market is closed, Ticker.latestPrevClose is the NEXT
  // session's reference (== the last close itself → 0.00% lie), so derive the
  // last-session move from the DailyRef row that actually closed.
  const lastClosedRef = data?.lastClosedRef ?? null;
  const lastSessionPrevClose = lastClosedRef?.previousClose ?? null;

  // Unified P/E: price / own TTM EPS (via /api/analysis compute). Finnhub's
  // peRatio only fills in when the analysis pipeline has no data at all.
  const displayPeRatio = analysisData
    ? (analysisData.metrics?.currentPe ?? null)
    : (data?.finnhubMetrics?.peRatio ?? null);

  // Middle crumb = sector landing (a real navigational parent that links
  // into the sector funnel); falls back to the flat stock index.
  const breadcrumbMid = data?.sector
    ? { name: data.sector, url: `${baseUrl}/sectors/${encodeURIComponent(data.sector)}` }
    : { name: 'Stocks', url: `${baseUrl}/stocks` };
  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', url: baseUrl },
    breadcrumbMid,
    { name: `${companyName} (${tickerUpper})`, url: `${baseUrl}/analysis/${tickerUpper}` },
  ]);
  const stockSchema = buildStockSchema({
    ticker: tickerUpper,
    companyName,
    description: data?.description,
    sector: data?.sector,
    price: displayPrice,
    marketCapB: data?.lastMarketCap,
    peRatio: displayPeRatio,
    healthScore: analysisData?.pillars?.health.score ?? data?.analysisCache?.healthScore ?? null,
    valuationScore: analysisData?.pillars?.valuation.score ?? data?.analysisCache?.valuationScore ?? null,
  });

  // Earnings countdown — next scheduled report within 14 days
  const nextEarnings = earningsData.upcoming.length > 0
    ? earningsData.upcoming[earningsData.upcoming.length - 1]
    : null;
  const earningsDays = nextEarnings
    ? Math.ceil((new Date(nextEarnings.date + 'T12:00:00Z').getTime() - Date.now()) / 86_400_000)
    : null;

  // Pillar-derived values — one consistent source feeding hero, verdict,
  // FAQ, insights and the radar. When SSR prefetchAnalysisData hits its 1.5s
  // timeout under load, synthesize fallback pillars from persisted AnalysisCache
  // scores so PmpVerdict never falls back to "Insufficient data" on liquid stocks.
  const cachedAc = data?.analysisCache ?? null;
  const fallbackPillars: PillarScores | null =
    !analysisData?.pillars && cachedAc && cachedAc.verdictKey !== 'insufficient' && (
      cachedAc.healthScore != null ||
      cachedAc.profitabilityScore != null ||
      cachedAc.growthScore != null ||
      cachedAc.qualityScore != null ||
      cachedAc.valuationScore != null
    )
      ? {
          valuation: { key: 'valuation', label: 'Valuation', score: Math.round(cachedAc.valuationScore ?? 50), legs: [] },
          growth: { key: 'growth', label: 'Growth', score: Math.round(cachedAc.growthScore ?? 50), legs: [] },
          profitability: { key: 'profitability', label: 'Profitability', score: Math.round(cachedAc.profitabilityScore ?? 50), legs: [] },
          health: { key: 'health', label: 'Financial Health', score: Math.round(cachedAc.healthScore ?? 50), legs: [] },
          quality: { key: 'quality', label: 'Quality', score: Math.round(cachedAc.qualityScore ?? 50), legs: [] },
          moat: { key: 'moat', label: 'Moat', score: Math.round(cachedAc.moatScore ?? 50), legs: [] },
        }
      : null;
  const pillarVals = analysisData?.pillars ?? fallbackPillars;
  // Unified 5-pillar composite mean — prefer live derived overallScore when
  // available so Hero, Radar, Verdict, and Key Metrics never drift on a stale cache.
  const overallPillarScore = analysisData?.overallScore != null
    ? Math.round(analysisData.overallScore)
    : data?.analysisCache?.overallScore != null
      ? Math.round(data.analysisCache.overallScore)
      : pillarVals
        ? Math.round(
            (pillarVals.valuation.score +
              pillarVals.growth.score +
              pillarVals.profitability.score +
              pillarVals.health.score +
              pillarVals.quality.score) / 5
          )
        : null;
  const pillarHealth = pillarVals?.health.score ?? null;
  const pillarValuation = pillarVals?.valuation.score ?? null;
  const pillarRoeVal = pillarVals?.profitability.legs.find((l: { key: string }) => l.key === 'roe')?.value;
  const pillarRoePct = pillarRoeVal != null ? pillarRoeVal * 100 : null;
  // Negative shareholder equity makes ROE meaningless — Finnhub still reports
  // a number (PM: 575.4%), so the fallback must be suppressed, not filled.
  const negEquity = analysisData?.balanceSheet?.totalEquity != null
    && analysisData.balanceSheet.totalEquity <= 0;
  const roeStat = negEquity ? null : (pillarRoePct ?? data?.finnhubMetrics?.roe ?? null);
  // KeyInsights reads valuationScore off the cache object — override with
  // the fresh pillar value so prose and radar can't disagree.
  const insightsCache = data?.analysisCache
    ? { ...data.analysisCache, valuationScore: pillarValuation ?? data.analysisCache.valuationScore }
    : null;

  // FAQ items — shared between the visible section and the FAQPage JSON-LD
  const faqItems = buildAnalysisFaq({
    ticker: tickerUpper,
    companyName,
    price: displayPrice,
    changePct: displayChangePct,
    marketSession,
    healthScore: pillarHealth ?? data?.analysisCache?.healthScore ?? null,
    verdictText: data?.analysisCache?.verdictText ?? null,
    peRatio: displayPeRatio,
    valuationScore: pillarValuation ?? data?.analysisCache?.valuationScore ?? null,
    sector: data?.sector ?? null,
    industry: data?.industry ?? null,
    description: data?.description ?? null,
    earningsDate: nextEarnings?.date ?? null,
    earningsDays,
  });
  const faqSchema = buildFaqSchema(faqItems);

  // Sankey/flow periods are needed by both the SSR metrics table and the
  // client analysis tab — build once.
  const flowPeriods = buildFlowPeriods(flowStatements);

  // Latest balance-sheet snapshot for the hero "Cash vs debt" bar —
  // first row with both fields (flowStatements come newest-first).
  const bsRow = flowStatements.find((s) => s.totalDebt != null && s.cashAndEquivalents != null);
  const sanitizedHeroCash = bsRow
    ? sanitizeCashAndEquivalents(bsRow.cashAndEquivalents, bsRow.currentAssets, bsRow.totalAssets)
    : null;
  const cashVsDebt = bsRow && sanitizedHeroCash != null
    ? {
        cash: sanitizedHeroCash,
        debt: bsRow.totalDebt!,
        label: formatFiscalPeriodLabel(bsRow.fiscalPeriod ?? bsRow.period, bsRow.fiscalYear, bsRow.endDate),
      }
    : null;

  // Right rail = pillar profile radar (always present once analysis data
  // loads). Analyst consensus renders as a compact strip in the hero.
  // The EW score stays a Key Metrics cell — it is a quant timing signal,
  // not a fundamental pillar.
  // 0-statement tickers (ADRs Finnhub doesn't cover) get zero pillars —
  // hide the radar/chips rather than show garbage scores, and let the
  // verdict say "insufficient data" instead.
  const effectiveInsufficientData = analysisData
    ? Boolean(analysisData.insufficientData)
    : (cachedAc?.verdictKey === 'insufficient' || (!pillarVals && !cachedAc));
  const hasPillars = pillarVals != null && !effectiveInsufficientData
    && ((analysisData?.statements?.length ?? 0) > 0 || fallbackPillars != null);
  const ewScore = data?.ewScoreSnapshots?.[0] ?? null;
  // StockCV only builds CVs for equities with at least one financial statement;
  // hide StockCV links on ETFs and 0-statement OTC stocks so we never link to 404s.
  const showStockCv = !isEtf && (flowStatements.length > 0 || (analysisData?.statements?.length ?? 0) > 0);

  // Top 3 direct rival comparison links for 1-click discovery into /compare/[pair]
  const rawPeerSyms: string[] = [];
  if (!isEtf) {
    for (const p of analysisData?.peers ?? []) {
      const sym = typeof p === 'string' ? p : (p as { symbol?: string } | null)?.symbol;
      if (sym && sym !== tickerUpper && !rawPeerSyms.includes(sym)) rawPeerSyms.push(sym);
      if (rawPeerSyms.length >= 3) break;
    }
    if (rawPeerSyms.length < 3) {
      for (const grp of relatedOpps.groups) {
        for (const it of grp.items) {
          if (it.symbol && it.symbol !== tickerUpper && !rawPeerSyms.includes(it.symbol)) {
            rawPeerSyms.push(it.symbol);
          }
          if (rawPeerSyms.length >= 3) break;
        }
        if (rawPeerSyms.length >= 3) break;
      }
    }
  }
  const comparePeers = rawPeerSyms.map((peerSym) => ({
    ticker: peerSym,
    href: `/compare/${buildCompareSlug(tickerUpper, peerSym)}`,
  }));

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(breadcrumbSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(stockSchema) }} />
      {faqSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(faqSchema) }} />
      )}
      <TrackPageEvent name="view_item" params={{ item_id: tickerUpper, item_type: 'analysis' }} />

      <div id="top" className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Unified compact utility bar: Breadcrumb | Inline Stock Navigator (lg+) | Search */}
        <nav className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700" aria-label="Breadcrumb">
          <div className="max-w-[90rem] mx-auto px-4 sm:px-6 lg:px-8 py-1.5 sm:py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4">
            <ol className="hidden sm:flex items-center space-x-1.5 text-xs sm:text-sm min-w-0 overflow-hidden shrink-0">
              <li className="shrink-0"><Link href="/" className="text-gray-500 hover:text-blue-600 dark:text-gray-400">Home</Link></li>
              <li className="text-gray-400 shrink-0" aria-hidden="true">/</li>
              <li className="min-w-0"><Link href={breadcrumbMid.url.replace(baseUrl, '')} className="block text-gray-500 hover:text-blue-600 dark:text-gray-400 truncate max-w-[11rem] sm:max-w-[14rem]">{breadcrumbMid.name}</Link></li>
              <li className="text-gray-400 shrink-0" aria-hidden="true">/</li>
              <li className="text-gray-900 dark:text-gray-100 font-semibold shrink-0" aria-current="page">{tickerUpper}</li>
            </ol>
            {tickerNav && (
              <div className="hidden lg:flex items-center justify-center min-w-0">
                <TickerNavigator symbol={tickerUpper} nav={tickerNav} inline />
              </div>
            )}
            <div className="w-full sm:w-64 sm:ml-auto lg:ml-0 shrink-0">
              <AnalysisStockSearch placeholder="Analyze another stock…" />
            </div>
          </div>
          <div className="max-w-[90rem] mx-auto px-4 sm:px-6 lg:px-8 pb-1.5 empty:hidden">
            <RecentTickersBar currentTicker={tickerUpper} />
          </div>
        </nav>

        <main className="max-w-[90rem] mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-6">
          {tickerNav && (
            <div className="mb-2.5 lg:hidden">
              <TickerNavigator symbol={tickerUpper} nav={tickerNav} />
            </div>
          )}

          {nextEarnings && earningsDays != null && earningsDays <= 14 && (
            <EarningsBanner
              companyName={companyName}
              ticker={tickerUpper}
              date={nextEarnings.date}
              time={nextEarnings.time}
              earningsDays={earningsDays}
            />
          )}

          {/* ROW 1: Executive Hero + Integrated PMP Verdict Cockpit (left) + 6-Axis Profile Radar (right) */}
          {(() => {
            const hasVerdictPanel = Boolean(isEtf || (hasPillars && pillarVals));
            const screenBadgesEl = matchedScreens.length > 0 ? (
              <div className="flex flex-nowrap sm:flex-wrap items-center gap-1 overflow-x-auto scrollbar-none max-w-full" data-testid="screen-badges">
                <span className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mr-0.5 shrink-0">Screens:</span>
                {matchedScreens.map((s) => (
                  <Link
                    key={s.label}
                    href={s.href}
                    prefetch={false}
                    title={s.tip}
                    className="text-[11px] px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span className="inline-flex items-center gap-1">{renderPresetIcon(s.icon)}{s.label}</span>
                  </Link>
                ))}
              </div>
            ) : undefined;

            return (
          <div className={`mb-2.5 grid grid-cols-1 gap-3.5 ${hasPillars ? 'lg:grid-cols-[minmax(0,1fr)_20.5rem]' : ''} lg:items-stretch`}>
            <AnalysisHero
              ticker={tickerUpper}
              companyName={companyName}
              price={displayPrice}
              changePct={displayChangePct}
              marketCap={data?.lastMarketCap ?? null}
              sector={data?.sector ?? null}
              industry={data?.industry ?? null}
              marketSession={marketSession}
              prevClose={lastSessionPrevClose}
              premarket={premarketData}
              peRatio={displayPeRatio}
              peHistory={analysisData?.valuationHistoryStats?.pe ?? null}
              dividendYield={data?.finnhubMetrics?.dividendYield ?? null}
              roe={roeStat}
              week52Low={week52?.low ?? null}
              week52High={week52?.high ?? null}
              cashVsDebt={cashVsDebt}
              moversReason={data?.moversReason ?? null}
              moversCategory={data?.moversCategory ?? null}
              earningsDate={nextEarnings?.date ?? null}
              earningsDays={earningsDays}
              overallScore={overallPillarScore}
              ewScore={ewScore}
              priceTarget={data?.finnhubPriceTarget ?? null}
              recommendation={data?.finnhubRecommendation ?? null}
              description={data?.description ?? null}
              headquarters={data?.headquarters ?? null}
              employees={data?.employees ?? null}
              websiteUrl={data?.websiteUrl ?? null}
              comparePeers={comparePeers}
              showStockCv={showStockCv}
              verdictPanel={hasVerdictPanel ? (
                <PmpVerdict
                  embedded
                  hideRadarDuplicates={Boolean(hasPillars && pillarVals)}
                  screenBadges={screenBadgesEl}
                  pillars={pillarVals}
                  insufficientData={effectiveInsufficientData}
                  pePercentile={analysisData?.valuationHistoryStats?.pe?.percentile ?? cachedAc?.pePercentile ?? null}
                  peCurrent={displayPeRatio}
                  peMedian={analysisData?.valuationHistoryStats?.pe?.median ?? null}
                  peYears={analysisData?.valuationHistoryStats?.pe?.years ?? null}
                  psPercentile={analysisData?.valuationHistoryStats?.ps?.percentile ?? null}
                  forwardPe={analysisData?.finnhubMetrics?.forwardPe ?? data?.finnhubMetrics?.forwardPe ?? null}
                  revenueGrowthYoY={analysisData?.finnhubMetrics?.revenueGrowth ?? data?.finnhubMetrics?.revenueGrowth ?? null}
                  revenueCagr={analysisData?.revenueCagr ?? cachedAc?.revenueCagr ?? null}
                  changePct={displayChangePct}
                  moversReason={data?.moversReason ?? null}
                  moversCategory={data?.moversCategory ?? null}
                  moversZScore={data?.latestMoversZScore ?? null}
                  moversRvol={data?.latestMoversRVOL ?? null}
                  analysisData={analysisData}
                  cache={
                    data?.analysisCache
                      ? {
                          ...data.analysisCache,
                          altmanZ: analysisData?.metrics?.altmanZ ?? data.analysisCache.altmanZ,
                        }
                      : null
                  }
                  roe={roeStat}
                  assetType={data?.assetType ?? null}
                  dipItem={dipData}
                />
              ) : undefined}
              screenBadges={hasVerdictPanel ? undefined : screenBadgesEl}
            />
            {hasPillars && pillarVals && (
              <div className="hidden lg:block h-full">
                <PillarsRadar pillars={pillarVals} previous={analysisData?.pillarsPrev ?? null} peer={peerPillars} sector={data?.sector ?? null} />
              </div>
            )}
          </div>
            );
          })()}

          {/* Mobile-only profile chips — quick score strip right above the chart on phones */}
          {hasPillars && pillarVals && (
            <div className="mb-3 lg:hidden">
              <PillarChips pillars={pillarVals} />
            </div>
          )}

          {/* Sticky quick-jump section navigation + Focus Mode right below Hero (visible above the fold) */}
          <AnalysisSectionNav
            ticker={tickerUpper}
            formattedPrice={displayPrice != null ? formatPrice(displayPrice) : null}
            items={[
              { id: 'price-chart', label: 'Price & Valuation' },
              ...(!isEtf ? [{ id: 'key-metrics', label: 'Key Metrics' }] : []),
              ...(!isEtf ? [{ id: 'financial-charts', label: 'Financials & Sankey' }] : []),
              { id: 'verdict-news', label: 'News & Catalysts' },
              ...(!isEtf ? [{ id: 'earnings-outlook', label: 'Earnings' }] : []),
              { id: 'smart-money', label: isEtf ? 'Timing & Moves' : 'Smart Money & Timing' },
              { id: 'market-profile', label: isEtf ? 'Alpha & Dividends' : 'Alpha, Peers & Dividends' },
              ...(faqItems.length > 0 ? [{ id: 'faq', label: 'FAQ' }] : []),
            ] as SectionNavItem[]}
          />

          {/* ROW 2: Full-width Price & Valuation Chart */}
          <div id="price-chart" className="scroll-mt-16 mb-5 min-w-0">
            <PriceHistorySection
              ticker={tickerUpper}
              companyName={companyName}
              nav={tickerNav}
              similar={similarTickers}
              currentPrice={displayPrice}
              currentChangePct={displayChangePct}
              changeLabel={marketSession === 'closed' ? 'at last close' : marketSession === 'pre' ? 'pre-market' : marketSession === 'after' ? 'after-hours' : 'day'}
              embedded
            />
          </div>

          {/* ── ZONE 2: Fundamentals & Valuation (Key Metrics → Financials, Sankey & Deep-Dive right below chart) ── */}
          {!isEtf && (
            <div className="mt-2 mb-3 pt-4 border-t border-gray-200/80 dark:border-gray-800 flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Fundamentals &amp; Valuation
                </span>
                <span className="text-[11px] text-gray-400 dark:text-gray-500">
                  · SEC XBRL filings, financial scorecard &amp; cash flow breakdown
                </span>
              </div>
            </div>
          )}

          {/* ROW 3: Key Metrics — pure fundamental scorecard right below Price Chart */}
          {!isEtf && analysisData && (
            <div id="key-metrics" data-section-role="investor" className="mb-6 scroll-mt-16">
              <KeyMetricsTable
                data={analysisData}
                ticker={tickerUpper}
                insiderTransactions={data.finnhubInsiderTransactions}
                insiderActivity={insiderActivity}
                positioning={positioning}
                hidePositioning
              />
            </div>
          )}

          {/* ROW 4: Financials, Sankey, Scenario Lab & 10Y Statements Table */}
          {!isEtf && (
            <div id="financial-charts" data-section-role="investor" className="mb-6 scroll-mt-16">
              <AnalysisTabClient
                key={tickerUpper}
                ticker={tickerUpper}
                initialAnalysisData={analysisData}
                initialHistoryData={historyData}
                flowPeriods={flowPeriods}
                ewScore={ewScore}
              />
            </div>
          )}

          {/* ROW 5: Intraday + Catalyst (Trader) | Latest News (2-col grid in Investor mode) */}
          <div id="verdict-news" className="scroll-mt-16 mb-6 grid gap-4 grid-cols-1 lg:grid-cols-2 lg:items-stretch">
            <div data-section-role="trader" className="flex min-w-0 flex-col gap-4 h-full">
              <IntradayChart ticker={tickerUpper} />
              <MoverInsightSection
                ticker={tickerUpper}
                moversReason={data?.moversReason ?? null}
                moversCategory={data?.moversCategory ?? null}
                aiConfidence={data?.aiConfidence ?? null}
                isSbcAlert={data?.isSbcAlert ?? null}
                changePct={displayChangePct}
                topNews={topNews}
                earningsDate={nextEarnings?.date ?? null}
                earningsDays={earningsDays}
                lastMove={recentMoves[0] ?? null}
              />
            </div>
            <div className="min-w-0 h-full">
              <NewsSection ticker={tickerUpper} embedded />
            </div>
          </div>

          {/* ROW 6: Earnings & Forward Outlook */}
          {!isEtf && (
            <div id="earnings-outlook" className="mb-6 scroll-mt-16">
              <EarningsSection
                upcoming={earningsData.upcoming}
                recent={earningsData.recent}
                quarterlyStatements={analysisData?.statements ?? null}
                forwardOutlook={{
                  forwardEps: analysisData?.metrics?.forwardEps ?? null,
                  forwardPe: analysisData?.metrics?.forwardPe ?? null,
                  forwardImpliedGrowth: analysisData?.metrics?.forwardImpliedGrowth ?? null,
                  currentPrice: displayPrice,
                  priceTarget: data?.finnhubPriceTarget ?? null,
                  recommendation: data?.finnhubRecommendation ?? null,
                }}
                embedded
              />
            </div>
          )}

          {/* ── ZONE 3: Market Timing & Signals — clearly separated from fundamental PMP Score ── */}
          <section id="smart-money" className="mb-6 scroll-mt-16 space-y-4 pt-4 border-t border-gray-200/80 dark:border-gray-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Market Timing &amp; Signals
                </span>
                <span className="text-[11px] text-gray-400 dark:text-gray-500">
                  · {isEtf ? 'Technical RSI & recent significant moves' : 'Insiders, short interest, Gaussian RSI & pre-market moves'}
                </span>
              </div>
              <span className="inline-flex items-center rounded-full border border-gray-200 dark:border-gray-700 bg-gray-100/80 dark:bg-gray-800/70 px-2.5 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-400">
                Separate from fundamental PMP Score
              </span>
            </div>
            {!isEtf && (
              <SmartMoneySection
                insiderTransactions={data.finnhubInsiderTransactions}
                insiderActivity={insiderActivity}
                positioning={positioning}
              />
            )}
            <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 lg:items-start">
              <div data-section-role="trader" className="min-w-0">
                <TechnicalDipSection ticker={tickerUpper} initialItem={dipData} />
              </div>
              <div data-section-role="trader" className="min-w-0">
                <RecentMovesSection ticker={tickerUpper} moves={recentMoves} embedded />
              </div>
            </div>
          </section>

          {/* ROW 8: Alpha vs S&P 500, Industry Peers, Dividends & Related Opportunities */}
          <MarketProfileSection
            ticker={tickerUpper}
            companyName={companyName}
            initialData={marketProfile}
            isEtf={isEtf}
            currentPrice={displayPrice}
            currentChangePct={displayChangePct}
          />

          {/* ETF related basket — constituents / sector leaders / underlying (ETFs only) */}
          {isEtf && etfBasket && <EtfBasketSection ticker={tickerUpper} basket={etfBasket} />}

          {relatedOpps.groups.length > 0 && (
            <div className="mb-6">
              <RelatedOpportunities ticker={tickerUpper} related={relatedOpps} embedded />
            </div>
          )}

          {/* Cross-links to related report pages + share in a compact 4-column bar */}
          <AnalysisCrossLinks
            ticker={tickerUpper}
            companyName={companyName}
            description={data?.description}
            showStockCv={showStockCv}
            peers={
              similarTickers?.industry?.length
                ? similarTickers.industry.map((s) => s.symbol)
                : similarTickers?.sector?.length
                  ? similarTickers.sector.map((s) => s.symbol)
                  : (analysisData?.peers ?? [])
            }
          />

          {/* ── Reference, FAQ & Quantitative Notes — visually separated footer band (full SSR HTML preserved) ── */}
          <div className="mt-8 pt-6 border-t border-gray-200/80 dark:border-gray-800">
            <div className="mb-4 flex flex-wrap items-baseline gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                Reference, FAQ &amp; Quantitative Notes
              </span>
              <span className="text-[11px] text-gray-400 dark:text-gray-500">
                · Summary derived from the analytics above
              </span>
            </div>

            {/* FAQ — 2-column compact accordion mirrored by FAQPage JSON-LD */}
            <AnalysisFaqSection items={faqItems} ticker={tickerUpper} />

            {/* Collapsible Quantitative Summary & SEO text sections — full SSR HTML for Google indexing with zero visual clutter */}
            <KeyInsightsSection
              ticker={tickerUpper}
              companyName={companyName}
              changePct={displayChangePct}
              marketSession={marketSession}
              cache={insightsCache}
              lossHistory={summarizeLossYears(analysisData?.statements ?? [])}
              peRatio={displayPeRatio}
              roe={roeStat}
              dividendYield={data?.finnhubMetrics?.dividendYield ?? null}
              earningsDays={earningsDays}
              moversReason={data?.moversReason ?? null}
              moversCategory={data?.moversCategory ?? null}
              revenueGrowthYoY={analysisData?.finnhub?.revenueGrowth ?? data?.finnhubMetrics?.revenueGrowth ?? null}
              wide
            />

            {!isEtf && (
              <SeoTextSection
                ticker={tickerUpper}
                companyName={companyName}
                price={displayPrice}
                changePct={displayChangePct}
                marketCap={data?.lastMarketCap ?? null}
                sector={data?.sector ?? null}
                industry={data?.industry ?? null}
                healthScore={pillarHealth ?? data?.analysisCache?.healthScore ?? null}
                hasEarnings={earningsData.upcoming.length > 0 || earningsData.recent.length > 0}
                hasValuation={!!data?.analysisCache}
                hasFinancials={!!data?.analysisCache}
                peersCount={peersCount}
              />
            )}
          </div>
        </main>
      </div>
    </>
  );
}
