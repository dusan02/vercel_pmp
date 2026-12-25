import type { Metadata } from 'next';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { StandaloneHeader } from '@/components/StandaloneHeader';
import CompanyLogo from '@/components/CompanyLogo';
import { formatSectorName } from '@/lib/utils/format';

export const dynamic = 'force-dynamic';

const baseUrl = 'https://premarketprice.com';

export const metadata: Metadata = generatePageMetadata({
  title: 'Biggest Single-Day Stock Moves — Official Close Leaderboard',
  description:
    'The largest single-session stock moves measured by official regular-session closes (no after-hours noise). Citable leaderboard of the biggest daily gainers and losers.',
  path: '/biggest-movers',
  noIndex: true,
});

type LeaderboardRow = {
  symbol: string;
  name: string | null;
  sector: string | null;
  date: string;
  previousClose: number;
  regularClose: number;
  changePct: number;
};

async function getLeaderboard(dir: string): Promise<{ rows: LeaderboardRow[]; since: string | null }> {
  // Official closes only: previousClose -> regularClose, both stored on the
  // DailyRef row at write time (post-close ingest). Min $5 prior close to
  // keep penny-stock noise out of the leaderboard. ORDER BY comes from a
  // static fragment per tab — tagged templates can't take dynamic direction.
  const orderFrag =
    dir === 'gainers' ? Prisma.sql`ORDER BY changePct DESC`
    : dir === 'losers' ? Prisma.sql`ORDER BY changePct ASC`
    : Prisma.sql`ORDER BY ABS(r.regularClose / r.previousClose - 1.0) DESC`;
  const rows = await prisma.$queryRaw<Array<{
    symbol: string;
    name: string | null;
    sector: string | null;
    date: Date;
    previousClose: number;
    regularClose: number;
    changePct: number;
  }>>`
    SELECT r.symbol, t.name, t.sector, r.date, r.previousClose, r.regularClose,
           (r.regularClose / r.previousClose - 1.0) * 100.0 AS changePct
    FROM DailyRef r
    JOIN Ticker t ON t.symbol = r.symbol
    WHERE r.regularClose > 0
      AND r.previousClose >= 5
      AND t.assetType = 'STOCK'
      AND (r.regularClose / r.previousClose - 1.0) > -0.78
      AND (r.regularClose / r.previousClose - 1.0) < 2.0
    ${orderFrag}
    LIMIT 60
  `;
  const first = await prisma.dailyRef.findFirst({
    where: { regularClose: { gt: 0 }, previousClose: { gt: 0 } },
    orderBy: { date: 'asc' },
    select: { date: true },
  });
  return {
    rows: rows.map((r) => ({
      ...r,
      date: new Date(r.date).toISOString().split('T')[0]!,
    })),
    since: first ? new Date(first.date).toISOString().split('T')[0]! : null,
  };
}

export default async function BiggestMoversPage({
  searchParams,
}: {
  searchParams: Promise<{ dir?: string }>;
}) {
  const { dir = 'all' } = await searchParams;
  const safeDir = ['gainers', 'losers'].includes(dir) ? dir : 'all';
  const { rows, since } = await getLeaderboard(safeDir);

  const tabs = [
    { id: 'all', label: 'Biggest moves' },
    { id: 'gainers', label: 'Gainers only' },
    { id: 'losers', label: 'Losers only' },
  ] as const;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <StandaloneHeader />
      <main className="max-w-5xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10">
        <h1 className="text-2xl sm:text-4xl font-extrabold text-gray-900 dark:text-white mb-2.5">
          Biggest Single-Day Stock Moves
        </h1>
        <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300 mb-1">
          Largest close-to-close moves by <strong>official regular-session closes</strong> — no
          after-hours or pre-market spikes counted.
          {since && <> Coverage since {new Date(since + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.</>}
        </p>
        <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mb-5">
          Individual equities with a prior close ≥ $5 (ETFs and unadjusted split artifacts excluded).
          Data refreshes daily after the official close.
        </p>

        <div className="flex flex-wrap gap-2 mb-5">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={`/biggest-movers?dir=${t.id}`}
              className={`rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                safeDir === t.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:border-blue-400'
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>

        <div className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-gray-100 dark:border-gray-700 text-left text-[11px] sm:text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <th className="px-2 sm:px-4 py-3 w-7 sm:w-10">#</th>
                <th className="px-2 sm:px-4 py-3">Stock</th>
                <th className="px-4 py-3 hidden sm:table-cell">Sector</th>
                <th className="px-2 sm:px-4 py-3 whitespace-nowrap">Date</th>
                <th className="px-2 sm:px-4 py-3 text-right whitespace-nowrap">Close</th>
                <th className="px-2.5 sm:px-4 py-3 text-right whitespace-nowrap">Move</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
              {rows.map((r, i) => {
                const up = r.changePct >= 0;
                return (
                  <tr key={`${r.symbol}-${r.date}`} className="hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-2 sm:px-4 py-2.5 text-gray-400 tabular-nums">{i + 1}</td>
                    <td className="px-2 sm:px-4 py-2.5">
                      <Link href={`/analysis/${r.symbol}`} className="group flex items-center gap-2">
                        <CompanyLogo ticker={r.symbol} size={22} className="shrink-0" />
                        <span className="font-bold text-blue-600 dark:text-blue-400 group-hover:underline whitespace-nowrap">
                          {r.symbol}
                        </span>
                        <span className="hidden md:inline text-gray-500 dark:text-gray-400 truncate max-w-[220px]">
                          {r.name}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 hidden sm:table-cell text-gray-500 dark:text-gray-400">
                      {r.sector ? formatSectorName(r.sector) : '—'}
                    </td>
                    <td className="px-2 sm:px-4 py-2.5 text-gray-600 dark:text-gray-300 tabular-nums whitespace-nowrap">
                      {new Date(r.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </td>
                    <td className="px-2 sm:px-4 py-2.5 text-right text-gray-600 dark:text-gray-300 tabular-nums whitespace-nowrap">
                      ${r.regularClose.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td
                      className={`px-2.5 sm:px-4 py-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                        up ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {up ? '+' : ''}{r.changePct.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {rows.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-gray-500">No data yet.</p>
          )}
        </div>

        <p className="mt-6 text-xs text-gray-400 dark:text-gray-500">
          Methodology: move = official regular-session close vs. previous official close, per exchange
          records. Pre-market and after-hours prints are never counted. Free to cite — link attribution
          to premarketprice.com appreciated.
        </p>

        {/* JSON-LD ItemList — makes the leaderboard machine-readable/citable */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'ItemList',
              name: 'Biggest Single-Day Stock Moves',
              description:
                'Largest close-to-close stock moves measured by official regular-session closes.',
              url: `${baseUrl}/biggest-movers`,
              itemListElement: rows.slice(0, 25).map((r, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                name: `${r.symbol} ${r.changePct >= 0 ? '+' : ''}${r.changePct.toFixed(1)}% on ${r.date}`,
                url: `${baseUrl}/analysis/${r.symbol}`,
              })),
            }),
          }}
        />
      </main>
    </div>
  );
}
