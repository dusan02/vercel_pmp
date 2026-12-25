import Link from 'next/link';
import type { EarningsSSRRow } from '@/lib/seo/earningsSSR';
import type { FinancialStatement } from '../types';
import type { PriceTargetData, RecommendationData } from './AnalystConsensusSection';
import { filterStatementsByViewMode } from '@/lib/utils/chartUtils';

/** A recent row is only worth rendering if it carries at least one real number. */
function hasUsefulData(e: EarningsSSRRow): boolean {
  return (
    e.epsActual != null ||
    e.revenueActual != null ||
    e.epsEstimate != null ||
    e.revenueEstimate != null ||
    e.epsSurprisePercent != null
  );
}

/** Small centered bar visualizing EPS surprise (± scale, capped at ±25%). */
function SurpriseBar({ surprise }: { surprise: number }) {
  // Negative zero must not render as a green "+0.0%"
  const positive = surprise > 0 || (surprise === 0 && !Object.is(surprise, -0));
  const capped = Math.max(-25, Math.min(25, surprise));
  const halfWidth = (Math.abs(capped) / 25) * 50; // % of the bar width from center

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative hidden xl:block w-12 h-2 rounded bg-gray-100 dark:bg-gray-700/50 overflow-hidden flex-shrink-0">
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-gray-300 dark:bg-gray-600" />
        <div
          className={`absolute top-0 bottom-0 ${positive ? 'left-1/2 bg-emerald-500 rounded-r' : 'right-1/2 bg-rose-500 rounded-l'}`}
          style={{ width: `${halfWidth}%` }}
        />
      </div>
      <span className={`text-xs font-semibold tabular-nums ${positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
        {positive ? '+' : ''}
        {surprise.toFixed(1)}%
      </span>
    </div>
  );
}

interface ForwardOutlook {
  forwardEps?: number | null;
  forwardPe?: number | null;
  forwardImpliedGrowth?: number | null;
  currentPrice?: number | null;
  priceTarget?: PriceTargetData | null;
  recommendation?: RecommendationData | null;
}

interface EarningsSectionProps {
  upcoming: EarningsSSRRow[];
  recent: EarningsSSRRow[];
  /** Optional quarterly FinancialStatement rows to fill multi-quarter history when EarningsCalendar has <6 rows */
  quarterlyStatements?: FinancialStatement[] | null;
  /** Optional forward EPS / P/E / Analyst consensus outlook */
  forwardOutlook?: ForwardOutlook | null;
  embedded?: boolean;
}

export function EarningsSection({
  upcoming,
  recent,
  quarterlyStatements,
  forwardOutlook,
  embedded = false,
}: EarningsSectionProps) {
  const calendarRecent = recent.filter(hasUsefulData);

  // Augment sparse EarningsCalendar history with de-cumulated standalone
  // quarterly SEC filing actuals (never raw 6M/9M YTD cumulative rows) so
  // every stock displays an accurate 6-8 quarter earnings track record.
  const usefulRecent: EarningsSSRRow[] = [...calendarRecent];
  if (usefulRecent.length < 6 && quarterlyStatements && quarterlyStatements.length > 0) {
    const existingDates = new Set(usefulRecent.map((r) => r.date.slice(0, 7))); // YYYY-MM dedupe
    const discreteQuarters = filterStatementsByViewMode(quarterlyStatements, 'quarterly');
    const qRows = discreteQuarters
      .filter((s) => s.revenue != null || s.netIncome != null)
      .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime());

    for (const q of qRows) {
      if (usefulRecent.length >= 8) break;
      const isoDate = new Date(q.endDate).toISOString().slice(0, 10);
      const ym = isoDate.slice(0, 7);
      // Skip if we already have an EarningsCalendar row within ~45 days
      const tooClose = usefulRecent.some((r) => {
        const diff = Math.abs(new Date(r.date).getTime() - new Date(isoDate).getTime());
        return diff < 45 * 86_400_000;
      });
      if (existingDates.has(ym) || tooClose) continue;
      existingDates.add(ym);

      const epsAct =
        q.netIncome != null && q.sharesOutstanding != null && q.sharesOutstanding > 0
          ? q.netIncome / q.sharesOutstanding
          : null;
      usefulRecent.push({
        ticker: q.symbol,
        companyName: q.symbol,
        date: isoDate,
        time: 'sec',
        epsEstimate: null,
        epsActual: epsAct,
        revenueEstimate: null,
        revenueActual: q.revenue ?? null,
        epsSurprisePercent: null,
        revenueSurprisePercent: null,
        marketCap: null,
        percentChange: null,
        hasReported: true,
        price: null,
        priceChangePct: null,
        marketCapDiff: null,
        sector: null,
        stdDev20d: null,
        earningsDayMovePct: null,
        overallScore: null,
        valuationScore: null,
        growthScore: null,
        profitabilityScore: null,
        healthScore: null,
        qualityScore: null,
        ewScore: null,
        ewMaxPossible: null,
      });
    }
  }

  const rec = forwardOutlook?.recommendation ?? null;
  const rStrongBuy = rec?.strongBuy ?? 0;
  const rBuy = rec?.buy ?? 0;
  const rHold = rec?.hold ?? 0;
  const rSell = rec?.sell ?? 0;
  const rStrongSell = rec?.strongSell ?? 0;
  const recTotal = rStrongBuy + rBuy + rHold + rSell + rStrongSell;
  const pt = forwardOutlook?.priceTarget ?? null;
  const ptMean = pt?.targetMean ?? pt?.targetMedian ?? null;
  const ptUpside =
    ptMean != null && forwardOutlook?.currentPrice != null && forwardOutlook.currentPrice > 0
      ? ((ptMean - forwardOutlook.currentPrice) / forwardOutlook.currentPrice) * 100
      : null;
  const hasOutlook =
    forwardOutlook?.forwardEps != null ||
    forwardOutlook?.forwardPe != null ||
    ptMean != null ||
    recTotal > 0;

  if (upcoming.length === 0 && usefulRecent.length === 0 && !hasOutlook) return null;

  const formatEpsShort = (v: number | null) => (v == null ? '—' : `$${v.toFixed(2)}`);
  const formatRevShort = (v: number | null) => {
    if (v == null) return '—';
    if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    return `$${v.toFixed(0)}`;
  };
  const timeLabel = (t: string) =>
    t === 'bmo' ? 'Pre-Mkt' : t === 'amc' ? 'After-Hrs' : t === 'sec' ? 'SEC 10-Q' : 'TBD';
  const formatDateShort = (d: string) => {
    // Handle both 'YYYY-MM-DD' and full ISO strings safely
    const date = d.length === 10 ? new Date(d + 'T12:00:00Z') : new Date(d);
    if (isNaN(date.getTime())) return d;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const formatDateCompact = (d: string) => {
    const date = d.length === 10 ? new Date(d + 'T12:00:00Z') : new Date(d);
    if (isNaN(date.getTime())) return d;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
  };

  return (
    <div className={`${embedded ? '' : 'mb-6 '}bg-white dark:bg-gray-900 rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.03)] border border-gray-200/80 dark:border-gray-800 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Earnings &amp; Forward Outlook</h2>
        <Link href="/earnings" className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
          View earnings calendar →
        </Link>
      </div>

      {hasOutlook && (
        <div className="mb-4 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            {forwardOutlook?.forwardEps != null && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">Fwd EPS (NTM)</div>
                <div className="font-semibold tabular-nums text-gray-900 dark:text-white mt-0.5">
                  ${forwardOutlook.forwardEps.toFixed(2)}
                </div>
              </div>
            )}
            {forwardOutlook?.forwardPe != null && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">Forward P/E</div>
                <div className="font-semibold tabular-nums text-gray-900 dark:text-white mt-0.5">
                  {forwardOutlook.forwardPe.toFixed(1)}×
                </div>
              </div>
            )}
            {forwardOutlook?.forwardImpliedGrowth != null && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">Implied 1Y EPS</div>
                <div
                  className={`font-semibold tabular-nums mt-0.5 ${
                    forwardOutlook.forwardImpliedGrowth >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {forwardOutlook.forwardImpliedGrowth >= 0 ? '+' : ''}
                  {forwardOutlook.forwardImpliedGrowth.toFixed(1)}%
                </div>
              </div>
            )}
            {ptMean != null && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400">12M Target</div>
                <div className="font-semibold tabular-nums text-gray-900 dark:text-white mt-0.5">
                  ${ptMean.toFixed(2)}
                  {ptUpside != null && (
                    <span className={`ml-1 text-[11px] ${ptUpside >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      ({ptUpside >= 0 ? '+' : ''}{ptUpside.toFixed(0)}%)
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {rec && recTotal > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                <span className="font-medium text-gray-700 dark:text-gray-300">
                  Analyst Consensus ({recTotal} analysts)
                </span>
                <span className="tabular-nums">
                  Buy {rStrongBuy + rBuy} · Hold {rHold} · Sell {rSell + rStrongSell}
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                {rStrongBuy > 0 && (
                  <div className="bg-emerald-600" style={{ width: `${(rStrongBuy / recTotal) * 100}%` }} title={`Strong Buy: ${rStrongBuy}`} />
                )}
                {rBuy > 0 && (
                  <div className="bg-emerald-400" style={{ width: `${(rBuy / recTotal) * 100}%` }} title={`Buy: ${rBuy}`} />
                )}
                {rHold > 0 && (
                  <div className="bg-amber-400" style={{ width: `${(rHold / recTotal) * 100}%` }} title={`Hold: ${rHold}`} />
                )}
                {rSell > 0 && (
                  <div className="bg-rose-400" style={{ width: `${(rSell / recTotal) * 100}%` }} title={`Sell: ${rSell}`} />
                )}
                {rStrongSell > 0 && (
                  <div className="bg-rose-600" style={{ width: `${(rStrongSell / recTotal) * 100}%` }} title={`Strong Sell: ${rStrongSell}`} />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Next Earnings</h3>
          <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700/80">
            <table className="pmp-clean-table w-full text-xs sm:text-sm">
              <thead className="bg-gray-50/90 dark:bg-gray-900/60 text-left text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700 whitespace-nowrap">
                <tr>
                  <th scope="col" className="px-2 sm:px-3 py-2 font-medium">Date</th>
                  <th scope="col" className="px-2 sm:px-3 py-2 font-medium">Time</th>
                  <th scope="col" className="px-2 sm:px-3 py-2 font-medium text-right">EPS Est.</th>
                  <th scope="col" className="px-2 sm:px-3 py-2 font-medium text-right">Rev Est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
                {upcoming.map((e) => (
                  <tr key={`${e.date}-${e.time}`} className="hover:bg-gray-50/60 dark:hover:bg-gray-700/20">
                    <td className="px-2 sm:px-3 py-2 tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">{formatDateShort(e.date)}</td>
                    <td className="px-2 sm:px-3 py-2 whitespace-nowrap text-gray-700 dark:text-gray-300">{timeLabel(e.time)}</td>
                    <td className="px-2 sm:px-3 py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatEpsShort(e.epsEstimate)}</td>
                    <td className="px-2 sm:px-3 py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatRevShort(e.revenueEstimate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {usefulRecent.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Recent Earnings Results</h3>
          <div className="relative rounded-xl border border-gray-100 dark:border-gray-700/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="pmp-clean-table w-full text-[11px] sm:text-xs">
                <thead className="bg-gray-50/90 dark:bg-gray-900/60 text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700 whitespace-nowrap">
                  <tr>
                    <th scope="col" className="px-1 sm:px-2 py-2 font-medium">Date</th>
                    <th scope="col" className="hidden sm:table-cell px-1.5 sm:px-2 py-2 font-medium">Time</th>
                    <th scope="col" className="px-1 sm:px-2 py-2 font-medium text-right">EPS Est.</th>
                    <th scope="col" className="px-1 sm:px-2 py-2 font-medium text-right">
                      <span className="2xl:hidden">EPS Act.</span>
                      <span className="hidden 2xl:inline">EPS Actual</span>
                    </th>
                    <th scope="col" className="px-1 sm:px-2 py-2 font-medium">Surprise</th>
                    <th scope="col" className="hidden md:table-cell px-1.5 sm:px-2 py-2 font-medium text-right">Rev Est.</th>
                    <th scope="col" className="px-1.5 sm:px-2 pr-2.5 sm:pr-3 py-2 font-medium text-right">
                      <span className="2xl:hidden">Rev Act.</span>
                      <span className="hidden 2xl:inline">Rev Actual</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
                  {usefulRecent.map((e) => (
                    <tr key={`${e.date}-${e.time}`} className="hover:bg-gray-50/60 dark:hover:bg-gray-700/20">
                      <td className="px-1 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
                        <span className="sm:hidden">{formatDateCompact(e.date)}</span>
                        <span className="hidden sm:inline">{formatDateShort(e.date)}</span>
                      </td>
                      <td className="hidden sm:table-cell px-1.5 sm:px-2 py-2 whitespace-nowrap text-gray-700 dark:text-gray-300">{timeLabel(e.time)}</td>
                      <td className="px-1 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatEpsShort(e.epsEstimate)}</td>
                      <td className="px-1 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatEpsShort(e.epsActual)}</td>
                      <td className="px-1 sm:px-2 py-1.5 sm:py-2 whitespace-nowrap">
                        {e.epsSurprisePercent != null ? (
                          <SurpriseBar surprise={e.epsSurprisePercent} />
                        ) : (
                          <span className="text-gray-500">—</span>
                        )}
                      </td>
                      <td className="hidden md:table-cell px-1.5 sm:px-2 py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatRevShort(e.revenueEstimate)}</td>
                      <td className="px-1.5 sm:px-2 pr-2.5 sm:pr-3 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right font-medium text-gray-800 dark:text-gray-200">{formatRevShort(e.revenueActual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none sm:hidden absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-white/80 dark:from-gray-900/80 to-transparent"
            />
          </div>
        </div>
      )}
    </div>
  );
}
