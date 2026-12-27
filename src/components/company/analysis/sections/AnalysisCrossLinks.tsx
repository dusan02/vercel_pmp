import Link from 'next/link';
import ShareButtons from '@/components/ShareButtons';
import { buildCompareSlug } from '@/lib/seo/comparePairs';
import { shortCompanyName } from '@/lib/analysis/marketProfileMath';
import type { RelatedOpportunities as RelatedOpportunitiesData } from '@/lib/analysis/relatedOpportunities';
import { RelatedTickerLink } from './RelatedTickerLink';

interface AnalysisCrossLinksProps {
  ticker: string;
  companyName: string;
  description: string | null | undefined;
  peers?: string[];
  showStockCv?: boolean;
  /** Optional related tickers & sector groups folded into one compact Explore strip */
  related?: RelatedOpportunitiesData | null;
}

/**
 * Compact Compare, Explore & Share footer strip.
 * Replaces bulky duplicate 4-card "Deep-Dive Reports" + standalone "Related opportunities"
 * boxes while keeping every crawlable internal link (/compare/*, /premarket/*, /sectors/*,
 * /premarket-movers, related tickers) intact for SSR SEO.
 */
export function AnalysisCrossLinks({
  ticker,
  companyName,
  description,
  peers = [],
  showStockCv = true,
  related = null,
}: AnalysisCrossLinksProps) {
  const tickerUp = ticker.toUpperCase();
  const cleanName = shortCompanyName(tickerUp, companyName) ?? companyName;
  const comparePeers = peers
    .map((p) => p.trim().toUpperCase())
    .filter((p) => p && p !== tickerUp)
    .slice(0, 4);

  return (
    <section
      className="mb-6 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-3"
      aria-label="Compare, explore related stocks and share"
    >
      {/* Row 1: Compare chips + Share */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mr-1">
            Compare {tickerUp}
          </span>
          {comparePeers.map((peer) => (
            <Link
              key={peer}
              href={`/compare/${buildCompareSlug(tickerUp, peer)}`}
              className="text-xs font-semibold px-2.5 py-1 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 text-gray-700 dark:text-gray-200 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              vs {peer}
            </Link>
          ))}
          <Link
            href={`/premarket/${tickerUp}`}
            className="text-xs font-medium px-2.5 py-1 rounded-md border border-gray-200/80 dark:border-gray-700/80 text-gray-600 dark:text-gray-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            Premarket →
          </Link>
          {showStockCv && (
            <a
              href={`https://stockcv.com/${tickerUp}`}
              rel="noopener"
              className="text-xs font-medium px-2.5 py-1 rounded-md border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 transition-colors"
            >
              Stock CV ↗
            </a>
          )}
        </div>

        <ShareButtons
          url={`https://premarketprice.com/analysis/${tickerUp}`}
          title={`${cleanName} (${tickerUp}) Stock Analysis | PreMarketPrice`}
          description={description?.slice(0, 100)}
        />
      </div>

      {/* Row 2: Compact related stocks & sector exploration strip (all crawlable <a href> links) */}
      {related && related.groups.length > 0 && (
        <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800 space-y-2">
          {related.groups.map((g) => (
            <div key={g.key} className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500 mr-1">
                {g.label}:
              </span>
              {g.items.map((s) => (
                <RelatedTickerLink
                  key={s.symbol}
                  symbol={s.symbol}
                  name={s.name}
                  changePct={s.changePct}
                  badge={s.badge}
                  from={tickerUp}
                />
              ))}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <Link
              href="/premarket-movers"
              className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              All movers today →
            </Link>
            {related.sector && related.sector !== 'ETF' && (
              <>
                <span className="text-gray-300 dark:text-gray-700">·</span>
                <Link
                  href={`/sectors/${encodeURIComponent(related.sector)}`}
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {related.sector} sector overview →
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
