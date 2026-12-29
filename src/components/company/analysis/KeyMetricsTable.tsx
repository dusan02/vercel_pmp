'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnalysisData, ValuationHistoryStat } from './types';
import { MetricCardDef, StatusType, StatusBadge, VALUE_COLORS } from '../shared/MetricCard';
import { summarizeLossYears, capexCycleContext } from '@/lib/utils/analysisMath';
import { isPeDistorted } from '@/lib/analysis/peDistortion';
import { formatOrdinal, formatFiscalPeriodLabel } from '@/lib/utils/format';
import { beneishGrowthDistorted } from '@/services/analysis/pillars';
import { buildSnapshotCells } from './sections/FinancialSnapshot';
import {
    InsiderTransactionsBody,
    InsiderActivitySummary,
    InsiderSentimentStrip,
    type InsiderTransactionData,
} from './sections/InsiderTransactionsSection';
import { ShortInterestCard } from './sections/ShortInterestCard';
import type { MarketPositioningData } from '@/lib/analysis/marketPositioning';
import type { InsiderTxLike } from '@/lib/utils/analysisMath';

/** Tooltip suffix: "10Y range 5.5x–50.1x · 72nd percentile" (own TTM basis). */
function histTip(stat: ValuationHistoryStat | undefined, unit: 'x' | '%'): string {
    if (!stat || stat.percentile == null || stat.min == null || stat.max == null) return '';
    const f = (v: number) => unit === '%'
        ? `${(Math.abs(v * 100) < 0.05 ? 0 : v * 100).toFixed(1)}%`
        : `${v.toFixed(1)}x`;
    const yrs = stat.years != null && stat.years >= 1 ? `${Math.round(stat.years)}Y` : 'hist.';
    const p = stat.percentile;
    const pctText = p >= 99 ? 'highest in history' : p <= 1 ? 'lowest in history' : `${formatOrdinal(p)} pct`;
    return ` — vs own ${yrs} history: ${f(stat.min)}–${f(stat.max)} · ${pctText}`;
}

interface Props {
    data: AnalysisData;
    ticker?: string;
    insiderTransactions?: InsiderTransactionData[];
    insiderActivity?: InsiderTxLike[];
    positioning?: MarketPositioningData | null;
    /** When true, Insider Transactions & Short Interest are rendered in the standalone Smart Money section instead */
    hidePositioning?: boolean;
}

// ── Build all metrics — every flow metric shares the same TTM as-of period ───
export function buildMetrics(data: AnalysisData) {
    const m = data.metrics;
    const bs = data.balanceSheet;
    const mcap = data.ticker?.lastMarketCap ? data.ticker.lastMarketCap * 1e9 : null;

    const pct = (v: number | null | undefined) => v != null ? `${(v * 100).toFixed(1)}%` : 'N/A';
    const yr  = (v: number | null | undefined) => v != null ? (v === 0 ? 'Net Cash' : `${v.toFixed(1)}y`) : 'N/A';
    const mul = (v: number | null | undefined, d = 2) => v != null ? `${v.toFixed(d)}x` : 'N/A';

    function fmtB(val: number | null | undefined): string {
        if (val == null) return 'N/A';
        const absVal = Math.abs(val);
        if (absVal >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
        if (absVal >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
        if (absVal >= 1e6) return `$${(val / 1e6).toFixed(2)}M`;
        return `$${val.toFixed(0)}`;
    }

    const ttm = data.ttm;
    const fh = data.finnhub;
    const hasNegEquity = bs?.totalEquity != null && bs.totalEquity <= 0;

    // One consistent source per metric: our own TTM/snapshot math always wins
    // when computable, so every row shares the same as-of period AND matches
    // the pillar radar (which is always own-statement based). Finnhub fills
    // gaps only — it computes on its own basis, so preferring it when our
    // statements age past a threshold produced two different numbers for the
    // same metric on one page (PM: net margin 27.9 vs radar 26.7).
    const pick = <T,>(ours: T | null, fhVal: T | null): T | null =>
        ours ?? fhVal;

    // ROE: canonical server value (Average Equity, Phase D) first, else own TTM ending fallback, else Finnhub.
    // If equity is negative, ROE is suppressed — show 'Neg. Equity' instead.
    const ourRoe = m?.roe !== undefined
        ? m.roe
        : ((ttm?.netIncome != null && bs?.totalEquity != null && bs.totalEquity > 0) ? ttm.netIncome / bs.totalEquity : null);
    const roe = (hasNegEquity || m?.roeStatus === 'negative_equity')
        ? null
        : pick(ourRoe, fh?.roe != null ? fh.roe / 100 : null);
    const ourNm = (ttm?.netIncome != null && ttm?.revenue != null && ttm.revenue > 0) ? ttm.netIncome / ttm.revenue : null;
    const netMar = pick(ourNm, fh?.netMargin != null ? fh.netMargin / 100 : null);
    const ourGm = (ttm?.grossProfit != null && ttm?.revenue != null && ttm.revenue > 0) ? ttm.grossProfit / ttm.revenue : null;
    const grossMar = pick(ourGm, fh?.grossMargin != null ? fh.grossMargin / 100 : null);
    // P/B, P/S: same source rule. Negative equity makes P/B meaningless —
    // a distorted P/B could satisfy "< 3" and earn a green badge.
    const ourPb = (mcap != null && bs?.totalEquity != null && bs.totalEquity > 0) ? mcap / bs.totalEquity : null;
    const pbRatio = hasNegEquity ? null : pick(ourPb, fh?.pbRatio ?? null);
    const ourPs = (mcap != null && ttm?.revenue != null && ttm.revenue > 0) ? mcap / ttm.revenue : null;
    const psRatio = pick(m?.psRatio ?? ourPs, fh?.psRatio ?? null);

    const altZ   = m?.altmanZ ?? m?.zScore ?? null;
    const debtRp = m?.debtRepaymentYears ?? m?.debtRepaymentTime ?? null;
    const intCov = m?.interestCoverage ?? fh?.interestCoverage ?? null;
    const cr     = pick(bs?.currentRatio ?? null, fh?.currentRatio ?? null);
    const nde    = bs?.netDebtToEbit ?? null;
    const rawDte = pick(bs?.debtToEquity ?? null, fh?.debtEquityRatio ?? null);
    const dte = !hasNegEquity && rawDte != null && Number.isFinite(rawDte) && rawDte >= 0 ? rawDte : null;
    const cashDebt = (bs?.cash != null && bs?.totalDebt != null && bs.totalDebt > 0) ? bs.cash / bs.totalDebt : (bs?.totalDebt === 0 ? Infinity : null);
    const fcfMar = m?.fcfMargin ?? null;
    const fcfCon = m?.fcfConversion ?? null;
    const rCagr  = data.revenueCagr ?? null;
    const niCagr = data.netIncomeCagr ?? null;
    const pe     = m?.currentPe ?? null;
    const fcfY   = m?.fcfYield ?? null;
    const pio    = data.piotroskiScore ?? null;
    const ben    = data.beneishScore ?? null;
    const benLeg = data.pillars?.quality?.legs.find(l => l.key === 'beneish');
    const benDistorted = Boolean(
        benLeg?.note?.toLowerCase().includes('not meaningful') ||
        beneishGrowthDistorted({ beneish: ben, revenueGrowthYoY: fh?.revenueGrowth ?? null }),
    );
    const mv     = data.marginStability ?? null;
    const lossHistory = summarizeLossYears(data.statements ?? []);
    const dil    = bs?.dilution5y;
    const sbc    = bs?.sbcRatio;
    // ROIC: canonical server value (Average Invested Capital + sector gating, Phase D).
    // When sector-inapplicable (banks, insurers, capital markets, REITs), suppress ROIC completely
    // rather than falling back to a distorted industrial multiple.
    const roicNotApplicable = m?.roicStatus === 'not_applicable_sector';
    const investedCap = (bs?.totalEquity != null && bs?.cash != null)
        ? bs.totalEquity + (bs.totalDebt ?? 0) - bs.cash
        : null;
    const ourRoic = m?.roic !== undefined
        ? m.roic
        : (ttm?.ebit != null && investedCap != null && investedCap > 0 ? (ttm.ebit * 0.79) / investedCap : null);
    const roic = roicNotApplicable ? null : pick(ourRoic, fh?.roic != null ? fh.roic / 100 : null);
    // Forward P/E: prefer canonical server-computed value (m?.forwardPe) so Key Metrics,
    // Verdict, Valuation Pillar, Compare, and Scenario Lab always share one validated NTM P/E.
    const fpe = m?.forwardPe
        ?? (fh?.forwardPe != null && fh.forwardPe >= 1 && fh.forwardPe <= 500 ? fh.forwardPe : null);
    // EV/EBIT: own TTM value (D&A not in our data → EBIT, not EBITDA). Finnhub's
    // EV/EBITDA fills the gap but stays labeled as its own metric.
    const evEbit = m?.evEbit ?? null;
    const evEbitda = evEbit ?? fh?.evEbitda ?? null;
    const evLabel = evEbit != null ? 'EV/EBIT' : 'EV/EBITDA';
    const vh = data.valuationHistoryStats;
    // Depressed-EPS distortion: a collapsed TTM EPS inflates the multiple
    // (STM ~308×) — label it instead of reading it as plain "expensive".
    const peDistorted = isPeDistorted(pe, vh?.pe?.median ?? null);
    // Finnhub's PEG derives from their own P/E basis. When their P/E diverges
    // >2× from our displayed TTM P/E, their PEG answers a different question —
    // showing it next to our P/E would be internally contradictory.
    const fhPe = fh?.peRatio ?? null;
    const peDivergent = fhPe != null && pe != null && pe > 0 && (fhPe / pe > 2 || fhPe / pe < 0.5);
    const peg = !peDivergent ? (fh?.pegRatio ?? null) : null;

    // Flow metrics — all TTM, one as-of period. Using the sankey period here
    // once produced a contradiction: FCF margin 29% (TTM) next to True FCF
    // 1.9% (last FY, a capex-heavy year). Same basis for every row now.
    const ttmRev = ttm?.revenue ?? null;
    const ttmOcf = ttm?.operatingCashFlow ?? null;
    const ttmCapex = ttm?.capex ?? null;
    const ttmSbc = ttm?.sbc ?? null;
    const safeDiv = (num: number | null | undefined, den: number | null | undefined) =>
        num != null && den != null && den > 0 ? num / den : null;
    const opMargin = safeDiv(ttm?.ebit, ttmRev);
    const trueFcfM = (ttmOcf != null && ttmCapex != null)
        ? safeDiv(ttmOcf - Math.abs(ttmCapex) - (ttmSbc ?? 0), ttmRev) : null;
    const capexRev = ttmCapex != null ? safeDiv(Math.abs(ttmCapex), ttmRev) : null;
    const sbcRev = safeDiv(ttmSbc, ttmRev);
    // Heavy-investment-cycle caveat for FCF-based rows — high CapEx/OCF means
    // reported FCF understates normalized earning power (AMZN/META AI buildout).
    const capexCtx = capexCycleContext(ttmOcf, ttmCapex);
    const capexTip = capexCtx != null ? ` · ${capexCtx.text}` : '';

    // Unified P/FCF: same TTM Free Cash Flow basis as FCF Yield & FREE CF.
    // Never fall back to a positive Finnhub P/FCF when our own TTM FCF is <= 0.
    const ownTtmFcf = (ttmOcf != null && ttmCapex != null)
        ? ttmOcf - Math.abs(ttmCapex)
        : null;
    const hasOwnFcf = ownTtmFcf != null || (fcfY != null && m?.fcfYieldSource !== 'finnhub');
    const isNegativeFcf = (ownTtmFcf != null && ownTtmFcf <= 0) || (fcfY != null && fcfY <= 0);
    let pfcf: number | null = null;
    let pfcfSource: 'ttm' | 'history' | 'finnhub' | null = null;
    if (m?.priceFreeCashFlowSource !== undefined) {
        pfcf = m.priceFreeCashFlow ?? null;
        pfcfSource = m.priceFreeCashFlowSource;
    } else if (hasOwnFcf) {
        if (ownTtmFcf != null && mcap != null && mcap > 0) {
            pfcf = ownTtmFcf > 0 ? mcap / ownTtmFcf : null;
            pfcfSource = 'ttm';
        } else if (fcfY != null) {
            pfcf = fcfY > 0 ? 1 / fcfY : null;
            pfcfSource = m?.fcfYieldSource === 'history' ? 'history' : 'ttm';
        }
    } else if (fh?.priceFreeCashFlow != null && fh.priceFreeCashFlow > 0) {
        pfcf = fh.priceFreeCashFlow;
        pfcfSource = 'finnhub';
    }
    // Canonical own-statement EV/Sales, Cash/Share, Book Value/Share (same
    // snapshot & share-count basis as P/S, P/B, and Balance Sheet).
    // Guard Finnhub per-share fallbacks against Class A/B unit leaks (>20x share price).
    const shareCountForPs = bs?.sharesOutstanding != null && bs.sharesOutstanding > 0
        ? bs.sharesOutstanding
        : (data.ticker?.sharesOutstanding != null && data.ticker.sharesOutstanding > 0
            ? data.ticker.sharesOutstanding
            : null);
    const livePriceForGuard = data.ticker?.lastPrice ?? null;
    const isSanePerShare = (v: number | null | undefined) =>
        v != null && Number.isFinite(v) && (livePriceForGuard == null || livePriceForGuard <= 0 || Math.abs(v) <= livePriceForGuard * 20);

    const ourEvNow = mcap != null && bs?.netDebt != null ? mcap + bs.netDebt : null;
    const ourEvSales = m?.evSales ?? (ourEvNow != null && ourEvNow > 0 && ttmRev != null && ttmRev > 0 ? ourEvNow / ttmRev : null);
    const evSales = ourEvSales ?? (ttmRev == null ? (fh?.evSales ?? null) : null);

    const ourCps = m?.cashPerShare ?? (bs?.cash != null && shareCountForPs != null ? bs.cash / shareCountForPs : null);
    const cps = ourCps ?? (isSanePerShare(fh?.cashPerShare) ? fh!.cashPerShare! : null);

    const ourBvps = m?.bookValuePerShare ?? (bs?.totalEquity != null && shareCountForPs != null ? bs.totalEquity / shareCountForPs : null);
    const bvps = ourBvps ?? (isSanePerShare(fh?.bookValuePerShare) ? fh!.bookValuePerShare! : null);

    // Finnhub-only fields — no own-statement source, shown as fetched
    // (percent-basis fields get /100 so they share the decimal convention
    // used by pct(); ratio/$ fields display raw)
    const divY = fh?.dividendYield ?? null;
    const payout = fh?.payoutRatio ?? null;
    const beta = fh?.beta ?? null;
    const roa = m?.roa !== undefined
        ? (m.roa ?? (fh?.roa != null ? fh.roa / 100 : null))
        : (fh?.roa != null ? fh.roa / 100 : null);
    const quick = fh?.quickRatio ?? null;
    const aturn = fh?.assetTurnover ?? null;

    // Unified PEG: prefer PMP's own Valuation-pillar PEG so Key Metrics and the
    // Valuation score breakdown show one consistent number; fall back to guarded
    // Finnhub PEG only when the pillar leg is unavailable.
    const pillarPegVal = data.pillars?.valuation.legs.find(l => l.key === 'peg')?.value ?? null;
    const displayPeg = pillarPegVal ?? peg;
    const pegIsPmp = pillarPegVal != null;
    // epsCagr5y reaches the payload only inside the pillars legs (computeMetrics
    // feeds it to the radar but doesn't export it top-level) — read the leg
    // value so this table shows exactly what the radar scored.
    const epsCagr = data.epsCagr5y
        ?? data.pillars?.growth.legs.find(l => l.key === 'epsCagr5y')?.value
        ?? null;
    const fwdGrowth = m?.forwardImpliedGrowth ?? null;

    const def = (
        label: string, value: string,
        statusType: StatusType, statusLabel: string, hint: string,
        primary = false
    ): MetricCardDef => ({ label, value, statusType, statusLabel, hint, primary });

    const peBasis = m?.peBasis ?? null;
    const peBasisTip = peBasis === 'COMMON'
        ? ' (common shareholders NI)'
        : peBasis === 'CONSOLIDATED_FALLBACK'
        ? ' (fallback: consolidated NI, NCI unseparated)'
        : '';

    const isFinInst = m?.leverageSector === 'financial_institution';
    const isFcfInapplicable = isFinInst || m?.fcfComparable === false;
    // Grouped by the five pillars — the first rows of each group are the
    // actual leg inputs that produce that pillar's radar score.
    const valuation: MetricCardDef[] = [
        peDistorted
            ? def('P/E (TTM)', `${pe!.toFixed(0)}x`, 'warn', 'Distorted', `TTM earnings are temporarily depressed — this multiple overstates expensiveness. Forward P/E is a better guide${peBasisTip}${histTip(vh?.pe, 'x')}`, true)
            : def('P/E (TTM)', pe != null ? `${pe.toFixed(1)}x` : 'N/A', pe == null ? 'neutral' : pe < 15 ? 'good' : pe <= 25 ? 'neutral' : pe <= 35 ? 'warn' : 'bad', pe == null ? '-' : pe < 15 ? 'Cheap' : pe <= 25 ? 'Fair' : 'Expensive', `Price / derived TTM EPS (own statements net income / shares — may differ from SEC diluted-EPS P/E when convertibles exist)${peBasisTip}${histTip(vh?.pe, 'x')}`, true),
        def(
            'P/FCF',
            isFcfInapplicable ? 'N/A (Sector)' : pfcf != null ? `${pfcf.toFixed(1)}x` : 'N/A',
            isFcfInapplicable ? 'neutral' : isNegativeFcf ? 'bad' : pfcf == null ? 'neutral' : pfcf < 15 ? 'good' : pfcf <= 30 ? 'neutral' : pfcf <= 45 ? 'warn' : 'bad',
            isFcfInapplicable ? 'Sector N/A' : isNegativeFcf ? 'Negative FCF' : pfcf == null ? '-' : pfcf < 15 ? 'Cheap' : pfcf <= 30 ? 'Fair' : 'Expensive',
            isFcfInapplicable
                ? 'Industrial P/FCF is not comparable for banks, insurers, and brokers — use P/E and P/B instead'
                : `${pfcfSource === 'finnhub' ? 'Price / Free Cash Flow per share (Finnhub fallback — own TTM FCF unavailable)' : 'Market Cap / TTM Free Cash Flow (own statements) — same basis as FCF yield'}. N/A when FCF ≤ 0${capexTip}`,
        ),
        def(
            'FCF Yield',
            isFcfInapplicable ? 'N/A (Sector)' : pct(fcfY),
            isFcfInapplicable || fcfY == null ? 'neutral' : fcfY > 0.05 ? 'good' : fcfY < 0 ? 'bad' : 'warn',
            isFcfInapplicable ? 'Sector N/A' : fcfY == null ? '-' : fcfY > 0.05 ? 'Value' : fcfY < 0 ? 'Negative' : 'Low',
            isFcfInapplicable
                ? 'Industrial FCF Yield is not comparable for banks, insurers, and brokers'
                : `${m?.fcfYieldSource === 'finnhub' ? 'Inverse of Finnhub P/FCF (own TTM FCF unavailable)' : m?.fcfYieldSource === 'history' ? 'Latest stored TTM FCF / Market Cap' : 'TTM (OCF − CapEx) / Market Cap'}${histTip(vh?.fcfYield, '%')}${capexTip}`,
        ),
        (() => {
            // Never grade a stock "Cheap" on P/S when it sits at/above the 75th
            // percentile of its own 5-year P/S history (e.g. low-margin retailers
            // like WMT at 1.34x = 91st percentile).
            const psHistHigh = vh?.ps?.percentile != null && vh.ps.percentile >= 75;
            const psStatus: StatusType = psRatio == null
                ? 'neutral'
                : psHistHigh
                    ? 'warn'
                    : psRatio < 2 ? 'good' : psRatio <= 5 ? 'neutral' : psRatio <= 10 ? 'warn' : 'bad';
            const psLabel = psRatio == null
                ? '-'
                : psHistHigh
                    ? 'Hist. high'
                    : psRatio < 2 ? 'Cheap' : psRatio <= 5 ? 'Fair' : 'Expensive';
            return def('P/S (TTM)', psRatio != null ? `${psRatio.toFixed(2)}x` : 'N/A', psStatus, psLabel, `Price / TTM Revenue (own statements)${histTip(vh?.ps, 'x')}`);
        })(),
        def(evLabel, evEbitda != null ? `${evEbitda.toFixed(1)}x` : 'N/A', evEbitda == null ? 'neutral' : evEbitda < 12 ? 'good' : evEbitda <= 18 ? 'neutral' : evEbitda <= 25 ? 'warn' : 'bad', evEbitda == null ? '-' : evEbitda < 12 ? 'Cheap' : evEbitda <= 18 ? 'Fair' : 'Expensive', `Enterprise value / ${evEbit != null ? 'TTM EBIT (D&A not in our data)' : 'EBITDA (Finnhub)'} — capital-structure neutral${histTip(vh?.evEbit, 'x')}`),
        def('EV/Sales', evSales != null ? `${evSales.toFixed(2)}x` : 'N/A', evSales == null ? 'neutral' : evSales < 2 ? 'good' : evSales <= 5 ? 'neutral' : evSales <= 10 ? 'warn' : 'bad', evSales == null ? '-' : evSales < 2 ? 'Cheap' : evSales <= 5 ? 'Fair' : evSales <= 10 ? 'Expensive' : 'Very expensive', ourEvSales != null ? 'Enterprise Value / TTM Revenue (own statements — same dataset as P/S)' : 'Enterprise Value / TTM Revenue (Finnhub fallback)'),
        def('Forward P/E', fpe != null ? `${fpe.toFixed(1)}x` : 'N/A', fpe == null ? 'neutral' : fpe < 15 ? 'good' : fpe <= 25 ? 'neutral' : fpe <= 35 ? 'warn' : 'bad', fpe == null ? '-' : fpe < 15 ? 'Cheap' : fpe <= 25 ? 'Fair' : 'Expensive', 'Price / next-year EPS estimate — shows whether the TTM multiple is rich or just front-loading growth'),
        def('P/B Ratio', pbRatio != null ? mul(pbRatio) : (hasNegEquity ? 'Neg. Equity' : 'N/A'), pbRatio == null ? (hasNegEquity ? 'warn' : 'neutral') : pbRatio < 3 ? 'good' : pbRatio < 8 ? 'warn' : 'bad', pbRatio == null ? (hasNegEquity ? 'Buybacks' : '-') : pbRatio < 3 ? 'Fair' : pbRatio < 8 ? 'Expensive' : 'Very expensive', 'Price to Book Value. Neg. equity = heavy buybacks'),
        def(
            'PEG Ratio',
            displayPeg != null ? `${displayPeg.toFixed(2)}` : 'N/A',
            displayPeg == null ? 'neutral' : displayPeg < 1 ? 'good' : displayPeg <= 2 ? 'neutral' : displayPeg <= 3 ? 'warn' : 'bad',
            displayPeg == null ? '-' : displayPeg < 1 ? 'Cheap' : displayPeg <= 2 ? 'Fair' : 'Expensive',
            pegIsPmp
                ? `PMP PEG (Forward/TTM P/E ÷ median growth capped at 40% — matches Valuation pillar)${peg != null ? `. Finnhub consensus PEG: ${peg.toFixed(2)}` : ''}`
                : 'Finnhub consensus PEG (Finnhub P/E ÷ consensus growth; suppressed when Finnhub P/E diverges >2× from our TTM P/E)',
        ),
        def(
            'Dividend Yield',
            divY != null ? `${divY.toFixed(2)}%` : 'N/A',
            divY == null || divY <= 0 ? 'neutral' : divY < 1.5 ? 'neutral' : divY < 6 ? 'good' : 'warn',
            divY == null ? '-' : divY <= 0 ? 'None' : divY < 1.5 ? 'Nominal' : divY < 6 ? 'Pays' : 'High',
            'TTM dividend yield (Finnhub) — annual dividends / price. Nominal (<1.5%) is informational; very high yield can signal distress',
        ),
        def('Payout Ratio', payout != null ? `${payout.toFixed(1)}%` : 'N/A', payout == null ? 'neutral' : payout < 0 || payout > 90 ? 'bad' : payout <= 60 ? 'good' : 'warn', payout == null ? '-' : payout < 0 || payout > 90 ? 'Unsustainable' : payout <= 60 ? 'Safe' : 'High', 'Dividends / Net Income (Finnhub) — share of earnings paid out; >90% or negative = unsustainable'),
    ];

    // Market context — Beta moved out of Valuation (it describes price
    // behaviour vs the market, not cheapness). Market Cap sits beside it.
    const market: MetricCardDef[] = [
        def('Market Cap', fmtB(mcap), 'neutral', '-', 'Current Market Capitalization'),
        def('Beta', beta != null ? beta.toFixed(2) : 'N/A', beta == null ? 'neutral' : beta <= 1.2 ? 'neutral' : beta <= 1.8 ? 'warn' : 'bad', beta == null ? '-' : beta < 0.8 ? 'Defensive' : beta <= 1.2 ? 'Market' : beta <= 1.8 ? 'Volatile' : 'High volatility', 'Price sensitivity vs the market (Finnhub) — 1.0 moves with market, >1.2 amplifies swings'),
    ];

    // Per-share snapshot — absolute amounts rather than ratios
    const niPs = m?.currentEps ?? fh?.netIncomePerShare ?? null;
    const perShare: MetricCardDef[] = [
        def('EPS (TTM)', niPs != null && Number.isFinite(niPs) ? `$${niPs.toFixed(2)}` : 'N/A', 'neutral', '-', m?.currentEps != null ? 'Derived TTM EPS (own TTM net income / basic shares — may differ from SEC diluted EPS when convertibles exist); same earnings basis as P/E' : 'TTM net income per share (Finnhub fallback)'),
        def('FCF / Share', m?.fcfComparable === false ? 'N/A (Sector)' : (m?.fcfPerShare != null && Number.isFinite(m.fcfPerShare) ? `$${m.fcfPerShare.toFixed(2)}` : 'N/A'), 'neutral', m?.fcfComparable === false ? 'Sector N/A' : '-', m?.fcfComparable === false ? 'Industrial Free Cash Flow per share is not comparable for banks, insurers, and brokers' : 'TTM Free Cash Flow (OCF − |CapEx|) per share from SEC filings'),
        def('Cash / Share', cps != null ? `$${cps.toFixed(2)}` : 'N/A', 'neutral', '-', ourCps != null ? 'Cash & short-term investments per share (own SEC balance sheet / shares)' : 'Cash & short-term investments per share (Finnhub fallback)'),
        def('Book Value / Share', bvps != null ? `$${bvps.toFixed(2)}` : 'N/A', bvps == null ? 'neutral' : bvps < 0 ? 'warn' : 'neutral', bvps == null ? '-' : bvps < 0 ? 'Negative' : '-', ourBvps != null ? "Shareholders' equity per share (own SEC balance sheet / shares — same basis as P/B)" : "Shareholders' equity per share (Finnhub fallback). Negative = accumulated losses / heavy buybacks"),
    ];

    const epsCagr3y = m?.epsCagr3y ?? null;
    const growth: MetricCardDef[] = [
        def('Revenue CAGR', rCagr != null ? `${rCagr.toFixed(1)}%` : 'N/A', rCagr == null ? 'neutral' : rCagr > 15 ? 'good' : rCagr > 5 ? 'warn' : 'bad', rCagr == null ? '-' : rCagr > 15 ? 'High' : rCagr > 5 ? 'Ok' : 'Low', 'Compound annual revenue growth (up to 5Y depending on data availability)', true),
        def('Net Income CAGR', niCagr != null ? `${niCagr.toFixed(1)}%` : 'N/A', niCagr == null ? 'neutral' : niCagr > 15 ? 'good' : niCagr > 5 ? 'warn' : 'bad', niCagr == null ? '-' : niCagr > 15 ? 'High' : niCagr > 5 ? 'Ok' : 'Low', 'Compound annual net income growth (up to 5Y depending on data availability)'),
        ...(epsCagr3y != null ? [def('EPS CAGR (3Y)', `${epsCagr3y.toFixed(1)}%`, epsCagr3y > 15 ? 'good' : epsCagr3y > 5 ? 'warn' : 'bad', epsCagr3y > 15 ? 'High' : epsCagr3y > 5 ? 'Ok' : 'Low', 'Compound annual EPS growth over 3 completed fiscal years (own SEC filings). Null when either endpoint EPS ≤ 0')] : []),
        def('EPS CAGR (5Y)', epsCagr != null ? `${epsCagr.toFixed(1)}%` : 'N/A', epsCagr == null ? 'neutral' : epsCagr > 15 ? 'good' : epsCagr > 5 ? 'warn' : 'bad', epsCagr == null ? '-' : epsCagr > 15 ? 'High' : epsCagr > 5 ? 'Ok' : 'Low', 'Compound annual EPS growth over up to 5Y of per-share earnings (own statements). Null when either endpoint EPS ≤ 0'),
        def('Implied EPS Growth', fwdGrowth != null ? `${fwdGrowth.toFixed(1)}%` : 'N/A', fwdGrowth == null ? 'neutral' : fwdGrowth > 30 ? 'good' : fwdGrowth > 15 ? 'warn' : fwdGrowth > 0 ? 'neutral' : 'bad', fwdGrowth == null ? '-' : fwdGrowth > 30 ? 'High' : fwdGrowth > 15 ? 'Med' : fwdGrowth > 0 ? 'Low' : 'Decl.', 'Analyst forward EPS (normalized basis) vs our GAAP TTM EPS — different bases, so extreme values usually mark cyclically depressed TTM earnings, not real growth'),
        def('Dilution (5Y)', dil != null ? `${dil > 0 ? '+' : ''}${dil.toFixed(1)}%` : 'N/A', dil == null ? 'neutral' : dil < -2 ? 'good' : dil <= 2 ? 'neutral' : dil <= 10 ? 'warn' : 'bad', dil == null ? '-' : dil < -2 ? 'Buybacks' : dil <= 2 ? 'Flat' : 'Dilutive', 'Share count change over 5Y'),
        def('SBC / Net Income', sbc != null ? `${sbc.toFixed(1)}%` : 'N/A', sbc == null ? 'neutral' : sbc < 10 ? 'good' : sbc < 20 ? 'warn' : 'bad', sbc == null ? '-' : sbc < 10 ? 'Low' : sbc < 20 ? 'Med' : 'High', 'Stock-based comp/Net income. >30% = dilution risk'),
        def('SBC / Revenue', pct(sbcRev), sbcRev == null ? 'neutral' : sbcRev < 0.03 ? 'good' : sbcRev < 0.08 ? 'warn' : 'bad', sbcRev == null ? '-' : sbcRev < 0.03 ? 'Low' : sbcRev < 0.08 ? 'Med' : 'High', 'TTM stock-based comp / TTM Revenue'),
    ];

    const capitalBasisLabel = m?.capitalBasis === 'average' ? 'average beginning/ending' : 'ending';
    const profitability: MetricCardDef[] = [
        def(
            'ROIC',
            roic != null ? pct(roic) : (roicNotApplicable ? 'N/A (Sector)' : 'N/A'),
            roic == null ? 'neutral' : roic > 0.15 ? 'good' : roic > 0.08 ? 'warn' : 'bad',
            roic == null ? (roicNotApplicable ? 'Sector N/A' : '-') : roic > 0.15 ? 'Moat' : roic > 0.08 ? 'Average' : 'Low',
            roicNotApplicable
                ? `Industrial EBIT-based ROIC is not meaningful for this sector (${m?.roicInapplicableReason ?? 'financials/REIT'}) — use ROE & ROA instead`
                : `NOPAT (EBIT less ~21% tax) / ${capitalBasisLabel} invested capital (equity + debt − cash). Flagship quality metric — durable >15% signals a moat`,
            true,
        ),
        def('ROE', roe != null ? pct(roe) : (hasNegEquity ? 'Neg. Equity' : 'N/A'), roe == null ? (hasNegEquity ? 'warn' : 'neutral') : roe > 0.20 ? 'good' : roe > 0.10 ? 'warn' : 'bad', roe == null ? (hasNegEquity ? 'Buybacks' : '-') : roe > 0.2 ? 'Strong' : roe > 0.1 ? 'Average' : 'Weak', `Return on Equity (Net Income / ${capitalBasisLabel} equity). Neg. equity = heavy buybacks`),
        def('ROA', roa != null ? pct(roa) : 'N/A', roa == null ? 'neutral' : roa > 0.10 ? 'good' : roa > 0.05 ? 'warn' : 'bad', roa == null ? '-' : roa > 0.1 ? 'Strong' : roa > 0.05 ? 'Average' : 'Weak', m?.roa != null ? `Return on Assets (Net Income / ${capitalBasisLabel} total assets) — own SEC statements` : 'Return on Assets (Finnhub) — Net Income / Total Assets; how efficiently assets produce profit'),
        def('Net Margin', pct(netMar), netMar == null ? 'neutral' : netMar > 0.10 ? 'good' : netMar > 0.05 ? 'warn' : 'bad', netMar == null ? '-' : netMar > 0.1 ? 'High' : netMar > 0.05 ? 'Average' : 'Low', 'Net Income / Revenue'),
        def('Operating Margin', pct(opMargin), opMargin == null ? 'neutral' : opMargin > 0.25 ? 'good' : opMargin > 0.10 ? 'warn' : 'bad', opMargin == null ? '-' : opMargin > 0.25 ? 'High' : opMargin > 0.10 ? 'Average' : 'Low', `TTM EBIT / TTM Revenue${m?.operatingExpansionBps != null ? ` · ${m.operatingExpansionBps >= 0 ? '+' : ''}${(m.operatingExpansionBps / 100).toFixed(1)}pp vs 5Y avg (${m.operatingMarginTrend})` : ''}`),
        def('Gross Margin', pct(grossMar), grossMar == null ? 'neutral' : grossMar > 0.50 ? 'good' : grossMar > 0.30 ? 'warn' : 'bad', grossMar == null ? '-' : grossMar > 0.5 ? 'Premium' : grossMar > 0.3 ? 'Average' : 'Low', `Gross Profit / Revenue${m?.grossExpansionBps != null ? ` · ${m.grossExpansionBps >= 0 ? '+' : ''}${(m.grossExpansionBps / 100).toFixed(1)}pp vs 5Y avg` : ''}`),
        def('FCF Margin', m?.fcfComparable === false ? 'N/A (Sector)' : pct(fcfMar), m?.fcfComparable === false || fcfMar == null ? 'neutral' : fcfMar > 0.15 ? 'good' : fcfMar > 0.08 ? 'warn' : 'bad', m?.fcfComparable === false ? 'Sector N/A' : fcfMar == null ? '-' : fcfMar > 0.15 ? 'High' : fcfMar > 0.08 ? 'Average' : 'Low', m?.fcfComparable === false ? 'Industrial FCF Margin is not comparable for banks, insurers, and brokers' : `FCF / Revenue${capexTip}`),
        def('True FCF Margin', m?.fcfComparable === false ? 'N/A (Sector)' : pct(trueFcfM), m?.fcfComparable === false || trueFcfM == null ? 'neutral' : trueFcfM > 0.12 ? 'good' : trueFcfM > 0.05 ? 'warn' : 'bad', m?.fcfComparable === false ? 'Sector N/A' : trueFcfM == null ? '-' : trueFcfM > 0.12 ? 'High' : trueFcfM > 0.05 ? 'Average' : 'Low', m?.fcfComparable === false ? 'Industrial True FCF Margin is not comparable for banks, insurers, and brokers' : `TTM (OCF − CapEx − SBC) / TTM Revenue — SBC treated as a real cost${capexTip}`),
    ];

    const solvency: MetricCardDef[] = [
        def('Altman Z-Score', isFinInst ? 'N/A (Sector)' : (altZ != null ? altZ.toFixed(2) : 'N/A'), isFinInst || altZ == null ? 'neutral' : altZ > 3 ? 'good' : altZ < 1.8 ? 'bad' : 'warn', isFinInst ? 'Sector N/A' : altZ == null ? '-' : altZ > 3 ? 'Safe' : altZ < 1.8 ? 'Distress' : 'Gray zone', isFinInst ? 'Industrial Altman Z-Score is not applicable to banks, insurers, and brokers' : 'Bankruptcy risk. >3 Safe, <1.8 Distress', true),
        def('Current Ratio', isFinInst ? 'N/A (Sector)' : mul(cr), isFinInst || cr == null ? 'neutral' : cr > 2 ? 'good' : cr > 1 ? 'warn' : 'bad', isFinInst ? 'Sector N/A' : cr == null ? '-' : cr > 2 ? 'High' : cr > 1 ? 'Ok' : 'Low', isFinInst ? 'Unclassified financial balance sheet — Current Ratio is not applicable' : 'Current Assets/Liabilities'),
        def('Quick Ratio', isFinInst ? 'N/A (Sector)' : (quick != null ? mul(quick) : 'N/A'), isFinInst || quick == null ? 'neutral' : quick > 1 ? 'good' : quick > 0.5 ? 'warn' : 'bad', isFinInst ? 'Sector N/A' : quick == null ? '-' : quick > 1 ? 'High' : quick > 0.5 ? 'Ok' : 'Low', isFinInst ? 'Unclassified financial balance sheet — Quick Ratio is not applicable' : '(Current Assets − Inventory) / Current Liabilities (Finnhub) — stricter liquidity test, excludes inventory'),
        def('Interest Coverage', isFinInst ? 'N/A (Sector)' : (intCov != null ? `${intCov.toFixed(1)}x` : 'N/A'), isFinInst || intCov == null ? 'neutral' : intCov > 10 ? 'good' : intCov > 3 ? 'warn' : 'bad', isFinInst ? 'Sector N/A' : intCov == null ? '-' : intCov > 10 ? 'Strong' : intCov > 3 ? 'Ok' : 'Risky', isFinInst ? 'Deposit/funding interest is an operating cost for financial institutions — industrial Interest Coverage is not applicable' : 'EBIT/Interest. >10 Strong'),
        def('Debt Repayment', yr(debtRp), debtRp == null ? 'neutral' : debtRp <= 3 ? 'good' : debtRp > 10 ? 'bad' : 'warn', debtRp == null ? '-' : debtRp <= 3 ? 'Fast' : debtRp > 10 ? 'Slow' : 'Average', `Years to repay net debt via FCF${capexTip}`),
        def(
            'Net Debt/EBIT',
            bs?.netDebt != null && bs.netDebt <= 0
                ? 'Net Cash'
                : nde != null && Number.isFinite(nde) && nde >= 0
                    ? `${nde.toFixed(1)}x`
                    : 'N/A',
            bs?.netDebt != null && bs.netDebt <= 0
                ? 'good'
                : nde == null || !Number.isFinite(nde) || nde < 0
                    ? 'neutral'
                    : nde < 4 ? (nde < 2 ? 'good' : 'warn') : 'bad',
            bs?.netDebt != null && bs.netDebt <= 0
                ? 'Net Cash'
                : nde == null || !Number.isFinite(nde) || nde < 0
                    ? '-'
                    : nde < 2 ? 'Low' : nde < 4 ? 'Med' : 'High',
            'Net Debt / TTM EBIT (<2x Low, >4x High). Shown as Net Cash when Cash ≥ Debt, and N/A when EBIT ≤ 0.',
        ),
        def('Debt/Equity', dte != null ? `${dte.toFixed(2)}x` : 'N/A', dte == null ? 'neutral' : dte < 1 ? 'good' : dte < 2 ? 'warn' : 'bad', dte == null ? '-' : dte < 1 ? 'Low' : dte < 2 ? 'Med' : 'High', 'Financial Debt / Equity: <1 Conservative, >2 Risky. Not meaningful with non-positive equity; shown as unavailable rather than low debt.'),
        def('Cash / Debt', cashDebt === Infinity ? 'No Debt' : cashDebt != null ? `${cashDebt.toFixed(2)}x` : 'N/A', cashDebt == null ? 'neutral' : cashDebt === Infinity || cashDebt >= 1 ? 'good' : cashDebt >= 0.3 ? 'warn' : 'bad', cashDebt == null ? '-' : cashDebt === Infinity ? 'Clean' : cashDebt >= 1 ? 'Covered' : cashDebt >= 0.3 ? 'Partial' : 'Thin', 'Cash covers how much of total debt. >1 = could repay all debt from cash'),
    ];

    const quality: MetricCardDef[] = [
        def(
            'Piotroski F-Score',
            isFinInst ? 'N/A (Sector)' : pio != null ? `${pio}/9` : 'N/A',
            isFinInst || pio == null ? 'neutral' : pio >= 7 ? 'good' : pio >= 4 ? 'warn' : 'bad',
            isFinInst ? 'Sector N/A' : pio == null ? '-' : pio >= 7 ? 'Strong' : pio >= 4 ? 'Average' : 'Weak',
            isFinInst
                ? 'Industrial Piotroski F-Score relies on Gross Margin & Current Ratio and is not applicable to financial institutions'
                : 'Financial strength 0–9. >7 Strong',
            true,
        ),
        benDistorted
            ? def('Beneish M-Score', `${ben!.toFixed(2)} (N/M)`, 'neutral', 'N/M (High Growth)', benLeg?.note ?? 'Not meaningful during rapid revenue expansion (>40% YoY) because the Sales Growth Index inflates the score; treated as neutral by the Quality pillar.')
            : def('Beneish M-Score', ben != null ? ben.toFixed(2) : 'N/A', ben == null ? 'neutral' : ben < -2.22 ? 'good' : ben < -1.78 ? 'warn' : 'bad', ben == null ? '-' : ben < -2.22 ? 'Safe' : ben < -1.78 ? 'Gray zone' : 'Risky', 'Earnings manipulation risk. < -2.22 Safe, > -1.78 Elevated flag'),
        def('FCF Conversion', pct(fcfCon), fcfCon == null ? 'neutral' : fcfCon > 0.80 ? 'good' : fcfCon > 0.50 ? 'warn' : 'bad', fcfCon == null ? '-' : fcfCon > 0.8 ? 'Strong' : fcfCon > 0.5 ? 'Average' : 'Poor', `FCF / Net Income${capexTip}`),
        def('Margin Stability', mv != null ? `${(mv * 100).toFixed(1)}%` : 'N/A', mv == null ? 'neutral' : mv < 0.08 ? 'good' : mv < 0.15 ? 'warn' : 'bad', mv == null ? '-' : mv < 0.08 ? 'Stable' : mv < 0.15 ? 'Average' : 'Volatile', 'EBIT margin std deviation. Lower = stable'),
        def('Capex / Revenue', pct(capexRev), capexRev == null ? 'neutral' : capexRev < 0.05 ? 'good' : capexRev < 0.15 ? 'warn' : 'bad', capexRev == null ? '-' : capexRev < 0.05 ? 'Asset-light' : capexRev < 0.15 ? 'Average' : 'Heavy', 'TTM CapEx / TTM Revenue — high % = capital-hungry business'),
        def('Asset Turnover', aturn != null ? `${aturn.toFixed(2)}x` : 'N/A', aturn == null ? 'neutral' : aturn > 1 ? 'good' : aturn > 0.5 ? 'warn' : 'bad', aturn == null ? '-' : aturn > 1 ? 'High' : aturn > 0.5 ? 'Average' : 'Low', 'Revenue / Total Assets (Finnhub) — how efficiently the asset base generates sales'),
    ];

    const balanceSheet: MetricCardDef[] = [
        def('Financial Debt', fmtB(bs?.totalDebt), 'neutral', '-', 'Short + long-term financial borrowings from SEC filings (excludes operating lease liabilities)'),
        def('Cash & Equiv.', fmtB(bs?.cash), 'neutral', '-', 'Cash and short-term investments'),
        def('Net Debt', fmtB(bs?.netDebt), bs?.netDebt != null && bs.netDebt < 0 ? 'good' : 'neutral', bs?.netDebt != null && bs.netDebt < 0 ? 'Net Cash' : '-', 'Financial Debt (ex. operating leases) minus Cash & Short-Term Investments. Negative = Net Cash position', true),
        def('Total Equity', fmtB(bs?.totalEquity), 'neutral', '-', "Shareholders' equity (book value)"),
        def('Asset / Liability', bs?.assetToLiability != null ? `${bs.assetToLiability.toFixed(2)}x` : 'N/A', bs?.assetToLiability == null ? 'neutral' : bs.assetToLiability >= 2 ? 'good' : bs.assetToLiability >= 1 ? 'warn' : 'bad', bs?.assetToLiability == null ? '-' : bs.assetToLiability >= 2 ? 'Solid' : bs.assetToLiability >= 1 ? 'Adequate' : 'Risky', 'Total Assets / Total Liabilities'),
    ];

    const moatLegs = data.pillars?.moat?.legs ?? [];
    const moatLeg = (key: string) => moatLegs.find(l => l.key === key);
    const moatStatus = (pts: number | undefined, disp: string | undefined): [StatusType, string] => {
        if (!disp || disp === 'n/a') return ['neutral', '-'];
        if ((pts ?? 0) >= 18) return ['good', 'Durable'];
        if ((pts ?? 0) >= 12) return ['warn', 'Moderate'];
        return ['bad', 'Weak'];
    };
    const rLeg = moatLeg('roicDurability');
    const gmLeg = moatLeg('gmMedian');
    const fcfLeg = moatLeg('fcfDurability');
    const mfLeg = moatLeg('marginFloor');
    const moat: MetricCardDef[] = [
        def('ROIC >12% Years', rLeg && rLeg.display !== 'n/a' ? rLeg.display : 'N/A', ...moatStatus(rLeg?.points, rLeg?.display), 'Share of completed fiscal years with ROIC > 12% — measures multi-year capital-return durability', true),
        def('Gross Margin (Med.)', gmLeg && gmLeg.display !== 'n/a' ? gmLeg.display : 'N/A', ...moatStatus(gmLeg?.points, gmLeg?.display), 'Median annual gross margin across available fiscal years — pricing-power durability'),
        def('FCF-Positive Years', fcfLeg && fcfLeg.display !== 'n/a' ? fcfLeg.display : 'N/A', ...moatStatus(fcfLeg?.points, fcfLeg?.display), 'Share of completed fiscal years with positive free cash flow'),
        def('Net Margin Floor', mfLeg && mfLeg.display !== 'n/a' ? mfLeg.display.replace(/^worst\s+/i, '') : 'N/A', ...moatStatus(mfLeg?.points, mfLeg?.display), 'Weakest annual net margin across completed fiscal years — recession/downcycle resilience'),
    ];

    return { valuation, profitability, growth, solvency, quality, moat, balanceSheet, market, perShare, capexCtx, lossYears: lossHistory.lossYears, lossHistory };
}

// ── Letter grades — report-card style. Per-metric grade derives from the
// existing 4-level status judgment (good/neutral/warn/bad → A/B/C/D); finer
// +/- granularity would need per-metric grade functions. Card headers use
// the pillar score mapped to the full A+..E scale. ─────────────────────────
const GRADE_STYLES: Record<'A' | 'B' | 'C' | 'D', string> = {
    A: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800/60',
    B: 'bg-lime-50 text-lime-700 border-lime-200 dark:bg-lime-900/20 dark:text-lime-300 dark:border-lime-800/60',
    C: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/60',
    D: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-300 dark:border-rose-800/60',
};

function statusGrade(t: StatusType): 'A' | 'B' | 'C' | 'D' {
    return t === 'good' ? 'A' : t === 'neutral' ? 'B' : t === 'warn' ? 'C' : 'D';
}

function scoreToGrade(score: number): string {
    if (score >= 90) return 'A+';
    if (score >= 80) return 'A';
    if (score >= 70) return 'B+';
    if (score >= 60) return 'B';
    if (score >= 50) return 'C';
    if (score >= 40) return 'D+';
    if (score >= 30) return 'D';
    return 'E';
}

function scoreGradeStyle(score: number): string {
    if (score >= 70) return GRADE_STYLES.A;
    if (score >= 50) return GRADE_STYLES.B;
    if (score >= 30) return GRADE_STYLES.C;
    return GRADE_STYLES.D;
}

function GradeChip({ grade, cls, title }: { grade: string; cls: string; title?: string }) {
    return (
        <span
            title={title}
            className={`inline-flex items-center justify-center w-5 h-5 rounded border text-[10px] font-bold leading-none shrink-0 ${cls}`}
        >
            {grade}
        </span>
    );
}

// ── Dense metric cell — Finviz-style label:value pair. The dotted leader
// guides the eye from label to value on wide grids; the ⓘ icon advertises
// that the row has an explanation (native title tooltip). `primary` marks
// each section's flagship metric with a tint + heavier type so the eye lands
// on P/E, ROIC, Revenue CAGR, Altman Z, Piotroski F and Net Debt first. ────
function Cell({ m }: { m: MetricCardDef }) {
    const missing = m.value === 'N/A';
    const cellCls = `px-2.5 py-1.5 min-w-0 ${m.primary ? 'bg-blue-50/60 dark:bg-blue-900/10' : ''}`;
    const row = (
        <>
            <span className={`flex items-center gap-1 min-w-0 text-[11.5px] leading-4 ${m.primary ? 'font-semibold text-gray-700 dark:text-gray-200' : 'font-medium text-gray-600 dark:text-gray-400'}`}>
                <span className="truncate">{m.label}</span>
                {m.hint && (
                    <svg className="w-3 h-3 shrink-0 text-gray-300 dark:text-gray-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                    </svg>
                )}
            </span>
            <span aria-hidden="true" className="hidden sm:block flex-1 min-w-1 mx-0.5 border-b border-dotted border-gray-300 dark:border-gray-600 -translate-y-[3px]" />
            <span className="flex items-center justify-end gap-1 shrink-0">
                <span className={`text-[13px] font-semibold tabular-nums text-right whitespace-nowrap ${missing ? 'text-gray-400 dark:text-gray-500' : VALUE_COLORS[m.statusType]}`}>
                    {missing ? '—' : m.value}
                </span>
                {/* Fixed-width grade chip = uniform right edge; word status
                    stays reachable via the chip's title tooltip. */}
                {m.statusLabel !== '-' ? (
                    <GradeChip grade={statusGrade(m.statusType)} cls={GRADE_STYLES[statusGrade(m.statusType)]} title={m.statusLabel} />
                ) : (
                    <span className="w-5 h-5 shrink-0" aria-hidden="true" />
                )}
            </span>
        </>
    );
    // Native title tooltips are unreachable on touch — <details> gives a
    // disclosure toggle for free (tap, keyboard, SR) without JS state.
    if (!m.hint) {
        return <div className={`${cellCls} flex items-baseline justify-between gap-1.5`}>{row}</div>;
    }
    return (
        <details className={`${cellCls} group`} title={m.hint}>
            <summary className="flex items-center justify-between gap-1.5 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                {row}
            </summary>
            <p className="mt-1.5 text-[10px] leading-snug text-gray-500 dark:text-gray-400 normal-case tracking-normal">
                {m.statusLabel !== '-' && (
                    <span className="block mb-0.5 font-semibold text-gray-600 dark:text-gray-300">
                        Grade {statusGrade(m.statusType)}: {m.statusLabel}
                    </span>
                )}
                {m.hint}
            </p>
        </details>
    );
}

// ── Pillar card: name + pillar score (same value as the radar) + a vertical
// metric list. Every value shares the card's right edge; missing metrics keep
// their row and render as a muted '—'. ──────────────────────────────────────
function scoreColor(score: number): string {
    if (score >= 75) return 'text-emerald-600 dark:text-emerald-400';
    if (score >= 50) return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
}

function scoreHeaderBg(score: number | null | undefined): string {
    if (score == null) return 'bg-gray-50/90 dark:bg-gray-800/50';
    if (score >= 75) return 'bg-emerald-50/75 dark:bg-emerald-950/25';
    if (score >= 50) return 'bg-amber-50/75 dark:bg-amber-950/25';
    return 'bg-rose-50/75 dark:bg-rose-950/25';
}

function scoreBarFill(score: number): string {
    if (score >= 75) return 'bg-emerald-500 dark:bg-emerald-400';
    if (score >= 50) return 'bg-amber-400 dark:bg-amber-400';
    return 'bg-rose-500 dark:bg-rose-400';
}

// ── P/E vs own history — thin percentile bar inside the Valuation card ─────
function HistBar({ stat }: { stat: ValuationHistoryStat | undefined }) {
    if (!stat || stat.percentile == null || stat.min == null || stat.max == null) return null;
    if (isPeDistorted(stat.current ?? null, stat.median ?? null)) return null;
    const p = stat.percentile;
    const label = p >= 67 ? 'Above avg' : p <= 33 ? 'Below avg' : 'In range';
    const barColor = p >= 67 ? 'bg-rose-400 dark:bg-rose-500' : p <= 33 ? 'bg-emerald-400 dark:bg-emerald-500' : 'bg-amber-400 dark:bg-amber-500';
    const yrs = stat.years != null && stat.years >= 1 ? `${Math.round(stat.years)}Y` : 'hist.';
    const pctText = p >= 99 ? 'hist. high' : p <= 1 ? 'hist. low' : `${formatOrdinal(p)} pct`;
    return (
        <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[10.5px] font-medium text-gray-500 dark:text-gray-400">
                <span>P/E vs {yrs} hist.</span>
                <span className="text-gray-600 dark:text-gray-300">{label} · {pctText}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, Math.max(0, p))}%` }} />
            </div>
        </div>
    );
}

function PillarCard({
    title,
    score,
    metrics,
    mobileLimit,
    mobileExpanded = true,
    className = '',
    children,
}: {
    title: string;
    score?: number | null;
    metrics: MetricCardDef[];
    /** On mobile (< md), collapse rows beyond this count until expanded (kept in SSR DOM via CSS). */
    mobileLimit?: number;
    mobileExpanded?: boolean;
    className?: string;
    children?: React.ReactNode;
}) {
    if (!metrics.length) return null;
    const hiddenOnMobile = mobileLimit != null && !mobileExpanded ? Math.max(0, metrics.length - mobileLimit) : 0;
    const clampedScore = score != null ? Math.min(100, Math.max(0, Math.round(score))) : null;
    return (
        <div className={`min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-700 overflow-hidden ${className}`.trim()}>
            <div className={`relative flex items-center justify-between gap-2 px-2.5 pt-2 ${clampedScore != null ? 'pb-2.5' : 'pb-2 border-b border-gray-100 dark:border-gray-800/60'} ${scoreHeaderBg(score)}`}>
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200 truncate">
                    {title}
                </h3>
                <span className="flex items-center gap-1.5 shrink-0">
                    {hiddenOnMobile > 0 && (
                        <span className="md:hidden text-[10px] font-normal text-gray-400 dark:text-gray-500">
                            +{hiddenOnMobile} more
                        </span>
                    )}
                    {score != null && (
                        <span className="flex items-center gap-1" aria-label={`${title} score ${score} out of 100, grade ${scoreToGrade(score)}`}>
                            <span className={`text-[11px] font-bold tabular-nums ${scoreColor(score)}`}>{score}</span>
                            <GradeChip grade={scoreToGrade(score)} cls={scoreGradeStyle(score)} />
                        </span>
                    )}
                </span>
                {clampedScore != null && (
                    <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gray-200/70 dark:bg-gray-800/80 overflow-hidden" aria-hidden="true">
                        <div
                            className={`h-full transition-all duration-300 ${scoreBarFill(clampedScore)}`}
                            style={{ width: `${clampedScore}%` }}
                        />
                    </div>
                )}
            </div>
            <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                {metrics.map((m, idx) => (
                    <div
                        key={m.label}
                        className={mobileLimit != null && !mobileExpanded && idx >= mobileLimit ? 'hidden md:block' : undefined}
                    >
                        <Cell m={m} />
                    </div>
                ))}
            </div>
            {children && <div className="px-2.5 py-2 border-t border-gray-100 dark:border-gray-700">{children}</div>}
        </div>
    );
}

// ── Main export ──────────────────────────────────────────────────────────────
export function KeyMetricsTable({ data, ticker, insiderTransactions, insiderActivity, positioning, hidePositioning = false }: Props) {
    const { valuation, profitability, growth, solvency, quality, moat, balanceSheet, market, perShare, capexCtx, lossYears, lossHistory } = useMemo(
        () => buildMetrics(data),
        [data]
    );
    const snapshotCells = useMemo(
        () => buildSnapshotCells(data.statements, data.metrics?.currentEps ?? null),
        [data.statements, data.metrics?.currentEps],
    );
    const latestStmt = data.statements?.[0] ?? null;
    const latestPeriodBadge = latestStmt
        ? formatFiscalPeriodLabel(latestStmt.fiscalPeriod || latestStmt.period, latestStmt.fiscalYear, latestStmt.endDate)
        : null;
    const insiderTxs = insiderTransactions ?? [];
    const peStat = data.valuationHistoryStats?.pe;
    const symbol = ticker ?? data.statements?.[0]?.symbol;
    const [livePositioning, setLivePositioning] = useState<MarketPositioningData | null>(positioning ?? null);
    // Mobile progressive disclosure: show the 16 highest-signal metrics first
    // (4 Valuation + 3 per pillar card) and let mobile users expand all rows in 1 tap.
    // Desktop (md+) always displays all metrics with zero clicks; every metric stays in SSR DOM.
    const [mobileExpanded, setMobileExpanded] = useState(false);
    const MOBILE_VAL_LIMIT = 4;
    const MOBILE_CARD_LIMIT = 3;
    const mobileHiddenCount =
        Math.max(0, valuation.length - MOBILE_VAL_LIMIT) +
        Math.max(0, profitability.length - MOBILE_CARD_LIMIT) +
        Math.max(0, growth.length - MOBILE_CARD_LIMIT) +
        Math.max(0, solvency.length - MOBILE_CARD_LIMIT) +
        Math.max(0, quality.length - MOBILE_CARD_LIMIT);

    useEffect(() => {
        setLivePositioning(positioning ?? null);
    }, [positioning]);

    useEffect(() => {
        if (positioning != null) return;
        if (!symbol) return;
        let cancelled = false;
        fetch(`/api/analysis/${encodeURIComponent(symbol)}/positioning`)
            .then((r) => (r.ok ? r.json() : null))
            .then((payload: MarketPositioningData | null) => {
                if (!cancelled && payload) setLivePositioning(payload);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [positioning, symbol]);

    const insiderSentiment = livePositioning?.insiderSentiment ?? null;
    const shortInterest = livePositioning?.shortInterest ?? null;
    const shortVolume = livePositioning?.shortVolume ?? null;

    return (
        <section
            aria-label="Key financial metrics"
            className="min-w-0 bg-white dark:bg-gray-900 rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.03)] border border-gray-200/80 dark:border-gray-800 p-4 sm:p-5"
        >
            {/* Header Row: Key Metrics title (left) + Inline 6-cell TTM Snapshot strip (right) */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 mb-3.5">
                <div className="flex items-center gap-2.5 shrink-0">
                    <div className="p-1.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-lg flex-shrink-0">
                        <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                    </div>
                    <div>
                        <h2 className="text-base font-bold text-gray-900 dark:text-white tracking-tight leading-tight">Key Metrics</h2>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            {latestPeriodBadge ? `TTM thru ${latestPeriodBadge} · ` : 'Financial snapshot · '}Tap any metric for formula
                        </p>
                    </div>
                </div>

                {snapshotCells && (
                    <div
                        className="min-w-0 flex-1 rounded-xl border border-gray-200/80 dark:border-gray-800/80 overflow-hidden bg-gray-100 dark:bg-gray-800/60"
                        aria-label={`TTM Snapshot${latestPeriodBadge ? ` thru ${latestPeriodBadge}` : ''}`}
                    >
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-px">
                            {snapshotCells.map((c) => {
                                const isNeg = c.main.startsWith('-');
                                const absMain = isNeg ? c.main.slice(1) : c.main;
                                return (
                                    <div key={c.label} className="px-2.5 py-1.5 bg-gray-50/70 dark:bg-gray-800/90 min-w-0">
                                        <div className="text-[9px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 truncate">
                                            {c.label}
                                        </div>
                                        <div className="mt-0.5 flex items-baseline justify-between gap-1">
                                            <span className="text-xs sm:text-sm font-bold tabular-nums text-gray-900 dark:text-white leading-tight whitespace-nowrap">
                                                {isNeg && <span>−</span>}
                                                <span className="font-medium text-gray-400 dark:text-gray-500">$</span>
                                                {absMain}
                                                {c.suffix && (
                                                    <span className="ml-0.5 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                                                        {c.suffix}
                                                    </span>
                                                )}
                                            </span>
                                            {c.yoy != null && (
                                                <span className={`text-[10px] font-semibold tabular-nums whitespace-nowrap ${c.yoy > 0 ? 'text-emerald-600 dark:text-emerald-400' : c.yoy < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-gray-400 dark:text-gray-500'}`}>
                                                    {c.yoy > 0 ? '+' : ''}{c.yoy.toFixed(0)}%
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {/* 5 equal vertical pillar columns (Valuation spans row 1–2 on xl+ so footer,
                CapEx note & More metrics tuck cleanly under the 4 shorter columns on the right) */}
            <div className="grid grid-cols-1 gap-3 items-start">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 items-start">
                    <PillarCard
                        title="Valuation"
                        score={data.pillars?.valuation.score ?? null}
                        metrics={valuation}
                        mobileLimit={MOBILE_VAL_LIMIT}
                        mobileExpanded={mobileExpanded}
                        className="xl:row-span-2"
                    >
                        {peStat && peStat.percentile != null && peStat.min != null && peStat.max != null && !isPeDistorted(peStat.current ?? null, peStat.median ?? null) ? (
                            <HistBar stat={peStat} />
                        ) : undefined}
                    </PillarCard>
                    <PillarCard title="Profitability" score={data.pillars?.profitability.score ?? null} metrics={profitability} mobileLimit={MOBILE_CARD_LIMIT} mobileExpanded={mobileExpanded} />
                    <PillarCard title="Growth" score={data.pillars?.growth.score ?? null} metrics={growth} mobileLimit={MOBILE_CARD_LIMIT} mobileExpanded={mobileExpanded} />
                    <PillarCard title="Financial Health" score={data.pillars?.health.score ?? null} metrics={solvency} mobileLimit={MOBILE_CARD_LIMIT} mobileExpanded={mobileExpanded} />
                    <PillarCard title="Quality" score={data.pillars?.quality.score ?? null} metrics={quality} mobileLimit={MOBILE_CARD_LIMIT} mobileExpanded={mobileExpanded}>
                        {lossYears > 0 && (
                            <span title={`Completed fiscal years ${lossHistory.firstYear}–${lossHistory.lastYear}`}>
                                <StatusBadge label={`${lossYears}/${lossHistory.reportedYears} Loss Years`} type={lossYears <= 2 ? 'warn' : 'bad'} />
                            </span>
                        )}
                    </PillarCard>

                    {/* Tucked directly beneath the 4 shorter pillar columns (cols 2–5 on xl+) to eliminate dead whitespace */}
                    <div className="col-span-full xl:col-span-4 xl:col-start-2 flex flex-col gap-2 min-w-0">
                        {mobileHiddenCount > 0 && (
                            <button
                                type="button"
                                onClick={() => setMobileExpanded((prev) => !prev)}
                                className="md:hidden w-full py-2 px-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/60 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            >
                                {mobileExpanded
                                    ? 'Show top 16 metrics only'
                                    : `Show all metrics (+${mobileHiddenCount} more)`}
                            </button>
                        )}

                        {capexCtx && (
                            <p className="rounded-lg border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                                <span className="font-semibold">{capexCtx.label}:</span> {capexCtx.text}{' '}
                                <Link href="/capex-tracker" className="font-semibold underline hover:text-amber-900 dark:hover:text-amber-200">
                                    Capex Tracker →
                                </Link>
                            </p>
                        )}

                        {/* Additional context cards (Moat, Per Share, Balance Sheet, Market) */}
                        {(moat.length > 0 || perShare.length > 0 || balanceSheet.length > 0 || market.length > 0) && (
                            <details className="group/more rounded-lg border border-gray-200/70 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 px-3 py-1.5">
                                <summary className="flex items-center justify-between gap-1.5 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200">
                                    <span className="inline-flex items-center gap-1.5">
                                        <svg className="w-3 h-3 transition-transform group-open/more:rotate-180" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                                        </svg>
                                        <span className="group-open/more:hidden">More metrics — Moat, Per Share, Balance Sheet, Market</span>
                                        <span className="hidden group-open/more:inline">Hide additional metrics</span>
                                    </span>
                                    <span className="text-[10px] text-gray-400 dark:text-gray-500 hidden sm:inline">4 context cards</span>
                                </summary>
                                <div className="mt-2.5 pb-1 grid md:grid-cols-2 xl:grid-cols-4 gap-2.5 items-start">
                                    <PillarCard title="Moat" score={data.pillars?.moat?.score ?? null} metrics={moat} />
                                    <PillarCard title="Per Share" metrics={perShare} />
                                    <PillarCard title="Balance Sheet" metrics={balanceSheet} />
                                    <PillarCard title="Market" metrics={market} />
                                </div>
                            </details>
                        )}

                        {/* Grade legend & data freshness — tucked neatly beneath the 4 columns */}
                        <div className="rounded-lg border border-gray-100 dark:border-gray-800/80 bg-gray-50/40 dark:bg-gray-800/20 px-3 py-2 space-y-1">
                            <p className="text-[10.5px] leading-snug text-gray-500 dark:text-gray-400">
                                <span className="font-semibold text-gray-600 dark:text-gray-300">How grades work:</span>
                                {' '}each metric is graded A–D against fixed thresholds (tap a row for its formula, source, and basis). Card grades map the pillar score to A+–E — a card grade is that pillar&apos;s own score, not an average of the rows shown. Analytical model only, not investment advice.{' '}
                                <Link href="/about#methodology" className="text-blue-600 dark:text-blue-400 hover:underline font-medium">
                                    Full methodology →
                                </Link>
                            </p>
                            {(data.statements?.[0]?.endDate || data.finnhub?.fetchedAt) && (
                                <p className="text-[10px] text-gray-400 dark:text-gray-500">
                                    {[
                                        latestPeriodBadge && `SEC XBRL filings thru ${latestPeriodBadge}`,
                                        data.finnhub?.fetchedAt && `Finnhub ratio snapshot ${new Date(data.finnhub.fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
                                        'All amounts in USD',
                                    ].filter(Boolean).join(' · ')}
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                {/* ── Insider filings — SEC Form 4 table + MSPR sentiment (hidden when rendered in standalone Smart Money section) ─── */}
                {!hidePositioning && (insiderTxs.length > 0 || insiderSentiment != null) && (
                    <div className="col-span-full min-w-0 rounded-xl border border-gray-200/80 dark:border-gray-800/80 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 bg-gray-50/90 dark:bg-gray-800/50 border-b border-gray-100 dark:border-gray-800/60">
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                                Insider Transactions
                            </h3>
                            <div className="flex items-center gap-3">
                                <Link
                                    href="/screener/insider-buying"
                                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                    Top Market Insider Buying →
                                </Link>
                                <span className="text-[10px] text-gray-400 dark:text-gray-500">SEC Form 4 · {insiderTxs.length} records</span>
                            </div>
                        </div>
                        {insiderActivity != null && <InsiderActivitySummary rows={insiderActivity} />}
                        {insiderSentiment != null && <InsiderSentimentStrip sentiment={insiderSentiment} />}
                        {insiderTxs.length > 0 && <InsiderTransactionsBody transactions={insiderTxs} />}
                    </div>
                )}

                {/* ── Short Interest (FINRA bi-monthly) & Daily Short Volume ── */}
                {!hidePositioning && (shortInterest != null || shortVolume != null) && (
                    <ShortInterestCard shortInterest={shortInterest} shortVolume={shortVolume} />
                )}
            </div>
        </section>
    );
}
