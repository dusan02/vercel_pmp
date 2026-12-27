/**
 * Golden-7 Sanitized Fixture Loader & Pure Test Adapters (Stage 0.5).
 *
 * ZERO live DB access, ZERO network calls — 100% deterministic for CI.
 * Feeds real production functions (`derivePillarInputs`, `buildMetrics`,
 * `getAnalysisQuote`, `rescaleShareUnitGlitches`, `extractFinancialsFromReport`,
 * `dedupeShareClasses`) using frozen point-in-time production snapshots.
 */

import msftRaw from './msft.json';
import muRaw from './mu.json';
import brkBRaw from './brk-b.json';
import googRaw from './goog.json';
import jpmRaw from './jpm.json';
import nvdaRaw from './nvda.json';
import wmtRaw from './wmt.json';

import {
  derivePillarInputs,
  type PillarDerivation,
  type PillarStmt,
  type PillarFinnhubMetrics,
  type PillarValuationRow,
} from '@/services/analysis/pillarInputs';
import { sanitizeCashAndEquivalents } from '@/services/analysis/financialsExtraction';
import { applyPostSplitAdjustment, type SplitEvent } from '@/lib/utils/splitAdjustment';
import type { AnalysisData } from '@/components/company/analysis/types';

export type BusinessModelClass =
  | 'standard'
  | 'cyclical_semiconductor'
  | 'investment_holding'
  | 'bank'
  | 'insurer'
  | 'capital_markets'
  | 'retail_neg_wc';

export type ShareCountBasis =
  | 'weighted_avg_diluted_or_period_end_xbrl'
  | 'mixed_class_b_eq_with_4_corrupt_class_a_rows'
  | 'weighted_avg_diluted_with_pre_2022_split_fy20'
  | 'weighted_avg_diluted_with_pre_split_fy21_to_fy24'
  | 'weighted_avg_diluted_with_pre_2024_split_fy21_fy22';

export interface GoldenStatement {
  period: string;
  fiscalYear: number;
  fiscalPeriod: string;
  endDate: string;
  revenue: number | null;
  grossProfit: number | null;
  ebit: number | null;
  netIncome: number | null;
  netIncomeCommon: number | null;
  operatingCashFlow: number | null;
  capex: number | null;
  sbc: number | null;
  interestExpense: number | null;
  totalAssets: number | null;
  totalLiabilities: number | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  retainedEarnings: number | null;
  totalEquity: number | null;
  totalDebt: number | null;
  cashAndEquivalents: number | null;
  netPPE: number | null;
  sharesOutstanding: number | null;
}

export interface GoldenEarningsRow {
  date: string;
  time: string;
  epsEstimate: number | null;
  epsActual: number | null;
  revenueEstimate: number | null;
  revenueActual: number | null;
  epsSurprisePercent: number | null;
}

export interface GoldenFixture {
  metadata: {
    symbol: string;
    cik: string;
    capturedAt: string;
    snapshotSource: string;
    currency: string;
    statementUnits: string;
    marketCapUnit: string;
    expectedBusinessModel: BusinessModelClass;
    shareClass: string;
    shareClassRatioToPrimary: number;
    shareCountBasisInStatements: ShareCountBasis;
    knownSplits: SplitEvent[];
    fyRange: string;
    quarterlyCount: number;
    latestStatementEnd: string | null;
    valuationHistoryRange: string;
    secReference: Record<string, unknown>;
  };
  ticker: {
    symbol: string;
    name: string;
    assetType: string;
    sector: string | null;
    industry: string | null;
    lastPrice: number | null;
    lastChangePct: number | null;
    lastMarketCap: number | null;
    sharesOutstanding: number | null;
    updatedAt: string | null;
  };
  dailyRef: {
    date: string;
    previousClose: number | null;
    regularClose: number | null;
  } | null;
  finnhubMetrics: (PillarFinnhubMetrics & {
    pbRatio: number | null;
    evEbitda: number | null;
    evSales: number | null;
    pegRatio: number | null;
    priceCashFlow: number | null;
    priceFreeCashFlow: number | null;
    grossMargin: number | null;
    roa: number | null;
    roic: number | null;
    earningsGrowth: number | null;
    quickRatio: number | null;
    debtEquityRatio: number | null;
    bookValuePerShare: number | null;
    beta: number | null;
    dividendYield: number | null;
    payoutRatio: number | null;
    assetTurnover: number | null;
    fetchedAt: string | null;
  }) | null;
  analysisCache: Record<string, any> | null;
  statements: GoldenStatement[];
  earnings: GoldenEarningsRow[];
  valuationRows: Array<{
    date: string;
    closePrice: number | null;
    marketCap: number | null;
    peRatio: number | null;
    psRatio: number | null;
    evEbitda: number | null;
    fcfYield: number | null;
    peForward: number | null;
  }>;
}

export const GOLDEN_7 = {
  MSFT: msftRaw as unknown as GoldenFixture,
  MU: muRaw as unknown as GoldenFixture,
  'BRK.B': brkBRaw as unknown as GoldenFixture,
  GOOG: googRaw as unknown as GoldenFixture,
  JPM: jpmRaw as unknown as GoldenFixture,
  NVDA: nvdaRaw as unknown as GoldenFixture,
  WMT: wmtRaw as unknown as GoldenFixture,
} as const;

export type GoldenSymbol = keyof typeof GOLDEN_7;
export const GOLDEN_SYMBOLS: GoldenSymbol[] = ['MSFT', 'MU', 'BRK.B', 'GOOG', 'JPM', 'NVDA', 'WMT'];

/**
 * Apply the fixture's known historical splits (mirroring `applySplitAdjustments`
 * without calling Polygon over the network) plus `applyPostSplitAdjustment`.
 */
export function buildAdjustedStatements(
  fixture: GoldenFixture,
  opts: { applySplits?: boolean } = {},
): Array<PillarStmt & { netPPE: number | null; totalLiabilities: number | null }> {
  const applySplits = opts.applySplits ?? true;
  const stmts = fixture.statements.map((s) => ({
    ...s,
    endDate: new Date(`${s.endDate}T00:00:00Z`),
  }));

  if (applySplits && fixture.metadata.knownSplits.length > 0) {
    for (const st of stmts) {
      if (st.sharesOutstanding == null || st.sharesOutstanding <= 0) continue;
      let mult = 1;
      for (const sp of fixture.metadata.knownSplits) {
        const spDate = new Date(`${sp.execution_date}T00:00:00Z`);
        if (st.endDate < spDate) {
          mult *= sp.split_to / sp.split_from;
        }
      }
      // Only multiply if raw shares look pre-split (not already split-adjusted)
      const currentShares = fixture.ticker.sharesOutstanding;
      if (mult > 1 && currentShares && currentShares > 0) {
        const rawRatioToCurrent = st.sharesOutstanding / currentShares;
        const adjRatioToCurrent = (st.sharesOutstanding * mult) / currentShares;
        if (Math.abs(adjRatioToCurrent - 1) < Math.abs(rawRatioToCurrent - 1)) {
          st.sharesOutstanding = st.sharesOutstanding * mult;
        }
      }
    }
  }

  if (applySplits && fixture.ticker.sharesOutstanding) {
    applyPostSplitAdjustment(stmts, fixture.ticker.sharesOutstanding);
  }

  return stmts;
}

/**
 * Run the REAL production `derivePillarInputs()` pipeline on a frozen fixture.
 */
export function runProductionDerivation(fixture: GoldenFixture): {
  derivation: PillarDerivation;
  stmts: Array<PillarStmt & { netPPE: number | null; totalLiabilities: number | null }>;
} {
  const stmts = buildAdjustedStatements(fixture, { applySplits: true });
  const valuationRows: PillarValuationRow[] = fixture.valuationRows.map((v) => ({
    date: new Date(`${v.date}T00:00:00Z`),
    closePrice: v.closePrice,
    marketCap: v.marketCap,
    peRatio: v.peRatio,
    psRatio: v.psRatio,
    evEbitda: v.evEbitda,
    fcfYield: v.fcfYield,
    peForward: v.peForward,
  }));

  const derivation = derivePillarInputs({
    stmts,
    tickerData: {
      lastPrice: fixture.ticker.lastPrice,
      lastMarketCap: fixture.ticker.lastMarketCap,
      sharesOutstanding: fixture.ticker.sharesOutstanding,
    },
    finnhubMetrics: fixture.finnhubMetrics,
    valuationRows,
  });

  return { derivation, stmts };
}

/**
 * Build an authentic `AnalysisData` payload matching `computeMetrics()` output
 * in `src/services/analysisCompute.ts` so component-layer tests invoke the REAL
 * `buildMetrics()` from `KeyMetricsTable.tsx`.
 */
export function buildProductionAnalysisData(fixture: GoldenFixture): AnalysisData {
  const { derivation: d, stmts } = runProductionDerivation(fixture);
  const bsStmt = d.bsStmt;
  const fh = fixture.finnhubMetrics;
  const cash = sanitizeCashAndEquivalents(
    bsStmt?.cashAndEquivalents,
    bsStmt?.currentAssets,
    bsStmt?.totalAssets,
  );
  const totalDebt = bsStmt?.totalDebt ?? null;
  const totalEquity = bsStmt?.totalEquity ?? null;
  const totalAssets = bsStmt?.totalAssets ?? null;
  const totalLiabilities = (bsStmt as any)?.totalLiabilities ?? null;
  const currentAssets = bsStmt?.currentAssets ?? null;
  const currentLiabilities = bsStmt?.currentLiabilities ?? null;
  const debtToEquity = totalDebt != null && totalEquity != null && totalEquity > 0 ? totalDebt / totalEquity : null;
  const currentRatio = currentAssets != null && currentLiabilities != null && currentLiabilities > 0
    ? currentAssets / currentLiabilities
    : null;
  const assetToLiability = totalAssets != null && totalLiabilities != null && totalLiabilities > 0
    ? totalAssets / totalLiabilities
    : null;
  const netDebtToEbit = d.netDebt != null && d.ttm.ebit != null && d.ttm.ebit > 0
    ? d.netDebt / d.ttm.ebit
    : null;

  const forwardPe = fh?.forwardPe != null && fh.forwardPe >= 1 ? fh.forwardPe : null;
  const forwardEps = forwardPe != null && d.currentPrice > 0 ? d.currentPrice / forwardPe : null;
  const mcapNow = fixture.ticker.lastMarketCap != null ? fixture.ticker.lastMarketCap * 1e9 : null;
  const ttmFcf = d.ttm.operatingCashFlow != null && d.ttm.capex != null
    ? d.ttm.operatingCashFlow - Math.abs(d.ttm.capex)
    : null;
  const fcfYield = ttmFcf != null && mcapNow != null && mcapNow > 0 ? ttmFcf / mcapNow : null;
  const priceFreeCashFlow = ttmFcf != null && ttmFcf > 0 && mcapNow != null && mcapNow > 0
    ? mcapNow / ttmFcf
    : null;

  const overallScore = d.insufficientData
    ? null
    : (d.pillars.health.score +
        d.pillars.profitability.score +
        d.pillars.valuation.score +
        d.pillars.growth.score +
        d.pillars.quality.score) / 5;

  return {
    symbol: fixture.ticker.symbol,
    healthScore: d.pillars.health.score,
    profitabilityScore: d.pillars.profitability.score,
    valuationScore: d.pillars.valuation.score,
    growthScore: d.pillars.growth.score,
    qualityScore: d.pillars.quality.score,
    moatScore: d.pillars.moat.score,
    overallScore,
    piotroskiScore: d.piotroskiScore,
    beneishScore: d.beneishScore,
    interestCoverage: d.interestCoverage,
    revenueCagr: d.revenueCagr,
    netIncomeCagr: d.netIncomeCagr,
    epsCagr5y: d.epsCagr5y,
    altmanZ: d.altmanZ,
    debtRepaymentYears: d.debtRepaymentYears,
    fcfMargin: d.fcfMargin,
    fcfConversion: d.fcfConversion,
    humanDebtInfo: d.humanDebtInfo,
    humanPeInfo: d.humanPeInfo,
    pePercentile: d.pePercentile,
    roic: d.roic != null && Number.isFinite(d.roic) ? d.roic * 100 : null,
    marginStability: d.marginStability,
    insufficientData: d.insufficientData,
    negativeNiYears: d.negativeNiYears,
    ticker: {
      symbol: fixture.ticker.symbol,
      name: fixture.ticker.name,
      sector: fixture.ticker.sector,
      industry: fixture.ticker.industry,
      lastPrice: fixture.ticker.lastPrice,
      lastChangePct: fixture.ticker.lastChangePct,
      lastMarketCap: fixture.ticker.lastMarketCap,
      sharesOutstanding: fixture.ticker.sharesOutstanding,
    } as any,
    statements: stmts.map((s) => ({
      ...s,
      endDate: s.endDate.toISOString(),
    })) as any,
    balanceSheet: {
      totalDebt,
      cash,
      netDebt: d.netDebt,
      totalEquity,
      totalAssets,
      totalLiabilities,
      currentAssets,
      currentLiabilities,
      debtToEquity,
      currentRatio,
      assetToLiability,
      netDebtToEbit,
      sbc: d.ttm.sbc,
      sbcToRevenue: d.ttm.sbc != null && d.ttm.revenue ? d.ttm.sbc / d.ttm.revenue : null,
      sbcRatio: d.ttm.sbc != null && d.ttm.netIncome && d.ttm.netIncome > 0 ? d.ttm.sbc / d.ttm.netIncome : null,
      sharesOutstanding: d.currentShareCount,
      dilution1y: null,
      dilution5y: null,
    },
    ttm: {
      netIncome: d.ttm.netIncome,
      netIncomeCommon: d.ttm.netIncomeCommon,
      revenue: d.ttm.revenue,
      ebit: d.ttm.ebit,
      grossProfit: d.ttm.grossProfit,
      operatingCashFlow: d.ttm.operatingCashFlow,
      capex: d.ttm.capex,
      sbc: d.ttm.sbc,
    },
    metrics: {
      altmanZ: d.altmanZ,
      debtRepaymentTime: d.debtRepaymentYears,
      debtRepaymentYears: d.debtRepaymentYears,
      fcfYield,
      fcfYieldSource: fcfYield != null ? 'ttm' : null,
      priceFreeCashFlow,
      priceFreeCashFlowSource: priceFreeCashFlow != null ? 'ttm' : null,
      currentEps: d.currentEps,
      currentPe: d.currentPe,
      peBasis: d.peRatioBasis,
      psRatio: d.currentPs,
      evEbit: d.currentEvEbit,
      evSales: d.currentEvSales,
      cashPerShare: d.cashPerShare,
      bookValuePerShare: d.bookValuePerShare,
      forwardPe,
      forwardEps,
      forwardImpliedGrowth: d.pillarsInput.forwardImpliedGrowth,
      fcfMargin: d.fcfMargin,
      fcfConversion: d.fcfConversion,
      interestCoverage: d.interestCoverage,
    },
    valuationHistoryStats: d.valuationHistoryStats as any,
    pillars: d.pillars,
    pillarsPrev: null,
    finnhub: fh
      ? {
          peRatio: fh.peRatio,
          forwardPe: fh.forwardPe,
          pbRatio: fh.pbRatio,
          psRatio: fh.psRatio,
          evEbitda: fh.evEbitda,
          evSales: fh.evSales,
          grossMargin: fh.grossMargin,
          operatingMargin: fh.operatingMargin,
          netMargin: fh.netMargin,
          roe: fh.roe,
          roa: fh.roa,
          roic: fh.roic,
          currentRatio: fh.currentRatio,
          quickRatio: fh.quickRatio,
          debtEquityRatio: fh.debtEquityRatio,
          interestCoverage: fh.interestCoverage,
          revenueGrowth: fh.revenueGrowth,
          earningsGrowth: fh.earningsGrowth,
          revenuePerShare: null,
          netIncomePerShare: fh.netIncomePerShare,
          bookValuePerShare: fh.bookValuePerShare,
          cashPerShare: fh.cashPerShare,
          freeCashFlowPerShare: null,
          dividendYield: fh.dividendYield,
          payoutRatio: fh.payoutRatio,
          beta: fh.beta,
          assetTurnover: fh.assetTurnover,
          pegRatio: fh.pegRatio,
          priceFreeCashFlow: fh.priceFreeCashFlow,
          fetchedAt: fh.fetchedAt,
        }
      : null,
  } as unknown as AnalysisData;
}

/**
 * Point-in-time statement slicer (prevents look-ahead bias in cyclical tests).
 * Strictly strips every statement whose fiscalYear > asOfFiscalYear.
 */
export function sliceAnnualStatementsAsOf(
  fixture: GoldenFixture,
  asOfFiscalYear: number,
): GoldenStatement[] {
  return fixture.statements
    .filter((s) => s.fiscalPeriod === 'FY' && s.fiscalYear <= asOfFiscalYear)
    .sort((a, b) => a.fiscalYear - b.fiscalYear);
}
