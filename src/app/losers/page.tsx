import type { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { detectSession, getSessionDateStr, mapToRedisSession } from '@/lib/utils/timeUtils';
import { formatCompactNumber, formatMarketCapDiff, formatPercent, formatPrice } from '@/lib/utils/heatmapFormat';
import { formatSectorName } from '@/lib/utils/format';
import { getManyLastWithDate, getRankedSymbols } from '@/lib/redis/ranking';
import { prisma } from '@/lib/db/prisma';
import { SsrMoverLinks } from '@/components/seo/SsrMoverLinks';
import { getEligibleAnalysisSet } from '@/lib/seo/eligibleTickers';
import { getPremarketDateSummaries } from '@/lib/seo/premarketArchive';
import { StandaloneHeader } from '@/components/StandaloneHeader';
import { SsrFreshnessGuard } from '@/components/SsrFreshnessGuard';

export const revalidate = 60;

function getTodayFormatted(): string {
  return new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
}

export async function generateMetadata(): Promise<Metadata> {
  const today = getTodayFormatted();
  return generatePageMetadata({
    title: `Top Premarket Losers Today (${today})`,
    description:
      `Biggest pre-market losers for ${today}. See which US stocks are dropping before the bell — live prices, percentage declines, market cap losses, and sector breakdown.`,
    path: '/losers',
    keywords: ['top losers', 'premarket losers today', 'stocks down today', 'biggest stock losers today', 'premarket drops', 'stocks falling premarket'],
  });
}

type Row = {
  symbol: string;
  name?: string | undefined;
  sector?: string | undefined;
  price?: number | undefined;
  changePct?: number | undefined;
  marketCapDiff?: number | undefined;
  volume?: number | null;
  rvol?: number | null;
};

async function getRows(limit: number): Promise<Row[]> {
  const detected = detectSession();
  const mapped =
    detected === 'closed' ? 'after' : (detected as 'pre' | 'live' | 'after');
  const session = mapToRedisSession(mapped) ?? 'after';
  const date = getSessionDateStr();

  // Merge canonical DB losers with Redis only when Redis has a full snapshot (>= 50),
  // preventing session-boundary partial batches from contradicting SsrMoverLinks.
  const [redisSymbols, dbTickers] = await Promise.all([
    getRankedSymbols(date, session, 'chg', 'asc', 0, limit).catch(() => []),
    prisma.ticker.findMany({
      where: {
        lastPrice: { gt: 0.01 },
        lastChangePct: { lt: -0.01 },
        lastMarketCap: { gt: 0 },
        name: { not: '' },
      },
      orderBy: { lastChangePct: 'asc' },
      take: limit,
      select: {
        symbol: true,
        name: true,
        sector: true,
        lastPrice: true,
        lastChangePct: true,
        lastMarketCapDiff: true,
        lastVolume: true,
        latestMoversRVOL: true,
      },
    }).catch(() => []),
  ]);

  const bySymbol = new Map<string, Row>();
  for (const t of dbTickers) {
    if (!t.name || t.lastChangePct == null || t.lastChangePct >= -0.01) continue;
    bySymbol.set(t.symbol, {
      symbol: t.symbol,
      name: t.name,
      sector: t.sector ?? undefined,
      price: t.lastPrice ?? undefined,
      changePct: t.lastChangePct,
      marketCapDiff: t.lastMarketCapDiff ?? undefined,
      volume: t.lastVolume && t.lastVolume > 0 ? t.lastVolume : null,
      rvol: t.latestMoversRVOL != null && t.latestMoversRVOL > 0 ? t.latestMoversRVOL : null,
    });
  }

  if (redisSymbols.length >= 50) {
    const last = await getManyLastWithDate(date, session, redisSymbols).catch(() => new Map());
    for (const symbol of redisSymbols) {
      const d = last.get(symbol);
      if (!d || typeof d.change_pct !== 'number' || d.change_pct >= -0.01 || !(d.p > 0.01)) continue;
      const existing = bySymbol.get(symbol);
      bySymbol.set(symbol, {
        symbol,
        name: d.name || existing?.name,
        sector: d.sector || existing?.sector,
        price: d.p,
        changePct: d.change_pct,
        marketCapDiff: typeof d.cap_diff === 'number' ? d.cap_diff : existing?.marketCapDiff,
        volume: existing?.volume ?? null,
        rvol: typeof d.v === 'number' && d.v > 0 ? d.v : existing?.rvol ?? null,
      });
    }
  }

  return Array.from(bySymbol.values())
    .filter((r) => (r.changePct ?? 0) < -0.01 && (r.price ?? 0) > 0.01)
    .sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0))
    .slice(0, limit);
}

export default async function LosersPage() {
  const rows = await getRows(100);
  const eligibleAnalysis = await getEligibleAnalysisSet();
  const archiveDates = await getPremarketDateSummaries(7);
  const today = getTodayFormatted();
  const topLoser = rows[0];

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Top Premarket Losers — ${today}`,
    itemListElement: rows.slice(0, 20).map((r, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: `${r.name ?? r.symbol} (${r.symbol})`,
      url: `https://premarketprice.com/analysis/${r.symbol}`,
    })),
  };

  const renderedAt = Date.now();

  return (
    <div className="min-h-screen bg-white dark:bg-slate-900">
        <SsrFreshnessGuard renderedAt={renderedAt} maxAgeMs={90_000} refreshIntervalMs={60_000} />
        <StandaloneHeader />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListSchema) }}
      />
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
            Top Premarket Losers Today ({today})
          </h1>
          <p className="mt-3 text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
            The weakest movers by percentage change for the current market session.
            {topLoser && ` The biggest decliner today is ${topLoser.name ?? topLoser.symbol} (${topLoser.symbol}), down ${formatPercent(topLoser.changePct ?? 0)} in pre-market trading.`}
            {' '}For the full two-sided view including gainers, use{' '}
            <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/premarket-movers">
              Premarket Movers
            </Link>.
          </p>
        </div>

        {/* SSR discovery section — shares canonical rows with intro and table */}
        <SsrMoverLinks direction="losers" limit={25} title="Today's Top Losers — Stock Analysis" items={rows} />

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950">
                <tr className="text-left text-slate-600 dark:text-slate-400">
                  <th className="px-3 sm:px-4 py-2">Ticker</th>
                  <th className="px-4 py-2 hidden sm:table-cell">Company</th>
                  <th className="px-4 py-2 hidden md:table-cell">Sector</th>
                  <th className="px-3 sm:px-4 py-2 text-right">Price</th>
                  <th className="px-3 sm:px-4 py-2 text-right">% Change</th>
                  <th className="px-3 sm:px-4 py-2 text-right">Vol</th>
                  <th className="px-4 py-2 text-right hidden sm:table-cell">MCap Δ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const pct = r.changePct ?? 0;
                  const sector = r.sector || 'Other';
                  return (
                    <tr
                      key={r.symbol}
                      className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-950/60"
                    >
                      <td className="px-3 sm:px-4 py-2 font-semibold">
                        {eligibleAnalysis.has(r.symbol) ? (
                          <Link className="hover:underline" href={`/analysis/${r.symbol}`}>
                            {r.symbol}
                          </Link>
                        ) : (
                          <span>{r.symbol}</span>
                        )}
                        {r.name && <div className="sm:hidden text-[11px] font-normal text-slate-400 truncate max-w-[115px]">{r.name}</div>}
                      </td>
                      <td className="px-4 py-2 text-slate-700 dark:text-slate-300 hidden sm:table-cell">{r.name ?? ''}</td>
                      <td className="px-4 py-2 hidden md:table-cell">
                        <Link
                          className="text-slate-700 dark:text-slate-300 hover:underline"
                          href={`/sectors/${encodeURIComponent(sector)}`}
                        >
                          {formatSectorName(sector)}
                        </Link>
                      </td>
                      <td className="px-3 sm:px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatPrice(r.price)}
                      </td>
                      <td className="px-3 sm:px-4 py-2 text-right tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        {formatPercent(pct)}
                      </td>
                      <td className="px-3 sm:px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {r.volume ? formatCompactNumber(r.volume) : '—'}
                        {r.rvol != null && r.rvol >= 1.5 && (
                          <span className="ml-1 text-[10px] font-semibold text-blue-500 dark:text-blue-400">
                            {r.rvol.toFixed(1)}×
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 hidden sm:table-cell">
                        {formatMarketCapDiff(r.marketCapDiff)}
                      </td>
                    </tr>
                  );
                })}

                {rows.length === 0 && (
                  <tr>
                    <td className="px-4 py-6 text-slate-600 dark:text-slate-400" colSpan={7}>
                      No data available yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Historical premarket losers archive */}
        {archiveDates.length > 0 && (
          <section className="mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Historical Premarket Losers
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
              Browse pre-market losers from previous trading days.
            </p>
            <div className="flex flex-wrap gap-2">
              {archiveDates.map((d) => {
                const dateDisplay = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                return (
                  <Link
                    key={d.date}
                    href={`/premarket-losers/${d.date}`}
                    className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-900/30 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    {dateDisplay}
                    {d.topLoser && (
                      <span className="ml-1.5 text-slate-400">
                        {d.topLoser.symbol} {formatPercent(d.topLoser.changePct)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Internal linking section */}
        <nav className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">Explore More</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/gainers">Top Gainers</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/premarket-movers">All Movers</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/heatmap">Market Heatmap</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/sectors">Sectors</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/earnings">Earnings Calendar</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/stocks">All Stocks</Link>
          </div>
        </nav>

        {/* SEO Content: moved below data table so losers appear above the fold */}
        <section className="mt-10 p-6 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-100 dark:border-slate-800 max-w-4xl">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-200 mb-3">Why Do Stocks Drop in Premarket?</h2>
          <div className="text-sm text-slate-600 dark:text-slate-400 space-y-3 leading-relaxed">
            <p>
              Premarket losers are stocks experiencing the sharpest declines during the pre-market session (4:00–9:30 AM ET). Drops often result from earnings misses, guidance cuts, analyst downgrades, macroeconomic data releases, or sector-wide sell-offs triggered by overnight developments.
            </p>
            <p>
              While large pre-market declines can signal genuine fundamental deterioration, they can also present buying opportunities for contrarian investors — especially when the move is driven by low-volume overreaction. Always cross-reference with the stock&apos;s <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/earnings">earnings calendar</Link> and relative volume before making decisions.
            </p>
            <p>
              Data refreshes every 60 seconds. Click any ticker for detailed analysis including valuation scores, financial health metrics, and price history. See the <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/heatmap">Market Heatmap</Link> for a bird&apos;s-eye view of which sectors are under pressure today.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

