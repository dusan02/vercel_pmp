/**
 * Point-in-time TTM fundamental series builder for the main Price & Valuation chart.
 *
 * Derives 10 historical ratios directly from stored SEC FinancialStatement rows:
 *   Margins:          grossMargin, operatingMargin, netMargin, fcfMargin, trueFcfMargin
 *   Returns:          roic, roe, roa
 *   Growth/Dilution:  revGrowth (YoY TTM), sbcRev (SBC / Revenue)
 *
 * Rules matching PMP's P0/P1 financial integrity standards:
 * - Rolling 4-quarter TTM requires 4 distinct contiguous quarters within ~15 months.
 * - Falls back to FY annual rows for earlier years (or when FY is newer than latest Q).
 * - ROE is suppressed (null) when totalEquity <= 0 (negative shareholder equity).
 * - ROIC uses NOPAT = EBIT * (1 - 0.21) / InvestedCapital (Debt + Equity - Cash),
 *   suppressed when InvestedCapital <= 0 or |ROIC| > 3.0 (near-zero capital distortion).
 * - Missing components stay null — never coerced to zero.
 */

import {
  computeReturnRatios,
  findPriorYearBalanceSheet,
  type BalanceSheetCapitalRow,
} from '@/lib/analysis/returnRatios';

export type FundamentalMetricKey =
  | 'grossMargin'
  | 'operatingMargin'
  | 'netMargin'
  | 'fcfMargin'
  | 'trueFcfMargin'
  | 'roic'
  | 'roe'
  | 'roa'
  | 'revGrowth'
  | 'sbcRev';

export const FUNDAMENTAL_METRIC_KEYS: FundamentalMetricKey[] = [
  'grossMargin',
  'operatingMargin',
  'netMargin',
  'fcfMargin',
  'trueFcfMargin',
  'roic',
  'roe',
  'roa',
  'revGrowth',
  'sbcRev',
];

export interface FundamentalStatementInput {
  endDate: Date;
  fiscalPeriod: string;
  fiscalYear: number;
  revenue?: number | null;
  grossProfit?: number | null;
  ebit?: number | null;
  netIncome?: number | null;
  operatingCashFlow?: number | null;
  capex?: number | null;
  sbc?: number | null;
  totalEquity?: number | null;
  totalDebt?: number | null;
  cashAndEquivalents?: number | null;
  totalAssets?: number | null;
}

export interface FundamentalSnapshot {
  t: number; // endDate ms
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  fcfMargin: number | null;
  trueFcfMargin: number | null;
  roic: number | null;
  roe: number | null;
  roa: number | null;
  revGrowth: number | null;
  sbcRev: number | null;
}

const MS_DAY = 24 * 60 * 60 * 1000;

function sum4(vals: Array<number | null | undefined>): number | null {
  let acc = 0;
  for (const v of vals) {
    if (v == null || !Number.isFinite(v)) return null;
    acc += v;
  }
  return acc;
}

function round4(v: number | null): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return Math.round(v * 10000) / 10000;
}

function buildSnapshot(
  t: number,
  rev: number | null,
  gp: number | null,
  ebit: number | null,
  ni: number | null,
  ocf: number | null,
  capex: number | null,
  sbc: number | null,
  endingBs: BalanceSheetCapitalRow | null,
  beginningBs: BalanceSheetCapitalRow | null,
  sector?: string | null,
  industry?: string | null,
): { snap: FundamentalSnapshot; rev: number | null } {
  const validRev = rev != null && Number.isFinite(rev) && rev > 0 ? rev : null;

  const grossMargin =
    validRev != null && gp != null && Number.isFinite(gp)
      ? round4(gp / validRev)
      : null;

  const operatingMargin =
    validRev != null && ebit != null && Number.isFinite(ebit)
      ? round4(ebit / validRev)
      : null;

  const netMargin =
    validRev != null && ni != null && Number.isFinite(ni)
      ? round4(ni / validRev)
      : null;

  // CapEx is stored as positive outflow or negative cash outflow — always subtract |capex|
  const fcf =
    ocf != null && Number.isFinite(ocf) && capex != null && Number.isFinite(capex)
      ? ocf - Math.abs(capex)
      : null;

  const fcfMargin =
    validRev != null && fcf != null
      ? round4(fcf / validRev)
      : null;

  const trueFcfMargin =
    validRev != null && fcf != null && sbc != null && Number.isFinite(sbc) && sbc >= 0
      ? round4((fcf - sbc) / validRev)
      : null;

  // Canonical ROIC, ROE, ROA using Average Beginning/Ending Capital (Phase D)
  const ratios = computeReturnRatios({
    ebit,
    netIncome: ni,
    endingBs,
    beginningBs,
    sector,
    industry,
  });
  const roe = round4(ratios.roe);
  const roic = round4(ratios.roic);
  const roa = round4(ratios.roa);

  const sbcRev =
    validRev != null && sbc != null && Number.isFinite(sbc) && sbc >= 0
      ? round4(sbc / validRev)
      : null;

  return {
    rev: validRev,
    snap: {
      t,
      grossMargin,
      operatingMargin,
      netMargin,
      fcfMargin,
      trueFcfMargin,
      roic,
      roe,
      roa,
      revGrowth: null, // populated in second pass using prior-year TTM revenue
      sbcRev,
    },
  };
}

function subFlow(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  return cur - prev;
}

function subAbsFlow(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  return Math.abs(cur) - Math.abs(prev);
}

/**
 * Convert stored SEC EDGAR quarterly rows (where Q2/Q3 carry YTD cumulative flows
 * and Q4 is derived from FY − Q3_YTD) into discrete standalone 3-month quarters
 * matching `filterStatementsByViewMode` in chartUtils.ts.
 */
function buildDiscreteQuarters(
  stmts: FundamentalStatementInput[],
  fyMap: Map<number, FundamentalStatementInput>,
): FundamentalStatementInput[] {
  const byYear = new Map<number, Map<number, FundamentalStatementInput>>();
  for (const s of stmts) {
    const m = s.fiscalPeriod.match(/^Q([1-4])$/i);
    if (!m) continue;
    const qNum = parseInt(m[1]!, 10);
    if (!byYear.has(s.fiscalYear)) byYear.set(s.fiscalYear, new Map());
    const ym = byYear.get(s.fiscalYear)!;
    const prev = ym.get(qNum);
    if (!prev || s.endDate.getTime() > prev.endDate.getTime()) ym.set(qNum, s);
  }

  const discrete: FundamentalStatementInput[] = [];
  for (const [year, ym] of byYear) {
    const fy = fyMap.get(year);
    const q1 = ym.get(1);
    const q2 = ym.get(2);
    const q3 = ym.get(3);
    const q4 = ym.get(4);

    if (q1) {
      discrete.push({
        ...q1,
        capex: q1.capex != null ? Math.abs(q1.capex) : null,
        sbc: q1.sbc != null ? Math.abs(q1.sbc) : null,
      });
    }
    if (q2 && q1) {
      discrete.push({
        ...q2,
        revenue: subFlow(q2.revenue, q1.revenue),
        grossProfit: subFlow(q2.grossProfit, q1.grossProfit),
        ebit: subFlow(q2.ebit, q1.ebit),
        netIncome: subFlow(q2.netIncome, q1.netIncome),
        operatingCashFlow: subFlow(q2.operatingCashFlow, q1.operatingCashFlow),
        capex: subAbsFlow(q2.capex, q1.capex),
        sbc: subAbsFlow(q2.sbc, q1.sbc),
      });
    }
    if (q3 && q2) {
      discrete.push({
        ...q3,
        revenue: subFlow(q3.revenue, q2.revenue),
        grossProfit: subFlow(q3.grossProfit, q2.grossProfit),
        ebit: subFlow(q3.ebit, q2.ebit),
        netIncome: subFlow(q3.netIncome, q2.netIncome),
        operatingCashFlow: subFlow(q3.operatingCashFlow, q2.operatingCashFlow),
        capex: subAbsFlow(q3.capex, q2.capex),
        sbc: subAbsFlow(q3.sbc, q2.sbc),
      });
    }
    const q4Source = q4 ?? fy;
    if (q4Source && q3) {
      discrete.push({
        ...q4Source,
        fiscalPeriod: 'Q4',
        revenue: subFlow(q4Source.revenue, q3.revenue),
        grossProfit: subFlow(q4Source.grossProfit, q3.grossProfit),
        ebit: subFlow(q4Source.ebit, q3.ebit),
        netIncome: subFlow(q4Source.netIncome, q3.netIncome),
        operatingCashFlow: subFlow(q4Source.operatingCashFlow, q3.operatingCashFlow),
        capex: subAbsFlow(q4Source.capex, q3.capex),
        sbc: subAbsFlow(q4Source.sbc, q3.sbc),
      });
    }
  }

  return discrete.sort((a, b) => a.endDate.getTime() - b.endDate.getTime());
}

/**
 * Build chronological TTM fundamental snapshots from raw FinancialStatement rows.
 */
export function buildFundamentalSeries(
  stmts: FundamentalStatementInput[],
  options?: { sector?: string | null; industry?: string | null },
): FundamentalSnapshot[] {
  if (!stmts.length) return [];

  const annuals = stmts
    .filter((s) => /^FY$/i.test(s.fiscalPeriod))
    .sort((a, b) => a.endDate.getTime() - b.endDate.getTime());
  const fyMap = new Map<number, FundamentalStatementInput>();
  for (const fy of annuals) fyMap.set(fy.fiscalYear, fy);
  const uniqFy = Array.from(fyMap.values()).sort((a, b) => a.endDate.getTime() - b.endDate.getTime());

  // De-cumulate YTD quarterly rows into standalone 3-month quarters before rolling 4Q sums
  const uniqQ = buildDiscreteQuarters(stmts, fyMap);

  const combined: Array<{ t: number; rev: number | null; snap: FundamentalSnapshot; source: 'q' | 'fy' }> = [];

  const toBsRow = (s: FundamentalStatementInput | null | undefined): BalanceSheetCapitalRow | null =>
    s
      ? {
          endDate: s.endDate,
          fiscalPeriod: s.fiscalPeriod,
          fiscalYear: s.fiscalYear,
          totalEquity: s.totalEquity ?? null,
          totalDebt: s.totalDebt ?? null,
          cashAndEquivalents: s.cashAndEquivalents ?? null,
          totalAssets: s.totalAssets ?? null,
        }
      : null;
  const allBsRows = stmts.map((s) => toBsRow(s)!);

  // Rolling 4-quarter TTM snapshots (strictly from discrete 3M quarters)
  for (let i = 3; i < uniqQ.length; i++) {
    const win = [uniqQ[i - 3]!, uniqQ[i - 2]!, uniqQ[i - 1]!, uniqQ[i]!];
    const spanDays = (win[3]!.endDate.getTime() - win[0]!.endDate.getTime()) / MS_DAY;
    // 4 consecutive quarters span ~270–330 days (end-of-Q1 to end-of-Q4 is ~275 days)
    if (spanDays < 220 || spanDays > 410) continue;
    const latest = win[3]!;
    const rev = sum4(win.map((w) => w.revenue));
    const gp = sum4(win.map((w) => w.grossProfit));
    const ebit = sum4(win.map((w) => w.ebit));
    const ni = sum4(win.map((w) => w.netIncome));
    const ocf = sum4(win.map((w) => w.operatingCashFlow));
    const capex = sum4(win.map((w) => (w.capex != null ? Math.abs(w.capex) : null)));
    const sbc = sum4(win.map((w) => w.sbc));
    const endBs = toBsRow(latest);
    const begBs = findPriorYearBalanceSheet(endBs, allBsRows);
    const built = buildSnapshot(
      latest.endDate.getTime(),
      rev,
      gp,
      ebit,
      ni,
      ocf,
      capex,
      sbc,
      endBs,
      begBs,
      options?.sector,
      options?.industry,
    );
    combined.push({ t: latest.endDate.getTime(), rev: built.rev, snap: built.snap, source: 'q' });
  }

  // Add FY annual snapshots where no quarterly TTM snapshot exists within ±45 days
  for (const fy of uniqFy) {
    const t = fy.endDate.getTime();
    const hasNearbyQ = combined.some((c) => Math.abs(c.t - t) <= 45 * MS_DAY);
    if (hasNearbyQ) continue;
    const endBs = toBsRow(fy);
    const begBs = toBsRow(fyMap.get(fy.fiscalYear - 1));
    const built = buildSnapshot(
      t,
      fy.revenue ?? null,
      fy.grossProfit ?? null,
      fy.ebit ?? null,
      fy.netIncome ?? null,
      fy.operatingCashFlow ?? null,
      fy.capex ?? null,
      fy.sbc ?? null,
      endBs,
      begBs,
      options?.sector,
      options?.industry,
    );
    combined.push({ t, rev: built.rev, snap: built.snap, source: 'fy' });
  }

  combined.sort((a, b) => a.t - b.t);

  // Second pass: YoY TTM revenue growth against the snapshot ~365 days prior (±70d)
  for (let i = 0; i < combined.length; i++) {
    const cur = combined[i]!;
    if (cur.rev == null || cur.rev <= 0) continue;
    const targetPrev = cur.t - 365 * MS_DAY;
    let bestPrev: (typeof combined)[number] | null = null;
    let bestDiff = 70 * MS_DAY;
    for (let j = i - 1; j >= 0; j--) {
      const cand = combined[j]!;
      const diff = Math.abs(cand.t - targetPrev);
      if (diff <= bestDiff && cand.rev != null && cand.rev > 0) {
        bestDiff = diff;
        bestPrev = cand;
      }
      if (cand.t < targetPrev - 70 * MS_DAY) break;
    }
    if (bestPrev && bestPrev.rev && bestPrev.rev > 0) {
      const g = cur.rev / bestPrev.rev - 1;
      if (Number.isFinite(g) && g > -0.95 && g < 10) {
        cur.snap.revGrowth = round4(g);
      }
    }
  }

  return combined.map((c) => c.snap);
}
