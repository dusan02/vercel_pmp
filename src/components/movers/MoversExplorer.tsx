'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import CompanyLogo from '@/components/CompanyLogo';
import { formatCompactNumber, formatMarketCap, formatMarketCapDiff, formatPercent, formatPrice } from '@/lib/utils/heatmapFormat';
import { formatSectorName } from '@/lib/utils/format';
import { SIGMA_LABELS, type SigmaLevel } from '@/services/movers/classify';
import { isMicrocap } from '@/services/movers/liquidity';
import type { MoverRecord } from '@/services/movers/getMovers';
import { classifyAsset } from '@/lib/universe/assetClassification';
import { event } from '@/lib/ga';

export type MoversSortField = 'pct' | 'mcapDiff' | 'volume' | 'sigma';
export type SortDirection = 'asc' | 'desc';
export type MoversAssetTab = 'stocks' | 'etfs' | 'all';

function isMoverEtf(m: MoverRecord): boolean {
  const cls = m.assetClass ?? classifyAsset({ symbol: m.symbol, name: m.name, sector: m.sector });
  return cls === 'ETF' || cls === 'LEVERAGED_ETF';
}

function isMoverLeveragedEtf(m: MoverRecord): boolean {
  const cls = m.assetClass ?? classifyAsset({ symbol: m.symbol, name: m.name, sector: m.sector });
  return cls === 'LEVERAGED_ETF';
}

// ─── Filters ────────────────────────────────────────────────────────────────
interface MoversFilters {
  minPct: number;
  minSigma: number;
  minRvol: number;
  catalyst: 'any' | 'confirmed' | 'earnings' | 'analyst' | 'none';
  minExcess: number;
  minQuality: number;
  megaCapOnly: boolean;
  showMicrocaps: boolean;
}

const DEFAULT_FILTERS: MoversFilters = {
  minPct: 0,
  minSigma: 0,
  minRvol: 0,
  catalyst: 'any',
  minExcess: 0,
  minQuality: 0,
  megaCapOnly: false,
  showMicrocaps: false,
};

const CATALYST_OPTIONS: { value: MoversFilters['catalyst']; label: string }[] = [
  { value: 'any', label: 'Any catalyst' },
  { value: 'confirmed', label: 'Confirmed only' },
  { value: 'earnings', label: 'Earnings' },
  { value: 'analyst', label: 'Analyst action' },
  { value: 'none', label: 'No catalyst' },
];

const EARNINGS_TYPES = new Set(['earnings_beat', 'earnings_miss', 'earnings_mixed', 'earnings_release']);
const ANALYST_TYPES = new Set(['analyst_upgrade', 'analyst_downgrade', 'analyst_action']);

function matchesFilters(m: MoverRecord, f: MoversFilters): boolean {
  if (!f.showMicrocaps && isMicrocap(m)) return false;
  if (f.megaCapOnly && (m.marketCap ?? 0) < 10) return false;
  if (f.minPct > 0 && Math.abs(m.lastChangePct ?? 0) < f.minPct) return false;
  if (f.minSigma > 0 && Math.abs(m.latestMoversZScore ?? 0) < f.minSigma) return false;
  if (f.minRvol > 0 && (m.latestMoversRVOL ?? 0) < f.minRvol) return false;
  if (f.minExcess > 0 && Math.abs(m.analysis?.excessMovePct ?? 0) < f.minExcess) return false;
  if (f.minQuality > 0 && (m.analysis?.pillars?.quality ?? 0) < f.minQuality) return false;
  if (f.catalyst !== 'any') {
    const c = m.analysis?.catalyst;
    if (f.catalyst === 'confirmed' && !(c?.status === 'found' && c.confidence === 'high')) return false;
    if (f.catalyst === 'earnings' && !EARNINGS_TYPES.has(c?.type ?? '')) return false;
    if (f.catalyst === 'analyst' && !ANALYST_TYPES.has(c?.type ?? '')) return false;
    if (f.catalyst === 'none' && c?.status === 'found') return false;
  }
  return true;
}

// ─── Standout superlatives ──────────────────────────────────────────────────
// Each card answers a different "why is this interesting" — distinct symbols
// preferred so the strip shows variety, not one ticker four times.
interface Standout {
  emoji: string;
  label: string;
  stat: string;
  mover: MoverRecord;
}

function computeStandouts(movers: MoverRecord[]): Standout[] {
  const liquid = movers.filter(m => !isMicrocap(m));
  const used = new Set<string>();
  const pick = (sorted: MoverRecord[]): MoverRecord | undefined =>
    sorted.find(m => !used.has(m.symbol)) ?? sorted[0];

  const byAbsMove = [...liquid].sort((a, b) => Math.abs(b.lastChangePct ?? 0) - Math.abs(a.lastChangePct ?? 0));
  const byMcapDiff = [...liquid].filter(m => m.marketCapDiff !== null && Math.abs(m.marketCapDiff) > 0)
    .sort((a, b) => Math.abs(b.marketCapDiff ?? 0) - Math.abs(a.marketCapDiff ?? 0));
  const bySigma = [...liquid].filter(m => m.latestMoversZScore !== null).sort((a, b) => Math.abs(b.latestMoversZScore!) - Math.abs(a.latestMoversZScore!));
  const byRvol = [...liquid].filter(m => (m.latestMoversRVOL ?? 0) >= 1.5).sort((a, b) => (b.latestMoversRVOL ?? 0) - (a.latestMoversRVOL ?? 0));
  const byExcess = [...liquid].filter(m => m.analysis?.excessMovePct !== null && m.analysis?.excessMovePct !== undefined)
    .sort((a, b) => Math.abs(b.analysis!.excessMovePct!) - Math.abs(a.analysis!.excessMovePct!));

  const out: Standout[] = [];
  const add = (
    emoji: string,
    label: string,
    stat: (m: MoverRecord) => string,
    sorted: MoverRecord[],
    preferTrueTop = false,
  ) => {
    const m = preferTrueTop ? sorted[0] : pick(sorted);
    if (!m) return;
    used.add(m.symbol);
    out.push({ emoji, label, stat: stat(m), mover: m });
  };

  // Avoid repeating the % change (already printed in the card header) and never hide
  // the true #1 MCap Δ mover behind a deduplication skip.
  add(
    '🔥',
    'Largest move',
    m => {
      const parts = [formatPrice(m.lastPrice)];
      if (m.marketCapDiff != null && Math.abs(m.marketCapDiff) >= 0.05) {
        parts.push(formatMarketCapDiff(m.marketCapDiff));
      } else if (m.lastVolume && m.lastVolume > 0) {
        parts.push(`${formatCompactNumber(m.lastVolume)} vol`);
      }
      return parts.join(' · ');
    },
    byAbsMove,
    true,
  );
  add('💰', 'Largest MCap Δ', m => formatMarketCapDiff(m.marketCapDiff ?? undefined), byMcapDiff, true);
  add('📊', 'Most unusual', m => `${Math.abs(m.latestMoversZScore!).toFixed(1)}σ`, bySigma);
  add('📈', 'Highest RVOL', m => `${(m.latestMoversRVOL ?? 0).toFixed(1)}× vol`, byRvol);
  add('⚡', 'Biggest vs sector', m => `${(m.analysis!.excessMovePct!) >= 0 ? '+' : ''}${m.analysis!.excessMovePct!.toFixed(1)}% excess`, byExcess);
  return out;
}

// ─── Cell renderers ─────────────────────────────────────────────────────────
const SIGMA_BADGE: Record<SigmaLevel, string> = {
  extreme: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
  very_unusual: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  unusual: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
  normal: 'bg-slate-500/10 text-slate-400 border-slate-500/30',
};

const CONFIDENCE_DOT: Record<string, string> = {
  high: 'bg-emerald-500',
  medium: 'bg-amber-500',
  low: 'bg-slate-400',
};

// Catalyst type → badge styling. Found catalysts get a colored chip so they
// pop; "no catalyst" is deliberately muted/dashed — absence of a catalyst is
// itself a signal worth scanning for.
const CATALYST_BADGE = {
  earnings: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30',
  analyst: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30',
  guidance: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
  corporate: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30',
  flow: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30',
};

function catalystBadgeClass(type: string): string {
  if (type.startsWith('earnings')) return CATALYST_BADGE.earnings;
  if (type.startsWith('analyst')) return CATALYST_BADGE.analyst;
  if (type.startsWith('guidance')) return CATALYST_BADGE.guidance;
  if (['acquisition', 'partnership', 'contract', 'product', 'financing', 'restructuring', 'management', 'legal'].includes(type))
    return CATALYST_BADGE.corporate;
  if (['sector_move', 'market_move', 'unusual_volume'].includes(type)) return CATALYST_BADGE.flow;
  return 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/30';
}

function CatalystCell({ mover }: { mover: MoverRecord }) {
  const a = mover.analysis;
  if (!a) {
    return mover.moversReason ? (
      <div className="text-xs text-slate-600 dark:text-slate-400">
        <span className="font-bold opacity-50 mr-1">{mover.moversCategory}:</span>
        {mover.moversReason}
      </div>
    ) : (
      <span className="text-xs text-slate-400 italic">Analyzing…</span>
    );
  }
  const c = a.catalyst;
  const ev = c.evidence.find(e => e.url);
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1.5">
        {c.status === 'found' ? (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${catalystBadgeClass(c.type)}`}
            title={c.explanation || c.label}
          >
            <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${CONFIDENCE_DOT[c.confidence]}`} title={`${c.confidence} confidence`} />
            {c.label}
          </span>
        ) : c.status === 'unavailable' ? (
          <span className="inline-block px-1.5 py-0.5 rounded border border-slate-300/60 dark:border-slate-600/60 text-[10px] text-slate-400 dark:text-slate-500">
            Catalyst data unavailable
          </span>
        ) : (
          <span
            className="inline-block px-1.5 py-0.5 rounded border border-dashed border-slate-400/60 dark:border-slate-500/60 text-[10px] font-medium text-slate-400 dark:text-slate-500"
            title="No obvious catalyst in Finnhub news, analyst actions, or earnings data — move may be flow-driven"
          >
            No catalyst found
          </span>
        )}
        {ev?.url && (
          <a href={ev.url} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline shrink-0 text-[10px]">[src]</a>
        )}
      </div>
      {(a.sectorChangePct !== null || a.marketChangePct !== null) && (
        <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
          {a.sectorChangePct !== null && `Sector ${a.sectorChangePct >= 0 ? '+' : ''}${a.sectorChangePct.toFixed(1)}%`}
          {a.sectorChangePct !== null && a.marketChangePct !== null && ' · '}
          {a.marketChangePct !== null && `Mkt ${a.marketChangePct >= 0 ? '+' : ''}${a.marketChangePct.toFixed(1)}%`}
          {a.excessMovePct !== null && ` · Excess ${a.excessMovePct >= 0 ? '+' : ''}${a.excessMovePct.toFixed(1)}%`}
        </div>
      )}
      {/* "Why it matters" fallback — turn the dead-end "No catalyst found"
          into an interpretation: a move beyond the sector with no news/analyst
          catalyst is most likely flow/positioning-driven. */}
      {c.status !== 'found' && c.status !== 'unavailable' &&
        a.excessMovePct !== null && Math.abs(a.excessMovePct) >= 1 && (
        <div className="text-[10px] text-slate-400/80 dark:text-slate-500/80 mt-0.5 italic">
          Likely flow-driven — move is beyond sector
        </div>
      )}
    </div>
  );
}

function PillarDetail({ mover }: { mover: MoverRecord }) {
  const p = mover.analysis?.pillars;
  if (!p) return <span className="text-xs text-slate-400 italic">No quality scores available</span>;
  const cell = (name: string, v: number | null) =>
    v === null ? null : (
      <span key={name} className="tabular-nums">
        <span className="text-slate-400">{name}</span>{' '}
        <span className="font-semibold text-slate-700 dark:text-slate-300">{Math.round(v)}</span>
      </span>
    );
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {cell('Valuation', p.valuation)}{cell('Growth', p.growth)}{cell('Profitability', p.profitability)}{cell('Health', p.health)}{cell('Quality', p.quality)}
      {p.ewScore !== null && p.ewMaxPossible !== null && (
        <span className="tabular-nums" title="Early Winners composite score (V5-B, current data)">
          <span className="text-slate-400">EW Score</span>{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-300">{Math.round(p.ewScore)}/{Math.round(p.ewMaxPossible)}</span>
        </span>
      )}
      <Link
        href={`/analysis/${mover.symbol}`}
        className="ml-auto text-blue-500 hover:underline"
        onClick={() => event('ticker_click', { ticker: mover.symbol, click_source: 'movers' })}
      >
        Full analysis →
      </Link>
    </div>
  );
}

interface MoversTableProps {
  title: string;
  rows: MoverRecord[];
  eligibleAnalysis: Set<string>;
  sortBy: MoversSortField;
  sortDir: SortDirection;
  onSort: (field: MoversSortField) => void;
}

function MoversTable({ title, rows, eligibleAnalysis, sortBy, sortDir, onSort }: MoversTableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (sym: string) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(sym)) next.delete(sym); else next.add(sym);
      return next;
    });

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-950">
            <tr className="text-left text-slate-600 dark:text-slate-400">
              <th className="px-2.5 sm:px-3 py-2">Stock</th>
              <th
                className="px-2.5 sm:px-3 py-2 text-right cursor-pointer select-none hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                onClick={() => onSort('pct')}
                title="Sort by % Move"
              >
                <span className="inline-flex items-center gap-1 justify-end">
                  Move
                  {sortBy === 'pct' && (
                    <span className="text-[10px] text-blue-500 font-bold">{sortDir === 'desc' ? '▼' : '▲'}</span>
                  )}
                </span>
              </th>
              <th
                className="px-2.5 sm:px-3 py-2 text-right cursor-pointer select-none hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                onClick={() => onSort('mcapDiff')}
                title="Sort by Market Cap Diff"
              >
                <span className="inline-flex items-center gap-1 justify-end">
                  MCap Δ
                  {sortBy === 'mcapDiff' && (
                    <span className="text-[10px] text-blue-500 font-bold">{sortDir === 'desc' ? '▼' : '▲'}</span>
                  )}
                </span>
              </th>
              <th
                className="px-2 sm:px-3 py-2 text-center cursor-pointer select-none hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                onClick={() => onSort('sigma')}
                title="σ (z-score) — how unusual today's move is relative to this stock's own volatility."
              >
                <span className="inline-flex items-center gap-1 justify-center">
                  σ
                  {sortBy === 'sigma' && (
                    <span className="text-[10px] text-blue-500 font-bold">{sortDir === 'desc' ? '▼' : '▲'}</span>
                  )}
                </span>
              </th>
              <th className="px-3 py-2 hidden sm:table-cell">Catalyst</th>
              <th className="w-7 sm:w-8"><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pct = r.lastChangePct ?? 0;
              const color =
                pct > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : pct < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-600 dark:text-slate-400';

              const sector = r.sector || 'Other';
              const sectorHref = `/sectors/${encodeURIComponent(sector)}`;
              const sigma = r.analysis?.sigmaLevel ?? 'normal';
              const z = r.latestMoversZScore;
              const rvol = r.latestMoversRVOL;

              return (
                <React.Fragment key={r.symbol}>
                <tr
                  className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-950/60 align-top"
                >
                  {/* Stock: logo + ticker + company + sector stacked (+ mobile catalyst) */}
                  <td className="px-2.5 sm:px-3 py-2.5 min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                      <CompanyLogo ticker={r.symbol} size={22} className="rounded" />
                      {eligibleAnalysis.has(r.symbol) ? (
                        <>
                          <Link
                            className="hover:underline"
                            href={`/analysis/${r.symbol}`}
                            onClick={() => event('ticker_click', { ticker: r.symbol, click_source: 'movers' })}
                          >
                            {r.symbol}
                          </Link>
                          {isMoverEtf(r) && (
                            <span className="inline-flex items-center px-1 py-0.2 rounded text-[9px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 shrink-0">
                              {isMoverLeveragedEtf(r) ? 'Lev ETF' : 'ETF'}
                            </span>
                          )}
                          <Link
                            href={`/analysis/${r.symbol}`}
                            onClick={() => event('ticker_click', { ticker: r.symbol, click_source: 'movers' })}
                            className="md:hidden ml-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-[10px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0"
                          >
                            Analyze →
                          </Link>
                        </>
                      ) : (
                        <>
                          <span>{r.symbol}</span>
                          {isMoverEtf(r) && (
                            <span className="inline-flex items-center px-1 py-0.2 rounded text-[9px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 shrink-0">
                              {isMoverLeveragedEtf(r) ? 'Lev ETF' : 'ETF'}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {r.name && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5 max-w-[110px] sm:max-w-[140px] truncate" title={r.name}>
                        {r.name}
                      </div>
                    )}
                    <Link
                      className="block text-[10px] text-slate-400 dark:text-slate-500 hover:underline leading-tight mt-0.5"
                      href={sectorHref}
                    >
                      {formatSectorName(sector)}
                    </Link>
                    <div className="sm:hidden mt-1.5">
                      <CatalystCell mover={r} />
                    </div>
                  </td>
                  {/* Move: % change dominant, price + volume/RVOL underneath */}
                  <td className="px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap">
                    <div className={`tabular-nums font-bold text-base leading-tight ${color}`}>
                      {formatPercent(pct)}
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      {formatPrice(r.lastPrice)}
                    </div>
                    <div className="tabular-nums text-[10px] text-slate-400 leading-tight mt-0.5">
                      {r.lastVolume && r.lastVolume > 0 ? `${formatCompactNumber(r.lastVolume)} vol` : ''}
                      {rvol != null && rvol >= 1.5 && (
                        <span className={`ml-1 font-semibold ${rvol >= 5 ? 'text-blue-600 dark:text-blue-400' : 'text-blue-500/80 dark:text-blue-400/80'}`} title={`Relative volume ${rvol.toFixed(1)}× normal`}>
                          {rvol.toFixed(1)}×
                        </span>
                      )}
                    </div>
                  </td>
                  {/* MCap Δ: formatted diff + market cap underneath */}
                  <td className="px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap">
                    <div className={`tabular-nums font-semibold text-sm leading-tight ${
                      (r.marketCapDiff ?? 0) > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : (r.marketCapDiff ?? 0) < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-400'
                    }`}>
                      {r.marketCapDiff != null && Math.abs(r.marketCapDiff) > 0
                        ? formatMarketCapDiff(r.marketCapDiff)
                        : '—'}
                    </div>
                    {r.marketCap != null && r.marketCap > 0 && (
                      <div className="tabular-nums text-[10px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5" title={`Market cap: $${formatMarketCap(r.marketCap)}`}>
                        ${formatMarketCap(r.marketCap)} cap
                      </div>
                    )}
                  </td>
                  {/* σ: badge + plain-language tier */}
                  <td className="px-2 sm:px-3 py-2.5 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${SIGMA_BADGE[sigma]}`}
                      title={`σ (z-score) ${z?.toFixed(1) ?? '—'} — today's move is ${Math.abs(z ?? 0).toFixed(1)} standard deviations from this stock's typical daily move. It measures unusualness relative to the stock's own volatility, so a big % move can still be 'Normal' for a volatile stock.`}
                    >
                      {z !== null ? `${Math.abs(z).toFixed(1)}σ` : '—'}
                    </span>
                    <div className="text-[9px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                      {SIGMA_LABELS[sigma]}
                    </div>
                  </td>
                  {/* Catalyst (desktop/tablet column) */}
                  <td className="px-3 py-2.5 hidden sm:table-cell">
                    <CatalystCell mover={r} />
                  </td>
                  {/* Analysis CTA + expand quality scores */}
                  <td className="pr-2 py-2.5 align-top whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-1">
                      {eligibleAnalysis.has(r.symbol) && (
                        <Link
                          href={`/analysis/${r.symbol}`}
                          onClick={() => event('ticker_click', { ticker: r.symbol, click_source: 'movers' })}
                          className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                          title={`Open full ${r.symbol} analysis`}
                        >
                          Analysis →
                        </Link>
                      )}
                      <button
                        onClick={() => toggle(r.symbol)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 text-xs px-1"
                        title={expanded.has(r.symbol) ? 'Hide quality scores' : 'Show quality scores (V/G/P/H/Q/EW)'}
                        aria-expanded={expanded.has(r.symbol)}
                      >
                        {expanded.has(r.symbol) ? '▾' : '▸'}
                      </button>
                    </div>
                  </td>
                </tr>
                {expanded.has(r.symbol) && (
                  <tr className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
                    <td colSpan={6} className="px-4 py-2.5">
                      <PillarDetail mover={r} />
                    </td>
                  </tr>
                )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ─── Standout strip ─────────────────────────────────────────────────────────
function StandoutCard({ s }: { s: Standout }) {
  const { mover } = s;
  const pct = mover.lastChangePct ?? 0;
  const color = pct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const catalystLabel = mover.analysis?.catalyst.status === 'found' ? mover.analysis.catalyst.label : null;

  return (
    <Link
      href={`/analysis/${mover.symbol}`}
      onClick={() => event('ticker_click', { ticker: mover.symbol, click_source: 'movers' })}
      className="flex-1 min-w-[170px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-sm transition-all"
    >
      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500">
        {s.emoji} {s.label}
      </div>
      <div className="flex items-center gap-1.5 mt-1">
        <CompanyLogo ticker={mover.symbol} size={18} className="rounded" />
        <span className="font-bold text-sm text-slate-900 dark:text-slate-100">{mover.symbol}</span>
        <span className={`ml-auto tabular-nums font-bold text-sm ${color}`}>{formatPercent(pct)}</span>
      </div>
      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
        {s.stat}
      </div>
      {catalystLabel && (
        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={catalystLabel}>
          {catalystLabel}
        </div>
      )}
    </Link>
  );
}

// ─── Explorer ───────────────────────────────────────────────────────────────
interface MoversExplorerProps {
  gainers: MoverRecord[];
  losers: MoverRecord[];
  eligibleSymbols: string[];
}

type MoversView = 'gainers' | 'losers' | 'active';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export function MoversExplorer({ gainers, losers, eligibleSymbols }: MoversExplorerProps) {
  const [filters, setFilters] = useState<MoversFilters>(DEFAULT_FILTERS);
  const [assetTab, setAssetTab] = useState<MoversAssetTab>('stocks');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [view, setView] = useState<MoversView>('gainers');
  const [sortBy, setSortBy] = useState<MoversSortField>('pct');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const eligibleAnalysis = useMemo(() => new Set(eligibleSymbols), [eligibleSymbols]);

  // Client-side SWR poll keeps the table fresh and self-heals across session boundaries or stale ISR cache
  const { data } = useSWR<{ movers?: MoverRecord[] }>(
    '/api/stocks/movers?limit=100',
    fetcher,
    {
      refreshInterval: 30000,
      revalidateOnFocus: true,
    }
  );

  const effectiveGainers = useMemo(() => {
    if (data?.movers && Array.isArray(data.movers) && data.movers.length > 0) {
      return data.movers.filter(m => (m.lastChangePct ?? 0) > 0.01);
    }
    return gainers;
  }, [data, gainers]);

  const effectiveLosers = useMemo(() => {
    if (data?.movers && Array.isArray(data.movers) && data.movers.length > 0) {
      return data.movers.filter(m => (m.lastChangePct ?? 0) < -0.01);
    }
    return losers;
  }, [data, losers]);

  const allMovers = useMemo(() => [...effectiveGainers, ...effectiveLosers], [effectiveGainers, effectiveLosers]);

  const assetCounts = useMemo(() => {
    const base = allMovers.filter(m => matchesFilters(m, filters));
    let stocks = 0;
    let etfs = 0;
    for (const m of base) {
      if (isMoverEtf(m)) etfs++;
      else stocks++;
    }
    return { stocks, etfs, all: base.length };
  }, [allMovers, filters]);

  const matchesAsset = (m: MoverRecord) => {
    if (assetTab === 'all') return true;
    const etf = isMoverEtf(m);
    return assetTab === 'etfs' ? etf : !etf;
  };

  const standouts = useMemo(() => computeStandouts(allMovers.filter(matchesAsset)), [allMovers, assetTab]);

  const handleSort = (field: MoversSortField) => {
    let nextDir: SortDirection = 'desc';
    if (sortBy === field) {
      nextDir = sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      nextDir = 'desc';
    }
    setSortBy(field);
    setSortDir(nextDir);
    event('movers_sort', { sort_by: field, sort_dir: nextDir });
  };

  const filteredGainers = useMemo(() => {
    const list = effectiveGainers.filter(m => matchesFilters(m, filters) && matchesAsset(m));
    return list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'mcapDiff') {
        diff = (b.marketCapDiff ?? 0) - (a.marketCapDiff ?? 0);
      } else if (sortBy === 'volume') {
        diff = (b.lastVolume ?? 0) - (a.lastVolume ?? 0);
      } else if (sortBy === 'sigma') {
        diff = Math.abs(b.latestMoversZScore ?? 0) - Math.abs(a.latestMoversZScore ?? 0);
      } else {
        diff = (b.lastChangePct ?? 0) - (a.lastChangePct ?? 0);
      }
      return sortDir === 'desc' ? diff : -diff;
    });
  }, [effectiveGainers, filters, assetTab, sortBy, sortDir]);

  const filteredLosers = useMemo(() => {
    const list = effectiveLosers.filter(m => matchesFilters(m, filters) && matchesAsset(m));
    return list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'mcapDiff') {
        diff = (a.marketCapDiff ?? 0) - (b.marketCapDiff ?? 0);
      } else if (sortBy === 'volume') {
        diff = (b.lastVolume ?? 0) - (a.lastVolume ?? 0);
      } else if (sortBy === 'sigma') {
        diff = Math.abs(b.latestMoversZScore ?? 0) - Math.abs(a.latestMoversZScore ?? 0);
      } else {
        diff = (a.lastChangePct ?? 0) - (b.lastChangePct ?? 0);
      }
      return sortDir === 'desc' ? diff : -diff;
    });
  }, [effectiveLosers, filters, assetTab, sortBy, sortDir]);

  const mostActive = useMemo(() => {
    const list = [...effectiveGainers, ...effectiveLosers].filter(m => matchesFilters(m, filters) && matchesAsset(m));
    return list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'mcapDiff') {
        diff = Math.abs(b.marketCapDiff ?? 0) - Math.abs(a.marketCapDiff ?? 0);
      } else if (sortBy === 'pct') {
        diff = Math.abs(b.lastChangePct ?? 0) - Math.abs(a.lastChangePct ?? 0);
      } else if (sortBy === 'sigma') {
        diff = Math.abs(b.latestMoversZScore ?? 0) - Math.abs(a.latestMoversZScore ?? 0);
      } else {
        diff = ((b.lastVolume ?? 0) * (b.lastPrice ?? 0)) - ((a.lastVolume ?? 0) * (a.lastPrice ?? 0));
      }
      return sortDir === 'desc' ? diff : -diff;
    }).slice(0, 50);
  }, [effectiveGainers, effectiveLosers, filters, assetTab, sortBy, sortDir]);

  const hiddenMicrocaps = useMemo(
    () => (filters.showMicrocaps ? 0 : allMovers.filter(m => isMicrocap(m) && matchesFilters(m, { ...filters, showMicrocaps: true })).length),
    [allMovers, filters]);

  const filtersActive = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);
  const set = <K extends keyof MoversFilters>(k: K, v: MoversFilters[K]) => {
    setFilters(prev => ({ ...prev, [k]: v }));
    event('movers_filter', { filter_key: k, filter_value: String(v) });
  };

  const inputCls = 'w-16 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300 tabular-nums';

  return (
    <div>
      {/* Standout movers — each card answers a different "why interesting" */}
      {standouts.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide mb-2">Today's standout movers</h2>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {standouts.map(s => <StandoutCard key={`${s.label}-${s.mover.symbol}`} s={s} />)}
          </div>
        </section>
      )}

      {/* Quick 1-click presets + Advanced filter toggle (clean on desktop & mobile) */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mr-1 hidden sm:inline">
          Presets:
        </span>
        {([
          {
            id: 'earnings',
            label: '🔥 Earnings',
            active: filters.catalyst === 'earnings',
            toggle: () => set('catalyst', filters.catalyst === 'earnings' ? 'any' : 'earnings'),
          },
          {
            id: 'unusual',
            label: '📊 Unusual ≥ 2σ',
            active: filters.minSigma >= 2,
            toggle: () => set('minSigma', filters.minSigma >= 2 ? 0 : 2),
          },
          {
            id: 'megacap',
            label: '💰 Mega-Caps ($10B+)',
            active: filters.megaCapOnly,
            toggle: () => set('megaCapOnly', !filters.megaCapOnly),
          },
          {
            id: 'rvol',
            label: '⚡ High RVOL ≥ 2×',
            active: filters.minRvol >= 2,
            toggle: () => set('minRvol', filters.minRvol >= 2 ? 0 : 2),
          },
        ]).map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={preset.toggle}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
              preset.active
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400'
            }`}
          >
            {preset.label}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setAdvancedOpen(v => !v)}
          aria-expanded={advancedOpen}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
            advancedOpen || filtersActive
              ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100'
              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span>{advancedOpen ? 'Hide Filters' : 'Advanced'}</span>
          {filtersActive && <span className="w-1.5 h-1.5 rounded-full bg-blue-600" aria-hidden="true" />}
        </button>

        {filtersActive && (
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline ml-1"
          >
            Reset
          </button>
        )}

        <span className="ml-auto text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          {filteredGainers.length + filteredLosers.length} movers
        </span>
      </div>

      {/* Advanced numeric filters — collapsible on desktop & mobile */}
      {advancedOpen && (
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-4 py-3">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Filters</span>
        <label htmlFor="movers-min-pct" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          |%| ≥
          <input id="movers-min-pct" name="minPct" type="number" min="0" step="1" className={inputCls} value={filters.minPct || ''} placeholder="0"
            onChange={e => set('minPct', parseFloat(e.target.value) || 0)} />
        </label>
        <label htmlFor="movers-min-sigma" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          σ ≥
          <input id="movers-min-sigma" name="minSigma" type="number" min="0" step="0.5" className={inputCls} value={filters.minSigma || ''} placeholder="0"
            onChange={e => set('minSigma', parseFloat(e.target.value) || 0)} />
        </label>
        <label htmlFor="movers-min-rvol" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          RVOL ≥
          <input id="movers-min-rvol" name="minRvol" type="number" min="0" step="0.5" className={inputCls} value={filters.minRvol || ''} placeholder="0"
            onChange={e => set('minRvol', parseFloat(e.target.value) || 0)} />
        </label>
        <label htmlFor="movers-min-excess" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          Excess ≥
          <input id="movers-min-excess" name="minExcess" type="number" min="0" step="1" className={inputCls} value={filters.minExcess || ''} placeholder="0"
            onChange={e => set('minExcess', parseFloat(e.target.value) || 0)} />
        </label>
        <label htmlFor="movers-min-quality" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          Quality ≥
          <input id="movers-min-quality" name="minQuality" type="number" min="0" max="100" step="5" className={inputCls} value={filters.minQuality || ''} placeholder="0"
            onChange={e => set('minQuality', parseFloat(e.target.value) || 0)} />
        </label>
        <select
          id="movers-catalyst"
          name="catalyst"
          aria-label="Filter by catalyst type"
          className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300"
          value={filters.catalyst}
          onChange={e => set('catalyst', e.target.value as MoversFilters['catalyst'])}
        >
          {CATALYST_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor="movers-show-microcaps" className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer" title="Show stocks priced under $5 or under $1M dollar volume">
          <input id="movers-show-microcaps" name="showMicrocaps" type="checkbox" checked={filters.showMicrocaps} onChange={e => set('showMicrocaps', e.target.checked)} className="rounded" />
          Microcaps
        </label>
      </div>
      )}

      {/* View tabs, Asset class (Stocks / ETFs / All), and Sort controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {([
              ['gainers', `Gainers ${filteredGainers.length}`],
              ['losers', `Losers ${filteredLosers.length}`],
              ['active', `Most Active ${mostActive.length}`],
            ] as [MoversView, string][]).map(([key, label]) => (
              <button
                key={key}
                onClick={() => { setView(key); event('movers_view', { view: key }); }}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${view === key
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                    : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400 dark:bg-transparent dark:text-slate-400 dark:border-white/10'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Stocks vs ETFs segmented toggle */}
          <div
            role="tablist"
            aria-label="Filter movers by asset class"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5 text-xs shrink-0"
          >
            {([
              ['stocks', `Stocks ${assetCounts.stocks}`],
              ['etfs', `ETFs ${assetCounts.etfs}`],
              ['all', `All ${assetCounts.all}`],
            ] as [MoversAssetTab, string][]).map(([key, label]) => {
              const active = assetTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => { setAssetTab(key); event('movers_asset_tab', { asset_tab: key }); }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-medium hidden sm:inline shrink-0">Sort:</span>
          {([
            ['pct', '% Move'],
            ['mcapDiff', 'MCap Δ'],
            ['volume', 'Volume'],
            ['sigma', 'σ (Z-score)'],
          ] as [MoversSortField, string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => handleSort(key)}
              className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                sortBy === key
                  ? 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700 font-semibold'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800'
              }`}
            >
              {label} {sortBy === key ? (sortDir === 'desc' ? '↓' : '↑') : ''}
            </button>
          ))}
        </div>
      </div>

      <div className={view === 'gainers' ? '' : 'hidden'}>
        <MoversTable
          title="Top Gainers"
          rows={filteredGainers}
          eligibleAnalysis={eligibleAnalysis}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={handleSort}
        />
      </div>
      <div className={view === 'losers' ? '' : 'hidden'}>
        <MoversTable
          title="Top Losers"
          rows={filteredLosers}
          eligibleAnalysis={eligibleAnalysis}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={handleSort}
        />
      </div>
      <div className={view === 'active' ? '' : 'hidden'}>
        <MoversTable
          title="Most Active"
          rows={mostActive}
          eligibleAnalysis={eligibleAnalysis}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={handleSort}
        />
      </div>

      {hiddenMicrocaps > 0 && (
        <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
          {hiddenMicrocaps} microcap mover{hiddenMicrocaps !== 1 ? 's' : ''} hidden (&lt;$5 or &lt;$1M volume) — enable “Microcaps” above to include them.
        </p>
      )}
    </div>
  );
}
