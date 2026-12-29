import type { Metadata } from 'next';
import Link from 'next/link';
import {
  getRealityCheckSnapshot,
  listRealityCheckSnapshots,
  resolveLiveMarketData,
} from '@/lib/realityCheck/loader';
import { RealityCheckClient } from '@/components/realityCheck/RealityCheckClient';

// Server-rendered on demand so live price & Market Cap from PMP DB stay fresh
// (and CI builds without DB safely use snapshot fallback).
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ ticker: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { ticker } = await params;
  const upper = decodeURIComponent(ticker || '').trim().toUpperCase();
  const snap = getRealityCheckSnapshot(upper);

  return {
    title: snap
      ? `${snap.symbol} Valuation Reality Check — FCFF / EV Reverse DCF | PreMarketPrice`
      : 'Valuation Reality Check — Quality Growth FCFF / EV | PreMarketPrice',
    description: snap
      ? `Interactive FCFF / EV Reverse DCF and Bear/Base/Bull valuation reality check for ${snap.companyName} (${snap.symbol}).`
      : 'Quality Growth FCFF / EV valuation reality check for 15 US compounders.',
    // STRICT SEO FREEZE ISOLATION: never index or follow this MVP route
    robots: {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
      },
    },
  };
}

export default async function RealityCheckTickerPage({ params }: PageProps) {
  const { ticker } = await params;
  const upper = decodeURIComponent(ticker || '').trim().toUpperCase();
  const allSnapshots = listRealityCheckSnapshots();
  const allTickers = allSnapshots.map((s) => ({
    symbol: s.symbol,
    companyName: s.companyName,
  }));

  const snapshot = getRealityCheckSnapshot(upper);

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
            <Link href="/" className="text-sm font-extrabold tracking-tight">
              PreMarket<span className="text-slate-500">Price</span>
            </Link>
            <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Valuation Reality Check
            </span>
          </div>
        </header>

        <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {upper ? `${upper} is not in the 15-company MVP yet` : 'Pick a Quality Growth company'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Valuation Reality Check currently covers 15 USD-reporting Quality Growth compounders
                with audited SEC XBRL FCFF inputs. Pick one below (you can request additional tickers
                at the bottom of any page):
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
              {allSnapshots.map((s) => (
                <Link
                  key={s.symbol}
                  href={`/reality-check/${s.symbol}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 px-3 py-3 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors"
                >
                  <div className="font-bold text-sm text-slate-900 dark:text-white">{s.symbol}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {s.companyName}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const liveMarket = await resolveLiveMarketData(snapshot);

  return (
    <RealityCheckClient
      snapshot={snapshot}
      liveMarket={liveMarket}
      allTickers={allTickers}
    />
  );
}
