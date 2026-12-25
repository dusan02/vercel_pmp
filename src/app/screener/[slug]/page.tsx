import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { getLeaderboard, getLeaderboardRows, getEwLeaderboardRows, LEADERBOARDS } from '@/lib/seo/leaderboards';
import { formatPrice, formatPercent } from '@/lib/utils/heatmapFormat';
import { formatSectorName, formatMarketCapUsd } from '@/lib/utils/format';
import { toJsonLd } from '@/lib/seo/jsonLd';
import { StandaloneHeader } from '@/components/StandaloneHeader';

export const revalidate = 3600; // 1 hour — underlying data refreshes daily anyway

// An EMPTY generateStaticParams makes this dynamic route ISR-eligible in
// Next 15/16 — without it the page stream-renders on EVERY request (no-store,
// absent from the ISR manifest). [] prerenders nothing at build; params
// render on demand and are ISR-cached for `revalidate` seconds.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const def = getLeaderboard(slug);
  if (!def) return {};
  return generatePageMetadata({
    title: def.title,
    description: def.description,
    path: `/screener/${def.slug}`,
    keywords: def.keywords,
  });
}

export default async function LeaderboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const def = getLeaderboard(slug);
  if (!def) notFound();

  const isEw = def.source === 'ewScore';
  const rows = isEw ? [] : await getLeaderboardRows(def, 50);
  const ewRows = isEw ? await getEwLeaderboardRows(50) : [];
  const listRows = isEw ? ewRows : rows;
  const baseUrl = 'https://premarketprice.com';

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: def.h1,
    numberOfItems: listRows.length,
    itemListElement: listRows.map((r) => ({
      '@type': 'ListItem',
      position: r.rank,
      name: `${r.name} (${r.symbol})`,
      url: `${baseUrl}/analysis/${r.symbol}`,
    })),
  };

  const faqSchema = def.faq.length > 0 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: def.faq.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  } : null;

  const others = LEADERBOARDS.filter((l) => l.slug !== def.slug);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(itemListSchema) }} />
      {faqSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(faqSchema) }} />
      )}

      <div className="min-h-screen bg-white dark:bg-slate-900">
        <StandaloneHeader />
        <div className="container mx-auto py-6 sm:py-8 px-4">
          {/* Breadcrumb */}
          <nav className="text-sm text-slate-500 dark:text-slate-400 mb-4" aria-label="Breadcrumb">
            <Link href="/" className="hover:underline">Home</Link>
            {' / '}
            <Link href="/screener" className="hover:underline">Stock Screener</Link>
            {' / '}
            <span className="text-slate-700 dark:text-slate-300">{def.h1}</span>
          </nav>

          <div className="mb-6">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{def.h1}</h1>
            <div className="mt-3 space-y-2 max-w-3xl">
              {def.intro.map((p, i) => (
                <p key={i} className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">{p}</p>
              ))}
            </div>
            <Link
              href={def.screenerParams ? `/screener?${def.screenerParams}` : '/screener'}
              className="inline-flex items-center gap-1.5 mt-3.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              Open in interactive screener →
            </Link>
          </div>

          {isEw && (() => {
            const asOfDate = ewRows[0]?.asOfDate ? new Date(ewRows[0].asOfDate) : null;
            const asOfStr = asOfDate ? asOfDate.toISOString().slice(0, 10) : null;
            const ageDays = asOfDate ? Math.floor((Date.now() - asOfDate.getTime()) / 86_400_000) : null;
            const isStale = ageDays != null && ageDays > 14;
            return (
              <div className="mb-4 rounded-lg border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 max-w-3xl">
                <strong>Current-data score — V5-B methodology.</strong> Scores are
                normalized to a <strong>0–100 scale</strong> across the 3 active
                pillars (Fundamentals, Momentum, Quality; raw max{' '}
                {ewRows[0]?.maxPossible ? Math.round(ewRows[0].maxPossible) : 65} pts).
                The earnings pillar is <strong>BLOCKED</strong> pending verified
                point-in-time consensus data and is excluded from the denominator
                rather than counted as zero.
                {asOfStr && (
                  <span className="block mt-1">
                    Snapshot date: <strong>{asOfStr}</strong>
                    {isStale && (
                      <span className="ml-1.5 font-semibold text-amber-900 dark:text-amber-200">
                        (historical batch — {ageDays} days old; awaiting next quant export)
                      </span>
                    )}
                  </span>
                )}
              </div>
            );
          })()}

          {/* Leaderboard table — fully server-rendered for crawlers */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 text-left text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-2 sm:px-3 py-2 w-8 sm:w-10">#</th>
                  <th className="px-2 sm:px-3 py-2">Company</th>
                  <th className="px-3 py-2 hidden md:table-cell">Sector</th>
                  <th className="px-2 sm:px-3 py-2 text-right">Price</th>
                  <th className="px-3 py-2 text-right hidden sm:table-cell">Day %</th>
                  <th className="px-3 py-2 text-right hidden sm:table-cell">Mkt Cap</th>
                  <th className="px-2.5 sm:px-3 py-2 text-right font-bold">{def.metricLabel}</th>
                  {isEw && (
                    <>
                      <th className="px-3 py-2 text-right hidden lg:table-cell">Fund.</th>
                      <th className="px-3 py-2 text-right hidden lg:table-cell">Mom.</th>
                      <th className="px-3 py-2 text-right hidden lg:table-cell">Qual.</th>
                      <th className="px-3 py-2 text-right">Earnings</th>
                    </>
                  )}
                </tr>
              </thead>
              {isEw ? (
                <tbody>
                  {ewRows.length === 0 && (
                    <tr>
                      <td colSpan={11} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">
                        No Early Winners scores imported yet — the next batch import will populate this table.
                      </td>
                    </tr>
                  )}
                  {ewRows.map((r) => (
                    <tr
                      key={r.symbol}
                      className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-3 py-2 text-slate-400">{r.rank}</td>
                      <td className="px-3 py-2">
                        <Link href={`/analysis/${r.symbol}`} className="group">
                          <span className="font-semibold text-blue-600 dark:text-blue-400 group-hover:underline">
                            {r.symbol}
                          </span>
                          <span className="ml-2 text-slate-500 dark:text-slate-400 text-xs hidden sm:inline">
                            {r.name}
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-2 hidden md:table-cell text-slate-500 dark:text-slate-400 text-xs">
                        {r.sector ? formatSectorName(r.sector) : '—'}
                      </td>
                      <td className="px-2 sm:px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {r.price != null ? formatPrice(r.price) : '—'}
                      </td>
                      <td
                        className={`px-3 py-2 text-right tabular-nums hidden sm:table-cell ${
                          (r.changePct ?? 0) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {r.changePct != null ? formatPercent(r.changePct) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right hidden sm:table-cell text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatMarketCapUsd(r.marketCapB)}
                      </td>
                      <td
                        className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-white"
                        title={`Raw V5-B score: ${r.totalScore.toFixed(1)} / ${r.maxPossible.toFixed(0)} active pillar points`}
                      >
                        {r.maxPossible > 0
                          ? ((r.totalScore / r.maxPossible) * 100).toFixed(1)
                          : r.totalScore.toFixed(1)}
                        <span className="block text-[10px] font-normal text-slate-400 dark:text-slate-500">
                          {r.totalScore.toFixed(1)}/{r.maxPossible.toFixed(0)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right hidden lg:table-cell tabular-nums text-slate-600 dark:text-slate-300">
                        {r.fundamentalsScore != null ? r.fundamentalsScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right hidden lg:table-cell tabular-nums text-slate-600 dark:text-slate-300">
                        {r.momentumScore != null ? r.momentumScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right hidden lg:table-cell tabular-nums text-slate-600 dark:text-slate-300">
                        {r.qualityScore != null ? r.qualityScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {r.earningsBlocked ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            Blocked
                          </span>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ) : (
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.symbol}
                    className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-3 py-2 text-slate-400">{r.rank}</td>
                    <td className="px-3 py-2">
                      <Link href={`/analysis/${r.symbol}`} className="group">
                        <span className="font-semibold text-blue-600 dark:text-blue-400 group-hover:underline">
                          {r.symbol}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400 text-xs hidden sm:inline">
                          {r.name}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2 hidden md:table-cell text-slate-500 dark:text-slate-400 text-xs">
                      {r.sector ? formatSectorName(r.sector) : '—'}
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {r.price != null ? formatPrice(r.price) : '—'}
                    </td>
                    <td
                      className={`px-3 py-2 text-right tabular-nums hidden sm:table-cell ${
                        (r.changePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {r.changePct != null ? formatPercent(r.changePct) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right hidden sm:table-cell text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatMarketCapUsd(r.marketCapB)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                      {r.metricValue != null ? def.format(r.metricValue) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              )}
            </table>
          </div>

          {/* FAQ — visible copy + FAQPage schema above */}
          {def.faq.length > 0 && (
            <section className="mt-8 max-w-3xl">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-3">FAQ</h2>
              <div className="space-y-3">
                {def.faq.map((f, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-700 p-4">
                    <h3 className="font-medium text-slate-900 dark:text-white text-sm">{f.q}</h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Related leaderboards */}
          <section className="mt-8">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">More stock screens</h2>
            <div className="flex flex-wrap gap-2 text-sm">
              {others.map((l) => (
                <Link
                  key={l.slug}
                  href={`/screener/${l.slug}`}
                  className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  {l.h1}
                </Link>
              ))}
            </div>
            <div className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              <Link href="/heatmap" className="hover:underline">Market heatmap</Link>
              {' · '}
              <Link href="/screener" className="hover:underline">Full screener</Link>
              {' · '}
              <Link href="/gainers" className="hover:underline">Top gainers</Link>
              {' · '}
              <Link href="/sectors" className="hover:underline">Sectors</Link>
            </div>
          </section>

          <p className="mt-8 text-xs text-slate-400 dark:text-slate-500 max-w-3xl">
            {isEw
              ? 'Scores computed from SEC filings and price data under the frozen V5-B methodology and imported in a daily batch. The earnings pillar is blocked pending verified point-in-time consensus data. Screening signal — not a backtest, not investment advice.'
              : 'Data updated daily from Finnhub fundamentals and SEC filings. Scores are simplified heuristics for screening — not investment advice.'}
          </p>
        </div>
      </div>
    </>
  );
}
