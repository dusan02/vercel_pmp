import { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { AnalysisStandalone } from '@/components/home/StandaloneTools';
import { StandaloneHeader } from '@/components/StandaloneHeader';

export const metadata: Metadata = generatePageMetadata({
  title: 'Stock Analysis — Search Any US Stock',
  description: 'Search 1,000+ US stocks for a 6-pillar fundamental profile: valuation, growth, profitability, financial health, quality, and moat. Free, updated daily.',
  path: '/analysis',
  keywords: ['stock analysis', 'fundamental analysis', 'US stock research', 'stock valuation', 'financial health score', 'piotroski f-score', 'altman z-score'],
});

const POPULAR_TICKERS = [
  { symbol: 'NVDA', name: 'NVIDIA' },
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'MSFT', name: 'Microsoft' },
  { symbol: 'AMZN', name: 'Amazon' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'META', name: 'Meta Platforms' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'AVGO', name: 'Broadcom' },
  { symbol: 'LLY', name: 'Eli Lilly' },
  { symbol: 'JPM', name: 'JPMorgan Chase' },
  { symbol: 'V', name: 'Visa' },
  { symbol: 'WMT', name: 'Walmart' },
  { symbol: 'NFLX', name: 'Netflix' },
  { symbol: 'AMD', name: 'AMD' },
  { symbol: 'COST', name: 'Costco' },
  { symbol: 'PLTR', name: 'Palantir' },
];

export default function AnalysisSearchPage() {
  return (
    <main className="min-h-screen">
      <StandaloneHeader />
      <div className="mx-auto max-w-screen-2xl px-3 sm:px-6 py-4 lg:py-6">
        <div className="mb-4">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            US Stock Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Search any US-listed company for live pre-market prices, 6-pillar fundamental scores, 10-year valuation multiples, and SEC financials.
          </p>
        </div>
        <AnalysisStandalone />
        <section aria-label="Popular stock analyses" className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-3">
            Popular Stock Analyses
          </h2>
          <div className="flex flex-wrap gap-2">
            {POPULAR_TICKERS.map((t) => (
              <Link
                key={t.symbol}
                href={`/analysis/${t.symbol}`}
                prefetch={false}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                <span className="font-bold">{t.symbol}</span>
                <span className="text-slate-500 dark:text-slate-400">{t.name}</span>
              </Link>
            ))}
            <Link
              href="/stocks"
              prefetch={false}
              className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Browse all US stocks →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
