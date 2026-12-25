import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db/prisma';
import { generatePageMetadata, shortName } from '@/lib/seo/metadata';
import { getCompanyName } from '@/lib/companyNames';
import { formatPercent, formatPrice, formatMarketCapDiff } from '@/lib/utils/heatmapFormat';
import { formatSectorName } from '@/lib/utils/format';
import ShareButtons from '@/components/ShareButtons';
import { MoveAlertButton } from '@/components/notifications/MoveAlertButton';
import { TrackPageEvent } from '@/components/analytics/TrackPageEvent';
import { IntradayChart } from '@/components/company/IntradayChart';
import { ExploreStockNav } from '@/components/company/analysis/sections/ExploreStockNav';
import { RelatedOpportunities } from '@/components/company/analysis/sections/RelatedOpportunities';
import { getRelatedOpportunities } from '@/lib/analysis/relatedOpportunities';
import { StandaloneHeader } from '@/components/StandaloneHeader';
import { NO_CATALYST_LABEL } from '@/services/movers/catalystFilter';
import {
  evaluatePremarketIndexability,
  PREMARKET_HYSTERESIS_LOOKBACK_DAYS,
} from '@/lib/seo/premarketIndexability';
import { shouldUsePremarketSelfCanonical } from '@/lib/seo/premarketRollout';

// Revalidate every 5 minutes — mover data is fairly stable post-session
export const revalidate = 300;

// An EMPTY generateStaticParams makes this dynamic route ISR-eligible in
// Next 15/16 — without it the page stream-renders on EVERY request (no-store,
// absent from the ISR manifest). [] prerenders nothing at build; params
// render on demand and are ISR-cached for `revalidate` seconds.
export async function generateStaticParams() {
  return [];
}

const baseUrl = 'https://premarketprice.com';

// Z-score threshold for a "significant" move
const SIGNIFICANT_Z_THRESHOLD = 2.0;
// How many recent moves to display
const RECENT_MOVES_LIMIT = 20;
// Lookback window for moves — 90 days aligns with indexability hysteresis
const LOOKBACK_DAYS = PREMARKET_HYSTERESIS_LOOKBACK_DAYS;

interface PageProps {
  params: Promise<{ symbol: string }>;
}

interface RecentMove {
  date: Date;
  session: string;
  lastPrice: number;
  changePct: number;
  zScore: number | null;
  rvol: number | null;
}

async function getTickerData(symbol: string) {
  try {
    return await prisma.ticker.findUnique({
      where: { symbol },
      select: {
        symbol: true,
        name: true,
        assetType: true,
        sector: true,
        industry: true,
        lastPrice: true,
        lastChangePct: true,
        lastMarketCap: true,
        lastMarketCapDiff: true,
        latestPrevClose: true,
        latestMoversZScore: true,
        latestMoversRVOL: true,
        avgVolume20d: true,
        moversReason: true,
        moversCategory: true,
        logoUrl: true,
      },
    });
  } catch (e) {
    // CI build prerenders without a real DB — treat as missing rather than
    // failing the build. At runtime a DB error must surface as 500, not be
    // masked as a cacheable 404 (ISR caches notFound results).
    if (process.env.NEXT_PHASE === 'phase-production-build') return null;
    throw e;
  }
}

async function getRecentMoves(symbol: string): Promise<RecentMove[]> {
  try {
    const since = new Date();
    since.setDate(since.getDate() - LOOKBACK_DAYS);

    const rows = await prisma.sessionPrice.findMany({
      where: {
        symbol,
        date: { gte: since },
        // Only significant moves: |zScore| >= threshold
        zScore: {
          gte: SIGNIFICANT_Z_THRESHOLD,
        },
      },
      orderBy: { date: 'desc' },
      take: RECENT_MOVES_LIMIT,
      select: {
        date: true,
        session: true,
        lastPrice: true,
        changePct: true,
        zScore: true,
        rvol: true,
      },
    });

    // Also fetch negative z-score moves (Prisma can't do |zScore| in a single
    // filter, so we do a second query and merge)
    const negativeRows = await prisma.sessionPrice.findMany({
      where: {
        symbol,
        date: { gte: since },
        zScore: {
          lte: -SIGNIFICANT_Z_THRESHOLD,
        },
      },
      orderBy: { date: 'desc' },
      take: RECENT_MOVES_LIMIT,
      select: {
        date: true,
        session: true,
        lastPrice: true,
        changePct: true,
        zScore: true,
        rvol: true,
      },
    });

    const all = [...rows, ...negativeRows];
    // Deduplicate by date+session (shouldn't happen due to @@unique, but safe)
    const seen = new Set<string>();
    const deduped = all.filter((r) => {
      const key = `${r.date.toISOString()}-${r.session}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Sort by date desc
    deduped.sort((a, b) => b.date.getTime() - a.date.getTime());

    return deduped.slice(0, RECENT_MOVES_LIMIT);
  } catch {
    return [];
  }
}

function formatSessionLabel(session: string): string {
  const map: Record<string, string> = {
    pre: 'Pre-market',
    live: 'Regular',
    after: 'After-hours',
    closed: 'Closed',
  };
  return map[session] ?? session;
}

function formatDateShort(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// The empty generateStaticParams above is deliberate: in this deployment
// (custom server + standalone output) prerendered params end up missing from
// the runtime manifest and 404. Worse, the CI artifact build renders with no
// real DB, so notFound() results get BAKED as permanent static 404 pages.
// All params render on demand against the live DB instead.

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { symbol } = await params;
  const tickerUpper = symbol.toUpperCase();

  const data = await getTickerData(tickerUpper);
  if (!data) {
    return { title: 'Not Found' };
  }

  const companyName = data?.name || getCompanyName(tickerUpper);
  const short = shortName(companyName);
  const moves = await getRecentMoves(tickerUpper);

  const pct = data.lastChangePct;
  const pctStr = pct != null ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% today)` : '';
  // Title must fit <=60 chars incl. " | PreMarketPrice" template suffix (17).
  // Base budget: 43 chars. Drop the pct suffix first, then truncate name.
  const baseTitle = `${tickerUpper} Premarket Movers — ${short}`;
  const title = `${baseTitle}${pctStr}`.length <= 43
    ? `${baseTitle}${pctStr}`
    : baseTitle.length <= 43
      ? baseTitle
      : `${tickerUpper} Premarket Movers`;
  const description = `${short} (${tickerUpper}) pre-market movers — unusual pre-market, regular session, and after-hours price action with Z-scores and relative volume. ${moves.length} significant moves in the last ${LOOKBACK_DAYS} days.`;

  const useSelfCanonical = shouldUsePremarketSelfCanonical(tickerUpper);
  const indexability = evaluatePremarketIndexability({
    moves90d: moves.length,
    wasPreviouslyIndexable: useSelfCanonical || (data.lastMarketCap ?? 0) >= 10,
  });

  const metadata = generatePageMetadata({
    title,
    description,
    path: `/premarket/${tickerUpper}`,
    // Only apply noindex when self-canonical is active and 90-day hysteresis drops below 1 move.
    // Never combine noindex with a cross-page canonical.
    noIndex: useSelfCanonical ? !indexability.indexable : false,
    keywords: [
      `${tickerUpper} movers`,
      `${tickerUpper} premarket`,
      `${tickerLower(tickerUpper)} stock movers`,
      `${tickerUpper} unusual move`,
      `${tickerUpper} z-score`,
      `${companyName} stock moving`,
      'premarket movers',
      'stock movers today',
    ],
  });

  // When Wave 1 self-canonical is enabled for this ticker, generatePageMetadata
  // already sets `alternates.canonical` to `https://premarketprice.com/premarket/${tickerUpper}`.
  if (useSelfCanonical) {
    return metadata;
  }

  // Default behavior for all non-Wave-1 tickers (or when PREMARKET_SELF_CANONICAL_MODE=off):
  // canonicalize to /analysis/[ticker].
  return {
    ...metadata,
    alternates: {
      canonical: `${baseUrl}/analysis/${tickerUpper}`,
    },
  };
}

function tickerLower(t: string): string {
  return t.toLowerCase();
}

export default async function MoverSymbolPage({ params }: PageProps) {
  const { symbol } = await params;
  const tickerUpper = symbol.toUpperCase();

  const data = await getTickerData(tickerUpper);
  if (!data) {
    notFound();
  }

  const companyName = data.name || getCompanyName(tickerUpper) || tickerUpper;
  const [moves, relatedOpps] = await Promise.all([
    getRecentMoves(tickerUpper),
    getRelatedOpportunities(tickerUpper),
  ]);
  const indexability = evaluatePremarketIndexability({
    moves90d: moves.length,
    wasPreviouslyIndexable: (data.lastMarketCap ?? 0) >= 10,
  });
  void indexability;

  const currentPrice = data.lastPrice;
  const currentChangePct = data.lastChangePct;
  const currentZScore = data.latestMoversZScore;
  const currentRvol = data.latestMoversRVOL;
  const isUp = (currentChangePct ?? 0) >= 0;

  // Schema.org structured data
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Premarket Movers', item: `${baseUrl}/premarket-movers` },
      { '@type': 'ListItem', position: 3, name: `${companyName} (${tickerUpper}) Premarket Movers`, item: `${baseUrl}/premarket/${tickerUpper}` },
    ],
  };

  const financeSchema = {
    '@context': 'https://schema.org',
    '@type': 'FinancialProduct',
    name: `${companyName} Stock`,
    tickerSymbol: tickerUpper,
    description: `Unusual market moves and pre-market activity for ${companyName} (${tickerUpper}). Track Z-scores, relative volume, and significant price movements across sessions.`,
    ...(data.sector ? { category: data.sector } : {}),
    provider: {
      '@type': 'Organization',
      name: 'PreMarketPrice',
      url: baseUrl,
    },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(financeSchema) }} />
      <TrackPageEvent name="view_item" params={{ item_id: tickerUpper, item_type: 'premarket' }} />

      <div className="min-h-screen bg-white dark:bg-slate-900">
        <StandaloneHeader />
        {/* Breadcrumb */}
        <nav className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-5xl mx-auto px-4 py-3">
            <ol className="flex items-center space-x-2 text-sm">
              <li><Link href="/" className="text-slate-500 hover:text-blue-600 dark:text-slate-400">Home</Link></li>
              <li className="text-slate-400">/</li>
              <li><Link href="/premarket-movers" className="text-slate-500 hover:text-blue-600 dark:text-slate-400">Movers</Link></li>
              <li className="text-slate-400">/</li>
              <li className="text-slate-900 dark:text-slate-100 font-medium">{tickerUpper}</li>
            </ol>
          </div>
        </nav>

        <main className="max-w-5xl mx-auto px-4 py-8">
          {/* Header */}
          <div className="mb-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                {companyName} ({tickerUpper}) Premarket Movers
              </h1>
              <div className="flex items-center gap-2 shrink-0">
                <MoveAlertButton symbol={tickerUpper} />
                <ShareButtons
                  url={`${baseUrl}/premarket/${tickerUpper}`}
                  title={`${companyName} (${tickerUpper}) Premarket Movers | PreMarketPrice`}
                />
              </div>
            </div>
            <p className="mt-3 text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
              Pre-market price movements and significant market activity for {companyName} ({`$${tickerUpper}`}).
              {' '}Each move is flagged by Z-score statistical significance — showing when ${tickerUpper} moved
              {' '}beyond its typical daily range.
              {moves.length > 0 && ` ${moves.length} significant move${moves.length === 1 ? '' : 's'} detected in the last ${LOOKBACK_DAYS} days.`}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5 text-sm">
              <Link
                href={`/analysis/${tickerUpper}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm"
              >
                Full {tickerUpper} Analysis →
              </Link>
              <Link
                href="/heatmap"
                className="inline-flex items-center px-3.5 py-2 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                Market Heatmap
              </Link>
              <Link
                href="/premarket-movers"
                className="inline-flex items-center px-3.5 py-2 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                All Premarket Movers
              </Link>
              {data.sector && (
                <Link
                  href={`/sectors/${encodeURIComponent(data.sector)}`}
                  className="inline-flex items-center px-3.5 py-2 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                >
                  {formatSectorName(data.sector)} Sector
                </Link>
              )}
            </div>
          </div>

          {/* Today's intraday — pre-market + regular (5-min bars) */}
          <IntradayChart ticker={tickerUpper} />

          {/* Current state */}
          {(currentPrice != null || currentChangePct != null) && (
            <section className="mb-8">
              <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-4">Current Market State</h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {currentPrice != null && (
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
                    <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Price</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatPrice(currentPrice)}
                    </div>
                  </div>
                )}
                {currentChangePct != null && (
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
                    <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Change</div>
                    <div className={`mt-1 text-lg font-semibold tabular-nums ${isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {formatPercent(currentChangePct)}
                    </div>
                  </div>
                )}
                {currentZScore != null && Math.abs(currentZScore) >= SIGNIFICANT_Z_THRESHOLD && (
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
                    <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Z-Score</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                      {currentZScore.toFixed(2)}
                    </div>
                  </div>
                )}
                {currentRvol != null && currentRvol > 0 && (
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-4">
                    <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Rel. Volume</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                      {currentRvol.toFixed(1)}×
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* What may be driving the move */}
          <section className="mb-8 max-w-3xl">
            <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-3">
              What May Be Driving {tickerUpper}?
            </h2>
            <div className="text-sm text-slate-600 dark:text-slate-400 space-y-3 leading-relaxed">
              {data.moversReason ? (
                <p>{data.moversReason}</p>
              ) : (
                <p>
                  <strong>{NO_CATALYST_LABEL}</strong>{' '}
                  The moves shown below for {companyName} ({tickerUpper}) are flagged purely by statistical significance
                  {' '}(Z-score ≥ {SIGNIFICANT_Z_THRESHOLD}) over the last {LOOKBACK_DAYS} days.
                </p>
              )}
              {data.sector && (
                <p>
                  {companyName} operates in the{' '}
                  <Link className="text-blue-600 dark:text-blue-400 hover:underline" href={`/sectors/${encodeURIComponent(data.sector)}`}>
                    {formatSectorName(data.sector)}
                  </Link>
                  {' '}sector{data.industry ? `, specifically ${data.industry}` : ''}. Sector-wide movement can contribute to
                  {' '}individual stock volatility.
                </p>
              )}
            </div>
          </section>

          {/* Recent unusual moves table */}
          <section className="mb-8">
            <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-4">
              Recent Unusual Moves ({LOOKBACK_DAYS} days)
            </h2>

            {moves.length > 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-950">
                      <tr className="text-left text-slate-600 dark:text-slate-400">
                        <th className="px-2.5 sm:px-4 py-2">Date</th>
                        <th className="px-2.5 sm:px-4 py-2">Session</th>
                        <th className="px-2.5 sm:px-4 py-2 text-right">Price</th>
                        <th className="px-2.5 sm:px-4 py-2 text-right">Move</th>
                        <th className="px-2.5 sm:px-4 py-2 text-right hidden sm:table-cell">Z-Score</th>
                        <th className="px-2.5 sm:px-4 py-2 text-right">RVOL</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moves.map((m, i) => {
                        const moveUp = m.changePct >= 0;
                        return (
                          <tr key={i} className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-950/60">
                            <td className="px-2.5 sm:px-4 py-2 tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatDateShort(m.date)}
                            </td>
                            <td className="px-2.5 sm:px-4 py-2 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatSessionLabel(m.session)}
                            </td>
                            <td className="px-2.5 sm:px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatPrice(m.lastPrice)}
                            </td>
                            <td className={`px-2.5 sm:px-4 py-2 text-right tabular-nums font-semibold whitespace-nowrap ${moveUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {formatPercent(m.changePct)}
                            </td>
                            <td className="px-2.5 sm:px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 hidden sm:table-cell">
                              {m.zScore != null ? m.zScore.toFixed(2) : '—'}
                            </td>
                            <td className="px-2.5 sm:px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {m.rvol != null && m.rvol > 0 ? `${m.rvol.toFixed(1)}×` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
                <p className="text-slate-500 dark:text-slate-400">
                  No significant unusual moves detected for {tickerUpper} in the last {LOOKBACK_DAYS} days.
                  {' '}This ticker has been trading within its typical statistical range.
                </p>
              </div>
            )}
          </section>

          {/* SEO content */}
          <section className="mb-8 max-w-3xl">
            <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-3">
              About {tickerUpper} Premarket Movers
            </h2>
            <div className="text-sm text-slate-600 dark:text-slate-400 space-y-3 leading-relaxed">
              <p>
                This page tracks unusual market activity for {companyName} ({tickerUpper}) across all trading sessions —
                {' '}pre-market (4:00 AM–9:30 AM ET), regular hours (9:30 AM–4:00 PM ET), and after-hours (4:00 PM–8:00 PM ET).
                {' '}A move is flagged as &quot;unusual&quot; when its Z-score reaches {SIGNIFICANT_Z_THRESHOLD} or higher,
                {' '}meaning the price change is statistically significant relative to {tickerUpper}&apos;s recent daily volatility.
              </p>
              <p>
                Z-score is calculated by comparing each move to the 20-day average return and standard deviation.
                {' '}A Z-score of 2.0 means the move is 2 standard deviations beyond the average — occurring in roughly
                {' '}the top 5% of daily moves. Relative volume (RVOL) compares current volume to the 20-day average
                {' '}volume at the same time of day, helping distinguish genuine institutional activity from noise.
              </p>
            </div>
          </section>

          {/* Internal linking */}
          <nav className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Explore More
            </h2>
            <div className="flex flex-wrap gap-3 text-sm">
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href={`/analysis/${tickerUpper}`}
              >
                {tickerUpper} Full Analysis
              </Link>
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href="/premarket-movers"
              >
                Today&apos;s Movers
              </Link>
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href="/gainers"
              >
                Top Gainers
              </Link>
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href="/losers"
              >
                Top Losers
              </Link>
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href="/heatmap"
              >
                Market Heatmap
              </Link>
              {data.sector && (
                <Link
                  className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  href={`/sectors/${encodeURIComponent(data.sector)}`}
                >
                  {formatSectorName(data.sector)} Sector
                </Link>
              )}
              <Link
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                href="/earnings"
              >
                Earnings Calendar
              </Link>
            </div>
          </nav>

          {/* Explore + related opportunities — internal discovery funnel */}
          <div className="mt-8">
            <ExploreStockNav
              ticker={tickerUpper}
              current="premarket"
              showStockCv={data?.assetType !== 'ETF' && data?.assetType !== 'LEVERAGED_ETF'}
            />
            <RelatedOpportunities ticker={tickerUpper} related={relatedOpps} />
          </div>
        </main>
      </div>
    </>
  );
}
