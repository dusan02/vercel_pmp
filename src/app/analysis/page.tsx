import { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { AnalysisStandalone } from '@/components/home/StandaloneTools';

export const metadata: Metadata = generatePageMetadata({
  title: 'Stock Analysis — Search Any US Stock',
  description: 'Search 1,000+ US stocks for a 6-pillar fundamental profile: valuation, growth, profitability, financial health, quality, and moat. Free, updated daily.',
  path: '/analysis',
  keywords: ['stock analysis', 'fundamental analysis', 'US stock research', 'stock valuation', 'financial health score', 'piotroski f-score', 'altman z-score'],
});

export default function AnalysisSearchPage() {
  return (
    <main className="min-h-screen">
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
      </div>
    </main>
  );
}
