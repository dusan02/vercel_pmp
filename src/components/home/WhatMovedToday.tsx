'use client';

import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';
import { isMicrocap } from '@/services/movers/liquidity';
import { getSessionDateStr } from '@/lib/utils/timeUtils';

interface MoverData {
  symbol: string;
  name?: string;
  logoUrl?: string | null;
  price?: number;
  changePct?: number;
  lastPrice?: number;
  lastChangePct?: number;
  lastVolume?: number | null;
  marketCap?: number;
}

interface WhatMovedTodayProps {
  movers: MoverData[] | undefined;
  eligibleTickers: Set<string>;
}

/**
 * Server-rendered "What moved today" section for the homepage.
 * Shows top 5 liquid gainers and losers from SSR-fetched movers data.
 * Visible immediately on page load — improves dwell time and gives
 * Google substantial text content above the fold.
 */
export function WhatMovedToday({ movers, eligibleTickers }: WhatMovedTodayProps) {
  if (!movers || movers.length === 0) return null;

  // Filter out microcap / penny-stock noise, matching /premarket-movers
  const valid = movers.filter((m) => {
    const pct = m.lastChangePct ?? m.changePct;
    return pct != null && m.symbol && !isMicrocap(m);
  });

  const gainers = valid
    .filter((m) => (m.lastChangePct ?? m.changePct ?? 0) > 0)
    .sort((a, b) => (b.lastChangePct ?? b.changePct ?? 0) - (a.lastChangePct ?? a.changePct ?? 0))
    .slice(0, 5);

  const losers = valid
    .filter((m) => (m.lastChangePct ?? m.changePct ?? 0) < 0)
    .sort((a, b) => (a.lastChangePct ?? a.changePct ?? 0) - (b.lastChangePct ?? b.changePct ?? 0))
    .slice(0, 5);

  if (gainers.length === 0 && losers.length === 0) return null;

  const sessionDateStr = getSessionDateStr();
  const sessionDate = new Date(sessionDateStr + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <section className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">
              What Moved Today
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Biggest movers — {sessionDate} session
            </p>
          </div>
          <a
            href="/premarket-movers"
            onClick={(e) => {
              // In-app tab switch — the middleware 301s /?tab=movers to
              // /premarket-movers, so a plain href would leave the page.
              e.preventDefault();
              window.dispatchEvent(new CustomEvent('mobile-nav-change', { detail: 'movers' }));
            }}
            className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            All movers →
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Gainers */}
          {gainers.length > 0 && (
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-4">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-green-500"></span>
                Top Gainers
              </h3>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {gainers.map((m) => (
                  <MoverRow key={m.symbol} mover={m} eligible={eligibleTickers} positive />
                ))}
              </div>
            </div>
          )}

          {/* Losers */}
          {losers.length > 0 && (
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-4">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500"></span>
                Top Losers
              </h3>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {losers.map((m) => (
                  <MoverRow key={m.symbol} mover={m} eligible={eligibleTickers} positive={false} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function MoverRow({ mover, eligible, positive }: { mover: MoverData; eligible: Set<string>; positive: boolean }) {
  const symbol = mover.symbol;
  const name = mover.name || symbol;
  const changePct = mover.changePct ?? mover.lastChangePct ?? 0;
  const price = mover.price ?? mover.lastPrice;
  const isEligible = eligible.has(symbol);

  const content = (
    <div className="flex items-center justify-between py-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <CompanyLogo ticker={symbol} logoUrl={mover.logoUrl} size={26} />
        <div className="min-w-0">
          <span className="font-bold text-gray-900 dark:text-white text-sm">{symbol}</span>
          <span className="text-xs text-gray-500 dark:text-gray-400 truncate hidden sm:block">{name}</span>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {price != null && (
          <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">${price.toFixed(2)}</span>
        )}
        <span className={`text-sm font-semibold tabular-nums ${positive ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
          {positive ? '+' : ''}{changePct.toFixed(2)}%
        </span>
      </div>
    </div>
  );

  if (isEligible) {
    return (
      <Link href={`/analysis/${symbol}`} className="block hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-lg px-2 -mx-2 transition-colors">
        {content}
      </Link>
    );
  }
  return <div className="px-2 -mx-2">{content}</div>;
}
