import type React from 'react';
import Link from 'next/link';
import type { EarningsSSRRow } from '@/lib/seo/earningsSSR';
import type { FinancialStatement } from '../types';
import type { PriceTargetData, RecommendationData } from './AnalystConsensusSection';
import type { StockFearGreedResult } from '@/lib/analysis/stockSentiment';
import { StockFearGreedGauge } from './StockFearGreedGauge';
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
  ticker?: string;
  upcoming: EarningsSSRRow[];
  recent: EarningsSSRRow[];
  /** Optional quarterly FinancialStatement rows to fill multi-quarter history when EarningsCalendar has <6 rows */
  quarterlyStatements?: FinancialStatement[] | null;
  /** Optional forward EPS / P/E / Analyst consensus outlook */
  forwardOutlook?: ForwardOutlook | null;
  /** Optional PMP Stock Fear & Greed composite gauge */
  sentiment?: StockFearGreedResult | null;
  /** Optional side panel rendered beside Recent Earnings Results (e.g. compact Gaussian RSI & Dip) */
  sidePanel?: React.ReactNode;
  embedded?: boolean;
}

export function EarningsSection({
  ticker,
  upcoming,
  recent,
  quarterlyStatements,
  forwardOutlook,
  sentiment = null,
  sidePanel = null,
  embedded = false,
}: EarningsSectionProps) {
  const calendarRecent = recent.filter(hasUsefulData);

  const discreteQuarters =
    quarterlyStatements && quarterlyStatements.length > 0
      ? filterStatementsByViewMode(quarterlyStatements, 'quarterly')
          .filter((s) => s.revenue != null || s.netIncome != null)
          .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime())
      : [];

  // Augment sparse EarningsCalendar history with de-cumulated standalone
  // quarterly SEC filing actuals (never raw 6M/9M YTD cumulative rows) so
  // every stock displays an accurate 6-8 quarter earnings track record.
  const usefulRecent: EarningsSSRRow[] = [...calendarRecent];
  if (usefulRecent.length < 8 && discreteQuarters.length > 0) {
    const existingDates = new Set(usefulRecent.map((r) => r.date.slice(0, 7))); // YYYY-MM dedupe

    for (const q of discreteQuarters) {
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

  // Sort newest → oldest cleanly after merging Finnhub + SEC rows
  usefulRecent.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Compute YoY revenue & EPS growth per row against the same quarter ~1Y prior
  const rowYoY = new Map<string, { revYoY: number | null; epsYoY: number | null }>();
  if (discreteQuarters.length > 0) {
    for (const r of usefulRecent) {
      const rMs = new Date(r.date.length === 10 ? `${r.date}T12:00:00Z` : r.date).getTime();
      if (Number.isNaN(rMs)) continue;
      // Match the corresponding discrete quarter (announcement may be up to 45d after period end)
      const curQ = discreteQuarters.find((q) => {
        const diff = rMs - new Date(q.endDate).getTime();
        return diff >= -10 * 86_400_000 && diff <= 55 * 86_400_000;
      });
      const anchorMs = curQ ? new Date(curQ.endDate).getTime() : rMs;
      const priorQ = discreteQuarters.find((q) => {
        const diff = Math.abs(anchorMs - 365 * 86_400_000 - new Date(q.endDate).getTime());
        return diff <= 45 * 86_400_000;
      });
      const curRev = r.revenueActual ?? curQ?.revenue ?? null;
      const prevRev = priorQ?.revenue ?? null;
      const revYoY =
        curRev != null && prevRev != null && prevRev > 0
          ? ((curRev - prevRev) / prevRev) * 100
          : null;
      const prevEps =
        priorQ?.netIncome != null && priorQ.sharesOutstanding && priorQ.sharesOutstanding > 0
          ? priorQ.netIncome / priorQ.sharesOutstanding
          : null;
      const epsYoY =
        r.epsActual != null && prevEps != null && prevEps > 0
          ? ((r.epsActual - prevEps) / Math.abs(prevEps)) * 100
          : null;
      rowYoY.set(`${r.date}-${r.time}`, { revYoY, epsYoY });
    }
  }
  const showRevEstCol = usefulRecent.filter((r) => r.revenueEstimate != null).length >= 2;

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

  // Execution track-record summary across reported quarters with Wall Street estimates
  const estRows = usefulRecent.filter((r) => r.epsSurprisePercent != null || (r.epsActual != null && r.epsEstimate != null));
  const beatCount = estRows.filter((r) =>
    r.epsSurprisePercent != null ? r.epsSurprisePercent >= 0 : (r.epsActual ?? 0) >= (r.epsEstimate ?? 0),
  ).length;
  const surprises = estRows
    .map((r) =>
      r.epsSurprisePercent != null
        ? r.epsSurprisePercent
        : r.epsActual != null && r.epsEstimate != null && r.epsEstimate !== 0
          ? ((r.epsActual - r.epsEstimate) / Math.abs(r.epsEstimate)) * 100
          : null,
    )
    .filter((v): v is number => v != null && Number.isFinite(v));
  const avgSurprise = surprises.length > 0 ? surprises.reduce((a, b) => a + b, 0) / surprises.length : null;
  const latestRevYoY = usefulRecent.length > 0 ? (rowYoY.get(`${usefulRecent[0]!.date}-${usefulRecent[0]!.time}`)?.revYoY ?? null) : null;
  const nextUpcoming = upcoming[0] ?? null;
  const hasExecutionStrip = estRows.length > 0 || latestRevYoY != null;

  if (upcoming.length === 0 && usefulRecent.length === 0 && !hasOutlook && !sentiment && !sidePanel) return null;

  const formatEpsShort = (v: number | null) => (v == null ? '—' : `$${v.toFixed(2)}`);
  const formatRevShort = (v: number | null) => {
    if (v == null) return '—';
    if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    return `$${v.toFixed(0)}`;
  };
  const timeLabel = (t: string, isPast = false) =>
    t === 'bmo'
      ? 'Pre-Mkt'
      : t === 'amc'
        ? 'After-Hrs'
        : t === 'sec'
          ? 'SEC 10-Q'
          : t === 'finnhub' || isPast
            ? 'Reported'
            : 'TBD';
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
        <h2 className="text-base font-bold tracking-tight text-gray-900 dark:text-white">
          {sentiment ? 'Earnings, Forward Outlook & Sentiment' : 'Earnings & Forward Outlook'}
        </h2>
        <Link href="/earnings" className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
          View earnings calendar →
        </Link>
      </div>

      {(sentiment || hasOutlook) && (
        <div className={`mb-4 grid grid-cols-1 ${sentiment && hasOutlook ? 'lg:grid-cols-2' : ''} gap-3 items-stretch`}>
          {sentiment && (
            <StockFearGreedGauge ticker={ticker ?? usefulRecent[0]?.ticker ?? 'Stock'} sentiment={sentiment} />
          )}

          {hasOutlook && (
            <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3.5 flex flex-col justify-between gap-3 h-full">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-gray-900 dark:text-white">
                    Forward Outlook &amp; Execution
                  </div>
                  <div className="text-[10.5px] text-gray-500 dark:text-gray-400">
                    Wall St. estimates, consensus &amp; earnings beat track record
                  </div>
                </div>
                {nextUpcoming && (
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60 whitespace-nowrap shrink-0">
                    Next: {formatDateCompact(nextUpcoming.date)}
                  </span>
                )}
              </div>

              {(() => {
                const kpiCount =
                  (forwardOutlook?.forwardEps != null ? 1 : 0) +
                  (forwardOutlook?.forwardPe != null ? 1 : 0) +
                  (forwardOutlook?.forwardImpliedGrowth != null ? 1 : 0) +
                  (ptMean != null ? 1 : 0);
                const gridCols =
                  kpiCount >= 4
                    ? 'grid-cols-2 sm:grid-cols-4'
                    : kpiCount === 3
                      ? 'grid-cols-3'
                      : kpiCount === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-1';
                return (
              <div className={`grid ${gridCols} gap-2 text-xs`}>
                {forwardOutlook?.forwardEps != null && (
                  <div className="rounded-lg bg-white/85 dark:bg-gray-900/60 border border-gray-200/60 dark:border-gray-700/60 px-2.5 py-1.5">
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">Fwd EPS (NTM)</div>
                    <div className="font-bold tabular-nums text-gray-900 dark:text-white mt-0.5 text-sm">
                      ${forwardOutlook.forwardEps.toFixed(2)}
                    </div>
                  </div>
                )}
                {forwardOutlook?.forwardPe != null && (
                  <div className="rounded-lg bg-white/85 dark:bg-gray-900/60 border border-gray-200/60 dark:border-gray-700/60 px-2.5 py-1.5">
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">Forward P/E</div>
                    <div className="font-bold tabular-nums text-gray-900 dark:text-white mt-0.5 text-sm">
                      {forwardOutlook.forwardPe.toFixed(1)}×
                    </div>
                  </div>
                )}
                {forwardOutlook?.forwardImpliedGrowth != null && (
                  <div className="rounded-lg bg-white/85 dark:bg-gray-900/60 border border-gray-200/60 dark:border-gray-700/60 px-2.5 py-1.5">
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">Implied 1Y EPS</div>
                    <div
                      className={`font-bold tabular-nums mt-0.5 text-sm ${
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
                  <div className="rounded-lg bg-white/85 dark:bg-gray-900/60 border border-gray-200/60 dark:border-gray-700/60 px-2.5 py-1.5">
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">12M Target</div>
                    <div className="font-bold tabular-nums text-gray-900 dark:text-white mt-0.5 text-sm">
                      ${ptMean.toFixed(2)}
                      {ptUpside != null && (
                        <span className={`ml-1 text-[10.5px] font-semibold ${ptUpside >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          ({ptUpside >= 0 ? '+' : ''}{ptUpside.toFixed(0)}%)
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
                );
              })()}

              {rec && recTotal > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                    <span className="font-medium text-gray-700 dark:text-gray-300">
                      Analyst Consensus ({recTotal} analysts)
                    </span>
                    <span className="tabular-nums">
                      Buy {rStrongBuy + rBuy} · Hold {rHold} · Sell {rSell + rStrongSell}
                    </span>
                  </div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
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

              {hasExecutionStrip && (
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-gray-200/70 dark:border-gray-700/60 tabular-nums text-xs">
                  <div>
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">
                      EPS Beat Rate
                    </div>
                    <div className="font-bold text-gray-900 dark:text-white mt-0.5">
                      {estRows.length > 0
                        ? `${beatCount}/${estRows.length} (${Math.round((beatCount / estRows.length) * 100)}%)`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">
                      Avg Surprise
                    </div>
                    <div
                      className={`font-bold mt-0.5 ${
                        avgSurprise == null
                          ? 'text-gray-400'
                          : avgSurprise >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {avgSurprise != null ? `${avgSurprise >= 0 ? '+' : ''}${avgSurprise.toFixed(1)}%` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">
                      Latest Rev YoY
                    </div>
                    <div
                      className={`font-bold mt-0.5 ${
                        latestRevYoY == null
                          ? 'text-gray-400'
                          : latestRevYoY >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {latestRevYoY != null ? `${latestRevYoY >= 0 ? '+' : ''}${latestRevYoY.toFixed(1)}%` : '—'}
                    </div>
                  </div>
                </div>
              )}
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

      {usefulRecent.length >= 2 && (() => {
        const chrono = [...usefulRecent].slice(0, 8).reverse();
        const epsPts = chrono.filter((r) => r.epsActual != null);
        const revPts = chrono.filter((r) => r.revenueActual != null && r.revenueActual > 0);
        if (epsPts.length < 2 && revPts.length < 2) return null;

        const shortMonth = (d: string) => {
          const dt = d.length === 10 ? new Date(d + 'T12:00:00Z') : new Date(d);
          return Number.isNaN(dt.getTime())
            ? d.slice(0, 7)
            : dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
        };

        return (
          <div className={`mb-4 grid grid-cols-1 ${epsPts.length >= 2 && revPts.length >= 2 ? 'lg:grid-cols-2' : ''} gap-3`}>
            {epsPts.length >= 2 && (() => {
              const allVals = epsPts.flatMap((p) => [p.epsActual!, ...(p.epsEstimate != null ? [p.epsEstimate] : [])]);
              const minV = Math.min(0, ...allVals);
              const maxV = Math.max(0.1, ...allVals);
              const span = maxV - minV || 1;
              const W = 440, H = 148, padT = 22, padB = 26, padX = 18;
              const plotH = H - padT - padB;
              const zeroY = padT + (maxV / span) * plotH;
              const step = (W - padX * 2) / epsPts.length;
              const barW = Math.min(28, step * 0.46);
              return (
                <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 p-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-bold text-gray-800 dark:text-gray-100">Quarterly EPS (Actual vs Est.)</span>
                    <span className="flex items-center gap-2 text-[10px] text-gray-500 dark:text-gray-400">
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />Beat / Act</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />Miss</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full border border-slate-500 bg-white inline-block" />Est.</span>
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Quarterly EPS Actual versus Estimate">
                    <line x1={padX} x2={W - padX} y1={zeroY} y2={zeroY} stroke="currentColor" strokeOpacity={0.18} />
                    {epsPts.map((p, i) => {
                      const act = p.epsActual!;
                      const cx = padX + step * (i + 0.5);
                      const yVal = padT + ((maxV - act) / span) * plotH;
                      const topY = Math.min(yVal, zeroY);
                      const h = Math.max(2, Math.abs(yVal - zeroY));
                      const isMiss = (p.epsSurprisePercent != null && p.epsSurprisePercent < 0) || (p.epsEstimate != null && act < p.epsEstimate);
                      const fill = act < 0 || isMiss ? '#ef4444' : '#10b981';
                      const estY = p.epsEstimate != null ? padT + ((maxV - p.epsEstimate) / span) * plotH : null;
                      // On a Miss (actual < estimate), place the actual value label cleanly above the estimate dot so they never collide
                      const labelY = Math.max(12, (estY != null && estY < topY ? estY - 7 : topY - 5));
                      return (
                        <g key={`${p.date}-${i}`}>
                          <rect x={cx - barW / 2} y={topY} width={barW} height={h} rx={3} fill={fill} fillOpacity={0.85} />
                          {estY != null && (
                            <circle cx={cx} cy={estY} r={3.5} fill="#ffffff" stroke="#475569" strokeWidth={1.6} />
                          )}
                          <text x={cx} y={labelY} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-gray-700 dark:fill-gray-200">
                            ${act.toFixed(2)}
                          </text>
                          <text x={cx} y={H - 7} textAnchor="middle" fontSize={9} className="fill-gray-400 dark:fill-gray-500">
                            {shortMonth(p.date)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}

            {revPts.length >= 2 && (() => {
              const maxV = Math.max(...revPts.map((p) => p.revenueActual!)) || 1;
              const W = 440, H = 148, padT = 22, padB = 26, padX = 18;
              const plotH = H - padT - padB;
              const step = (W - padX * 2) / revPts.length;
              const barW = Math.min(28, step * 0.48);
              return (
                <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 p-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-bold text-gray-800 dark:text-gray-100">Quarterly Revenue</span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400">Oldest → Latest</span>
                  </div>
                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Quarterly Revenue history">
                    <line x1={padX} x2={W - padX} y1={padT + plotH} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.18} />
                    {revPts.map((p, i) => {
                      const rev = p.revenueActual!;
                      const cx = padX + step * (i + 0.5);
                      const h = Math.max(3, (rev / maxV) * plotH);
                      const topY = padT + plotH - h;
                      return (
                        <g key={`${p.date}-${i}`}>
                          <rect x={cx - barW / 2} y={topY} width={barW} height={h} rx={3} fill="#3b82f6" fillOpacity={0.85} />
                          <text x={cx} y={Math.max(12, topY - 5)} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-gray-700 dark:fill-gray-200">
                            {formatRevShort(rev)}
                          </text>
                          <text x={cx} y={H - 7} textAnchor="middle" fontSize={9} className="fill-gray-400 dark:fill-gray-500">
                            {shortMonth(p.date)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}
          </div>
        );
      })()}

      {(usefulRecent.length > 0 || sidePanel) && (
        <div
          className={
            usefulRecent.length > 0 && sidePanel
              ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-3.5 items-stretch'
              : ''
          }
        >
          {usefulRecent.length > 0 && (
            <div className="min-w-0 flex flex-col">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Recent Earnings Results</h3>
              <div className="relative flex-1 rounded-xl border border-gray-100 dark:border-gray-700/80 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="pmp-clean-table w-full text-[11px] sm:text-xs">
                    <thead className="bg-gray-50/90 dark:bg-gray-900/60 text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700 whitespace-nowrap">
                      <tr>
                        <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium">Date</th>
                        <th scope="col" className="hidden sm:table-cell px-1.5 sm:px-2 py-2 font-medium">Time</th>
                        <th scope="col" className="px-1 sm:px-2 py-2 font-medium text-right">EPS Est.</th>
                        <th scope="col" className="px-1 sm:px-2 py-2 font-medium text-right">
                          <span className="2xl:hidden">EPS Act.</span>
                          <span className="hidden 2xl:inline">EPS Actual</span>
                        </th>
                        <th scope="col" className="px-1 sm:px-2 py-2 font-medium">Surprise</th>
                        {showRevEstCol && (
                          <th scope="col" className="hidden md:table-cell px-1.5 sm:px-2 py-2 font-medium text-right">Rev Est.</th>
                        )}
                        <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">
                          <span className="2xl:hidden">Rev Act.</span>
                          <span className="hidden 2xl:inline">Rev Actual</span>
                        </th>
                        <th scope="col" className="hidden md:table-cell px-1.5 sm:px-2 pr-2.5 sm:pr-3 py-2 font-medium text-right">Rev YoY</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
                      {usefulRecent.map((e) => {
                        const yoy = rowYoY.get(`${e.date}-${e.time}`);
                        return (
                        <tr key={`${e.date}-${e.time}`} className="hover:bg-gray-50/60 dark:hover:bg-gray-700/20">
                          <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
                            <span className="sm:hidden">{formatDateCompact(e.date)}</span>
                            <span className="hidden sm:inline">{formatDateShort(e.date)}</span>
                          </td>
                          <td className="hidden sm:table-cell px-1.5 sm:px-2 py-2 whitespace-nowrap text-gray-500 dark:text-gray-400">{timeLabel(e.time, true)}</td>
                          <td className="px-1 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatEpsShort(e.epsEstimate)}</td>
                          <td className="px-1 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right font-medium text-gray-900 dark:text-gray-100">{formatEpsShort(e.epsActual)}</td>
                          <td className="px-1 sm:px-2 py-1.5 sm:py-2 whitespace-nowrap">
                            {e.epsSurprisePercent != null ? (
                              <SurpriseBar surprise={e.epsSurprisePercent} />
                            ) : yoy?.epsYoY != null ? (
                              <span className="text-[11px] tabular-nums text-gray-400 dark:text-gray-500" title="EPS YoY change vs prior-year quarter (no analyst estimate on file)">
                                YoY {yoy.epsYoY >= 0 ? '+' : ''}{yoy.epsYoY.toFixed(0)}%
                              </span>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          {showRevEstCol && (
                            <td className="hidden md:table-cell px-1.5 sm:px-2 py-2 tabular-nums whitespace-nowrap text-right text-gray-700 dark:text-gray-300">{formatRevShort(e.revenueEstimate)}</td>
                          )}
                          <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right font-medium text-gray-800 dark:text-gray-200">
                            {formatRevShort(e.revenueActual)}
                            {!showRevEstCol && e.revenueEstimate != null && (
                              <span className="ml-1 text-[10px] font-normal text-gray-400 dark:text-gray-500">
                                (est. {formatRevShort(e.revenueEstimate)})
                              </span>
                            )}
                          </td>
                          <td className="hidden md:table-cell px-1.5 sm:px-2 pr-2.5 sm:pr-3 py-1.5 sm:py-2 tabular-nums whitespace-nowrap text-right">
                            {yoy?.revYoY != null ? (
                              <span className={`font-semibold ${yoy.revYoY >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                {yoy.revYoY >= 0 ? '+' : ''}{yoy.revYoY.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                        </tr>
                        );
                      })}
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

          {sidePanel && (
            <div id="technical-dip" className="min-w-0 flex flex-col scroll-mt-16">
              {sidePanel}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
