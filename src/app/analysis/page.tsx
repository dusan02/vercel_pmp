import { Metadata } from 'next';
import { prisma } from '@/lib/db/prisma';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { AnalysisStandalone } from '@/components/home/StandaloneTools';
import { TOP_ANALYSIS_TILES } from '@/lib/analysis/topAnalysisTiles';

// Render live against DB so the 24 top-company PMP Score badges are populated immediately
// (CI builds have no DB, so build-time static prerender baked empty score badges).
// A 5-minute in-memory TTL cache below avoids a SQLite roundtrip on every tab switch.
export const dynamic = 'force-dynamic';

const SCORE_CACHE_TTL_MS = 5 * 60_000;
let cachedTopScores: { data: Record<string, number>; expiresAt: number } | null = null;

async function getTopAnalysisScores(): Promise<Record<string, number>> {
  const now = Date.now();
  if (cachedTopScores && cachedTopScores.expiresAt > now) {
    return cachedTopScores.data;
  }

  const symbols = TOP_ANALYSIS_TILES.map((t) => t.symbol);
  const scoreMap: Record<string, number> = {};
  try {
    const rows = await prisma.analysisCache.findMany({
      where: { symbol: { in: symbols }, overallScore: { not: null } },
      select: { symbol: true, overallScore: true },
    });
    for (const r of rows) {
      if (r.overallScore != null) scoreMap[r.symbol] = Math.round(r.overallScore);
    }
    if (Object.keys(scoreMap).length > 0) {
      cachedTopScores = { data: scoreMap, expiresAt: now + SCORE_CACHE_TTL_MS };
    }
  } catch {
    // Graceful fallback during DB-less CI builds
  }
  return scoreMap;
}

export const metadata: Metadata = generatePageMetadata({
  title: 'Stock Analysis — Search Any US Stock',
  description: 'Search 1,000+ US stocks for a 6-pillar fundamental profile: valuation, growth, profitability, financial health, quality, and moat. Free, updated daily.',
  path: '/analysis',
  keywords: ['stock analysis', 'fundamental analysis', 'US stock research', 'stock valuation', 'financial health score', 'piotroski f-score', 'altman z-score'],
});

export default async function AnalysisSearchPage() {
  const scoreMap = await getTopAnalysisScores();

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
        <AnalysisStandalone initialScores={scoreMap} />
      </div>
    </main>
  );
}
