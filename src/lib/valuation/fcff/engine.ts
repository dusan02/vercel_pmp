/**
 * Quality Growth Valuation — Deterministic FCFF / EV Valuation Engine.
 *
 * Locked Mathematical Invariants (zero unauthorized modifications):
 *
 * 1. Enterprise Value:
 *      EV = Market Cap + Total Debt - (Cash & Cash Equivalents + Marketable Securities)
 *
 * 2. Free Cash Flow to Firm (FCFF):
 *      FCFF = EBIT * (1 - T) + D&A - CapEx - ΔNWC
 *      (Strictly NEVER substitutes OCF - CapEx.)
 *
 * 3. DCF Projection & Gordon Growth Terminal Value (WACC-discounted):
 *      FCFF_t      = FCFF_0 * (1 + g)^t   for t = 1..N
 *      TV_N        = FCFF_N * (1 + g_terminal) / (WACC - g_terminal)
 *      Implied EV  = SUM_{t=1..N}(FCFF_t / (1 + WACC)^t) + TV_N / (1 + WACC)^N
 *      Requires WACC > 0 and WACC > g_terminal.
 *
 * 4. EV -> Equity Value Bridge:
 *      Implied Equity Value = Implied EV - Total Debt + Total Cash
 *      Implied Share Price  = Implied Equity Value / Shares Outstanding
 *
 * 5. Reverse DCF:
 *      Deterministic bisection for annual growth `g` s.t. Implied EV(g) == Market EV.
 *
 * 6. Implied Enterprise IRR (`impliedEnterpriseIRR`):
 *      Deterministic bisection for discount rate `r` s.t. Implied EV(r) == Market EV,
 *      with lower bound strictly `r_min = g_terminal + epsilon`.
 *      Explicitly Enterprise-level (EV basis), NEVER equity price CAGR.
 */

import { isFiniteNumber, normalizeValuationInputs } from './normalization';
import type {
  BearBaseBullInput,
  BearBaseBullResult,
  DcfAssumptions,
  DcfProjectionYear,
  DcfValuationResult,
  EnterpriseIrrResult,
  EnterpriseValueResult,
  FcffResult,
  FullValuationOptions,
  FullValuationReport,
  NormalizedValuationInputs,
  RawValuationInputs,
  ReverseDcfResult,
  ScenarioValuationResult,
  SolverOptions,
  ValidationIssue,
} from './types';

export const DEFAULT_REVERSE_DCF_MIN_GROWTH = -0.5;   // -50% annual FCFF growth
export const DEFAULT_REVERSE_DCF_MAX_GROWTH = 1.5;    // +150% annual FCFF growth
export const DEFAULT_IRR_MAX_RATE = 5.0;              // 500% Enterprise IRR ceiling
export const DEFAULT_IRR_TERMINAL_EPSILON = 0.0001;   // 1 bp strictly above g_terminal
export const DEFAULT_BISECTION_TOLERANCE = 1e-7;
export const DEFAULT_BISECTION_MAX_ITERATIONS = 200;

/**
 * Pure closed-form evaluator of Implied EV for given `(fcff0, g, discountRate, gTerminal, N)`.
 * Assumes caller has already validated `discountRate > 0`, `discountRate > gTerminal`, `N >= 1`.
 */
export function evaluateImpliedEvFormula(
  fcff0: number,
  fcffGrowthRate: number,
  discountRate: number,
  terminalGrowthRate: number,
  projectionYears: number,
): {
  projections: DcfProjectionYear[];
  sumPvFcff: number;
  terminalValue: number;
  pvTerminalValue: number;
  impliedEV: number;
} {
  const projections: DcfProjectionYear[] = [];
  let sumPvFcff = 0;

  for (let t = 1; t <= projectionYears; t++) {
    const fcff = fcff0 * Math.pow(1 + fcffGrowthRate, t);
    const discountFactor = Math.pow(1 + discountRate, t);
    const presentValue = fcff / discountFactor;
    sumPvFcff += presentValue;
    projections.push({ year: t, fcff, discountFactor, presentValue });
  }

  const fcffN = projections[projections.length - 1]!.fcff;
  const terminalValue = (fcffN * (1 + terminalGrowthRate)) / (discountRate - terminalGrowthRate);
  const pvTerminalValue = terminalValue / Math.pow(1 + discountRate, projectionYears);
  const impliedEV = sumPvFcff + pvTerminalValue;

  return {
    projections,
    sumPvFcff,
    terminalValue,
    pvTerminalValue,
    impliedEV,
  };
}

/**
 * 4.1 Enterprise Value:
 *   EV = Market Cap + Total Debt - (Cash & Cash Equivalents + Marketable Securities)
 */
export function calculateEnterpriseValue(
  inputs: NormalizedValuationInputs,
): EnterpriseValueResult {
  const issues: ValidationIssue[] = [];

  if (!inputs.currencyMatched) {
    issues.push({
      code: 'currency_mismatch',
      severity: 'error',
      field: 'currency',
      message: `Cannot compute Enterprise Value across mismatched currencies (${inputs.statementsCurrency} statements vs ${inputs.marketDataCurrency} market cap).`,
    });
    return {
      status: 'invalid',
      enterpriseValue: null,
      netDebt: null,
      isNetCash: null,
      marketCap: inputs.marketCap,
      totalDebt: inputs.totalDebt,
      totalCashAndMarketableSecurities: inputs.cash.totalCashAndMarketableSecurities,
      currency: null,
      issues,
    };
  }

  // Propagate cash double-count error if flagged
  const cashBlocking = inputs.cash.issues.filter((i) => i.severity === 'error');
  if (cashBlocking.length > 0) {
    issues.push(...cashBlocking);
  }

  if (inputs.marketCap === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'marketCap',
      message: 'Market Capitalization is required to compute Enterprise Value.',
    });
  }
  if (inputs.totalDebt === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'totalDebt',
      message: 'Total Debt is required to compute Enterprise Value.',
    });
  }
  if (inputs.cash.totalCashAndMarketableSecurities === null && cashBlocking.length === 0) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'cashAndEquivalents',
      message: 'Cash & Marketable Securities is required to compute Enterprise Value.',
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return {
      status: 'invalid',
      enterpriseValue: null,
      netDebt: null,
      isNetCash: null,
      marketCap: inputs.marketCap,
      totalDebt: inputs.totalDebt,
      totalCashAndMarketableSecurities: inputs.cash.totalCashAndMarketableSecurities,
      currency: inputs.marketDataCurrency,
      issues,
    };
  }

  const totalCash = inputs.cash.totalCashAndMarketableSecurities!;
  const totalDebt = inputs.totalDebt!;
  const marketCap = inputs.marketCap!;
  const netDebt = totalDebt - totalCash;
  const enterpriseValue = marketCap + netDebt;

  return {
    status: 'ok',
    enterpriseValue,
    netDebt,
    isNetCash: netDebt < 0,
    marketCap,
    totalDebt,
    totalCashAndMarketableSecurities: totalCash,
    currency: inputs.marketDataCurrency,
    issues: inputs.cash.issues.filter((i) => i.severity === 'warning'),
  };
}

/**
 * 4.2 Free Cash Flow to Firm (FCFF):
 *   FCFF = EBIT * (1 - T) + D&A - CapEx - ΔNWC
 */
export function calculateFcff(inputs: NormalizedValuationInputs): FcffResult {
  const issues: ValidationIssue[] = [];

  const periodMismatch = inputs.issues.filter((i) => i.code === 'period_mismatch');
  if (periodMismatch.length > 0) {
    issues.push(...periodMismatch);
  }

  if (inputs.ebit === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'ebit',
      message: 'EBIT is required to compute FCFF.',
    });
  }
  if (inputs.tax.taxRate === null) {
    issues.push({
      code: 'tax_rate_unavailable',
      severity: 'error',
      field: 'tax',
      message: 'Normalized operating tax rate T is unavailable; cannot compute FCFF.',
    });
  }
  if (inputs.depreciationAndAmortization === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'depreciationAndAmortization',
      message: 'Depreciation & Amortization (D&A) is required to compute FCFF.',
    });
  }
  if (inputs.capEx.capEx === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'capEx',
      message: 'Normalized CapEx (>= 0) is required to compute FCFF.',
    });
  }
  if (inputs.deltaNwc.deltaNWC === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'deltaNwc',
      message: 'Normalized ΔNWC is required to compute FCFF.',
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return {
      status: 'invalid',
      fcff: null,
      nopat: null,
      ebit: inputs.ebit,
      taxRate: inputs.tax.taxRate,
      taxRateSource: inputs.tax.taxRateSource,
      depreciationAndAmortization: inputs.depreciationAndAmortization,
      capEx: inputs.capEx.capEx,
      deltaNWC: inputs.deltaNwc.deltaNWC,
      currency: inputs.statementsCurrency,
      periodType: inputs.periodType,
      periodEndDate: inputs.periodEndDate,
      issues,
    };
  }

  const ebit = inputs.ebit!;
  const taxRate = inputs.tax.taxRate!;
  const da = inputs.depreciationAndAmortization!;
  const capEx = inputs.capEx.capEx!;
  const deltaNWC = inputs.deltaNwc.deltaNWC!;

  const nopat = ebit * (1 - taxRate);
  const fcff = nopat + da - capEx - deltaNWC;

  return {
    status: 'ok',
    fcff,
    nopat,
    ebit,
    taxRate,
    taxRateSource: inputs.tax.taxRateSource,
    depreciationAndAmortization: da,
    capEx,
    deltaNWC,
    currency: inputs.statementsCurrency,
    periodType: inputs.periodType,
    periodEndDate: inputs.periodEndDate,
    issues: [
      ...inputs.tax.issues.filter((i) => i.severity === 'warning'),
      ...inputs.capEx.issues.filter((i) => i.severity === 'warning'),
    ],
  };
}

function validateDcfAssumptions(
  assumptions: DcfAssumptions,
  options?: { skipGrowthCheck?: boolean; skipWaccCheck?: boolean },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!options?.skipGrowthCheck) {
    if (!isFiniteNumber(assumptions.fcffGrowthRate) || assumptions.fcffGrowthRate <= -1) {
      issues.push({
        code: 'invalid_input',
        severity: 'error',
        field: 'fcffGrowthRate',
        message: `fcffGrowthRate must be finite and > -100% (received ${assumptions.fcffGrowthRate}).`,
      });
    }
  }

  if (!isFiniteNumber(assumptions.terminalGrowthRate)) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'terminalGrowthRate',
      message: `terminalGrowthRate must be finite (received ${assumptions.terminalGrowthRate}).`,
    });
  }

  if (
    !isFiniteNumber(assumptions.projectionYears) ||
    !Number.isInteger(assumptions.projectionYears) ||
    assumptions.projectionYears < 1
  ) {
    issues.push({
      code: 'invalid_projection_years',
      severity: 'error',
      field: 'projectionYears',
      message: `projectionYears must be a positive integer >= 1 (received ${assumptions.projectionYears}).`,
    });
  }

  if (!options?.skipWaccCheck) {
    if (!isFiniteNumber(assumptions.wacc) || assumptions.wacc <= 0) {
      issues.push({
        code: 'invalid_discount_rate',
        severity: 'error',
        field: 'wacc',
        message: `WACC must be strictly positive (received ${assumptions.wacc}).`,
      });
    } else if (
      isFiniteNumber(assumptions.terminalGrowthRate) &&
      assumptions.wacc <= assumptions.terminalGrowthRate
    ) {
      issues.push({
        code: 'wacc_le_terminal_growth',
        severity: 'error',
        field: 'wacc',
        message: `Invalid Gordon Growth assumption: WACC (${(assumptions.wacc * 100).toFixed(2)}%) must be strictly greater than terminalGrowthRate (${(assumptions.terminalGrowthRate * 100).toFixed(2)}%).`,
      });
    }
  }

  return issues;
}

/**
 * 4.3 & 4.4 DCF Projection, Gordon Growth Terminal Value, Implied EV,
 * and EV -> Equity Value Bridge.
 */
export function calculateDcfValuation(params: {
  fcff0: number | null;
  assumptions: DcfAssumptions;
  totalDebt: number | null;
  totalCashAndMarketableSecurities: number | null;
  sharesOutstanding: number | null;
  currentSharePrice?: number | null | undefined;
  currencyMatched?: boolean | undefined;
}): DcfValuationResult {
  const issues: ValidationIssue[] = [];

  if (params.currencyMatched === false) {
    issues.push({
      code: 'currency_mismatch',
      severity: 'error',
      field: 'currency',
      message: 'Cannot run DCF valuation or EV -> Equity bridge across mismatched currencies.',
    });
  }

  issues.push(...validateDcfAssumptions(params.assumptions));

  if (!isFiniteNumber(params.fcff0)) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'fcff0',
      message: 'Base period FCFF (fcff0) is missing.',
    });
  } else if (params.fcff0 <= 0) {
    issues.push({
      code: 'negative_or_zero_fcff',
      severity: 'error',
      field: 'fcff0',
      message: `Standard constant-growth FCFF DCF requires positive base FCFF (received ${params.fcff0}).`,
    });
  }

  if (!isFiniteNumber(params.totalDebt) || params.totalDebt < 0) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'totalDebt',
      message: 'Non-negative Total Debt is required for EV -> Equity bridge.',
    });
  }
  if (
    !isFiniteNumber(params.totalCashAndMarketableSecurities) ||
    params.totalCashAndMarketableSecurities < 0
  ) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'cashAndEquivalents',
      message: 'Non-negative Cash & Marketable Securities is required for EV -> Equity bridge.',
    });
  }
  if (!isFiniteNumber(params.sharesOutstanding) || params.sharesOutstanding <= 0) {
    issues.push({
      code: 'invalid_shares_outstanding',
      severity: 'error',
      field: 'sharesOutstanding',
      message: 'Positive Shares Outstanding is required to compute Implied Share Price.',
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return {
      status: 'invalid',
      assumptions: params.assumptions,
      fcff0: isFiniteNumber(params.fcff0) ? params.fcff0 : null,
      projections: [],
      sumPvFcff: null,
      terminalValue: null,
      pvTerminalValue: null,
      impliedEV: null,
      impliedEquityValue: null,
      impliedSharePrice: null,
      upsideDownsidePct: null,
      terminalValueShareOfEv: null,
      issues,
    };
  }

  const { projections, sumPvFcff, terminalValue, pvTerminalValue, impliedEV } =
    evaluateImpliedEvFormula(
      params.fcff0!,
      params.assumptions.fcffGrowthRate,
      params.assumptions.wacc,
      params.assumptions.terminalGrowthRate,
      params.assumptions.projectionYears,
    );

  // 4.4 EV -> Equity Value Bridge
  const impliedEquityValue =
    impliedEV - params.totalDebt! + params.totalCashAndMarketableSecurities!;
  const impliedSharePrice = impliedEquityValue / params.sharesOutstanding!;
  const upsideDownsidePct =
    isFiniteNumber(params.currentSharePrice) && params.currentSharePrice > 0
      ? (impliedSharePrice - params.currentSharePrice) / params.currentSharePrice
      : null;
  const terminalValueShareOfEv = impliedEV !== 0 ? pvTerminalValue / impliedEV : null;

  return {
    status: 'ok',
    assumptions: params.assumptions,
    fcff0: params.fcff0!,
    projections,
    sumPvFcff,
    terminalValue,
    pvTerminalValue,
    impliedEV,
    impliedEquityValue,
    impliedSharePrice,
    upsideDownsidePct,
    terminalValueShareOfEv,
    issues,
  };
}

/**
 * 5.3 Reverse DCF (Implied Annual FCFF Growth `g`):
 * Deterministic bisection solving Implied EV(g) == Market EV given WACC, g_terminal, N.
 */
export function solveReverseDcf(params: {
  fcff0: number | null;
  marketEV: number | null;
  wacc: number;
  terminalGrowthRate: number;
  projectionYears: number;
  currencyMatched?: boolean | undefined;
  solver?: SolverOptions | undefined;
}): ReverseDcfResult {
  const minGrowth = params.solver?.minBound ?? DEFAULT_REVERSE_DCF_MIN_GROWTH;
  const maxGrowth = params.solver?.maxBound ?? DEFAULT_REVERSE_DCF_MAX_GROWTH;
  const tolerance = params.solver?.tolerance ?? DEFAULT_BISECTION_TOLERANCE;
  const maxIterations = params.solver?.maxIterations ?? DEFAULT_BISECTION_MAX_ITERATIONS;
  const issues: ValidationIssue[] = [];

  if (params.currencyMatched === false) {
    issues.push({
      code: 'currency_mismatch',
      severity: 'error',
      field: 'currency',
      message: 'Cannot run Reverse DCF across mismatched currencies.',
    });
  }

  issues.push(
    ...validateDcfAssumptions(
      {
        fcffGrowthRate: 0,
        wacc: params.wacc,
        terminalGrowthRate: params.terminalGrowthRate,
        projectionYears: params.projectionYears,
      },
      { skipGrowthCheck: true },
    ),
  );

  if (!isFiniteNumber(params.fcff0)) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'fcff0',
      message: 'Base period FCFF (fcff0) is missing.',
    });
  } else if (params.fcff0 <= 0) {
    issues.push({
      code: 'negative_or_zero_fcff',
      severity: 'error',
      field: 'fcff0',
      message: `Reverse DCF requires positive base FCFF (received ${params.fcff0}).`,
    });
  }

  if (!isFiniteNumber(params.marketEV) || params.marketEV <= 0) {
    issues.push({
      code: 'invalid_market_ev',
      severity: 'error',
      field: 'marketEV',
      message: `Reverse DCF requires positive Market EV (received ${params.marketEV}).`,
    });
  }

  if (!isFiniteNumber(minGrowth) || !isFiniteNumber(maxGrowth) || minGrowth <= -1 || minGrowth >= maxGrowth) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'bounds',
      message: `Invalid Reverse DCF search bounds [${minGrowth}, ${maxGrowth}].`,
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return {
      status: 'invalid',
      impliedFcffGrowthRate: null,
      marketEV: isFiniteNumber(params.marketEV) ? params.marketEV : null,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minGrowth, maxGrowth },
      issues,
    };
  }

  const fcff0 = params.fcff0!;
  const marketEV = params.marketEV!;
  const evalFn = (g: number) =>
    evaluateImpliedEvFormula(
      fcff0,
      g,
      params.wacc,
      params.terminalGrowthRate,
      params.projectionYears,
    ).impliedEV - marketEV;

  const fLow = evalFn(minGrowth);
  const fHigh = evalFn(maxGrowth);

  if (!Number.isFinite(fLow) || !Number.isFinite(fHigh)) {
    issues.push({
      code: 'no_convergent_solution',
      severity: 'error',
      field: 'impliedFcffGrowthRate',
      message: 'Reverse DCF evaluation produced non-finite EV at search bounds.',
    });
    return {
      status: 'invalid',
      impliedFcffGrowthRate: null,
      marketEV,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minGrowth, maxGrowth },
      issues,
    };
  }

  if (fLow > 0 || fHigh < 0) {
    const direction = fLow > 0 ? `below ${(minGrowth * 100).toFixed(1)}%` : `above ${(maxGrowth * 100).toFixed(1)}%`;
    issues.push({
      code: 'extreme_growth_out_of_bounds',
      severity: 'error',
      field: 'impliedFcffGrowthRate',
      message: `No Reverse DCF solution within [${(minGrowth * 100).toFixed(1)}%, ${(maxGrowth * 100).toFixed(1)}%]: implied growth lies ${direction}.`,
    });
    return {
      status: 'invalid',
      impliedFcffGrowthRate: null,
      marketEV,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minGrowth, maxGrowth },
      issues,
    };
  }

  // Deterministic bisection (strictly increasing function of g for fcff0 > 0)
  let lo = minGrowth;
  let hi = maxGrowth;
  let mid = (lo + hi) / 2;
  let fMid = evalFn(mid);
  let iterations = 0;
  const evRelTol = marketEV * tolerance;

  for (let i = 1; i <= maxIterations; i++) {
    iterations = i;
    mid = (lo + hi) / 2;
    fMid = evalFn(mid);

    if (Math.abs(fMid) <= evRelTol || (hi - lo) / 2 <= tolerance) {
      break;
    }
    if (fMid < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const impliedEvAtSolution = marketEV + fMid;
  return {
    status: 'ok',
    impliedFcffGrowthRate: mid,
    marketEV,
    impliedEvAtSolution,
    residualEv: fMid,
    iterations,
    bounds: { minGrowth, maxGrowth },
    issues,
  };
}

/**
 * 5.4 Implied Enterprise IRR (`impliedEnterpriseIRR`):
 * Deterministic bisection finding discount rate `r` such that
 *   PV(FCFF_1..N, TV_N; r) == Market EV
 *
 * Lower bound is strictly `r_min = g_terminal + epsilon` so the Gordon Growth
 * denominator `(r - g_terminal)` never reaches zero or turns negative.
 * Explicitly Enterprise-level (`irrBasis: 'enterprise_ev'`), NOT Equity CAGR.
 */
export function solveImpliedEnterpriseIrr(params: {
  fcff0: number | null;
  marketEV: number | null;
  fcffGrowthRate: number;
  terminalGrowthRate: number;
  projectionYears: number;
  currencyMatched?: boolean | undefined;
  solver?: SolverOptions | undefined;
}): EnterpriseIrrResult {
  const epsilon = params.solver?.terminalSpreadEpsilon ?? DEFAULT_IRR_TERMINAL_EPSILON;
  const minRate =
    params.solver?.minBound !== undefined
      ? Math.max(params.solver.minBound, params.terminalGrowthRate + epsilon)
      : params.terminalGrowthRate + epsilon;
  const maxRate = params.solver?.maxBound ?? DEFAULT_IRR_MAX_RATE;
  const tolerance = params.solver?.tolerance ?? DEFAULT_BISECTION_TOLERANCE;
  const maxIterations = params.solver?.maxIterations ?? DEFAULT_BISECTION_MAX_ITERATIONS;
  const issues: ValidationIssue[] = [];

  if (params.currencyMatched === false) {
    issues.push({
      code: 'currency_mismatch',
      severity: 'error',
      field: 'currency',
      message: 'Cannot solve Implied Enterprise IRR across mismatched currencies.',
    });
  }

  issues.push(
    ...validateDcfAssumptions(
      {
        fcffGrowthRate: params.fcffGrowthRate,
        wacc: minRate > 0 ? minRate : 0.1,
        terminalGrowthRate: params.terminalGrowthRate,
        projectionYears: params.projectionYears,
      },
      { skipWaccCheck: true },
    ),
  );

  if (!isFiniteNumber(epsilon) || epsilon <= 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'terminalSpreadEpsilon',
      message: 'terminalSpreadEpsilon must be strictly positive.',
    });
  }

  if (!isFiniteNumber(params.fcff0)) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'fcff0',
      message: 'Base period FCFF (fcff0) is missing.',
    });
  } else if (params.fcff0 <= 0) {
    issues.push({
      code: 'negative_or_zero_fcff',
      severity: 'error',
      field: 'fcff0',
      message: `Implied Enterprise IRR requires positive base FCFF (received ${params.fcff0}).`,
    });
  }

  if (!isFiniteNumber(params.marketEV) || params.marketEV <= 0) {
    issues.push({
      code: 'invalid_market_ev',
      severity: 'error',
      field: 'marketEV',
      message: `Implied Enterprise IRR requires positive Market EV (received ${params.marketEV}).`,
    });
  }

  if (!isFiniteNumber(minRate) || !isFiniteNumber(maxRate) || minRate <= 0 || minRate >= maxRate) {
    issues.push({
      code: 'invalid_discount_rate',
      severity: 'error',
      field: 'bounds',
      message: `Invalid IRR search bounds [${minRate}, ${maxRate}] (r_min must be > 0 and > terminalGrowthRate).`,
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return {
      status: 'invalid',
      impliedEnterpriseIRR: null,
      irrBasis: 'enterprise_ev',
      marketEV: isFiniteNumber(params.marketEV) ? params.marketEV : null,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minRate, maxRate },
      issues,
    };
  }

  const fcff0 = params.fcff0!;
  const marketEV = params.marketEV!;
  // Strictly decreasing in r for fcff0 > 0 and r > g_terminal
  const evalFn = (r: number) =>
    evaluateImpliedEvFormula(
      fcff0,
      params.fcffGrowthRate,
      r,
      params.terminalGrowthRate,
      params.projectionYears,
    ).impliedEV - marketEV;

  const fLow = evalFn(minRate);   // largest EV (should be >= 0)
  const fHigh = evalFn(maxRate);  // smallest EV (should be <= 0)

  if (!Number.isFinite(fLow) || !Number.isFinite(fHigh)) {
    issues.push({
      code: 'no_convergent_solution',
      severity: 'error',
      field: 'impliedEnterpriseIRR',
      message: 'Enterprise IRR evaluation produced non-finite EV at search bounds.',
    });
    return {
      status: 'invalid',
      impliedEnterpriseIRR: null,
      irrBasis: 'enterprise_ev',
      marketEV,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minRate, maxRate },
      issues,
    };
  }

  if (fLow < 0 || fHigh > 0) {
    const reason =
      fLow < 0
        ? `even at r_min=${(minRate * 100).toFixed(2)}% implied EV is below Market EV (solution <= g_terminal)`
        : `even at r_max=${(maxRate * 100).toFixed(1)}% implied EV exceeds Market EV`;
    issues.push({
      code: 'no_convergent_solution',
      severity: 'error',
      field: 'impliedEnterpriseIRR',
      message: `No convergent Implied Enterprise IRR within [${(minRate * 100).toFixed(2)}%, ${(maxRate * 100).toFixed(1)}%]: ${reason}.`,
    });
    return {
      status: 'invalid',
      impliedEnterpriseIRR: null,
      irrBasis: 'enterprise_ev',
      marketEV,
      impliedEvAtSolution: null,
      residualEv: null,
      iterations: 0,
      bounds: { minRate, maxRate },
      issues,
    };
  }

  let lo = minRate;
  let hi = maxRate;
  let mid = (lo + hi) / 2;
  let fMid = evalFn(mid);
  let iterations = 0;
  const evRelTol = marketEV * tolerance;

  for (let i = 1; i <= maxIterations; i++) {
    iterations = i;
    mid = (lo + hi) / 2;
    fMid = evalFn(mid);

    if (Math.abs(fMid) <= evRelTol || (hi - lo) / 2 <= tolerance) {
      break;
    }
    // Strictly decreasing: if EV(mid) > marketEV (fMid > 0), rate must increase
    if (fMid > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const impliedEvAtSolution = marketEV + fMid;
  return {
    status: 'ok',
    impliedEnterpriseIRR: mid,
    irrBasis: 'enterprise_ev',
    marketEV,
    impliedEvAtSolution,
    residualEv: fMid,
    iterations,
    bounds: { minRate, maxRate },
    issues,
  };
}

/**
 * 5.6 Evaluate transparent Bear / Base / Bull valuation scenarios.
 * All assumptions are injected by caller — zero hidden hardcoded defaults.
 */
export function evaluateBearBaseBull(params: {
  fcff0: number | null;
  marketEV: number | null;
  totalDebt: number | null;
  totalCashAndMarketableSecurities: number | null;
  sharesOutstanding: number | null;
  currentSharePrice?: number | null | undefined;
  currencyMatched?: boolean | undefined;
  scenarios: BearBaseBullInput;
  irrSolver?: SolverOptions | undefined;
}): BearBaseBullResult {
  const runOne = (
    name: 'bear' | 'base' | 'bull',
    assumptions: DcfAssumptions,
  ): ScenarioValuationResult => {
    const dcf = calculateDcfValuation({
      fcff0: params.fcff0,
      assumptions,
      totalDebt: params.totalDebt,
      totalCashAndMarketableSecurities: params.totalCashAndMarketableSecurities,
      sharesOutstanding: params.sharesOutstanding,
      currentSharePrice: params.currentSharePrice,
      currencyMatched: params.currencyMatched,
    });

    const irr = solveImpliedEnterpriseIrr({
      fcff0: params.fcff0,
      marketEV: params.marketEV,
      fcffGrowthRate: assumptions.fcffGrowthRate,
      terminalGrowthRate: assumptions.terminalGrowthRate,
      projectionYears: assumptions.projectionYears,
      currencyMatched: params.currencyMatched,
      solver: params.irrSolver,
    });

    const issues = [...dcf.issues, ...irr.issues];
    const status = dcf.status === 'ok' ? 'ok' : 'invalid';

    return {
      name,
      assumptions,
      status,
      impliedEV: dcf.impliedEV,
      impliedEquityValue: dcf.impliedEquityValue,
      impliedSharePrice: dcf.impliedSharePrice,
      upsideDownsidePct: dcf.upsideDownsidePct,
      impliedEnterpriseIRR: irr.status === 'ok' ? irr.impliedEnterpriseIRR : null,
      dcf,
      irr,
      issues,
    };
  };

  return {
    bear: runOne('bear', params.scenarios.bear),
    base: runOne('base', params.scenarios.base),
    bull: runOne('bull', params.scenarios.bull),
  };
}

/**
 * End-to-end deterministic orchestrator over `RawValuationInputs`.
 */
export function runFcffValuation(
  rawInputs: RawValuationInputs,
  options: FullValuationOptions = {},
): FullValuationReport {
  const normalized = normalizeValuationInputs(rawInputs);
  const enterpriseValue = calculateEnterpriseValue(normalized);
  const fcff = calculateFcff(normalized);

  const reverseDcf = options.reverseDcf
    ? solveReverseDcf({
        fcff0: fcff.fcff,
        marketEV: enterpriseValue.enterpriseValue,
        wacc: options.reverseDcf.wacc,
        terminalGrowthRate: options.reverseDcf.terminalGrowthRate,
        projectionYears: options.reverseDcf.projectionYears,
        currencyMatched: normalized.currencyMatched,
        solver: options.reverseDcf.solver,
      })
    : null;

  const scenarios = options.scenarios
    ? evaluateBearBaseBull({
        fcff0: fcff.fcff,
        marketEV: enterpriseValue.enterpriseValue,
        totalDebt: normalized.totalDebt,
        totalCashAndMarketableSecurities: normalized.cash.totalCashAndMarketableSecurities,
        sharesOutstanding: normalized.sharesOutstanding,
        currentSharePrice: normalized.currentSharePrice,
        currencyMatched: normalized.currencyMatched,
        scenarios: options.scenarios,
        irrSolver: options.irrSolver,
      })
    : null;

  return {
    normalized,
    enterpriseValue,
    fcff,
    reverseDcf,
    scenarios,
  };
}
