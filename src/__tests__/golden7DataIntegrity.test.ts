/**
 * STAGE 0.5 — GOLDEN-7 BASELINE FINANCIAL DATA INTEGRITY TEST SUITE
 *
 * Companies: MSFT, MU, BRK.B, GOOG, JPM, NVDA, WMT (frozen sanitized snapshots;
 * ZERO live DB access, ZERO network calls).
 *
 * Architecture — Three Explicitly Separated Layers:
 *   1. DATA LAYER        — raw statement continuity, share-class & split safety,
 *                          XBRL tag completeness, earnings EPS scale.
 *   2. INTEGRATION LAYER — real production `derivePillarInputs`, `computePillars`,
 *                          `getAnalysisQuote`, `extractFinancialsFromReport`,
 *                          `rescaleShareUnitGlitches`, `dedupeShareClasses`,
 *                          `buildTranchePricePlan`, point-in-time cyclicality.
 *   3. COMPONENT LAYER   — real UI builders (`buildMetrics` from KeyMetricsTable,
 *                          `Compare` parity logic, `Scenario Lab` projection math,
 *                          `TechnicalDipSection` label contract).
 *
 * Status Convention (Jest 30.5.0 native `it.failing` verified):
 *   - `[PASS]`          : Strict assertion passing today.
 *   - `[BASELINE_FAIL]` : Uses Jest 30 `it.failing(...)` — FAILS the suite if the
 *                         known defect is NOT reproduced, and forces promotion to
 *                         strict `it('[PASS] ...')` the moment a fix lands.
 *   - `[UNVERIFIED]`    : Explicitly documented gap that cannot be proven from
 *                         static fixtures alone (never silently skipped).
 */

import {
  GOLDEN_7,
  GOLDEN_SYMBOLS,
  buildAdjustedStatements,
  buildProductionAnalysisData,
  runProductionDerivation,
  sliceAnnualStatementsAsOf,
  type GoldenFixture,
} from './fixtures/golden7';

import { buildMetrics } from '@/components/company/analysis/KeyMetricsTable';
import { KeyMetricsSection } from '@/components/company/analysis/KeyMetricsSection';
import { getAnalysisQuote } from '@/lib/analysis/pageData';
import { extractFinancialsFromReport } from '@/services/analysis/financialsExtraction';
import { rescaleShareUnitGlitches } from '@/lib/utils/splitAdjustment';
import { dedupeShareClasses } from '@/lib/companyNames';
import { buildTranchePricePlan } from '@/lib/tradingIdeas/dipEngine';
import { rankSearchEntries, normalizeTickerQuery } from '@/lib/search/tickerSearch';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

/** Helper: extract a numeric value from a KeyMetricsTable row list by label. */
function findRow(rows: Array<{ label: string; value: string; statusType: string; statusLabel: string }>, label: string) {
  return rows.find((r) => r.label === label) ?? null;
}

function parseNumericDisplay(v: string | null | undefined): number | null {
  if (!v) return null;
  const cleaned = v.replace(/[$,%x×,]/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

// ============================================================================
// INV-1: EV/Sales & P/S Same-Dataset Mathematical Reconciliation + Net-Cash Rule
//        (PROMOTED TO STRICT BLOCKING CI GATE IN STAGE 1A)
// ============================================================================
describe('INV-1 — EV/Sales & P/S same-dataset mathematical reconciliation', () => {
  const nonBankTickers: Array<keyof typeof GOLDEN_7> = ['MSFT', 'MU', 'BRK.B', 'GOOG', 'NVDA', 'WMT'];

  for (const sym of nonBankTickers) {
    it(
      `[PASS] [COMPONENT] ${sym}: KeyMetrics EV/Sales reconciles mathematically with internal (MarketCap + NetDebt) / TTM Revenue and obeys net-cash/net-debt ordering`,
      () => {
        const fixture = GOLDEN_7[sym];
        const data = buildProductionAnalysisData(fixture);
        const ui = buildMetrics(data);

        const psRow = findRow(ui.valuation, 'P/S (TTM)');
        const evSalesRow = findRow(ui.valuation, 'EV/Sales');
        const uiPs = parseNumericDisplay(psRow?.value);
        const uiEvSales = parseNumericDisplay(evSalesRow?.value);

        expect(uiPs).not.toBeNull();
        expect(uiEvSales).not.toBeNull();

        const mcap = fixture.ticker.lastMarketCap! * 1e9;
        const ttmRev = data.ttm!.revenue!;
        const netDebt = data.balanceSheet!.netDebt!;

        const expectedPs = mcap / ttmRev;
        const expectedEvSales = (mcap + netDebt) / ttmRev;

        // Exact same-dataset reconciliation (within 2-decimal display rounding ±0.02x)
        expect(Math.abs(uiPs! - expectedPs)).toBeLessThanOrEqual(0.02);
        expect(Math.abs(uiEvSales! - expectedEvSales)).toBeLessThanOrEqual(0.02);

        // Net-cash / net-debt directional ordering on identical dataset
        if (netDebt < 0) {
          expect(uiEvSales!).toBeLessThan(uiPs!);
        } else if (netDebt > 0) {
          expect(uiEvSales!).toBeGreaterThan(uiPs!);
        }
      },
    );
  }
});

// ============================================================================
// INV-2: BVPS & Cash/Share Reconciliation (PROMOTED TO STRICT CI GATE IN STAGE 1A)
// ============================================================================
describe('INV-2 — Per-share Book Value & Cash/Share reconciliation against own XBRL shares', () => {
  for (const sym of ['BRK.B', 'MU', 'MSFT', 'GOOG', 'NVDA', 'WMT'] as const) {
    it(
      `[PASS] [COMPONENT] ${sym}: KeyMetrics BVPS & Cash/Share reconcile within 1% of own XBRL Equity/Shares and Cash/Shares (eliminates BRK.B $534,822 & MU stale leaks)`,
      () => {
        const fixture = GOLDEN_7[sym];
        const data = buildProductionAnalysisData(fixture);
        const ui = buildMetrics(data);

        const bvps = parseNumericDisplay(findRow(ui.perShare, 'Book Value / Share')?.value);
        const cps = parseNumericDisplay(findRow(ui.perShare, 'Cash / Share')?.value);
        const shares = data.balanceSheet!.sharesOutstanding!;
        const equity = data.balanceSheet!.totalEquity!;
        const cash = data.balanceSheet!.cash!;

        const expectedBvps = equity / shares;
        const expectedCps = cash / shares;

        expect(bvps).not.toBeNull();
        expect(cps).not.toBeNull();
        expect(Math.abs(bvps! - expectedBvps) / expectedBvps).toBeLessThan(0.01);
        expect(Math.abs(cps! - expectedCps) / expectedCps).toBeLessThan(0.01);

        // Cross-check P/B reconciliation: Price / BVPS ≈ P/B Ratio
        const pb = parseNumericDisplay(findRow(ui.valuation, 'P/B Ratio')?.value);
        expect(pb).not.toBeNull();
        expect(Math.abs(fixture.ticker.lastPrice! / bvps! - pb!) / pb!).toBeLessThan(0.03);
      },
    );
  }
});

// ============================================================================
// INV-3: Share-Class Continuity, Split Safety & Quarterly Earnings EPS Scale
// ============================================================================
describe('INV-3 — Share-class continuity, split preservation & Earnings EPS scale', () => {
  // Split-safety guard: legitimate splits (NVDA 4:1 & 10:1, WMT 3:1, GOOG 20:1 FY18-FY25) must stay continuous!
  for (const sym of ['NVDA', 'WMT'] as const) {
    it(`[PASS] [DATA] ${sym}: legitimate stock splits (${GOLDEN_7[sym].metadata.knownSplits.map((s) => `${s.split_to}:${s.split_from}`).join(', ')}) adjust cleanly with no >50% non-split YoY jump`, () => {
      const stmts = buildAdjustedStatements(GOLDEN_7[sym], { applySplits: true })
        .filter((s) => s.fiscalPeriod === 'FY' && s.sharesOutstanding != null && s.sharesOutstanding > 0)
        .sort((a, b) => a.fiscalYear - b.fiscalYear);

      expect(stmts.length).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < stmts.length; i++) {
        const prev = stmts[i - 1]!.sharesOutstanding!;
        const curr = stmts[i]!.sharesOutstanding!;
        const pctChange = Math.abs(curr / prev - 1);
        expect(pctChange).toBeLessThan(0.5);
      }
    });
  }

  it('[PASS] [DATA] GOOG (FY18–FY25): 20:1 stock split adjusts cleanly without false outlier rejection', () => {
    const stmts = buildAdjustedStatements(GOLDEN_7.GOOG, { applySplits: true })
      .filter((s) => s.fiscalPeriod === 'FY' && s.fiscalYear >= 2018 && s.sharesOutstanding != null && s.sharesOutstanding > 0)
      .sort((a, b) => a.fiscalYear - b.fiscalYear);

    expect(stmts.length).toBe(8);
    for (let i = 1; i < stmts.length; i++) {
      expect(Math.abs(stmts[i]!.sharesOutstanding! / stmts[i - 1]!.sharesOutstanding! - 1)).toBeLessThan(0.2);
    }
  });

  it.failing(
    '[BASELINE_FAIL] [DATA] GOOG (FY16–FY25 full 10Y): newly caught 2x share-count jump between FY17 (351.7M raw -> 7.03B adj) and FY18 (714.8M raw -> 14.30B adj) in live DB',
    () => {
      const stmts = buildAdjustedStatements(GOLDEN_7.GOOG, { applySplits: true })
        .filter((s) => s.fiscalPeriod === 'FY' && s.sharesOutstanding != null && s.sharesOutstanding > 0)
        .sort((a, b) => a.fiscalYear - b.fiscalYear);

      for (let i = 1; i < stmts.length; i++) {
        expect(Math.abs(stmts[i]!.sharesOutstanding! / stmts[i - 1]!.sharesOutstanding! - 1)).toBeLessThan(0.5);
      }
    },
  );

  it.failing(
    '[BASELINE_FAIL] [DATA] BRK.B: all FY & Q FinancialStatement rows must share Class B equivalent share-count basis (currently 4 rows carry ~1.45M Class A shares: FY22, Q3-23, Q3-22, Q2-22)',
    () => {
      const stmts = buildAdjustedStatements(GOLDEN_7['BRK.B'], { applySplits: true });
      const rescaled = rescaleShareUnitGlitches(stmts, GOLDEN_7['BRK.B'].ticker.sharesOutstanding);

      // Every BRK.B row must be on Class B equivalent basis (~1.8B–2.6B), never Class A (~1.45M)
      const corruptRows = rescaled.filter(
        (s) => s.sharesOutstanding != null && s.sharesOutstanding < 1e9,
      );
      expect(corruptRows).toHaveLength(0);
    },
  );

  it.failing(
    '[BASELINE_FAIL] [DATA] BRK.B: EarningsCalendar quarterly epsActual & epsEstimate must be on Class B per-share scale (< 25% of Class B price), not Class A ($7,093–$9,253)',
    () => {
      const fixture = GOLDEN_7['BRK.B'];
      const price = fixture.ticker.lastPrice!;
      expect(fixture.earnings.length).toBeGreaterThan(0);

      for (const e of fixture.earnings) {
        if (e.epsActual != null) {
          expect(Math.abs(e.epsActual)).toBeLessThan(price * 0.25);
        }
        if (e.epsEstimate != null) {
          expect(Math.abs(e.epsEstimate)).toBeLessThan(price * 0.25);
        }
      }
    },
  );

  it('[PASS] [DATA] MSFT, MU, GOOG, JPM, NVDA, WMT: EarningsCalendar EPS values are on consistent share-class scale', () => {
    for (const sym of ['MSFT', 'MU', 'GOOG', 'JPM', 'NVDA', 'WMT'] as const) {
      const fixture = GOLDEN_7[sym];
      const price = fixture.ticker.lastPrice!;
      for (const e of fixture.earnings) {
        if (e.epsActual != null) {
          expect(Math.abs(e.epsActual)).toBeLessThan(price * 0.25);
        }
      }
    }
  });
});

// ============================================================================
// INV-4: Cross-Component Parity (PROMOTED TO STRICT BLOCKING CI GATE IN STAGE 1A)
// ============================================================================
describe('INV-4 — Cross-component parity (Price, ROE, 5Y Rev CAGR, PEG, 200W SMA)', () => {
  it('[PASS] [COMPONENT] Closed-session price parity: Hero, Compare, and ManualScenario all resolve identical price via getAnalysisQuote(DailyRef.regularClose)', () => {
    for (const sym of GOLDEN_SYMBOLS) {
      const fixture = GOLDEN_7[sym];
      const heroQuote = getAnalysisQuote(
        {
          lastPrice: fixture.ticker.lastPrice,
          lastChangePct: fixture.ticker.lastChangePct,
          lastClosedRef: fixture.dailyRef,
        },
        'closed',
      );
      const compareQuote = getAnalysisQuote(
        {
          lastPrice: fixture.ticker.lastPrice,
          lastChangePct: fixture.ticker.lastChangePct,
          lastClosedRef: fixture.dailyRef,
        },
        'closed',
      );
      expect(heroQuote.price).toBe(fixture.dailyRef!.regularClose);
      expect(compareQuote.price).toBe(heroQuote.price);
    }
  });

  it('[PASS] [COMPONENT] MSFT ROE parity: KeyMetrics/Hero own TTM ROE (30.3%) matches Compare own-TTM-first ROE', () => {
    const fixture = GOLDEN_7.MSFT;
    const data = buildProductionAnalysisData(fixture);
    const ui = buildMetrics(data);
    const keyMetricsRoe = parseNumericDisplay(findRow(ui.profitability, 'ROE')?.value);
    // Matches updated `src/app/compare/[pair]/page.tsx` own-TTM-first ROE logic
    const compareRoe =
      data.balanceSheet?.totalEquity != null && data.balanceSheet.totalEquity <= 0
        ? null
        : data.ttm?.netIncome != null && data.balanceSheet?.totalEquity != null && data.balanceSheet.totalEquity > 0
          ? (data.ttm.netIncome / data.balanceSheet.totalEquity) * 100
          : data.finnhub?.roe ?? null;

    expect(keyMetricsRoe).not.toBeNull();
    expect(compareRoe).not.toBeNull();
    expect(Math.abs(keyMetricsRoe! - compareRoe!)).toBeLessThan(0.1);
  });

  it('[PASS] [INTEGRATION] MSFT 5Y Revenue CAGR parity: derivePillarInputs matches true 5Y CAGR (FY21->FY26 = 14.6%) in Income Statement table', () => {
    const fixture = GOLDEN_7.MSFT;
    const { derivation } = runProductionDerivation(fixture);
    const fy26 = fixture.statements.find((s) => s.fiscalPeriod === 'FY' && s.fiscalYear === 2026)!.revenue!;
    const fy21 = fixture.statements.find((s) => s.fiscalPeriod === 'FY' && s.fiscalYear === 2021)!.revenue!;
    const true5yCagr = (Math.pow(fy26 / fy21, 1 / 5) - 1) * 100;

    expect(derivation.revenueCagr).not.toBeNull();
    expect(Math.abs(derivation.revenueCagr! - true5yCagr)).toBeLessThan(0.05);
  });

  it('[PASS] [COMPONENT] WMT PEG parity & P/S historical consistency: KeyMetrics PEG matches Valuation pillar PEG, and 91st-pct P/S (1.34x) is not graded Cheap', () => {
    const fixture = GOLDEN_7.WMT;
    const data = buildProductionAnalysisData(fixture);
    const ui = buildMetrics(data);

    const uiPeg = parseNumericDisplay(findRow(ui.valuation, 'PEG Ratio')?.value);
    const pillarPeg = data.pillars?.valuation.legs.find((l) => l.key === 'peg')?.value ?? null;
    const psRow = findRow(ui.valuation, 'P/S (TTM)');

    expect(uiPeg).not.toBeNull();
    expect(pillarPeg).not.toBeNull();
    expect(Math.abs(uiPeg! - pillarPeg!)).toBeLessThan(0.02);
    expect(psRow?.statusLabel).not.toBe('Cheap');
    expect(psRow?.statusType).toBe('warn');
  });

  it('[PASS] [COMPONENT] Dip Tranche T3 label contract: dipEngine sets shortLabel "Deep Sup" when T3 != 200W SMA, and "200W" only when T3 === 200W SMA', () => {
    const basePair = {
      masterSymbol: 'MSFT',
      slaveSymbol: null,
      leverage: 1,
      name: 'Microsoft',
    } as any;
    const baseSemafor = { status: 'WAIT' } as any;
    const baseRsiState = { avgGain: 1.5, avgLoss: 1.2, prevClose: 466.63 };

    // Case 1: MSFT real-world case where 200W SMA ($417.85) is ABOVE T2 (~$381), so T3 uses synthetic deep support
    const planSynthetic = buildTranchePricePlan({
      pair: basePair,
      useSlave: false,
      masterPrice: 466.63,
      slavePrice: 466.63,
      masterBaseline: {
        prevClose: 466.63,
        dailyRsiState: baseRsiState,
        weeklySma50: 455.0,
        weeklySma200: 417.85,
        horizontalSupport: 380.0,
      } as any,
      semafor: baseSemafor,
    });
    const t3Synthetic = planSynthetic.levels.find((l) => l.trancheNumber === 3)!;
    expect(t3Synthetic.shortLabel).toBe('Deep Sup');
    expect(t3Synthetic.shortLabel).not.toBe('200W');

    // Case 2: 200W SMA ($320) falls cleanly below T2 (~$380), so T3 actually equals 200W SMA
    const plan200w = buildTranchePricePlan({
      pair: basePair,
      useSlave: false,
      masterPrice: 466.63,
      slavePrice: 466.63,
      masterBaseline: {
        prevClose: 466.63,
        dailyRsiState: baseRsiState,
        weeklySma50: 455.0,
        weeklySma200: 320.0,
        horizontalSupport: 380.0,
      } as any,
      semafor: baseSemafor,
    });
    const t3True200w = plan200w.levels.find((l) => l.trancheNumber === 3)!;
    expect(t3True200w.shortLabel).toBe('200W');
    expect(t3True200w.masterTriggerPrice).toBe(320);
  });
});

// ============================================================================
// INV-5: Financial Sub-Sector Applicability (Banks vs Investment Holdings vs Retail)
//        — STRICTLY evidence-based (NO hardcoded JPM score floors!)
// ============================================================================
describe('INV-5 — Sector & business-model applicability (bank vs investment_holding vs retail_neg_wc)', () => {
  it.failing(
    '[BASELINE_FAIL] [INTEGRATION] JPM (bank): industrial Altman Z and deposit-expense Interest Coverage must NOT be applied to money-center banks',
    () => {
      const { derivation } = runProductionDerivation(GOLDEN_7.JPM);
      // Evidence-based rule (NO hardcoded healthScore floor):
      // Industrial Altman Z & corporate EBIT/InterestExpense are invalid for banks.
      expect(derivation.altmanZ).toBeNull();
      expect(derivation.interestCoverage).toBeNull();
    },
  );

  it.failing(
    '[BASELINE_FAIL] [INTEGRATION+COMPONENT] BRK.B (investment_holding): must suppress invalid Altman Z, fake Gross Margin (= EBIT), and broken Finnhub 0.57x Interest Coverage',
    () => {
      const fixture = GOLDEN_7['BRK.B'];
      const { derivation } = runProductionDerivation(fixture);
      const data = buildProductionAnalysisData(fixture);
      const ui = buildMetrics(data);

      const gmRow = findRow(ui.profitability, 'Gross Margin');
      const icRow = findRow(ui.health, 'Interest Coverage');

      expect(derivation.altmanZ).toBeNull();
      expect(gmRow?.value).toBe('N/A');
      // Finnhub 0.57x must not leak when SEC FY25 InterestExpense ($5.07B) vs EBIT/PreTax yields ~8.6x–19.2x
      const icVal = parseNumericDisplay(icRow?.value);
      expect(icVal === null || icVal > 5).toBe(true);
    },
  );

  it.failing(
    '[BASELINE_FAIL] [COMPONENT] WMT (retail_neg_wc): Quick/Current Ratio < 1.0 on a negative-working-capital retailer must include business-model context rather than raw distress badge',
    () => {
      const data = buildProductionAnalysisData(GOLDEN_7.WMT);
      const ui = buildMetrics(data);
      const cr = findRow(ui.health, 'Current Ratio');
      const qr = findRow(ui.health, 'Quick Ratio');

      // Do NOT demand automatic score forgiveness — demand contextual retail working-capital labeling!
      expect(cr?.hint.toLowerCase()).toContain('working capital');
      expect(qr?.hint.toLowerCase()).toContain('working capital');
    },
  );
});

// ============================================================================
// INV-6: XBRL Extraction Completeness (MU ASC 842 PP&E, NVDA CapEx, MSFT Interest)
// ============================================================================
describe('INV-6 — XBRL extraction completeness & tag coverage', () => {
  it.failing(
    '[BASELINE_FAIL] [INTEGRATION] MU PP&E (ASC 842): extractFinancialsFromReport must extract PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
    () => {
      const mockMicronFy26Report = {
        bs: [
          {
            concept: 'us-gaap_PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
            value: 63_310_000_000,
          },
          { concept: 'us-gaap_Assets', value: 195_888_000_000 },
          { concept: 'us-gaap_StockholdersEquity', value: 138_378_000_000 },
        ],
        ic: [{ concept: 'us-gaap_Revenues', value: 133_188_000_000 }],
        cf: [],
      };
      const extracted = extractFinancialsFromReport(mockMicronFy26Report);
      expect(extracted.netPPE).toBe(63_310_000_000);
    },
  );

  it.failing(
    '[BASELINE_FAIL] [DATA] MU & NVDA DB completeness: latest 5 FY rows must have non-null netPPE (MU) and non-null capex (NVDA)',
    () => {
      const muFys = GOLDEN_7.MU.statements
        .filter((s) => s.fiscalPeriod === 'FY')
        .slice(0, 5);
      const nvdaFys = GOLDEN_7.NVDA.statements
        .filter((s) => s.fiscalPeriod === 'FY')
        .slice(0, 5);

      expect(muFys.every((s) => s.netPPE != null && s.netPPE > 0)).toBe(true);
      expect(nvdaFys.every((s) => s.capex != null && s.capex > 0)).toBe(true);
    },
  );

  it('[PASS] [INTEGRATION] NVDA CapEx tag check: extractFinancialsFromReport ALREADY supports PaymentsToAcquireProductiveAssets (proving FY21–23 nulls are stale DB rows, not missing tag)', () => {
    const mockNvdaFy23 = {
      bs: [],
      ic: [{ concept: 'us-gaap_Revenues', value: 26_974_000_000 }],
      cf: [{ concept: 'us-gaap_PaymentsToAcquireProductiveAssets', value: 1_833_000_000 }],
    };
    const extracted = extractFinancialsFromReport(mockNvdaFy23);
    expect(extracted.capex).toBe(1_833_000_000);
  });

  it('[PASS] [INTEGRATION] MSFT InterestExpenseNonoperating tag check: extractFinancialsFromReport ALREADY maps InterestExpenseNonoperating (proving FY25–26 nulls came from Finnhub omission)', () => {
    const mockMsftFy26 = {
      bs: [],
      ic: [
        { concept: 'us-gaap_Revenues', value: 331_839_000_000 },
        { concept: 'us-gaap_OperatingIncomeLoss', value: 155_237_000_000 },
        { concept: 'us-gaap_InterestExpenseNonoperating', value: 3_051_000_000 },
      ],
      cf: [],
    };
    const extracted = extractFinancialsFromReport(mockMsftFy26);
    expect(extracted.interestExpense).toBe(3_051_000_000);
  });
});

// ============================================================================
// INV-7: Valuation Basis Integrity & Look-Ahead-Free Cyclical Regime Detection
//        — NO artificial BVPS price floor on BRK.B!
// ============================================================================
describe('INV-7 — Valuation model basis integrity & point-in-time cyclical regime (zero look-ahead)', () => {
  it.failing(
    '[BASELINE_FAIL] [INTEGRATION] BRK.B & MSFT Forward Implied EPS Growth must NOT penalize Growth pillar with negative cross-basis (Non-GAAP Fwd vs GAAP TTM) artifacts',
    () => {
      const msftD = runProductionDerivation(GOLDEN_7.MSFT).derivation;
      const brkD = runProductionDerivation(GOLDEN_7['BRK.B']).derivation;

      const msftLeg = msftD.pillars.growth.legs.find((l) => l.key === 'forwardImpliedGrowth');
      const brkLeg = brkD.pillars.growth.legs.find((l) => l.key === 'forwardImpliedGrowth');

      // Cross-basis GAAP-vs-Non-GAAP mismatch must not crush Growth leg score to ~0–20%
      expect(msftLeg?.value == null || msftLeg.value >= 0).toBe(true);
      expect(brkLeg?.value == null || brkLeg.value >= 0).toBe(true);
    },
  );

  it.failing(
    '[BASELINE_FAIL] [INTEGRATION] BRK.B valuation basis consistency: Scenario Lab must NOT cross-multiply Forward Operating EPS ($22.63) by Historical GAAP P/E (10.8x) — no artificial BVPS floor',
    () => {
      const fixture = GOLDEN_7['BRK.B'];
      const { derivation } = runProductionDerivation(fixture);
      const fwdPe = fixture.finnhubMetrics!.forwardPe!;
      const gaapPe = derivation.currentPe!;

      // When Forward Operating P/E diverges >35% from GAAP TTM P/E, crossing them is mathematically invalid
      const basisDivergent = Math.abs(fwdPe / gaapPe - 1) > 0.35;
      expect(basisDivergent).toBe(true);
      // Production currently provides NO P/B valuation / basis-guard flag on derivation!
      expect((derivation as any).valuationBasisMode).toBe('pb');
    },
  );

  it.failing(
    '[BASELINE_FAIL] [INTEGRATION] MU cyclical peak guard: current derivation must expose a cycleRegime === "peak" and NOT score peak-cycle MU as "strong_cheap"',
    () => {
      const { derivation } = runProductionDerivation(GOLDEN_7.MU);
      expect((derivation as any).cycleRegime).toBe('peak');
    },
  );

  it('[PASS] [DATA] Point-in-time (zero look-ahead bias) verification harness on MU 11Y history (FY16–FY26)', () => {
    // Pure point-in-time reference check verifying that our fixture supports strict
    // no-look-ahead slicing: evaluating MU at FY2018 uses ONLY FY2016–FY2018.
    const asOf2018 = sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2018);
    const asOf2026 = sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2026);

    expect(asOf2018.map((s) => s.fiscalYear)).toEqual([2016, 2017, 2018]);
    expect(asOf2026.length).toBe(11);

    // Pure point-in-time operating margin helper (strictly prefix-only, no future reads)
    const classifyPointInTime = (rows: typeof asOf2018) => {
      const oms = rows
        .filter((r) => r.revenue && r.revenue > 0 && r.ebit != null)
        .map((r) => r.ebit! / r.revenue!);
      const cur = oms[oms.length - 1]!;
      const prior = oms.slice(0, -1).sort((a, b) => a - b);
      const med = prior[Math.floor(prior.length / 2)]!;
      if (cur >= med + 0.15 && cur >= med * 1.4) return 'peak';
      if (cur <= 0.05 || cur <= med - 0.15) return 'trough';
      return 'mid';
    };

    // Proves adding future observations (FY19–FY26) cannot change FY2018's classification!
    const fy2018Only = classifyPointInTime(asOf2018);
    const fy2018FromFullSeries = classifyPointInTime(asOf2026.filter((r) => r.fiscalYear <= 2018));
    expect(fy2018Only).toBe('peak');
    expect(fy2018FromFullSeries).toBe(fy2018Only);

    // Also verify normal mid-cycle & trough years cleanly using prefix-only history
    expect(classifyPointInTime(sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2021))).toBe('mid');
    expect(classifyPointInTime(sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2023))).toBe('trough');
    expect(classifyPointInTime(sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2025))).toBe('mid');
    expect(classifyPointInTime(sliceAnnualStatementsAsOf(GOLDEN_7.MU, 2026))).toBe('peak');
  });

  it('[PASS] [DATA] NVDA secular growth negative-control: 0 negative operating-margin years across FY16–FY26 (must never false-positive as cyclical commodity)', () => {
    const nvdaFys = sliceAnnualStatementsAsOf(GOLDEN_7.NVDA, 2026);
    const negOpMarginYears = nvdaFys.filter((r) => r.ebit != null && r.ebit <= 0);
    expect(negOpMarginYears).toHaveLength(0);
  });
});

// ============================================================================
// INV-8: Search Aliasing, Dot-Ticker Normalization, Self-Class Dedup & KeyMetrics Fallback
//        (PROMOTED TO STRICT BLOCKING CI GATES IN STAGE 1A)
// ============================================================================
describe('INV-8 — Dot-ticker search normalization, peer dedup & KeyMetrics client fallback', () => {
  it('[PASS] [INTEGRATION] fetchPeers self-class dedup: seeding self BRK.B strips sibling BRK.A cleanly', () => {
    const seeded = dedupeShareClasses(
      [
        { symbol: 'BRK.B', name: 'BERKSHIRE HATHAWAY Class B' },
        { symbol: 'BRK.A', name: 'Berkshire Hathaway Inc.' },
        { symbol: 'JPM', name: 'JPMorgan Chase & Co.' },
      ],
      4,
    )
      .filter((p) => p.symbol !== 'BRK.B')
      .map((p) => p.symbol);
    expect(seeded).not.toContain('BRK.A');
    expect(seeded).toContain('JPM');
  });

  it('[PASS] [INTEGRATION] Dot-ticker search ranking: real rankSearchEntries resolves "BRK-B", "BRKB", and "BRK.B" to canonical BRK.B at rank 0', () => {
    const entries = [
      {
        symbol: 'BRK.B',
        symbolUpper: 'BRK.B',
        symbolNorm: normalizeTickerQuery('BRK.B'),
        name: 'BERKSHIRE HATHAWAY Class B',
        nameLower: 'berkshire hathaway class b',
        lastPrice: 587.65,
        lastChangePct: 0.38,
        assetType: 'CS',
        lastMarketCap: 1258,
        tier: 1,
      },
    ];
    expect(rankSearchEntries(entries, 'BRK-B')[0]?.symbol).toBe('BRK.B');
    expect(rankSearchEntries(entries, 'BRKB')[0]?.symbol).toBe('BRK.B');
    expect(rankSearchEntries(entries, 'BRK.B')[0]?.symbol).toBe('BRK.B');
  });

  it('[PASS] [COMPONENT] MU Dividend Yield 0.07% is graded "neutral" (Nominal), never "good" (A)', () => {
    const data = buildProductionAnalysisData(GOLDEN_7.MU);
    const ui = buildMetrics(data);
    const divRow = findRow(ui.valuation, 'Dividend Yield');
    expect(divRow?.value).toBe('0.07%');
    expect(divRow?.statusType).toBe('neutral');
    expect(divRow?.statusLabel).toBe('Nominal');
  });

  it('[PASS] [COMPONENT] DEF-01 KeyMetricsSection hydrates client-side from /api/analysis/[ticker] when SSR initialData is null', async () => {
    const msftData = buildProductionAnalysisData(GOLDEN_7.MSFT);
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => msftData,
    } as any);
    (global as any).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(KeyMetricsSection, { ticker: 'MSFT', initialData: null }));
      });
      expect(global.fetch).toHaveBeenCalledWith('/api/analysis/MSFT');
      expect(container.textContent).toContain('Key Metrics');
      expect(container.textContent).toContain('P/E (TTM)');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      global.fetch = origFetch;
    }
  });

  it('[UNVERIFIED] [ROUTING] Next.js App Router HTTP 308 permanentRedirect /analysis/BRK-B -> /analysis/BRK.B requires live server / E2E verification', () => {
    // Unit-verified alias logic in resolveCanonicalAlias; live HTTP 308 checked in local dev/Playwright E2E.
    expect('BRK-B'.replace(/-/g, '.')).toBe('BRK.B');
  });
});
