/**
 * Unit Tests & Hand-Verified Fixture-Based Golden Cases for the
 * Quality Growth Valuation FCFF / EV Engine (Task 1).
 *
 * Covers:
 * - A. Enterprise Value (Net Cash, Net Debt, zero cash, Marketable Securities, missing inputs, double-count guard)
 * - B. FCFF & Normalization (positive/negative FCFF, negative raw CapEx normalization, +/- ΔNWC & CF vs BS sign conventions, zero CapEx, missing inputs)
 * - C. Tax Rate Normalization (reported [0%, 35%], negative, >35%, missing, jurisdictional fallback, unavailable)
 * - D. WACC Sensitivity & Gordon Growth Terminal Value (higher/lower WACC, exact PV/TV golden math, WACC <= g_terminal rejection)
 * - E. Reverse DCF (valid bisection solution, negative FCFF, extreme growth out of bounds, invalid WACC/g_terminal, non-existent solution)
 * - F. EV -> Equity Value Bridge (Net Cash bridge, Net Debt bridge, Shares Outstanding & Implied Share Price)
 * - G. Implied Enterprise IRR (convergent bisection, strict r_min > g_terminal bound, negative FCFF, non-existent solution, distinct from Equity CAGR)
 * - H. Mandatory Guards & Adapters (currency_mismatch e.g. ASML EUR/USD, PMP DB combined cash anti-double-count, Bear/Base/Bull scenarios, SEC companyfacts parser)
 */

import {
  buildRawInputsFromSecExtraction,
  calculateDcfValuation,
  calculateEnterpriseValue,
  calculateFcff,
  evaluateBearBaseBull,
  evaluateImpliedEvFormula,
  extractSecCompanyFactsForFcff,
  mapPmpDbRowToRawValuationInputs,
  normalizeCapEx,
  normalizeDeltaNwc,
  normalizeTaxRate,
  normalizeTotalCash,
  normalizeValuationInputs,
  runFcffValuation,
  solveImpliedEnterpriseIrr,
  solveReverseDcf,
  type RawValuationInputs,
  type SecCompanyFactsJson,
} from '@/lib/valuation/fcff';

/**
 * Hand-verified Golden Case #1 — Net Cash Quality Compounder
 *   EBIT = 1,000; Tax = 200 / 1,000 = 20% -> NOPAT = 800
 *   D&A = 150; raw CapEx = -120 -> normalized CapEx = +120
 *   NWC_prev = (600 - 250) - (250 - 50) = 150
 *   NWC_curr = (700 - 300) - (270 - 50) = 180 -> ΔNWC = +30 (cash outflow)
 *   FCFF_0 = 800 + 150 - 120 - 30 = 800
 *   Market Cap = 16,000; Total Debt = 500; Cash = 400 + Marketable Sec = 600 -> Total Cash = 1,000
 *   Net Debt = -500 (Net Cash); Market EV = 15,500; Shares = 100; Price = 160
 *   At g = 10%, WACC = 10%, g_terminal = 3%, N = 5:
 *     sumPvFcff       = 5 * 800 = 4,000
 *     TV_5            = 800 * (1.10)^5 * 1.03 / 0.07 = 18,958.00342857143
 *     PV(TV_5)        = 800 * 1.03 / 0.07 = 11,771.42857142857
 *     Implied EV      = 15,771.42857142857
 *     Implied Equity  = 16,271.42857142857
 *     Implied Price   = 162.7142857142857
 */
function makeGoldenNetCashInputs(overrides: Partial<RawValuationInputs> = {}): RawValuationInputs {
  return {
    symbol: 'GOLD1',
    statementsCurrency: 'USD',
    marketDataCurrency: 'USD',
    statementsUnit: 'units',
    marketCapUnit: 'units',
    periodType: 'annual',
    periodEndDate: '2025-12-31',
    ebit: 1_000,
    tax: {
      incomeTaxExpense: 200,
      pretaxIncome: 1_000,
      jurisdiction: 'US',
    },
    depreciationAndAmortization: 150,
    capEx: -120,
    capExSignConvention: 'negative_cashflow_outflow',
    deltaNwc: {
      balanceSheetSnapshots: {
        previous: {
          periodEndDate: '2024-12-31',
          currentAssets: 600,
          cashAndMarketableSecurities: 250,
          currentLiabilities: 250,
          shortTermDebt: 50,
        },
        current: {
          periodEndDate: '2025-12-31',
          currentAssets: 700,
          cashAndMarketableSecurities: 300,
          currentLiabilities: 270,
          shortTermDebt: 50,
        },
      },
    },
    cashAndEquivalents: 400,
    marketableSecurities: 600,
    cashBasis: 'split_cash_and_securities',
    totalDebt: 500,
    marketCap: 16_000,
    sharesOutstanding: 100,
    currentSharePrice: 160,
    ...overrides,
  };
}

describe('Quality Growth Valuation — FCFF / EV Engine (Task 1)', () => {
  // ─── A. Enterprise Value ───────────────────────────────────────────────
  describe('A. Enterprise Value calculation & cash double-count guard', () => {
    it('computes Net Cash EV accurately with split Cash + Marketable Securities', () => {
      const normalized = normalizeValuationInputs(makeGoldenNetCashInputs());
      const ev = calculateEnterpriseValue(normalized);

      expect(ev.status).toBe('ok');
      expect(ev.totalCashAndMarketableSecurities).toBe(1_000);
      expect(ev.netDebt).toBe(-500);
      expect(ev.isNetCash).toBe(true);
      expect(ev.enterpriseValue).toBe(15_500);
    });

    it('computes Net Debt EV accurately', () => {
      const normalized = normalizeValuationInputs(
        makeGoldenNetCashInputs({
          marketCap: 10_000,
          totalDebt: 3_000,
          cashAndEquivalents: 300,
          marketableSecurities: 200,
          cashBasis: 'split_cash_and_securities',
        }),
      );
      const ev = calculateEnterpriseValue(normalized);

      expect(ev.status).toBe('ok');
      expect(ev.netDebt).toBe(2_500);
      expect(ev.isNetCash).toBe(false);
      expect(ev.enterpriseValue).toBe(12_500);
    });

    it('handles explicit zero cash without failing', () => {
      const normalized = normalizeValuationInputs(
        makeGoldenNetCashInputs({
          cashAndEquivalents: 0,
          marketableSecurities: 0,
          cashBasis: 'split_cash_and_securities',
          totalDebt: 2_000,
          marketCap: 10_000,
        }),
      );
      const ev = calculateEnterpriseValue(normalized);

      expect(ev.status).toBe('ok');
      expect(ev.totalCashAndMarketableSecurities).toBe(0);
      expect(ev.enterpriseValue).toBe(12_000);
    });

    it('does NOT silently convert missing cash or missing debt to zero', () => {
      const missingCash = calculateEnterpriseValue(
        normalizeValuationInputs(makeGoldenNetCashInputs({ cashAndEquivalents: null })),
      );
      expect(missingCash.status).toBe('invalid');
      expect(missingCash.enterpriseValue).toBeNull();
      expect(missingCash.issues.some((i) => i.code === 'missing_input' && i.field === 'cashAndEquivalents')).toBe(true);

      const missingDebt = calculateEnterpriseValue(
        normalizeValuationInputs(makeGoldenNetCashInputs({ totalDebt: undefined })),
      );
      expect(missingDebt.status).toBe('invalid');
      expect(missingDebt.enterpriseValue).toBeNull();
      expect(missingDebt.issues.some((i) => i.code === 'missing_input' && i.field === 'totalDebt')).toBe(true);

      const missingSecOnSplit = calculateEnterpriseValue(
        normalizeValuationInputs(
          makeGoldenNetCashInputs({
            cashBasis: 'split_cash_and_securities',
            marketableSecurities: null,
          }),
        ),
      );
      expect(missingSecOnSplit.status).toBe('invalid');
      expect(missingSecOnSplit.issues.some((i) => i.field === 'marketableSecurities')).toBe(true);
    });

    it('GUARDS against double-counting Marketable Securities when cashAndEquivalents is already combined (PMP DB)', () => {
      // Simulate PMP DB where cashAndEquivalents (76,843) ALREADY includes ShortTermInvestments (55,908)
      const cash = normalizeTotalCash({
        cashAndEquivalents: 76_843,
        marketableSecurities: 55_908,
        cashBasis: 'combined_cash_and_securities',
      });

      expect(cash.totalCashAndMarketableSecurities).toBe(76_843);
      expect(cash.doubleCountPrevented).toBe(true);
      expect(cash.issues.some((i) => i.code === 'double_count_cash_guarded')).toBe(true);

      // If someone accidentally passes marketableSecurities > combined cash, reject as double_count_cash_risk
      const inconsistent = normalizeTotalCash({
        cashAndEquivalents: 20_935,
        marketableSecurities: 55_908,
        cashBasis: 'combined_cash_and_securities',
      });
      expect(inconsistent.totalCashAndMarketableSecurities).toBeNull();
      expect(inconsistent.issues.some((i) => i.code === 'double_count_cash_risk')).toBe(true);
    });
  });

  // ─── B. FCFF & Normalization ───────────────────────────────────────────
  describe('B. FCFF calculation & CapEx / ΔNWC normalization', () => {
    it('computes exact Golden Case #1 FCFF = EBIT*(1-T) + D&A - CapEx - ΔNWC', () => {
      const normalized = normalizeValuationInputs(makeGoldenNetCashInputs());
      const fcff = calculateFcff(normalized);

      expect(fcff.status).toBe('ok');
      expect(fcff.nopat).toBeCloseTo(800, 10);
      expect(fcff.depreciationAndAmortization).toBe(150);
      expect(fcff.capEx).toBe(120);
      expect(normalized.capEx.signFlipped).toBe(true);
      expect(normalized.capEx.rawCapEx).toBe(-120);
      expect(fcff.deltaNWC).toBe(30);
      expect(fcff.fcff).toBeCloseTo(800, 10);
    });

    it('computes negative FCFF cleanly when heavy CapEx exceeds NOPAT + D&A', () => {
      const normalized = normalizeValuationInputs(
        makeGoldenNetCashInputs({
          capEx: 1_200,
          capExSignConvention: 'positive_outflow',
        }),
      );
      const fcff = calculateFcff(normalized);

      expect(fcff.status).toBe('ok');
      // 800 + 150 - 1200 - 30 = -280
      expect(fcff.fcff).toBeCloseTo(-280, 10);
    });

    it('normalizes negative raw CapEx to positive magnitude and accepts explicit zero CapEx', () => {
      const negCapEx = normalizeCapEx(-450, 'negative_cashflow_outflow');
      expect(negCapEx.capEx).toBe(450);
      expect(negCapEx.signFlipped).toBe(true);

      const zeroCapEx = normalizeCapEx(0, 'positive_outflow');
      expect(zeroCapEx.capEx).toBe(0);
      expect(zeroCapEx.issues).toHaveLength(0);

      const missingCapEx = normalizeCapEx(null, 'positive_outflow');
      expect(missingCapEx.capEx).toBeNull();
      expect(missingCapEx.issues[0]?.code).toBe('missing_input');
    });

    it('distinguishes positive vs negative ΔNWC and balance-sheet delta vs cash-flow impact', () => {
      // Cash flow statement reports -40 (cash outflow because working capital grew by +40)
      const fromCfOutflow = normalizeDeltaNwc({ rawValue: -40, sourceConvention: 'cash_flow_impact' });
      expect(fromCfOutflow.deltaNWC).toBe(40);
      expect(fromCfOutflow.method).toBe('cash_flow_impact_inverted');

      // Cash flow statement reports +25 (cash inflow because working capital shrank by -25)
      const fromCfInflow = normalizeDeltaNwc({ rawValue: 25, sourceConvention: 'cash_flow_impact' });
      expect(fromCfInflow.deltaNWC).toBe(-25);

      // Direct balance-sheet delta of -25 (NWC decreased -> boosts FCFF: -(-25) = +25)
      const negDeltaBs = normalizeValuationInputs(
        makeGoldenNetCashInputs({
          deltaNwc: { rawValue: -25, sourceConvention: 'balance_sheet_delta' },
        }),
      );
      const fcff = calculateFcff(negDeltaBs);
      // 800 + 150 - 120 - (-25) = 855
      expect(fcff.fcff).toBeCloseTo(855, 10);

      // Missing sourceConvention on scalar ΔNWC is rejected to avoid silent sign errors
      const ambiguous = normalizeDeltaNwc({ rawValue: 40 });
      expect(ambiguous.deltaNWC).toBeNull();
      expect(ambiguous.issues[0]?.code).toBe('invalid_input');
    });

    it('returns invalid FCFF when any required input (EBIT, D&A, CapEx, ΔNWC) is missing', () => {
      const noDa = calculateFcff(
        normalizeValuationInputs(makeGoldenNetCashInputs({ depreciationAndAmortization: null })),
      );
      expect(noDa.status).toBe('invalid');
      expect(noDa.fcff).toBeNull();
      expect(noDa.issues.some((i) => i.field === 'depreciationAndAmortization')).toBe(true);

      const noNwc = calculateFcff(
        normalizeValuationInputs(makeGoldenNetCashInputs({ deltaNwc: { rawValue: null } })),
      );
      expect(noNwc.status).toBe('invalid');
      expect(noNwc.fcff).toBeNull();
      expect(noNwc.issues.some((i) => i.field === 'deltaNwc')).toBe(true);
    });
  });

  // ─── C. Tax Rate Normalization ─────────────────────────────────────────
  describe('C. Tax rate normalization & jurisdictional fallback', () => {
    it('accepts reported effective tax rate inside [0%, 35%]', () => {
      const res = normalizeTaxRate({ incomeTaxExpense: 194, pretaxIncome: 1_000, jurisdiction: 'US' });
      expect(res.taxRateSource).toBe('reported');
      expect(res.taxRate).toBeCloseTo(0.194, 6);

      const zeroTax = normalizeTaxRate({ reportedEffectiveTaxRate: 0, jurisdiction: 'US' });
      expect(zeroTax.taxRateSource).toBe('reported');
      expect(zeroTax.taxRate).toBe(0);

      const maxBoundary = normalizeTaxRate({ reportedEffectiveTaxRate: 0.35, jurisdiction: 'US' });
      expect(maxBoundary.taxRateSource).toBe('reported');
      expect(maxBoundary.taxRate).toBe(0.35);
    });

    it('normalizes negative, >35%, or missing effective tax rate to documented jurisdictional statutory rate', () => {
      const negTaxNL = normalizeTaxRate({ incomeTaxExpense: -50, pretaxIncome: 1_000, jurisdiction: 'NL' });
      expect(negTaxNL.taxRateSource).toBe('fallback_statutory');
      expect(negTaxNL.taxRate).toBe(0.258); // Netherlands 25.8%, NOT universal US 21%
      expect(negTaxNL.jurisdiction).toBe('NL');

      const highTaxIE = normalizeTaxRate({ reportedEffectiveTaxRate: 0.48, jurisdiction: 'IE' });
      expect(highTaxIE.taxRateSource).toBe('fallback_statutory');
      expect(highTaxIE.taxRate).toBe(0.125); // Ireland 12.5%

      const missingTaxUS = normalizeTaxRate({ jurisdiction: 'US' });
      expect(missingTaxUS.taxRateSource).toBe('fallback_statutory');
      expect(missingTaxUS.taxRate).toBe(0.21);
    });

    it('returns taxRateSource: unavailable when tax rate is invalid/missing and jurisdiction is unknown (never defaults to US 21%)', () => {
      const res = normalizeTaxRate({ reportedEffectiveTaxRate: 0.55, jurisdiction: null });
      expect(res.taxRateSource).toBe('unavailable');
      expect(res.taxRate).toBeNull();
      expect(res.issues.some((i) => i.code === 'tax_rate_unavailable')).toBe(true);

      const unknownCountry = normalizeTaxRate({ jurisdiction: 'ZZ' });
      expect(unknownCountry.taxRateSource).toBe('unavailable');
      expect(unknownCountry.taxRate).toBeNull();
    });
  });

  // ─── D. WACC Sensitivity & Gordon Growth Terminal Value ────────────────
  describe('D. WACC sensitivity, Gordon Growth TV & golden DCF math', () => {
    it('matches Golden Case #1 analytical DCF & Gordon Growth TV to 10 decimal places', () => {
      const dcf = calculateDcfValuation({
        fcff0: 800,
        assumptions: {
          fcffGrowthRate: 0.10,
          wacc: 0.10,
          terminalGrowthRate: 0.03,
          projectionYears: 5,
        },
        totalDebt: 500,
        totalCashAndMarketableSecurities: 1_000,
        sharesOutstanding: 100,
        currentSharePrice: 160,
      });

      const expectedTv5 = (800 * Math.pow(1.10, 5) * 1.03) / 0.07;
      const expectedPvTv5 = (800 * 1.03) / 0.07;
      const expectedEv = 4_000 + expectedPvTv5;

      expect(dcf.status).toBe('ok');
      expect(dcf.projections).toHaveLength(5);
      expect(dcf.sumPvFcff).toBeCloseTo(4_000, 10);
      expect(dcf.terminalValue).toBeCloseTo(expectedTv5, 8);
      expect(dcf.pvTerminalValue).toBeCloseTo(expectedPvTv5, 8);
      expect(dcf.impliedEV).toBeCloseTo(expectedEv, 8);
    });

    it('decreases valuation strictly when WACC rises and increases valuation when WACC falls', () => {
      const baseParams = {
        fcff0: 800,
        totalDebt: 500,
        totalCashAndMarketableSecurities: 1_000,
        sharesOutstanding: 100,
        currentSharePrice: 160,
      };
      const lowWacc = calculateDcfValuation({
        ...baseParams,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.08, terminalGrowthRate: 0.03, projectionYears: 5 },
      });
      const midWacc = calculateDcfValuation({
        ...baseParams,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.10, terminalGrowthRate: 0.03, projectionYears: 5 },
      });
      const highWacc = calculateDcfValuation({
        ...baseParams,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.12, terminalGrowthRate: 0.03, projectionYears: 5 },
      });

      expect(lowWacc.impliedEV!).toBeGreaterThan(midWacc.impliedEV!);
      expect(midWacc.impliedEV!).toBeGreaterThan(highWacc.impliedEV!);
      expect(lowWacc.impliedSharePrice!).toBeGreaterThan(midWacc.impliedSharePrice!);
      expect(midWacc.impliedSharePrice!).toBeGreaterThan(highWacc.impliedSharePrice!);
    });

    it('rejects WACC <= terminalGrowthRate and WACC <= 0', () => {
      const eq = calculateDcfValuation({
        fcff0: 800,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.03, terminalGrowthRate: 0.03, projectionYears: 5 },
        totalDebt: 0,
        totalCashAndMarketableSecurities: 0,
        sharesOutstanding: 100,
      });
      expect(eq.status).toBe('invalid');
      expect(eq.issues.some((i) => i.code === 'wacc_le_terminal_growth')).toBe(true);

      const below = calculateDcfValuation({
        fcff0: 800,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.02, terminalGrowthRate: 0.03, projectionYears: 5 },
        totalDebt: 0,
        totalCashAndMarketableSecurities: 0,
        sharesOutstanding: 100,
      });
      expect(below.status).toBe('invalid');
      expect(below.issues.some((i) => i.code === 'wacc_le_terminal_growth')).toBe(true);

      const zeroWacc = calculateDcfValuation({
        fcff0: 800,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0, terminalGrowthRate: -0.01, projectionYears: 5 },
        totalDebt: 0,
        totalCashAndMarketableSecurities: 0,
        sharesOutstanding: 100,
      });
      expect(zeroWacc.status).toBe('invalid');
      expect(zeroWacc.issues.some((i) => i.code === 'invalid_discount_rate')).toBe(true);
    });
  });

  // ─── E. Reverse DCF ────────────────────────────────────────────────────
  describe('E. Reverse DCF deterministic bisection solver', () => {
    it('recovers exact implied growth rate g = 10.000% from Golden Case #1 Implied EV', () => {
      const exactEvAt10Pct = 4_000 + (800 * 1.03) / 0.07;
      const rev = solveReverseDcf({
        fcff0: 800,
        marketEV: exactEvAt10Pct,
        wacc: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });

      expect(rev.status).toBe('ok');
      expect(rev.impliedFcffGrowthRate).toBeCloseTo(0.10, 6);
      expect(Math.abs(rev.residualEv!)).toBeLessThan(1e-2);
    });

    it('explicitly rejects negative FCFF, extreme out-of-bounds growth, and invalid WACC/g_terminal', () => {
      const negFcff = solveReverseDcf({
        fcff0: -200,
        marketEV: 15_500,
        wacc: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });
      expect(negFcff.status).toBe('invalid');
      expect(negFcff.issues.some((i) => i.code === 'negative_or_zero_fcff')).toBe(true);

      const extremeGrowth = solveReverseDcf({
        fcff0: 10,
        marketEV: 50_000_000, // requires >> 150% annual growth
        wacc: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });
      expect(extremeGrowth.status).toBe('invalid');
      expect(extremeGrowth.impliedFcffGrowthRate).toBeNull();
      expect(extremeGrowth.issues.some((i) => i.code === 'extreme_growth_out_of_bounds')).toBe(true);

      const invalidWacc = solveReverseDcf({
        fcff0: 800,
        marketEV: 15_500,
        wacc: 0.03,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });
      expect(invalidWacc.status).toBe('invalid');
      expect(invalidWacc.issues.some((i) => i.code === 'wacc_le_terminal_growth')).toBe(true);
    });
  });

  // ─── F. EV -> Equity Value Bridge ──────────────────────────────────────
  describe('F. EV -> Equity Value Bridge & Implied Share Price', () => {
    it('adds Net Cash to Implied EV in Net Cash bridge (Golden Case #1)', () => {
      const dcf = calculateDcfValuation({
        fcff0: 800,
        assumptions: { fcffGrowthRate: 0.10, wacc: 0.10, terminalGrowthRate: 0.03, projectionYears: 5 },
        totalDebt: 500,
        totalCashAndMarketableSecurities: 1_000,
        sharesOutstanding: 100,
        currentSharePrice: 160,
      });

      const expectedEv = 4_000 + (800 * 1.03) / 0.07;
      const expectedEquity = expectedEv - 500 + 1_000;
      const expectedPrice = expectedEquity / 100;

      expect(dcf.impliedEquityValue).toBeCloseTo(expectedEquity, 8);
      expect(dcf.impliedSharePrice).toBeCloseTo(expectedPrice, 8);
      expect(dcf.upsideDownsidePct).toBeCloseTo((expectedPrice - 160) / 160, 8);
    });

    it('subtracts Net Debt from Implied EV in Net Debt bridge (Golden Case #2)', () => {
      const expected = evaluateImpliedEvFormula(500, 0.08, 0.10, 0.025, 5);
      const dcf = calculateDcfValuation({
        fcff0: 500,
        assumptions: { fcffGrowthRate: 0.08, wacc: 0.10, terminalGrowthRate: 0.025, projectionYears: 5 },
        totalDebt: 3_000,
        totalCashAndMarketableSecurities: 500,
        sharesOutstanding: 200,
        currentSharePrice: 50,
      });

      expect(dcf.status).toBe('ok');
      expect(dcf.impliedEquityValue).toBeCloseTo(expected.impliedEV - 2_500, 8);
      expect(dcf.impliedSharePrice).toBeCloseTo((expected.impliedEV - 2_500) / 200, 8);
    });
  });

  // ─── G. Implied Enterprise IRR ─────────────────────────────────────────
  describe('G. Implied Enterprise IRR bisection solver', () => {
    it('converges to exact r = 10.000% when Market EV equals Implied EV(WACC=10%)', () => {
      const exactEvAt10Pct = 4_000 + (800 * 1.03) / 0.07;
      const irr = solveImpliedEnterpriseIrr({
        fcff0: 800,
        marketEV: exactEvAt10Pct,
        fcffGrowthRate: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });

      expect(irr.status).toBe('ok');
      expect(irr.irrBasis).toBe('enterprise_ev');
      expect(irr.impliedEnterpriseIRR).toBeCloseTo(0.10, 6);
      expect(irr.bounds.minRate).toBeGreaterThan(0.03);
    });

    it('enforces strict lower bound r_min = g_terminal + epsilon and is distinct from naive Equity CAGR', () => {
      const irr = solveImpliedEnterpriseIrr({
        fcff0: 800,
        marketEV: 15_500, // cheaper than 15,771.43 -> IRR > 10%
        fcffGrowthRate: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
        solver: { minBound: 0.01, terminalSpreadEpsilon: 0.0001 }, // attempt unsafe bound below g_terminal
      });

      expect(irr.status).toBe('ok');
      // Guard must clamp lower bound strictly above terminalGrowthRate
      expect(irr.bounds.minRate).toBeCloseTo(0.0301, 6);
      expect(irr.impliedEnterpriseIRR!).toBeGreaterThan(0.10);

      // Verify true EV equivalence: plugging solved IRR back into Implied EV recovers Market EV
      const checkEv = evaluateImpliedEvFormula(
        800,
        0.10,
        irr.impliedEnterpriseIRR!,
        0.03,
        5,
      ).impliedEV;
      expect(checkEv).toBeCloseTo(15_500, 2);

      // Naive price ratio CAGR would be (162.714/160)^(1/5)-1 ≈ 0.34% — completely different from ~10.12% Enterprise IRR
      const naivePriceCagr = Math.pow(162.7142857 / 160, 1 / 5) - 1;
      expect(Math.abs(irr.impliedEnterpriseIRR! - naivePriceCagr)).toBeGreaterThan(0.05);
    });

    it('rejects negative FCFF and unsolvable Market EV cleanly without fabricating numbers', () => {
      const negFcff = solveImpliedEnterpriseIrr({
        fcff0: -100,
        marketEV: 15_500,
        fcffGrowthRate: 0.10,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });
      expect(negFcff.status).toBe('invalid');
      expect(negFcff.issues.some((i) => i.code === 'negative_or_zero_fcff')).toBe(true);

      // Astronomical Market EV requiring r <= g_terminal (no valid finite Gordon Growth solution)
      const impossibleHighEv = solveImpliedEnterpriseIrr({
        fcff0: 800,
        marketEV: 1e12,
        fcffGrowthRate: 0.05,
        terminalGrowthRate: 0.03,
        projectionYears: 5,
      });
      expect(impossibleHighEv.status).toBe('invalid');
      expect(impossibleHighEv.impliedEnterpriseIRR).toBeNull();
      expect(impossibleHighEv.issues.some((i) => i.code === 'no_convergent_solution')).toBe(true);
    });
  });

  // ─── H. Mandatory Guards, Scenarios & Extractors ───────────────────────
  describe('H. Currency mismatch guard, Bear/Base/Bull scenarios, SEC extractor & DB adapter', () => {
    it('BLOCKS EV, DCF, Reverse DCF, and IRR with explicit currency_mismatch (e.g. ASML EUR statements vs USD market data)', () => {
      const report = runFcffValuation(
        makeGoldenNetCashInputs({
          symbol: 'ASML',
          statementsCurrency: 'EUR',
          marketDataCurrency: 'USD',
          tax: { incomeTaxExpense: 2_013.4, pretaxIncome: 11_406.1, jurisdiction: 'NL' },
        }),
        {
          reverseDcf: { wacc: 0.09, terminalGrowthRate: 0.03, projectionYears: 10 },
          scenarios: {
            bear: { fcffGrowthRate: 0.06, wacc: 0.10, terminalGrowthRate: 0.025, projectionYears: 10 },
            base: { fcffGrowthRate: 0.10, wacc: 0.09, terminalGrowthRate: 0.03, projectionYears: 10 },
            bull: { fcffGrowthRate: 0.14, wacc: 0.085, terminalGrowthRate: 0.03, projectionYears: 10 },
          },
        },
      );

      expect(report.normalized.currencyMatched).toBe(false);
      expect(report.normalized.issues.some((i) => i.code === 'currency_mismatch')).toBe(true);
      expect(report.enterpriseValue.status).toBe('invalid');
      expect(report.enterpriseValue.enterpriseValue).toBeNull();
      expect(report.enterpriseValue.issues.some((i) => i.code === 'currency_mismatch')).toBe(true);
      // FCFF itself is purely statement-side (EUR) so it can still be audited in EUR
      expect(report.fcff.status).toBe('ok');
      expect(report.fcff.currency).toBe('EUR');
      // Reverse DCF and Bear/Base/Bull scenarios must all block on currency_mismatch
      expect(report.reverseDcf?.status).toBe('invalid');
      expect(report.reverseDcf?.issues.some((i) => i.code === 'currency_mismatch')).toBe(true);
      expect(report.scenarios?.base.status).toBe('invalid');
      expect(report.scenarios?.base.impliedSharePrice).toBeNull();
      expect(report.scenarios?.base.impliedEnterpriseIRR).toBeNull();
    });

    it('evaluates transparent Bear / Base / Bull scenarios monotonically', () => {
      const scenarios = evaluateBearBaseBull({
        fcff0: 800,
        marketEV: 15_500,
        totalDebt: 500,
        totalCashAndMarketableSecurities: 1_000,
        sharesOutstanding: 100,
        currentSharePrice: 160,
        currencyMatched: true,
        scenarios: {
          bear: { fcffGrowthRate: 0.05, wacc: 0.11, terminalGrowthRate: 0.025, projectionYears: 5 },
          base: { fcffGrowthRate: 0.10, wacc: 0.10, terminalGrowthRate: 0.03, projectionYears: 5 },
          bull: { fcffGrowthRate: 0.15, wacc: 0.09, terminalGrowthRate: 0.035, projectionYears: 5 },
        },
      });

      expect(scenarios.bear.status).toBe('ok');
      expect(scenarios.base.status).toBe('ok');
      expect(scenarios.bull.status).toBe('ok');

      expect(scenarios.bear.impliedEV!).toBeLessThan(scenarios.base.impliedEV!);
      expect(scenarios.base.impliedEV!).toBeLessThan(scenarios.bull.impliedEV!);
      expect(scenarios.bear.impliedSharePrice!).toBeLessThan(scenarios.base.impliedSharePrice!);
      expect(scenarios.base.impliedSharePrice!).toBeLessThan(scenarios.bull.impliedSharePrice!);
      expect(scenarios.bear.impliedEnterpriseIRR!).toBeLessThan(scenarios.base.impliedEnterpriseIRR!);
      expect(scenarios.base.impliedEnterpriseIRR!).toBeLessThan(scenarios.bull.impliedEnterpriseIRR!);
    });

    it('extracts SEC companyfacts cleanly (detecting EUR currency and computing BS ΔNWC without double-counting cash)', () => {
      const mockAsmlSec: SecCompanyFactsJson = {
        entityName: 'ASML HOLDING NV',
        facts: {
          'us-gaap': {
            OperatingIncomeLoss: {
              units: {
                EUR: [
                  { start: '2024-01-01', end: '2024-12-31', val: 9_000, form: '20-F', fp: 'FY', filed: '2025-02-20' },
                  { start: '2025-01-01', end: '2025-12-31', val: 11_300, form: '20-F', fp: 'FY', filed: '2026-02-20' },
                ],
              },
            },
            IncomeTaxExpenseBenefit: {
              units: {
                EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 2_000, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
            IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments: {
              units: {
                EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 11_400, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
            DepreciationDepletionAndAmortization: {
              units: {
                EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 1_025, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
            PaymentsToAcquirePropertyPlantAndEquipment: {
              units: {
                EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 1_575, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
            AssetsCurrent: {
              units: {
                EUR: [
                  { end: '2024-12-31', val: 25_000, form: '20-F', fp: 'FY', filed: '2025-02-20' },
                  { end: '2025-12-31', val: 30_600, form: '20-F', fp: 'FY', filed: '2026-02-20' },
                ],
              },
            },
            CashAndCashEquivalentsAtCarryingValue: {
              units: {
                EUR: [
                  { end: '2024-12-31', val: 10_000, form: '20-F', fp: 'FY', filed: '2025-02-20' },
                  { end: '2025-12-31', val: 12_900, form: '20-F', fp: 'FY', filed: '2026-02-20' },
                ],
              },
            },
            LiabilitiesCurrent: {
              units: {
                EUR: [
                  { end: '2024-12-31', val: 20_000, form: '20-F', fp: 'FY', filed: '2025-02-20' },
                  { end: '2025-12-31', val: 24_200, form: '20-F', fp: 'FY', filed: '2026-02-20' },
                ],
              },
            },
            LongTermDebtCurrent: {
              units: {
                EUR: [
                  { end: '2024-12-31', val: 1_000, form: '20-F', fp: 'FY', filed: '2025-02-20' },
                  { end: '2025-12-31', val: 1_700, form: '20-F', fp: 'FY', filed: '2026-02-20' },
                ],
              },
            },
            LongTermDebtNoncurrent: {
              units: {
                EUR: [{ end: '2025-12-31', val: 2_700, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
            CommonStockSharesOutstanding: {
              units: {
                shares: [{ end: '2025-12-31', val: 385_400_000, form: '20-F', fp: 'FY', filed: '2026-02-20' }],
              },
            },
          },
        },
      };

      const sec = extractSecCompanyFactsForFcff('ASML', mockAsmlSec);
      expect(sec.statementsCurrency).toBe('EUR');
      expect(sec.periodEndDate).toBe('2025-12-31');
      expect(sec.priorPeriodEndDate).toBe('2024-12-31');
      expect(sec.totalDebt.value).toBe(4_400); // 1,700 + 2,700

      // Pair with USD market data -> currency_mismatch triggers automatically
      const raw = buildRawInputsFromSecExtraction({
        sec,
        marketCap: 535.5,
        marketCapUnit: 'billions',
        currentSharePrice: 1389.41,
        marketDataCurrency: 'USD',
        jurisdiction: 'NL',
      });
      const report = runFcffValuation(raw);
      expect(report.normalized.currencyMatched).toBe(false);
      expect(report.enterpriseValue.issues.some((i) => i.code === 'currency_mismatch')).toBe(true);
      expect(report.fcff.status).toBe('ok');
      expect(report.fcff.currency).toBe('EUR');
      // NWC_2024 = (25,000 - 10,000) - (20,000 - 1,000) = 15,000 - 19,000 = -4,000
      // NWC_2025 = (30,600 - 12,900) - (24,200 - 1,700) = 17,700 - 22,500 = -4,800
      // ΔNWC = -4,800 - (-4,000) = -800 (working capital release -> cash inflow!)
      expect(report.fcff.deltaNWC).toBe(-800);
    });

    it('maps PMP DB rows with combined_cash_and_securities, billions marketCap scale, and explicit null for missing DB fields', () => {
      const raw = mapPmpDbRowToRawValuationInputs({
        ticker: {
          symbol: 'MSFT',
          lastPrice: 463.92,
          lastMarketCap: 3444.86, // USD billions in PMP DB
          sharesOutstanding: 7_425_545_491,
          headquarters: 'REDMOND, WA',
          isAdr: false,
        },
        statement: {
          fiscalYear: 2026,
          fiscalPeriod: 'FY',
          endDate: '2026-06-30',
          ebit: 155_237_000_000,
          capex: 115_948_000_000,
          cashAndEquivalents: 76_843_000_000, // already combines Cash + ShortTermInvestments
          totalDebt: 31_067_000_000,
          currentAssets: 207_710_000_000,
          currentLiabilities: 168_825_000_000,
          sharesOutstanding: 7_453_000_000,
        },
        supplementalMarketableSecurities: 55_908_000_000,
      });

      const report = runFcffValuation(raw);
      // Market Cap scaled from billions -> raw USD; cash NOT double-counted!
      expect(report.enterpriseValue.status).toBe('ok');
      expect(report.enterpriseValue.totalCashAndMarketableSecurities).toBe(76_843_000_000);
      expect(report.normalized.cash.doubleCountPrevented).toBe(true);
      expect(report.enterpriseValue.enterpriseValue).toBeCloseTo(
        3_444_860_000_000 + 31_067_000_000 - 76_843_000_000,
        0,
      );
      // Pure DB row honestly reports missing D&A and ΔNWC (never coerces to 0!)
      expect(report.fcff.status).toBe('invalid');
      expect(report.fcff.issues.some((i) => i.field === 'depreciationAndAmortization')).toBe(true);
      expect(report.fcff.issues.some((i) => i.field === 'deltaNwc')).toBe(true);
    });
  });
});
