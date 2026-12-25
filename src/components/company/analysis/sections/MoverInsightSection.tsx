import { NO_CATALYST_LABEL } from '@/services/movers/catalystFilter';

interface TopNews {
  headline: string;
  source: string | null;
  datetime: number | null;
  url: string | null;
}

interface LastMove {
  date: Date;
  changePct: number | null;
}

interface MoverInsightSectionProps {
  ticker: string;
  moversReason: string | null | undefined;
  moversCategory: string | null | undefined;
  aiConfidence: number | null | undefined;
  isSbcAlert: boolean | null | undefined;
  changePct: number | null | undefined;
  /** Fallback context when there is no AI insight: latest news headline */
  topNews?: TopNews | null;
  earningsDate?: string | null;
  earningsDays?: number | null;
  lastMove?: LastMove | null;
}

function newsAge(datetime: number | null): string | null {
  if (datetime == null) return null;
  const h = Math.floor((Date.now() - datetime * 1000) / 3_600_000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function MoverInsightSection({
  ticker,
  moversReason,
  moversCategory,
  aiConfidence,
  isSbcAlert,
  changePct,
  topNews,
  earningsDate,
  earningsDays,
  lastMove,
}: MoverInsightSectionProps) {
  const hasAiInsight = !!moversReason && changePct != null && Math.abs(changePct) >= 2;

  // Fallback "what's happening" strip — the customer always gets an answer to
  // "why should I care right now": latest headline, earnings countdown, or
  // the last significant move, even when there is no AI mover insight.
  if (!hasAiInsight) {
    const earningsLabel =
      earningsDate && earningsDays != null
        ? earningsDays === 0
          ? 'today'
          : earningsDays === 1
            ? 'tomorrow'
            : `in ${earningsDays} days`
        : null;
    // No catalyst is itself an answer: display an explicit, honest state
    // rather than fabricated boilerplate when a >=2% move has no confirmed news.
    const notableMove = changePct != null && Math.abs(changePct) >= 2;
    const hasContext = topNews || earningsLabel || lastMove || notableMove;
    if (!hasContext) return null;

    const age = newsAge(topNews?.datetime ?? null);
    return (
      <section className="last:flex-1 flex flex-col" aria-label="Market context">
        <div className="flex-1 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-3.5">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1.5">
            What&apos;s happening with {ticker}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            {topNews && (
              <span className="text-gray-700 dark:text-gray-300 min-w-0">
                {topNews.url ? (
                  <a href={topNews.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">
                    {topNews.headline}
                  </a>
                ) : (
                  topNews.headline
                )}
                <span className="text-gray-400 dark:text-gray-500">
                  {' '}— {topNews.source ?? 'news'}{age ? `, ${age}` : ''}
                </span>
              </span>
            )}
            {earningsLabel && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                Earnings {earningsLabel}
              </span>
            )}
            {notableMove && !topNews && (
              <span className="text-gray-600 dark:text-gray-400 text-xs font-medium">
                {NO_CATALYST_LABEL} ({changePct! >= 0 ? '+' : ''}{changePct!.toFixed(1)}% today)
              </span>
            )}
            {lastMove && lastMove.changePct != null && (
              <span className="text-gray-500 dark:text-gray-400 text-xs">
                Last big move: {lastMove.changePct >= 0 ? '+' : ''}{lastMove.changePct.toFixed(1)}% on {lastMove.date.toISOString().slice(0, 10)}
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }

  const moveUp = changePct >= 0;

  return (
    <section>
      <div
        className={`rounded-xl border p-4 sm:p-5 ${
          isSbcAlert
            ? 'bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800/50'
            : 'bg-blue-50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800/50'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex-shrink-0 w-10 h-10 rounded-xl flex items-center justify-center ${
              moveUp
                ? 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400'
                : 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              {moveUp ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h7v7M20 7l-7 7M5 17H4a1 1 0 01-1-1V5a1 1 0 011-1h1m4 0h4m-4 0V3a1 1 0 011-1h2a1 1 0 011 1v1m-4 0h4" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 17H4v-7m0 7l7-7M19 7h1a1 1 0 011 1v11a1 1 0 01-1 1h-1m-4 0h-4m4 0v2a1 1 0 01-1 1h-2a1 1 0 01-1-1v-2m4 0h-4" />
              )}
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Why is {ticker} moving?
              </h2>
              {moversCategory && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                  {moversCategory}
                </span>
              )}
              {isSbcAlert && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white">
                  SBC Alert
                </span>
              )}
            </div>
            <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{moversReason}</p>
            {topNews && (
              <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                <span>Source: </span>
                {topNews.url ? (
                  <a
                    href={topNews.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {topNews.headline}
                  </a>
                ) : (
                  <span>{topNews.headline}</span>
                )}
                <span>
                  {' '}({topNews.source ?? 'News'}{newsAge(topNews.datetime) ? ` · ${newsAge(topNews.datetime)}` : ''})
                </span>
              </div>
            )}
            {aiConfidence != null && (
              <div className="mt-3 flex items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                <span>AI confidence:</span>
                <span
                  className={`font-bold ${
                    aiConfidence >= 75
                      ? 'text-green-600 dark:text-green-400'
                      : aiConfidence >= 50
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-gray-500'
                  }`}
                >
                  {aiConfidence >= 75 ? 'High' : aiConfidence >= 50 ? 'Medium' : 'Low'} ({aiConfidence}%)
                </span>
                <span className="text-gray-300 dark:text-gray-600">·</span>
                <span className={`font-semibold ${moveUp ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
                  {moveUp ? '+' : ''}
                  {changePct.toFixed(2)}% today
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
