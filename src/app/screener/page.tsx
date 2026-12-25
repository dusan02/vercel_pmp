import type { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { toJsonLd } from '@/lib/seo/jsonLd';
import { LEADERBOARDS } from '@/lib/seo/leaderboards';
import StockScreener from '@/components/StockScreener';
import { runScreener } from '@/lib/screener/runScreener';

const baseUrl = 'https://premarketprice.com';

export const revalidate = 600;

export const metadata: Metadata = generatePageMetadata({
  title: 'Stock Screener — All US Stocks',
  description:
    'Filter 1,000+ US stocks by P/E, PEG, ROE, margins, growth, dividends, debt, insider buying and our composite scores. One-click screens: Graham value, Lynch growers, GARP, dividend growth. Free, updated daily.',
  path: '/screener',
  keywords: [
    'stock screener',
    'all stocks list',
    'stock filter',
    'pe ratio screener',
    'roe screener',
    'dividend stocks screener',
    'peg ratio',
    'financial health',
    'altman z score',
    'insider buying',
    'stock analysis tool',
    'us stocks list',
  ],
});

export default async function ScreenerPage() {
  // SSR first-page results — the client useScreener refetches on mount anyway,
  // so this only removes the "Searching..." blank-table flash (and puts real
  // rows into SSR HTML). Same pipeline + Redis cache as /api/analysis/screener,
  // no localhost hop. Default params mirror the client's first request.
  const DEFAULT_PARAMS = 'sort=ticker.lastMarketCap:desc&limit=25&page=1';
  const initial = await runScreener(new URLSearchParams(DEFAULT_PARAMS));
  const initialData = Array.isArray(initial?.results) ? initial.results : undefined;
  const initialTotal = typeof initial?.pagination?.total === 'number' ? initial.pagination.total : undefined;
  const initialIndustries = Array.isArray(initial?.industries) ? initial.industries : undefined;
  const initialIndustriesBySector = initial?.industriesBySector && typeof initial.industriesBySector === 'object'
    ? (initial.industriesBySector as Record<string, string[]>)
    : undefined;

  // CollectionPage + ItemList of the curated leaderboard screens (matches on-page links)
  const collectionSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Stock Screener — All US Stocks',
    description: 'Filter 1,000+ US stocks by financial health, profitability, valuation, Altman Z-Score, Piotroski F-Score, Beneish M-Score and sector.',
    url: `${baseUrl}/screener`,
    mainEntity: {
      '@type': 'ItemList',
      name: 'Popular stock screens',
      numberOfItems: LEADERBOARDS.length,
      itemListElement: LEADERBOARDS.map((l, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: l.h1,
        url: `${baseUrl}/screener/${l.slug}`,
      })),
    },
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(collectionSchema) }} />
      <div className="max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 py-4 sm:py-5">
        <div className="mb-3 sm:mb-4 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-1.5">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-tight">
              Stock Screener — All US Stocks
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Filter 2,000+ US stocks by fundamentals, valuation, scores, technicals &amp; insider activity.
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 shrink-0">
            <span className="text-slate-400 dark:text-slate-500">Related:</span>
            <Link className="hover:underline hover:text-blue-600 dark:hover:text-blue-400" href="/heatmap">Heatmap</Link>
            <span>·</span>
            <Link className="hover:underline hover:text-blue-600 dark:hover:text-blue-400" href="/sectors">Sectors</Link>
            <span>·</span>
            <Link className="hover:underline hover:text-blue-600 dark:hover:text-blue-400" href="/heatmap/relative-volume">Rel. Volume</Link>
            <span>·</span>
            <Link className="hover:underline hover:text-blue-600 dark:hover:text-blue-400" href="/earnings">Earnings</Link>
          </div>
        </div>

<StockScreener
  {...(initialData ? { initialData } : {})}
  {...(initialTotal !== undefined ? { initialTotal } : {})}
  {...(initialIndustries ? { initialIndustries } : {})}
  {...(initialIndustriesBySector ? { initialIndustriesBySector } : {})}
/>

        {/* Curated leaderboard screens — internal links for the SEO pages */}
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-3">Popular stock screens</h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {LEADERBOARDS.map((l) => (
              <Link
                key={l.slug}
                href={`/screener/${l.slug}`}
                className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                {l.h1}
              </Link>
            ))}
          </div>
        </div>

        {/* SEO text — covers both the screener and the all-stocks-list intent */}
        <div className="mt-10 p-6 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-100 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-3">Stock screener — filter all US stocks by fundamentals</h2>
          <div className="prose prose-sm dark:prose-invert max-w-none text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              This screener covers the complete PreMarketPrice universe — 1,000+ US-listed companies
              with live pre-market and regular-session prices. By default it shows the full stock
              list sorted by market capitalization; use the filters to narrow it down to exactly
              the companies you want to research.
            </p>
            <p className="mt-3">
              <strong>Fundamental filters:</strong> the financial health score (0–100) combines
              profitability, debt levels, margin stability and growth; the valuation score compares
              each company&apos;s P/E and P/S against its own 5-year history; the Altman Z-Score
              estimates bankruptcy risk; the Piotroski F-Score measures financial strength; and the
              Beneish M-Score flags potential earnings manipulation.
            </p>
            <p className="mt-3">
              <strong>Metric filters:</strong> twenty fundamental ranges — P/E, forward P/E, P/S,
              P/B, PEG, EV/EBITDA, EV/Sales, P/FCF, ROE, ROA, gross/operating/net margin, revenue
              and EPS growth, dividend yield, payout ratio, D/E, current and quick ratio, interest
              coverage and beta — plus price, day change, market cap, sector and industry.
            </p>
            <p className="mt-3">
              <strong>Quick screens:</strong> one-tap presets for classic strategies — Graham value,
              dividend growth, Lynch fast growers, stalwarts and slow growers, GARP (PEG&nbsp;&lt;&nbsp;1),
              asset plays and insider-backed turnarounds — alongside our composite score screens.
              Signed-in users can save up to three custom filter sets for quick re-use.
            </p>
            <p className="mt-3">
              <strong>Insider activity:</strong> the screener also ranks stocks by real insider
              trading — net open-market buying and selling over 90 days (SEC Form 4 codes P/S at
              actual transaction prices), the largest single insider trades, and 14-day insider
              clusters (distinct insiders buying or selling in the same window).
            </p>
            <p className="mt-3">
              Every stock links to a full analysis page with pre-market prices, intraday charts,
              earnings history and analyst consensus. Data refreshes continuously during the
              pre-market session (4:00 AM – 9:30 AM ET) and regular trading hours.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
