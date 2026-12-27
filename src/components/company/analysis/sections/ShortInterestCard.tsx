import { formatCompactNumber } from '@/lib/utils/heatmapFormat';
import type { ShortInterestData, ShortVolumeData } from '@/lib/analysis/marketPositioning';

interface ShortInterestCardProps {
  shortInterest: ShortInterestData | null;
  shortVolume: ShortVolumeData | null;
  /** Stacked 2x2 KPIs + 2 vertical trend charts when paired side-by-side with Insider Transactions */
  compact?: boolean;
}

function fmtShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function fmtShortAxisDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate.slice(5);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

const LEVEL_STYLES: Record<ShortInterestData['level'], { label: string; cls: string }> = {
  low: {
    label: 'Low short interest',
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  },
  moderate: {
    label: 'Moderate short interest',
    cls: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  },
  elevated: {
    label: 'Elevated short interest',
    cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  },
  high: {
    label: 'High · Squeeze watch',
    cls: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
  },
};

/**
 * Polygon FINRA Short Interest (bi-monthly open short positions + days to cover)
 * and Daily Short Volume Ratio (trailing 10 trading days).
 * Rendered inside KeyMetricsTable as a sibling card to Insider Transactions.
 */
export function ShortInterestCard({ shortInterest, shortVolume, compact = false }: ShortInterestCardProps) {
  if (!shortInterest && !shortVolume) return null;

  const badge = shortInterest ? LEVEL_STYLES[shortInterest.level] : null;
  const siHistory = shortInterest?.history ?? [];
  const siMax = siHistory.reduce((m, p) => Math.max(m, p.shortInterest), 0);
  const svDays = shortVolume?.days ?? [];

  return (
    <div
      className={`col-span-full min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-800/80 overflow-hidden ${
        compact ? 'h-full flex flex-col' : ''
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 bg-gray-50/90 dark:bg-gray-800/50 border-b border-gray-100 dark:border-gray-800/60">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-700 dark:text-gray-200">
          Short Interest &amp; Short Volume
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {badge && (
            <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] leading-4 font-semibold ${badge.cls}`}>
              {badge.label}
            </span>
          )}
          {shortInterest && (
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              FINRA · {fmtShortDate(shortInterest.latest.settlementDate)}
            </span>
          )}
        </div>
      </div>

      {/* 4 KPI tiles */}
      <div
        className={`grid grid-cols-2 ${
          compact ? '' : 'lg:grid-cols-4'
        } gap-px bg-gray-100 dark:bg-gray-800/60 border-b border-gray-100 dark:border-gray-800/60`}
      >
        <div className="px-3 py-2 bg-white dark:bg-gray-800 min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 truncate">
            Short Interest
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1">
            <span className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
              {shortInterest ? `${formatCompactNumber(shortInterest.latest.shortInterest)} sh` : '—'}
            </span>
            {shortInterest?.changePct != null && (
              <span
                title="Change vs prior bi-monthly FINRA settlement date"
                className={`text-[10px] font-semibold tabular-nums ${
                  shortInterest.changePct > 2
                    ? 'text-rose-600 dark:text-rose-400'
                    : shortInterest.changePct < -2
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-gray-400 dark:text-gray-500'
                }`}
              >
                {shortInterest.changePct > 0 ? '+' : ''}{shortInterest.changePct.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
            {shortInterest?.prevShortInterest != null
              ? `prior ${formatCompactNumber(shortInterest.prevShortInterest)} sh`
              : 'open short shares'}
          </div>
        </div>

        <div className="px-3 py-2 bg-white dark:bg-gray-800 min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 truncate">
            Short % of Shares
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1">
            <span
              className={`text-sm font-bold tabular-nums ${
                shortInterest?.shortPctOfShares == null
                  ? 'text-gray-400 dark:text-gray-500'
                  : shortInterest.shortPctOfShares >= 15
                    ? 'text-rose-600 dark:text-rose-400'
                    : shortInterest.shortPctOfShares >= 8
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-gray-900 dark:text-white'
              }`}
            >
              {shortInterest?.shortPctOfShares != null ? `${shortInterest.shortPctOfShares.toFixed(2)}%` : '—'}
            </span>
          </div>
          <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">of shares outstanding</div>
        </div>

        <div className="px-3 py-2 bg-white dark:bg-gray-800 min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 truncate">
            Days to Cover
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1">
            <span
              className={`text-sm font-bold tabular-nums ${
                shortInterest == null
                  ? 'text-gray-400 dark:text-gray-500'
                  : shortInterest.latest.daysToCover >= 8
                    ? 'text-rose-600 dark:text-rose-400'
                    : shortInterest.latest.daysToCover >= 5
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-gray-900 dark:text-white'
              }`}
            >
              {shortInterest ? `${shortInterest.latest.daysToCover.toFixed(2)}d` : '—'}
            </span>
          </div>
          <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
            {shortInterest ? `avg vol ${formatCompactNumber(shortInterest.latest.avgDailyVolume)}/d` : 'short interest / adv'}
          </div>
        </div>

        <div className="px-3 py-2 bg-white dark:bg-gray-800 min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 truncate">
            Daily Short Volume
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1">
            <span className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
              {shortVolume ? `${shortVolume.latest.shortVolumeRatio.toFixed(1)}%` : '—'}
            </span>
            {shortVolume && (
              <span className="text-[10px] font-medium tabular-nums text-gray-400 dark:text-gray-500">
                10d {shortVolume.avg10dRatio.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
            {shortVolume ? `as of ${fmtShortAxisDate(shortVolume.latest.date)}` : 'intraday short share'}
          </div>
        </div>
      </div>

      {/* Dual compact trend charts */}
      {(siHistory.length >= 2 || svDays.length >= 2) && (
        <div
          className={`grid grid-cols-1 ${
            compact
              ? 'flex-1 divide-y'
              : 'md:grid-cols-2 divide-y md:divide-y-0 md:divide-x'
          } divide-gray-100 dark:divide-gray-800/60 bg-white dark:bg-gray-800/60`}
        >
          {siHistory.length >= 2 && (
            <div className={`px-3.5 ${compact ? 'py-3 flex flex-col justify-between' : 'py-2.5'} min-w-0`}>
              <div className="flex items-center justify-between gap-2 text-[11px] mb-2">
                <span className="font-medium text-gray-700 dark:text-gray-300">
                  Short Interest Trend ({siHistory.length} periods)
                </span>
                <span className="text-[10px] tabular-nums text-gray-400 dark:text-gray-500">
                  {fmtShortAxisDate(siHistory[0]!.settlementDate)} – {fmtShortAxisDate(siHistory[siHistory.length - 1]!.settlementDate)}
                </span>
              </div>
              <div
                className={`flex items-end gap-1 ${compact ? 'h-20' : 'h-12'}`}
                role="img"
                aria-label={`Short interest trend across ${siHistory.length} bi-monthly settlement dates`}
              >
                {siHistory.map((p, idx) => {
                  const pct = siMax > 0 ? Math.max(10, (p.shortInterest / siMax) * 100) : 10;
                  const isLast = idx === siHistory.length - 1;
                  const tip = `${fmtShortDate(p.settlementDate)}: ${formatCompactNumber(p.shortInterest)} sh (${p.daysToCover.toFixed(2)}d DTC)`;
                  return (
                    <div key={p.settlementDate} title={tip} className="flex-1 min-w-0 h-full flex items-end">
                      <div
                        className={`w-full rounded-t-sm transition-colors ${
                          isLast
                            ? 'bg-indigo-500 dark:bg-indigo-400'
                            : 'bg-indigo-200 dark:bg-indigo-900/70 hover:bg-indigo-400 dark:hover:bg-indigo-500'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {svDays.length >= 2 && (
            <div className={`px-3.5 ${compact ? 'py-3 flex flex-col justify-between' : 'py-2.5'} min-w-0`}>
              <div className="flex items-center justify-between gap-2 text-[11px] mb-2">
                <span className="font-medium text-gray-700 dark:text-gray-300">
                  Daily Short Volume Ratio ({svDays.length}D)
                </span>
                <span className="text-[10px] tabular-nums text-gray-400 dark:text-gray-500">
                  {fmtShortAxisDate(svDays[0]!.date)} – {fmtShortAxisDate(svDays[svDays.length - 1]!.date)}
                </span>
              </div>
              <div
                className={`relative flex items-end gap-1 ${compact ? 'h-20' : 'h-12'}`}
                role="img"
                aria-label={`Daily short volume ratio over the last ${svDays.length} trading days, 10-day average ${shortVolume?.avg10dRatio.toFixed(1)}%`}
              >
                {/* 50% reference line */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 right-0 top-1/2 border-t border-dashed border-gray-300 dark:border-gray-600"
                />
                {svDays.map((d, idx) => {
                  const pct = Math.max(8, Math.min(100, d.shortVolumeRatio));
                  const isLast = idx === svDays.length - 1;
                  const aboveHalf = d.shortVolumeRatio >= 50;
                  const tip = `${fmtShortDate(d.date)}: ${d.shortVolumeRatio.toFixed(1)}% short (${formatCompactNumber(d.shortVolume)} / ${formatCompactNumber(d.totalVolume)})`;
                  return (
                    <div key={d.date} title={tip} className="flex-1 min-w-0 h-full flex items-end">
                      <div
                        className={`w-full rounded-t-sm transition-colors ${
                          isLast
                            ? aboveHalf
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : 'bg-sky-500 dark:bg-sky-400'
                            : aboveHalf
                              ? 'bg-amber-300/80 dark:bg-amber-700/70 hover:bg-amber-400'
                              : 'bg-sky-200 dark:bg-sky-900/70 hover:bg-sky-400'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Honest context footer */}
      <p className={`${compact ? 'mt-auto ' : ''}px-3 py-2 border-t border-gray-100 dark:border-gray-800/60 text-[10px] leading-snug text-gray-400 dark:text-gray-500 bg-gray-50/40 dark:bg-gray-900/20`}>
        Short interest reports total open short positions bi-monthly (FINRA). Daily short volume includes intraday market-maker flow and normally runs 35–55%.
      </p>
    </div>
  );
}
