import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db/prisma';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { getEligibleAnalysisTickers } from '@/lib/seo/eligibleTickers';
import { getEligibleValuationTickers } from '@/lib/seo/eligibleValuation';
import { StandaloneHeader } from '@/components/StandaloneHeader';
import { formatMarketCapUsd } from '@/lib/utils/format';

// Never prerender at build time: CI builds have no DB, so a static/ISR bake
// ships an empty 0-ticker /stocks page until cache expiry. Render per-request
// against the live DB (cached at the HTTP layer via Cache-Control s-maxage=60).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = generatePageMetadata({
  title: 'All Stocks — US Stock List',
  description:
    'Browse all US stocks covered by PreMarketPrice. Filter by sector, sort by market cap, and access stock analysis, valuation, and price movement pages for each ticker.',
  path: '/stocks',
  keywords: [
    'all stocks',
    'US stock list',
    'stock directory',
    'NYSE stock list',
    'NASDAQ stock list',
    'stocks by sector',
    'list of US stocks',
  ],
});

interface StockRow {
  symbol: string;
  name: string;
  sector: string | null;
  lastPrice: number | null;
  lastChangePct: number | null;
  lastMarketCap: number | null;
  healthScore: number | null;
  valuationScore: number | null;
  hasValuation: boolean;
}

// Retry transiently-empty eligibility — the helpers swallow DB errors
// (catch→[]) and the single SQLite connection can time out under load.
// An empty universe is virtually always transient, not a real empty result.
async function fill<T>(fn: () => Promise<T[]>, tries = 4): Promise<T[]> {
  for (let i = 0; i < tries; i++) {
    const r = await fn();
    if (r.length > 0) return r;
    if (i < tries - 1) await new Promise((res) => setTimeout(res, 1500));
  }
  return [];
}

async function getAllStocks(): Promise<StockRow[]> {
  const eligibleAnalysis = new Set(await fill(() => getEligibleAnalysisTickers()));
  const eligibleValuation = new Set(await fill(() => getEligibleValuationTickers()));

  const tickers = await prisma.ticker.findMany({
    where: {
      symbol: { in: [...eligibleAnalysis] },
      lastPrice: { gt: 0 },
    },
    select: {
      symbol: true,
      name: true,
      sector: true,
      lastPrice: true,
      lastChangePct: true,
      lastMarketCap: true,
      analysisCache: {
        select: {
          healthScore: true,
          valuationScore: true,
        },
      },
    },
  });

  return tickers
    .map((t) => ({
      symbol: t.symbol,
      name: t.name || t.symbol,
      sector: t.sector,
      lastPrice: t.lastPrice,
      lastChangePct: t.lastChangePct,
      lastMarketCap: t.lastMarketCap,
      healthScore: t.analysisCache?.healthScore ?? null,
      valuationScore: t.analysisCache?.valuationScore ?? null,
      hasValuation: eligibleValuation.has(t.symbol),
    }))
    .sort((a, b) => (b.lastMarketCap ?? 0) - (a.lastMarketCap ?? 0));
}

function scoreColor(score: number | null): string {
  if (score == null) return 'text-gray-400';
  if (score >= 75) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 50) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

export default async function StocksHubPage() {
  const stocks = await getAllStocks();

  // Outage guard — prod always has hundreds of eligible tickers. Refuse to
  // render a 200 OK empty directory if SQLite transiently timed out.
  if (process.env.NEXT_PHASE !== 'phase-production-build' && stocks.length === 0) {
    throw new Error('stocks: empty ticker universe — refusing to serve an empty directory');
  }

  // Group by sector for sector filter chips
  const sectorCounts = new Map<string, number>();
  for (const s of stocks) {
    const sector = s.sector || 'Other';
    sectorCounts.set(sector, (sectorCounts.get(sector) ?? 0) + 1);
  }
  const sectors = [...sectorCounts.entries()].sort((a, b) => b[1] - a[1]);

  // ItemList schema for SEO
  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'US Stocks Covered by PreMarketPrice',
    numberOfItems: stocks.length,
    itemListElement: stocks.slice(0, 50).map((s, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: `${s.name} (${s.symbol})`,
      url: `https://premarketprice.com/analysis/${s.symbol}`,
    })),
  };

  // Show Top 200 by market cap in the rich table, and list all stocks in a
  // lightweight A–Z directory below using native <a> links so the page stays
  // well under ~350 KB (vs 7.6 MB with 8,400 Next.js <Link> RSC nodes) while
  // preserving a direct SSR internal link to every eligible /analysis/[ticker].
  const topStocks = stocks.slice(0, 200);
  const byLetter = new Map<string, StockRow[]>();
  for (const s of [...stocks].sort((a, b) => a.symbol.localeCompare(b.symbol))) {
    const ch = (s.symbol[0] || '#').toUpperCase();
    const key = ch >= 'A' && ch <= 'Z' ? ch : '#';
    const arr = byLetter.get(key) ?? [];
    arr.push(s);
    byLetter.set(key, arr);
  }
  const letters = [...byLetter.keys()].sort();

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListSchema) }} />

      <div className="min-h-screen bg-white dark:bg-slate-900">
        <StandaloneHeader />
        <div className="container mx-auto py-8 px-4">
          {/* Header */}
          <div className="mb-6">
            <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
              All Stocks
            </h1>
            <p className="mt-2 text-slate-600 dark:text-slate-300 max-w-3xl">
              Browse all {stocks.length.toLocaleString('en-US')} US stocks covered by PreMarketPrice. Each ticker links to detailed stock analysis, historical valuation, and market movement pages.
            </p>
            <div className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              Related:{' '}
              <Link prefetch={false} className="hover:underline" href="/premarket-movers">Premarket Movers</Link>
              {' · '}
              <Link prefetch={false} className="hover:underline" href="/sectors">Sectors</Link>
              {' · '}
              <Link prefetch={false} className="hover:underline" href="/gainers">Top Gainers</Link>
              {' · '}
              <Link prefetch={false} className="hover:underline" href="/losers">Top Losers</Link>
              {' · '}
              <Link prefetch={false} className="hover:underline" href="/heatmap">Heatmap</Link>
            </div>
          </div>

          {/* Sector filter chips — server-rendered links to sector pages */}
          <div className="mb-6 flex flex-wrap gap-2">
            <span className="text-sm text-slate-500 dark:text-slate-400 py-1">Filter by sector:</span>
            {sectors.map(([sector, count]) => (
              <Link
                key={sector}
                href={`/sectors/${encodeURIComponent(sector)}`}
                prefetch={false}
                className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {sector} <span className="ml-1 text-slate-400">({count})</span>
              </Link>
            ))}
          </div>

          {/* Top 200 Stocks table — server-rendered, sorted by market cap */}
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
            Top {topStocks.length} US Stocks by Market Cap
          </h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-2.5 sm:px-4 text-left font-semibold text-slate-700 dark:text-slate-300 hidden sm:table-cell">#</th>
                  <th className="py-3 px-2.5 sm:px-4 text-left font-semibold text-slate-700 dark:text-slate-300">Ticker</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700 dark:text-slate-300 hidden sm:table-cell">Company</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700 dark:text-slate-300 hidden md:table-cell">Sector</th>
                  <th className="py-2.5 px-2 sm:px-4 text-right font-semibold text-slate-700 dark:text-slate-300">Price</th>
                  <th className="py-2.5 px-2 sm:px-4 text-right font-semibold text-slate-700 dark:text-slate-300 hidden sm:table-cell">Mkt Cap</th>
                  <th className="py-2.5 px-2 sm:px-4 text-center font-semibold text-slate-700 dark:text-slate-300">Health</th>
                  <th className="py-2.5 px-2 sm:px-4 text-center font-semibold text-slate-700 dark:text-slate-300">Val</th>
                </tr>
              </thead>
              <tbody>
                {topStocks.map((s, i) => (
                  <tr
                    key={s.symbol}
                    className="border-b border-slate-100 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-2 px-2.5 sm:px-4 text-slate-400 tabular-nums hidden sm:table-cell">{i + 1}</td>
                    <td className="py-2 px-2.5 sm:px-4">
                      <a
                        href={`/analysis/${s.symbol}`}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {s.symbol}
                      </a>
                      <div className="sm:hidden text-[11px] text-slate-400 truncate max-w-[115px]">{s.name}</div>
                    </td>
                    <td className="py-2 px-4 text-slate-700 dark:text-slate-300 max-w-xs truncate hidden sm:table-cell">
                      {s.name}
                    </td>
                    <td className="py-2 px-4 text-slate-600 dark:text-slate-400 text-xs hidden md:table-cell">
                      {s.sector ? (
                        <a href={`/sectors/${encodeURIComponent(s.sector)}`} className="hover:underline">
                          {s.sector}
                        </a>
                      ) : '—'}
                    </td>
                    <td className="py-2 px-2 sm:px-4 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {s.lastPrice != null ? `$${s.lastPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                    </td>
                    <td className="py-2 px-2 sm:px-4 text-right tabular-nums text-slate-700 dark:text-slate-300 hidden sm:table-cell whitespace-nowrap">
                      {formatMarketCapUsd(s.lastMarketCap)}
                    </td>
                    <td className={`py-2 px-2 sm:px-4 text-center tabular-nums font-semibold ${scoreColor(s.healthScore)}`}>
                      {s.healthScore != null ? `${s.healthScore.toFixed(0)}` : '—'}
                    </td>
                    <td className={`py-2 px-2 sm:px-4 text-center tabular-nums font-semibold ${scoreColor(s.valuationScore)}`}>
                      {s.valuationScore != null ? `${s.valuationScore.toFixed(0)}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Complete A–Z Directory — lightweight native links for full crawl coverage */}
          <section aria-label="Complete A-Z Stock Directory" className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                Complete A–Z Stock Directory ({stocks.length.toLocaleString('en-US')} Tickers)
              </h2>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {letters.map((l) => (
                  <a
                    key={l}
                    href={`#letter-${l}`}
                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600"
                  >
                    {l}
                  </a>
                ))}
              </div>
            </div>
            <div className="space-y-4">
              {letters.map((l) => (
                <div key={l} id={`letter-${l}`} className="border-t border-slate-100 dark:border-slate-800 pt-3">
                  <h3 className="text-sm font-bold text-slate-500 dark:text-slate-400 mb-2">{l}</h3>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {(byLetter.get(l) ?? []).map((s) => (
                      <a
                        key={s.symbol}
                        href={`/analysis/${s.symbol}`}
                        title={s.name}
                        className="text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline font-medium"
                      >
                        {s.symbol}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Summary stats */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg p-4">
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{stocks.length.toLocaleString('en-US')}</div>
              <div className="text-sm text-slate-500 dark:text-slate-400">Total Stocks</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg p-4">
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {stocks.filter((s) => s.hasValuation).length.toLocaleString('en-US')}
              </div>
              <div className="text-sm text-slate-500 dark:text-slate-400">With Valuation History</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg p-4">
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{sectors.length.toLocaleString('en-US')}</div>
              <div className="text-sm text-slate-500 dark:text-slate-400">Sectors</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-lg p-4">
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {stocks.filter((s) => s.healthScore != null && s.healthScore >= 75).length.toLocaleString('en-US')}
              </div>
              <div className="text-sm text-slate-500 dark:text-slate-400">Strong Health Score</div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
