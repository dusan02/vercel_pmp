import Link from 'next/link';
import { FileText } from 'lucide-react';

type PageKind = 'analysis' | 'valuation' | 'financials' | 'premarket';

const ROUTES: { kind: PageKind; label: string; href: (s: string) => string }[] = [
  { kind: 'analysis', label: 'Analysis', href: (s) => `/analysis/${s}` },
  { kind: 'valuation', label: 'Valuation history', href: (s) => `/analysis/${s}#price-chart` },
  { kind: 'financials', label: 'Financials', href: (s) => `/analysis/${s}#financial-charts` },
  { kind: 'premarket', label: 'Move history', href: (s) => `/premarket/${s}` },
];

/**
 * "Explore this stock" strip — cross-links between the unified /analysis/[ticker]
 * view (with valuation & financials anchors) and /premarket/[ticker].
 */
export function ExploreStockNav({
  ticker,
  current,
  showStockCv = true,
}: {
  ticker: string;
  current: PageKind;
  showStockCv?: boolean;
}) {
  const others = ROUTES.filter((r) =>
    current === 'analysis' ? r.kind === 'premarket' : r.kind !== current
  );
  return (
    <nav aria-label={`Explore ${ticker}`} className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-gray-500 dark:text-gray-400 font-medium mr-1">Explore {ticker}:</span>
      {others.map((r) => (
        <Link
          key={r.kind}
          href={r.href(ticker)}
          className="px-3 py-1 rounded-full border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-blue-300 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
        >
          {r.label}
        </Link>
      ))}
      {showStockCv && (
        <a
          href={`https://stockcv.com/${ticker}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:border-indigo-300 font-medium transition-colors"
          title={`Check Company CV on StockCV`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Company CV ↗</span>
        </a>
      )}
    </nav>
  );
}
