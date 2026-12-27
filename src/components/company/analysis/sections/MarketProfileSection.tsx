'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';
import { companyNames } from '@/lib/companyNames';
import { formatMarketCap, formatPercent, formatPrice } from '@/lib/utils/format';
import {
  edgarUrl,
  formatDivAmount,
  formatListedLabel,
  shortCompanyName,
  type CompanyFacts,
  type DividendProfile,
  type MarketProfile,
  type PeerRow,
  type PerformanceRow,
  type RiskStats,
} from '@/lib/analysis/marketProfileMath';

interface Props {
  ticker: string;
  companyName: string;
  initialData: MarketProfile | null;
  isEtf?: boolean;
  /** Unified headline quote from page hero so the self-row in peers never diverges. */
  currentPrice?: number | null;
  currentChangePct?: number | null;
  /** Omit outer bottom margin when embedded inside FinancialResearchWorkspace tab */
  embedded?: boolean;
}

function FactsBadgeStrip({ facts, refYear }: { facts: CompanyFacts; refYear: number }) {
  const secUrl = edgarUrl(facts.cik);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      {facts.exchange && (
        <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/70 text-gray-700 dark:text-gray-200 font-medium">
          {facts.exchange}
        </span>
      )}
      {facts.securityType && (
        <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/70 text-gray-600 dark:text-gray-300">
          {facts.securityType}
        </span>
      )}
      {facts.listDate && (
        <span
          className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/70 text-gray-600 dark:text-gray-300 tabular-nums"
          title={`IPO / Listing Date: ${facts.listDate}`}
        >
          {formatListedLabel(facts.listDate, refYear)}
        </span>
      )}
      {secUrl && (
        <a
          href={secUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 font-medium transition-colors tabular-nums"
          title={`View official SEC filings for CIK ${facts.cik}`}
        >
          SEC EDGAR ↗
        </a>
      )}
    </div>
  );
}

function PerformanceAlphaGrid({
  performance,
  risk,
}: {
  performance: PerformanceRow[];
  risk: RiskStats | null;
}) {
  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          Performance vs. S&amp;P 500 (SPY)
        </h3>
        {risk && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-gray-600 dark:text-gray-300">
            {risk.beta != null && (
              <span title={`1Y daily beta vs SPY (${risk.n} sessions)`}>
                Beta (1Y): <strong className="font-semibold text-gray-900 dark:text-white">{risk.beta.toFixed(2)}</strong>
              </span>
            )}
            {risk.vol != null && (
              <span title="Annualized daily return volatility over 1 year">
                Volatility: <strong className="font-semibold text-gray-900 dark:text-white">{risk.vol.toFixed(1)}%</strong>
                {risk.spxVol != null && (
                  <span className="text-gray-400 dark:text-gray-500"> (SPY {risk.spxVol.toFixed(1)}%)</span>
                )}
              </span>
            )}
            {risk.maxDrawdown != null && (
              <span title="Worst peak-to-trough decline over the past year">
                1Y Max DD: <strong className="font-semibold text-rose-600 dark:text-rose-400">{risk.maxDrawdown.toFixed(1)}%</strong>
                {risk.spxMaxDrawdown != null && (
                  <span className="text-gray-400 dark:text-gray-500"> (SPY {risk.spxMaxDrawdown.toFixed(1)}%)</span>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {performance.map((row) => {
          const sPos = (row.stock ?? 0) >= 0;
          const dPos = (row.diff ?? 0) >= 0;
          return (
            <div
              key={row.key}
              className="rounded-xl border border-gray-100 dark:border-gray-700/80 bg-gray-50/70 dark:bg-gray-900/40 px-3 py-2.5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">{row.key}</span>
                {row.diff != null && (
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${
                      dPos
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                    title={`Excess return vs S&P 500 (${row.key})`}
                  >
                    {row.diff > 0 ? '+' : ''}{row.diff.toFixed(1)}pp α
                  </span>
                )}
              </div>
              <div className={`mt-1 text-base font-bold tabular-nums ${sPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {formatPercent(row.stock)}
              </div>
              {row.spx != null && (
                <div className="text-[11px] text-gray-500 dark:text-gray-400 tabular-nums">
                  S&amp;P {formatPercent(row.spx)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function IndustryPeersTable({ peers }: { peers: PeerRow[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          Direct Industry Competitors
        </h3>
        <span className="text-[11px] text-gray-400 dark:text-gray-500">Finnhub industry peers</span>
      </div>
      <div className="relative rounded-xl border border-gray-100 dark:border-gray-700/80 overflow-hidden sm:overflow-visible">
        <div className="overflow-x-auto sm:overflow-visible">
        <table className="pmp-clean-table w-full text-xs">
          <thead className="bg-gray-50/90 dark:bg-gray-900/60 text-left text-[11px] text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700 whitespace-nowrap">
            <tr>
              <th scope="col" className="pl-3 pr-2 py-2 font-medium">Company</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">Price</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">Day %</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">Mkt Cap</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">P/E</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">Rev CAGR</th>
              <th scope="col" className="px-1.5 sm:px-2 py-2 font-medium text-right">Div %</th>
              <th scope="col" className="pl-1.5 pr-3 py-2 font-medium text-right">Score</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
            {peers.map((peer) => {
              const up = (peer.changePct ?? 0) >= 0;
              const shortName = shortCompanyName(peer.symbol, peer.name, companyNames[peer.symbol]);
              return (
                <tr
                  key={peer.symbol}
                  className={
                    peer.isSelf
                      ? 'bg-blue-50/60 dark:bg-blue-950/30 font-medium'
                      : 'hover:bg-gray-50/70 dark:hover:bg-gray-700/30 transition-colors'
                  }
                >
                  <td className="pl-3 pr-2 py-2 min-w-0">
                    <div className="flex items-center gap-1.5 leading-tight">
                      <CompanyLogo ticker={peer.symbol} size={18} className="rounded shrink-0" />
                      {peer.isSelf ? (
                        <span className="font-bold text-gray-900 dark:text-white">{peer.symbol}</span>
                      ) : (
                        <Link
                          href={`/analysis/${peer.symbol}`}
                          prefetch={false}
                          className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {peer.symbol}
                        </Link>
                      )}
                    </div>
                    {shortName && (
                      <div
                        className="text-[11px] font-normal text-gray-500 dark:text-gray-400 leading-tight mt-0.5 max-w-[7rem] sm:max-w-[8.5rem] truncate"
                        title={peer.name ?? shortName}
                      >
                        {shortName}
                      </div>
                    )}
                  </td>
                  <td className="px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap text-gray-900 dark:text-gray-100">
                    {peer.price != null ? `$${formatPrice(peer.price)}` : '—'}
                  </td>
                  <td className={`px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap font-medium ${up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {peer.changePct != null ? formatPercent(peer.changePct) : '—'}
                  </td>
                  <td className="px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
                    {peer.marketCap != null ? `$${formatMarketCap(peer.marketCap)}` : '—'}
                  </td>
                  <td
                    className="px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300"
                    title={peer.pe != null && peer.pe > 0 ? `P/E: ${peer.pe.toFixed(1)}×` : undefined}
                  >
                    {peer.pe != null && peer.pe > 0 ? `${peer.pe >= 100 ? Math.round(peer.pe) : peer.pe.toFixed(1)}×` : '—'}
                  </td>
                  <td className="px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
                    {peer.revenueCagr != null ? `${peer.revenueCagr > 0 ? '+' : ''}${peer.revenueCagr.toFixed(1)}%` : '—'}
                  </td>
                  <td className="px-1.5 sm:px-2 py-2 text-right tabular-nums whitespace-nowrap text-gray-700 dark:text-gray-300">
                    {peer.dividendYield != null && peer.dividendYield > 0 ? `${peer.dividendYield.toFixed(2)}%` : '—'}
                  </td>
                  <td className="pl-1.5 pr-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold text-gray-900 dark:text-white">
                    {peer.overallScore != null ? `${peer.overallScore.toFixed(0)}/100` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none sm:hidden absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white dark:from-gray-900 to-transparent"
        />
      </div>
    </div>
  );
}

function DividendsCard({
  dividends,
  payoutRatio,
}: {
  dividends: DividendProfile;
  payoutRatio: number | null;
}) {
  const maxDivYearTotal = dividends.years.length > 0
    ? Math.max(...dividends.years.map((y) => y.regular + y.special), 0.0001)
    : 1;

  return (
    <div className="min-w-0 flex flex-col justify-between rounded-xl border border-gray-100 dark:border-gray-700/80 bg-gray-50/50 dark:bg-gray-900/30 p-4">
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Dividends &amp; Payout (Split-Adjusted)
          </h3>
          <span
            className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
              dividends.active
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
            }`}
          >
            {dividends.active ? (dividends.frequencyLabel ?? 'Regular') : 'Paused / Prior'}
          </span>
        </div>

        {/* Summary Stat Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-3">
          <div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">Annual Rate</div>
            <div className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
              {dividends.forwardAnnual != null ? `${formatDivAmount(dividends.forwardAnnual, dividends.currency)}/yr` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">TTM Paid</div>
            <div className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
              {dividends.ttmTotal != null ? formatDivAmount(dividends.ttmTotal, dividends.currency) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">5Y Div CAGR</div>
            <div className={`text-sm font-bold tabular-nums ${dividends.cagr5y != null && dividends.cagr5y >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-white'}`}>
              {dividends.cagr5y != null ? `${dividends.cagr5y > 0 ? '+' : ''}${dividends.cagr5y.toFixed(1)}%` : '—'}
            </div>
          </div>
          {dividends.growthStreak != null && dividends.growthStreak > 0 && (
            <div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">Growth Streak</div>
              <div className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
                {dividends.growthStreak}{dividends.streakCapped ? '+' : ''} yrs
              </div>
            </div>
          )}
          {payoutRatio != null && payoutRatio > 0 && (
            <div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">Payout Ratio</div>
              <div className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
                {payoutRatio.toFixed(1)}%
              </div>
            </div>
          )}
        </div>

        {/* Ex-Dividend & Pay Date Details */}
        {(dividends.upcoming || dividends.last) && (
          <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1 mb-3 pt-2 border-t border-gray-200/70 dark:border-gray-700/60 tabular-nums">
            {dividends.upcoming && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-indigo-600 dark:text-indigo-400">
                  Next Ex-Div: {dividends.upcoming.exDate}
                </span>
                <span>
                  {formatDivAmount(dividends.upcoming.amount, dividends.currency)}
                  {dividends.upcoming.payDate ? ` · Pay ${dividends.upcoming.payDate}` : ''}
                </span>
              </div>
            )}
            {dividends.last && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-gray-500 dark:text-gray-400">
                  Last Ex-Div: {dividends.last.exDate}
                </span>
                <span>
                  {formatDivAmount(dividends.last.amount, dividends.currency)}
                  {dividends.last.payDate ? ` · Paid ${dividends.last.payDate}` : ''}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Annual Dividend History Mini Bar Chart */}
      {dividends.years.length > 0 && (
        <div className="pt-2 border-t border-gray-200/70 dark:border-gray-700/60">
          <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 mb-2">
            <span>Annual Dividend / Share</span>
            <span>Split-adjusted ({dividends.years[0]!.year}–{dividends.years[dividends.years.length - 1]!.year})</span>
          </div>
          <div className="flex items-end gap-2 h-20">
            {dividends.years.map((yr) => {
              const total = yr.regular + yr.special;
              const barPx = Math.max(4, Math.round((total / maxDivYearTotal) * 44));
              const showValue = dividends.years.length <= 8;
              return (
                <div
                  key={yr.year}
                  className="flex-1 max-w-[3.25rem] flex flex-col items-center justify-end h-full group"
                  title={`${yr.year}${yr.partial ? ' YTD' : ''}: ${formatDivAmount(total, dividends.currency)}${yr.special > 0 ? ` (incl. ${formatDivAmount(yr.special, dividends.currency)} special)` : ''}`}
                >
                  {showValue && (
                    <span className="mb-1 text-[10px] font-medium text-gray-500 dark:text-gray-400 tabular-nums leading-none whitespace-nowrap">
                      {formatDivAmount(total, dividends.currency)}
                    </span>
                  )}
                  <div
                    className={`w-full rounded-t transition-colors ${
                      yr.partial
                        ? 'bg-emerald-300/80 dark:bg-emerald-700/60 border border-dashed border-emerald-500'
                        : 'bg-emerald-500 dark:bg-emerald-500/85 group-hover:bg-emerald-600'
                    }`}
                    style={{ height: `${barPx}px` }}
                  />
                  <span className="mt-1 text-[10px] text-gray-400 dark:text-gray-500 tabular-nums leading-none">
                    &apos;{String(yr.year).slice(-2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function MarketProfileSection({ ticker, companyName, initialData, isEtf = false, currentPrice, currentChangePct, embedded = false }: Props) {
  const [data, setData] = useState<MarketProfile | null>(initialData);
  const [loading, setLoading] = useState(!initialData);

  useEffect(() => {
    setData(initialData);
    if (initialData && !initialData.peersPending) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(!initialData);
    fetch(`/api/analysis/${encodeURIComponent(ticker)}/market-profile`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res: MarketProfile | null) => {
        if (cancelled) return;
        if (res && res.symbol) setData(res);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, initialData]);

  if (loading && !data) {
    return (
      <section
        id="market-profile"
        className={`${embedded ? '' : 'mb-6 '}scroll-mt-16 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] animate-pulse`}
      >
        <div className="h-5 w-56 rounded bg-gray-200 dark:bg-gray-700 mb-4" />
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-16 rounded-xl bg-gray-100 dark:bg-gray-700/60" />
          ))}
        </div>
      </section>
    );
  }

  if (!data) return null;

  const upperTicker = ticker.toUpperCase();
  const syncedPeers = data.peers.map((p) =>
    p.symbol.toUpperCase() === upperTicker && currentPrice != null
      ? { ...p, price: currentPrice, changePct: currentChangePct ?? p.changePct }
      : p,
  );

  const hasPerf = data.performance.length > 0;
  const hasPeers = !isEtf && syncedPeers.length > 1;
  const hasDivs = data.dividends != null && (data.dividends.active || data.dividends.recent.length > 0);
  const hasFacts = !!(data.facts?.exchange || data.facts?.securityType || data.facts?.listDate || data.facts?.cik);

  if (!hasPerf && !hasPeers && !hasDivs && !hasFacts) return null;

  const refYear = Number((data.asOf ?? data.generatedAt).slice(0, 4)) || 2026;

  return (
    <section
      id="market-profile"
      className={`${embedded ? '' : 'mb-6 '}scroll-mt-16 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-gray-900 dark:text-white">
            Market Profile, Peers &amp; Dividends
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {companyName} ({ticker}) relative return vs. S&amp;P 500, direct industry peers &amp; split-adjusted dividend record
            {data.asOf ? ` · as of ${data.asOf}` : ''}
          </p>
        </div>

        {hasFacts && data.facts && <FactsBadgeStrip facts={data.facts} refYear={refYear} />}
      </div>

      {hasPerf && <PerformanceAlphaGrid performance={data.performance} risk={data.risk} />}

      {(hasPeers || hasDivs) && (
        <div className={`grid gap-5 ${hasPeers && hasDivs ? 'grid-cols-1 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]' : 'grid-cols-1'}`}>
          {hasPeers && <IndustryPeersTable peers={syncedPeers} />}
          {hasDivs && data.dividends && (
            <DividendsCard dividends={data.dividends} payoutRatio={data.payoutRatio} />
          )}
        </div>
      )}
    </section>
  );
}
