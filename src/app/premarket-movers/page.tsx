import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { formatPercent } from '@/lib/utils/heatmapFormat';
import { getPremarketDateSummaries } from '@/lib/seo/premarketArchive';
import { getEligibleAnalysisSet } from '@/lib/seo/eligibleTickers';
import { prisma } from '@/lib/db/prisma';
import { NotificationToggle } from '@/components/notifications/NotificationToggle';
import { MoversExplorer } from '@/components/movers/MoversExplorer';
import { getMoversData } from '@/services/movers/getMovers';
import { DailyRecapCard, type DailyRecapData } from '@/components/home/DailyRecapCard';
import { isMicrocap } from '@/services/movers/liquidity';
import { SsrFreshnessGuard } from '@/components/SsrFreshnessGuard';

export const revalidate = 60;

/**
 * Shared per-request mover fetch — generateMetadata and the page render both
 * use this so the title snippet and the table come from ONE pipeline call.
 */
const getMovers = cache(() => getMoversData(50, 2.0));

function getTodayFormatted(): string {
  return new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
}

function getTodayShort(): string {
  return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
}

export async function generateMetadata(): Promise<Metadata> {
  const today = getTodayFormatted();
  let moversSnippet = '';
  try {
    const { movers } = await getMovers();
    // Liquid movers only — a +400% penny stock must not become the <title>.
    const gainers = movers.filter(m => (m.lastChangePct ?? 0) > 0 && !isMicrocap(m));
    const losers = movers.filter(m => (m.lastChangePct ?? 0) < 0 && !isMicrocap(m));
    const parts: string[] = [];
    if (gainers[0]) parts.push(`${gainers[0].symbol} +${gainers[0].lastChangePct.toFixed(1)}%`);
    if (losers[0]) parts.push(`${losers[0].symbol} ${losers[0].lastChangePct.toFixed(1)}%`);
    if (parts.length > 0) moversSnippet = `: ${parts.join(', ')}`;
  } catch {
    // Data unavailable at build/render — fall back to static title
  }

  // Budget: 43 chars max so total with " | PreMarketPrice" (17) is strictly <= 60 chars.
  const dateStr = getTodayShort();
  let title = `Premarket Movers Today${moversSnippet}`;
  if (title.length > 43 && moversSnippet.includes(',')) {
    // Fall back to just top gainer if two movers overflow
    const firstMover = moversSnippet.split(',')[0] ?? '';
    title = `Premarket Movers Today${firstMover}`;
  }
  if (title.length > 43) {
    title = `Premarket Movers Today (${dateStr})`;
  }
  if (title.length > 43) {
    title = 'Premarket Movers Today';
  }

  return generatePageMetadata({
    title,
    description:
      `Biggest pre-market stock movers for ${today} — top gainers and losers ranked by % change with Z-scores, catalysts and momentum insights. Real-time data from NYSE & NASDAQ.`,
    path: '/premarket-movers',
    keywords: ['premarket movers', 'stocks moving today', 'premarket gainers and losers', 'stock movers today', 'biggest stock movers premarket', 'stocks moving premarket'],
    languages: {
      en: '/premarket-movers',
      'zh-CN': '/zh/premarket-movers',
      'x-default': '/premarket-movers',
    },
  });
}

export default async function PremarketMoversPage() {
  // Movers 2.0 shared pipeline — identical records as /api/stocks/movers.
  // A failure here must NOT render as "no movers": keep a distinct
  // temporarily-unavailable state (page is ISR 60s, self-heals).
  let moversData: Awaited<ReturnType<typeof getMovers>> | null = null;
  let dataError = false;
  try {
    moversData = await getMovers();
  } catch (e) {
    console.error('[premarket-movers] mover pipeline failed:', e);
    dataError = true;
  }

  const [archiveDates, eligibleAnalysis] = await Promise.all([
    getPremarketDateSummaries(14),
    getEligibleAnalysisSet(),
  ]);

  const movers = moversData?.movers ?? [];
  const session = moversData?.session ?? 'closed';

  // Latest daily recap — promotes /blog/[date] as the day's landing node.
  const recapSnap = await prisma.dailyBlogSnapshot.findFirst({
    where: { date: { not: { startsWith: 'weekly-' } } },
    orderBy: { date: 'desc' },
  }).catch(() => null);
  let recapData: DailyRecapData | null = null;
  if (recapSnap) {
    try {
      const overview = JSON.parse(recapSnap.overviewJson || '{}');
      recapData = {
        date: recapSnap.date,
        sentiment: overview.sentiment,
        gainers: JSON.parse(recapSnap.gainersJson || '[]'),
        losers: JSON.parse(recapSnap.losersJson || '[]'),
        bigMover: JSON.parse(recapSnap.mcapMoversJson || '[]')[0] ?? null,
      };
    } catch { recapData = null; }
  }
  const gainers = movers.filter(m => (m.lastChangePct ?? 0) > 0.01);
  const losers = movers.filter(m => (m.lastChangePct ?? 0) < -0.01);
  // Liquid-only variants drive the headline/JSON-LD copy — a $0.00 penny
  // mover must not become the page title or the FAQ's "top gainer".
  const liquidGainers = gainers.filter(m => !isMicrocap(m));
  const liquidLosers = losers.filter(m => !isMicrocap(m));

  // Fetch tickers with significant moves for /movers/[symbol] links
  let moverTickers: { symbol: string; name: string | null }[] = [];
  try {
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const moveCounts = await prisma.sessionPrice.groupBy({
      by: ['symbol'],
      where: {
        date: { gte: since },
        OR: [
          { zScore: { gte: 2.0 } },
          { zScore: { lte: -2.0 } },
        ],
      },
      _count: { _all: true },
      orderBy: { symbol: 'asc' },
      take: 30,
    });
    const eligibleMovers = moveCounts
      .filter(r => r._count._all >= 3)
      .map(r => r.symbol);
    if (eligibleMovers.length > 0) {
      moverTickers = await prisma.ticker.findMany({
        where: { symbol: { in: eligibleMovers } },
        select: { symbol: true, name: true },
        orderBy: { symbol: 'asc' },
      });
    }
  } catch {
    // DB unavailable — skip silently
  }

  const today = getTodayFormatted();
  const topGainer = liquidGainers[0];
  const topLoser = liquidLosers[0];

  // JSON-LD must escape "</" so names can't break out of the script tag (XSS).
  const toJsonLd = (schema: object) => JSON.stringify(schema).replace(/</g, '\\u003c');
  const baseUrl = 'https://premarketprice.com';

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Premarket stock movers — ${today}`,
    description: `Top pre-market gainers and losers for ${today}, ranked by percentage change.`,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    numberOfItems: Math.min(20, liquidGainers.length + liquidLosers.length),
    itemListElement: [
      ...liquidGainers.slice(0, 10).map((r, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: `${r.name ?? r.symbol} (${r.symbol}) — ${formatPercent(r.lastChangePct ?? 0)}`,
        url: `${baseUrl}/analysis/${r.symbol}`,
      })),
      ...liquidLosers.slice(0, 10).map((r, i) => ({
        '@type': 'ListItem',
        position: 11 + i,
        name: `${r.name ?? r.symbol} (${r.symbol}) — ${formatPercent(r.lastChangePct ?? 0)}`,
        url: `${baseUrl}/analysis/${r.symbol}`,
      })),
    ],
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'What are premarket stock movers?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Premarket movers are stocks with the largest price changes during the pre-market session (4:00 AM – 9:30 AM ET), before regular US trading begins. Moves are usually driven by earnings reports, analyst actions, or overnight news.',
        },
      },
      {
        '@type': 'Question',
        name: 'Which stocks are moving the most in premarket today?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: topGainer && topLoser
            ? `As of ${today}, the top pre-market gainer is ${topGainer.name ?? topGainer.symbol} (${topGainer.symbol}) at ${formatPercent(topGainer.lastChangePct ?? 0)}, and the biggest decliner is ${topLoser.name ?? topLoser.symbol} (${topLoser.symbol}) at ${formatPercent(topLoser.lastChangePct ?? 0)}.`
            : 'Premarket rankings update continuously during the 4:00–9:30 AM ET session.',
        },
      },
      {
        '@type': 'Question',
        name: 'What does the Z-Score on this page mean?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'The σ column shows each stock’s Z-Score — how unusual its move is relative to recent history. A Z-Score above 2.0 marks a statistically significant deviation, with tiers from unusual to extreme, filtering out routine noise.',
        },
      },
      {
        '@type': 'Question',
        name: 'How often is this page updated?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Premarket prices and rankings refresh continuously throughout the pre-market session and are archived after the close, so every trading day has a permanent dated page.',
        },
      },
    ],
  };

  const renderedAt = Date.now();

  return (
    <div className="min-h-screen bg-white dark:bg-slate-900">
      <SsrFreshnessGuard renderedAt={renderedAt} maxAgeMs={90_000} refreshIntervalMs={60_000} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(itemListSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(faqSchema) }} />
      <div className="container mx-auto py-8 px-4">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
            Stocks Moving in Premarket Today ({today})
          </h1>
          <p className="mt-3 text-slate-600 dark:text-slate-300 max-w-4xl leading-relaxed">
            The biggest pre-market movers ranked by percentage change ({liquidGainers.length} gainers, {liquidLosers.length} decliners).
            {topGainer && (
              <>
                {' '}Top gainer:{' '}
                {eligibleAnalysis.has(topGainer.symbol) ? (
                  <Link href={`/analysis/${topGainer.symbol}`} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                    {topGainer.name ?? topGainer.symbol} ({topGainer.symbol})
                  </Link>
                ) : (
                  <span className="font-semibold">{topGainer.name ?? topGainer.symbol} ({topGainer.symbol})</span>
                )}{' '}
                at <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatPercent(topGainer.lastChangePct ?? 0)}</span>.
              </>
            )}
            {topLoser && (
              <>
                {' '}Biggest decliner:{' '}
                {eligibleAnalysis.has(topLoser.symbol) ? (
                  <Link href={`/analysis/${topLoser.symbol}`} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                    {topLoser.name ?? topLoser.symbol} ({topLoser.symbol})
                  </Link>
                ) : (
                  <span className="font-semibold">{topLoser.name ?? topLoser.symbol} ({topLoser.symbol})</span>
                )}{' '}
                at <span className="font-semibold text-rose-600 dark:text-rose-400">{formatPercent(topLoser.lastChangePct ?? 0)}</span>.
              </>
            )}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5 text-sm">
            <Link href="/heatmap" className="inline-flex items-center px-3.5 py-1.5 rounded-lg font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm">
              Live Market Heatmap →
            </Link>
            <Link href="/brief" className="inline-flex items-center px-3.5 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              60s Market Brief →
            </Link>
            <Link href="/unusual-volume" className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              Unusual Volume
            </Link>
            <Link href="/premarket-movers/weekly" className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              Weekly Movers
            </Link>
            <Link href="/gainers" className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              Top Gainers
            </Link>
            <Link href="/losers" className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              Top Losers
            </Link>
          </div>
        </div>

        {/* Above-the-fold digest subscribe — daily premarket movers at ~08:00 ET */}
        <div className="mb-6 max-w-xl">
          <NotificationToggle
            title="Daily Premarket Movers Alert"
            subtitle="Get top gainers & losers every weekday at 8:00 AM ET — 1-click browser alert."
          />
        </div>

        {recapData && (
          <div className="mb-6">
            <DailyRecapCard recap={recapData} />
          </div>
        )}

        {/* Three honest states — never claim "no movers" when data is missing */}
        {dataError ? (
          <div className="mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-slate-500 dark:text-slate-400">
            Live mover data is temporarily unavailable. Please check back shortly.
          </div>
        ) : movers.length === 0 ? (
          <div className="mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-slate-500 dark:text-slate-400">
            {session === 'closed'
              ? 'Live mover data is available during market sessions.'
              : 'No unusual movers detected right now.'}
          </div>
        ) : (
          <MoversExplorer
            gainers={gainers}
            losers={losers}
            eligibleSymbols={[...eligibleAnalysis]}
          />
        )}

        {/* Mover insight pages — /premarket/[symbol] */}
        {moverTickers.length > 0 && (
          <section className="mt-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Mover Insight Pages
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-3">
              Stocks with significant pre-market moves (Z-Score ≥ 2.0) in the last 30 days. Each links to a dedicated mover analysis page.
            </p>
            <div className="flex flex-wrap gap-2">
              {moverTickers.map((t) => (
                <Link
                  key={t.symbol}
                  href={`/premarket/${t.symbol}`}
                  className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                >
                  {t.symbol}
                  {t.name && <span className="ml-1 text-slate-400 hidden sm:inline">{t.name}</span>}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Historical premarket archive — links to past dates from PostgreSQL */}
        {archiveDates.length > 0 && (
          <section className="mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Historical Premarket Movers
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
              Browse pre-market gainers and losers from previous trading days. Each date shows the top mover in each direction.
              {' '}<Link href="/premarket-gainers" className="text-emerald-600 dark:text-emerald-400 hover:underline">Full gainers archive</Link>
              {' · '}
              <Link href="/premarket-losers" className="text-rose-600 dark:text-rose-400 hover:underline">Full losers archive</Link>
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-950">
                  <tr className="text-left text-slate-600 dark:text-slate-400">
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Tickers</th>
                    <th className="px-3 py-2">Top Gainer</th>
                    <th className="px-3 py-2">Top Loser</th>
                    <th className="px-3 py-2">Links</th>
                  </tr>
                </thead>
                <tbody>
                  {archiveDates.map((d) => {
                    const dateDisplay = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                    return (
                      <tr key={d.date} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-medium text-slate-700 dark:text-slate-300">{dateDisplay}</td>
                        <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-400">{d.totalTickers}</td>
                        <td className="px-3 py-2">
                          {d.topGainer ? (
                            <span className="tabular-nums">
                              {eligibleAnalysis.has(d.topGainer.symbol) ? (
                                <Link href={`/analysis/${d.topGainer.symbol}`} className="font-semibold text-slate-700 dark:text-slate-300 hover:underline">{d.topGainer.symbol}</Link>
                              ) : (
                                <span className="font-semibold text-slate-700 dark:text-slate-300">{d.topGainer.symbol}</span>
                              )}
                              <span className="ml-2 text-emerald-600 dark:text-emerald-400">{formatPercent(d.topGainer.changePct)}</span>
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2">
                          {d.topLoser ? (
                            <span className="tabular-nums">
                              {eligibleAnalysis.has(d.topLoser.symbol) ? (
                                <Link href={`/analysis/${d.topLoser.symbol}`} className="font-semibold text-slate-700 dark:text-slate-300 hover:underline">{d.topLoser.symbol}</Link>
                              ) : (
                                <span className="font-semibold text-slate-700 dark:text-slate-300">{d.topLoser.symbol}</span>
                              )}
                              <span className="ml-2 text-rose-600 dark:text-rose-400">{formatPercent(d.topLoser.changePct)}</span>
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Link href={`/premarket-gainers/${d.date}`} className="text-emerald-600 dark:text-emerald-400 hover:underline mr-3">Gainers →</Link>
                          <Link href={`/premarket-losers/${d.date}`} className="text-rose-600 dark:text-rose-400 hover:underline">Losers →</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Educational content — moved below the data: visitors come for movers, not docs */}
        <section className="mt-8 max-w-4xl">
          <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-3">How to Read Premarket Movers</h2>
          <div className="text-sm text-slate-600 dark:text-slate-400 space-y-3 leading-relaxed">
            <p>
              Pre-market trading occurs between 4:00 AM and 9:30 AM Eastern Time, before the regular US stock market session opens. During this window, stocks can move significantly in response to overnight news, earnings announcements, economic data releases, and global market developments. The movers listed above represent the most actively changing stocks across NYSE and NASDAQ.
            </p>
            <p>
              The <strong>σ</strong> column measures how unusual each stock's move is relative to its recent history — a Z-Score above 2.0 indicates a statistically significant deviation, with tiers ranging from unusual to extreme. The <strong>Catalyst</strong> column provides context on why each stock is moving — earnings reports, analyst actions, and news — alongside market- and sector-relative attribution. The <strong>PMP</strong> column shows each stock's fundamental profile across Valuation, Growth, Profitability, Financial Health and Quality.
            </p>
            <p>
              Use this page alongside the <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/heatmap">Market Heatmap</Link> for sector-level context, or dive into individual <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/screener">stock pages</Link> for comprehensive analysis including valuation scores and financial health metrics. Check the <Link className="text-blue-600 dark:text-blue-400 hover:underline" href="/earnings">Earnings Calendar</Link> to see if today's movers are earnings-related.
            </p>
          </div>
        </section>

        {/* Visible FAQ — mirrors the FAQPage JSON-LD (required by Google guidelines) */}
        <section className="mt-8 max-w-4xl">
          <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-200 mb-4">Premarket Movers FAQ</h2>
          <div className="space-y-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">What are premarket stock movers?</h3>
              <p>Premarket movers are stocks with the largest price changes during the pre-market session (4:00 AM – 9:30 AM ET), before regular US trading begins. Moves are usually driven by earnings reports, analyst actions, or overnight news.</p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">Which stocks are moving the most in premarket today?</h3>
              <p>
                {topGainer && topLoser
                  ? `As of ${today}, the top pre-market gainer is ${topGainer.name ?? topGainer.symbol} (${topGainer.symbol}) at ${formatPercent(topGainer.lastChangePct ?? 0)}, and the biggest decliner is ${topLoser.name ?? topLoser.symbol} (${topLoser.symbol}) at ${formatPercent(topLoser.lastChangePct ?? 0)}.`
                  : 'Premarket rankings update continuously during the 4:00–9:30 AM ET session.'}
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">What does the Z-Score on this page mean?</h3>
              <p>The Z-Score measures how unusual a stock’s move is relative to its recent history. A Z-Score above 2.5 marks a statistically significant deviation, filtering out routine noise.</p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">How often is this page updated?</h3>
              <p>Premarket prices and rankings refresh continuously throughout the pre-market session and are archived after the close, so every trading day has a permanent dated page.</p>
            </div>
          </div>
        </section>

        {/* Internal linking */}
        <nav className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">Explore More</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/gainers">Top Gainers</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/losers">Top Losers</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/heatmap/relative-volume">Relative Volume</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/heatmap">Market Heatmap</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/sectors">Sectors</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/earnings">Earnings Calendar</Link>
            <Link className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" href="/screener">All Stocks</Link>
          </div>
        </nav>
      </div>
    </div>
  );
}

