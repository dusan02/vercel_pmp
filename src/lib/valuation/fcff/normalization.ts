/**
 * Quality Growth Valuation — Input Normalization & Guardrails.
 *
 * Pure normalization functions enforcing:
 * - Zero silent null-to-zero coercion
 * - Explicit unit scaling & currency mismatch blocking (`currency_mismatch`)
 * - CapEx sign normalization (`capEx >= 0` outflow magnitude)
 * - ΔNWC sign normalization (`deltaNWC = NWC_t - NWC_{t-1}`, positive = cash outflow)
 * - Cash + Current Marketable Securities double-count prevention
 * - Jurisdictional corporate tax rate normalization (no blind universal 21% US rate)
 */

import type {
  CapExSignConvention,
  CashBasis,
  MonetaryUnit,
  NormalizedCapExResult,
  NormalizedCashResult,
  NormalizedDeltaNwcResult,
  NormalizedTaxRateResult,
  NormalizedValuationInputs,
  RawDeltaNwcInput,
  RawTaxRateInput,
  RawValuationInputs,
  ValidationIssue,
} from './types';

export const EFFECTIVE_TAX_RATE_MIN = 0.0;
export const EFFECTIVE_TAX_RATE_MAX = 0.35;

/**
 * Documented statutory corporate income tax rates (combined federal/national
 * benchmark rates, OECD / PwC Worldwide Tax Summaries 2025–2026) keyed by
 * ISO 3166-1 alpha-2 tax residency code.
 *
 * Used ONLY when reported effective tax rate is missing or outside [0%, 35%]
 * AND the company's tax jurisdiction is explicitly known.
 */
export const STATUTORY_TAX_RATES_BY_COUNTRY: Readonly<
  Record<string, { rate: number; label: string }>
> = {
  US: { rate: 0.21, label: 'United States federal statutory corporate rate (21.0%)' },
  NL: { rate: 0.258, label: 'Netherlands top statutory corporate rate (25.8%)' },
  IE: { rate: 0.125, label: 'Ireland standard trading corporate rate (12.5%)' },
  GB: { rate: 0.25, label: 'United Kingdom main corporate rate (25.0%)' },
  DK: { rate: 0.22, label: 'Denmark statutory corporate rate (22.0%)' },
  CH: { rate: 0.149, label: 'Switzerland average combined statutory corporate rate (14.9%)' },
  CA: { rate: 0.265, label: 'Canada combined federal-provincial statutory corporate rate (26.5%)' },
  DE: { rate: 0.30, label: 'Germany combined corporate + trade tax statutory rate (30.0%)' },
  FR: { rate: 0.25, label: 'France standard statutory corporate rate (25.0%)' },
  JP: { rate: 0.306, label: 'Japan combined effective statutory corporate rate (30.6%)' },
  TW: { rate: 0.20, label: 'Taiwan statutory corporate rate (20.0%)' },
  IL: { rate: 0.23, label: 'Israel statutory corporate rate (23.0%)' },
  SE: { rate: 0.206, label: 'Sweden statutory corporate rate (20.6%)' },
  AU: { rate: 0.30, label: 'Australia standard statutory corporate rate (30.0%)' },
  KR: { rate: 0.24, label: 'South Korea national statutory corporate rate (24.0%)' },
  SG: { rate: 0.17, label: 'Singapore statutory corporate rate (17.0%)' },
  CN: { rate: 0.25, label: 'China standard statutory corporate rate (25.0%)' },
};

const UNIT_MULTIPLIER: Readonly<Record<MonetaryUnit, number>> = {
  units: 1,
  thousands: 1e3,
  millions: 1e6,
  billions: 1e9,
};

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function scaleMonetaryValue(
  value: number | null | undefined,
  unit: MonetaryUnit = 'units',
): number | null {
  if (!isFiniteNumber(value)) return null;
  return value * UNIT_MULTIPLIER[unit];
}

function normalizeCountryCode(code: string | null | undefined): string | null {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed === 'USA' || trimmed === 'UNITED STATES') return 'US';
  if (trimmed === 'UK') return 'GB';
  if (trimmed === 'NETHERLANDS' || trimmed === 'THE NETHERLANDS') return 'NL';
  if (trimmed === 'IRELAND') return 'IE';
  if (trimmed === 'DENMARK') return 'DK';
  if (trimmed === 'SWITZERLAND') return 'CH';
  if (trimmed === 'CANADA') return 'CA';
  if (trimmed === 'GERMANY') return 'DE';
  if (trimmed === 'FRANCE') return 'FR';
  if (trimmed === 'JAPAN') return 'JP';
  if (trimmed === 'TAIWAN') return 'TW';
  if (trimmed === 'ISRAEL') return 'IL';
  return trimmed.length === 2 ? trimmed : null;
}

/**
 * Normalize operating tax rate `T`:
 * 1. Compute reported effective tax rate from `reportedEffectiveTaxRate` or
 *    `incomeTaxExpense / pretaxIncome` (only when `pretaxIncome > 0`).
 * 2. If reported rate is in [0%, 35%], accept with `taxRateSource: 'reported'`.
 * 3. Otherwise, apply documented statutory fallback ONLY if company tax residency
 *    jurisdiction is known and present in `STATUTORY_TAX_RATES_BY_COUNTRY`.
 * 4. Otherwise return `taxRate: null, taxRateSource: 'unavailable'` with an error.
 */
export function normalizeTaxRate(input: RawTaxRateInput): NormalizedTaxRateResult {
  const issues: ValidationIssue[] = [];
  const jurisdiction = normalizeCountryCode(input.jurisdiction);

  let rawEffective: number | null = null;
  if (isFiniteNumber(input.reportedEffectiveTaxRate)) {
    rawEffective = input.reportedEffectiveTaxRate;
  } else if (isFiniteNumber(input.incomeTaxExpense) && isFiniteNumber(input.pretaxIncome)) {
    if (input.pretaxIncome > 0) {
      rawEffective = input.incomeTaxExpense / input.pretaxIncome;
    } else {
      issues.push({
        code: 'tax_rate_normalized',
        severity: 'warning',
        field: 'tax',
        message: `Pretax income is non-positive (${input.pretaxIncome}); reported effective tax rate is not meaningful.`,
      });
    }
  }

  if (
    rawEffective !== null &&
    rawEffective >= EFFECTIVE_TAX_RATE_MIN &&
    rawEffective <= EFFECTIVE_TAX_RATE_MAX
  ) {
    return {
      taxRate: rawEffective,
      taxRateSource: 'reported',
      rawEffectiveTaxRate: rawEffective,
      jurisdiction,
      sourceDetail: input.sourceLabel ?? 'Reported effective tax rate (incomeTaxExpense / pretaxIncome)',
      issues,
    };
  }

  const outOfRangeReason =
    rawEffective === null
      ? 'Reported effective tax rate is missing'
      : `Reported effective tax rate (${(rawEffective * 100).toFixed(2)}%) is outside [0%, 35%]`;

  if (jurisdiction && STATUTORY_TAX_RATES_BY_COUNTRY[jurisdiction]) {
    const spec = STATUTORY_TAX_RATES_BY_COUNTRY[jurisdiction]!;
    issues.push({
      code: 'tax_rate_normalized',
      severity: 'warning',
      field: 'tax',
      message: `${outOfRangeReason}; normalized to ${spec.label}.`,
    });
    return {
      taxRate: spec.rate,
      taxRateSource: 'fallback_statutory',
      rawEffectiveTaxRate: rawEffective,
      jurisdiction,
      sourceDetail: spec.label,
      issues,
    };
  }

  issues.push({
    code: 'tax_rate_unavailable',
    severity: 'error',
    field: 'tax',
    message: `${outOfRangeReason} and no documented jurisdictional statutory fallback is available (jurisdiction: ${input.jurisdiction ?? 'unknown'}).`,
  });

  return {
    taxRate: null,
    taxRateSource: 'unavailable',
    rawEffectiveTaxRate: rawEffective,
    jurisdiction,
    sourceDetail: 'Unavailable (missing/out-of-range reported tax rate and unknown jurisdiction)',
    issues,
  };
}

/**
 * Normalize CapEx to a non-negative outflow magnitude (`capEx >= 0`).
 * Never silently converts missing values to 0.
 */
export function normalizeCapEx(
  rawCapEx: number | null | undefined,
  convention: CapExSignConvention = 'positive_outflow',
  unit: MonetaryUnit = 'units',
): NormalizedCapExResult {
  const issues: ValidationIssue[] = [];
  const scaledRaw = scaleMonetaryValue(rawCapEx, unit);

  if (scaledRaw === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'capEx',
      message: 'Capital Expenditures (CapEx) is missing; cannot silently substitute 0.',
    });
    return {
      capEx: null,
      rawCapEx: null,
      signFlipped: false,
      convention,
      issues,
    };
  }

  if (scaledRaw === 0) {
    return {
      capEx: 0,
      rawCapEx: 0,
      signFlipped: false,
      convention,
      issues,
    };
  }

  if (scaledRaw < 0) {
    const normalized = Math.abs(scaledRaw);
    issues.push({
      code: 'capex_sign_normalized',
      severity: 'warning',
      field: 'capEx',
      message: `Raw CapEx (${scaledRaw}) was reported as a negative cash outflow; normalized to positive magnitude (${normalized}).`,
    });
    return {
      capEx: normalized,
      rawCapEx: scaledRaw,
      signFlipped: true,
      convention,
      issues,
    };
  }

  // scaledRaw > 0
  if (convention === 'negative_cashflow_outflow') {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'capEx',
      message: `Raw CapEx (${scaledRaw}) is positive despite negative_cashflow_outflow convention (represents cash inflow/disposal rather than expenditure).`,
    });
    return {
      capEx: null,
      rawCapEx: scaledRaw,
      signFlipped: false,
      convention,
      issues,
    };
  }

  return {
    capEx: scaledRaw,
    rawCapEx: scaledRaw,
    signFlipped: false,
    convention,
    issues,
  };
}

/**
 * Normalize ΔNWC strictly as:
 *   deltaNWC = NWC_current_period - NWC_previous_period
 * where positive deltaNWC means an increase in operating working capital (cash outflow).
 *
 * Distinguishes:
 * 1. Balance-sheet snapshots: NWC = (CA - Cash&Securities) - (CL - ShortTermDebt)
 * 2. Direct balance_sheet_delta: used as-is (positive = cash outflow)
 * 3. Direct cash_flow_impact: negated (`deltaNWC = -rawValue`) because cash flow
 *    statements report an increase in working capital as a negative cash flow.
 */
export function normalizeDeltaNwc(
  input: RawDeltaNwcInput,
  unit: MonetaryUnit = 'units',
): NormalizedDeltaNwcResult {
  const issues: ValidationIssue[] = [];

  if (input.balanceSheetSnapshots) {
    const { current, previous } = input.balanceSheetSnapshots;
    const curCA = scaleMonetaryValue(current.currentAssets, unit);
    const curCash = scaleMonetaryValue(current.cashAndMarketableSecurities, unit);
    const curCL = scaleMonetaryValue(current.currentLiabilities, unit);
    const curSTD = scaleMonetaryValue(current.shortTermDebt, unit);

    const prevCA = scaleMonetaryValue(previous.currentAssets, unit);
    const prevCash = scaleMonetaryValue(previous.cashAndMarketableSecurities, unit);
    const prevCL = scaleMonetaryValue(previous.currentLiabilities, unit);
    const prevSTD = scaleMonetaryValue(previous.shortTermDebt, unit);

    const missingFields: string[] = [];
    if (curCA === null) missingFields.push('current.currentAssets');
    if (curCash === null) missingFields.push('current.cashAndMarketableSecurities');
    if (curCL === null) missingFields.push('current.currentLiabilities');
    if (curSTD === null) missingFields.push('current.shortTermDebt');
    if (prevCA === null) missingFields.push('previous.currentAssets');
    if (prevCash === null) missingFields.push('previous.cashAndMarketableSecurities');
    if (prevCL === null) missingFields.push('previous.currentLiabilities');
    if (prevSTD === null) missingFields.push('previous.shortTermDebt');

    if (missingFields.length > 0) {
      issues.push({
        code: 'missing_input',
        severity: 'error',
        field: 'deltaNwc',
        message: `Cannot compute balance-sheet ΔNWC; missing fields: ${missingFields.join(', ')}.`,
      });
      return {
        deltaNWC: null,
        nwcCurrent: null,
        nwcPrevious: null,
        method: 'unavailable',
        rawValue: null,
        issues,
      };
    }

    const nwcCurrent = (curCA! - curCash!) - (curCL! - curSTD!);
    const nwcPrevious = (prevCA! - prevCash!) - (prevCL! - prevSTD!);
    const deltaNWC = nwcCurrent - nwcPrevious;

    return {
      deltaNWC,
      nwcCurrent,
      nwcPrevious,
      method: 'balance_sheet_delta',
      rawValue: deltaNWC,
      issues,
    };
  }

  const scaledRaw = scaleMonetaryValue(input.rawValue, unit);
  if (scaledRaw === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'deltaNwc',
      message: 'Change in Net Working Capital (ΔNWC) is missing; cannot silently substitute 0.',
    });
    return {
      deltaNWC: null,
      nwcCurrent: null,
      nwcPrevious: null,
      method: 'unavailable',
      rawValue: null,
      issues,
    };
  }

  if (!input.sourceConvention) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'deltaNwc',
      message: 'ΔNWC sourceConvention ("balance_sheet_delta" or "cash_flow_impact") must be explicitly declared to avoid sign confusion.',
    });
    return {
      deltaNWC: null,
      nwcCurrent: null,
      nwcPrevious: null,
      method: 'unavailable',
      rawValue: scaledRaw,
      issues,
    };
  }

  if (input.sourceConvention === 'cash_flow_impact') {
    // Cash flow statement convention: negative CF impact = increase in NWC (cash outflow).
    // Normalize to deltaNWC = NWC_t - NWC_{t-1} = -cfImpact.
    const normalized = scaledRaw === 0 ? 0 : -scaledRaw;
    return {
      deltaNWC: normalized,
      nwcCurrent: null,
      nwcPrevious: null,
      method: 'cash_flow_impact_inverted',
      rawValue: scaledRaw,
      issues,
    };
  }

  return {
    deltaNWC: scaledRaw,
    nwcCurrent: null,
    nwcPrevious: null,
    method: 'direct_balance_sheet_delta',
    rawValue: scaledRaw,
    issues,
  };
}

/**
 * Normalize Cash & Current Marketable Securities with an explicit double-count guard.
 *
 * - `combined_cash_and_securities`: `cashAndEquivalents` ALREADY includes Current
 *   Marketable Securities (e.g. PMP DB after Phase A/B). Any supplied
 *   `marketableSecurities` is NOT added a second time.
 * - `split_cash_and_securities`: disjoint `cashAndEquivalents` + `marketableSecurities`.
 *   Both values must be present (no silent null → 0).
 * - `cash_only`: filer reports only standalone Cash & Cash Equivalents.
 */
export function normalizeTotalCash(params: {
  cashAndEquivalents: number | null | undefined;
  marketableSecurities?: number | null | undefined;
  cashBasis: CashBasis;
  unit?: MonetaryUnit | undefined;
}): NormalizedCashResult {
  const issues: ValidationIssue[] = [];
  const unit = params.unit ?? 'units';
  const cash = scaleMonetaryValue(params.cashAndEquivalents, unit);
  const sec = scaleMonetaryValue(params.marketableSecurities, unit);

  if (cash === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'cashAndEquivalents',
      message: 'Cash & Cash Equivalents is missing; cannot silently substitute 0.',
    });
    return {
      totalCashAndMarketableSecurities: null,
      cashAndEquivalents: null,
      marketableSecurities: sec,
      cashBasis: params.cashBasis,
      doubleCountPrevented: false,
      issues,
    };
  }

  if (cash < 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'cashAndEquivalents',
      message: `Cash & Cash Equivalents cannot be negative (${cash}).`,
    });
    return {
      totalCashAndMarketableSecurities: null,
      cashAndEquivalents: cash,
      marketableSecurities: sec,
      cashBasis: params.cashBasis,
      doubleCountPrevented: false,
      issues,
    };
  }

  if (sec !== null && sec < 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'marketableSecurities',
      message: `Marketable Securities cannot be negative (${sec}).`,
    });
    return {
      totalCashAndMarketableSecurities: null,
      cashAndEquivalents: cash,
      marketableSecurities: sec,
      cashBasis: params.cashBasis,
      doubleCountPrevented: false,
      issues,
    };
  }

  if (params.cashBasis === 'combined_cash_and_securities') {
    let doubleCountPrevented = false;
    if (sec !== null && sec > 0) {
      doubleCountPrevented = true;
      if (sec > cash) {
        issues.push({
          code: 'double_count_cash_risk',
          severity: 'error',
          field: 'marketableSecurities',
          message: `Inconsistent cash basis: marketableSecurities (${sec}) exceeds combined cashAndEquivalents (${cash}). Verify whether cashAndEquivalents is actually combined.`,
        });
        return {
          totalCashAndMarketableSecurities: null,
          cashAndEquivalents: cash,
          marketableSecurities: sec,
          cashBasis: params.cashBasis,
          doubleCountPrevented: true,
          issues,
        };
      }
      issues.push({
        code: 'double_count_cash_guarded',
        severity: 'warning',
        field: 'marketableSecurities',
        message: 'cashAndEquivalents is already combined (Cash + Current Marketable Securities); marketableSecurities was not added a second time.',
      });
    }
    return {
      totalCashAndMarketableSecurities: cash,
      cashAndEquivalents: cash,
      marketableSecurities: sec,
      cashBasis: params.cashBasis,
      doubleCountPrevented,
      issues,
    };
  }

  if (params.cashBasis === 'split_cash_and_securities') {
    if (sec === null) {
      issues.push({
        code: 'missing_input',
        severity: 'error',
        field: 'marketableSecurities',
        message: 'cashBasis is split_cash_and_securities, but marketableSecurities is missing (pass 0 explicitly or use cash_only if none).',
      });
      return {
        totalCashAndMarketableSecurities: null,
        cashAndEquivalents: cash,
        marketableSecurities: null,
        cashBasis: params.cashBasis,
        doubleCountPrevented: false,
        issues,
      };
    }
    return {
      totalCashAndMarketableSecurities: cash + sec,
      cashAndEquivalents: cash,
      marketableSecurities: sec,
      cashBasis: params.cashBasis,
      doubleCountPrevented: false,
      issues,
    };
  }

  // cash_only
  return {
    totalCashAndMarketableSecurities: cash,
    cashAndEquivalents: cash,
    marketableSecurities: sec,
    cashBasis: params.cashBasis,
    doubleCountPrevented: false,
    issues,
  };
}

/**
 * Full input normalization pass converting `RawValuationInputs` into a strongly
 * validated `NormalizedValuationInputs` snapshot.
 */
export function normalizeValuationInputs(raw: RawValuationInputs): NormalizedValuationInputs {
  const issues: ValidationIssue[] = [];
  const stmtUnit = raw.statementsUnit ?? 'units';
  const mcapUnit = raw.marketCapUnit ?? 'units';

  const statementsCurrency = raw.statementsCurrency.trim().toUpperCase();
  const marketDataCurrency = raw.marketDataCurrency.trim().toUpperCase();
  const currencyMatched = Boolean(statementsCurrency && marketDataCurrency && statementsCurrency === marketDataCurrency);

  if (!currencyMatched) {
    issues.push({
      code: 'currency_mismatch',
      severity: 'error',
      field: 'currency',
      message: `Currency mismatch: financial statements are in ${statementsCurrency || 'UNKNOWN'} while market data is in ${marketDataCurrency || 'UNKNOWN'}. FX conversion is intentionally excluded; cannot combine into EV or per-share valuation.`,
    });
  }

  // Period alignment check across flow inputs
  const periodChecks: Array<{ field: string; date: string | undefined }> = [
    { field: 'ebit', date: raw.ebitPeriodEndDate },
    { field: 'depreciationAndAmortization', date: raw.daPeriodEndDate },
    { field: 'capEx', date: raw.capExPeriodEndDate },
  ];
  let hasPeriodMismatch = false;
  for (const check of periodChecks) {
    if (check.date && check.date !== raw.periodEndDate) {
      hasPeriodMismatch = true;
      issues.push({
        code: 'period_mismatch',
        severity: 'error',
        field: check.field,
        message: `${check.field} period end date (${check.date}) does not match statement period end date (${raw.periodEndDate}).`,
      });
    }
  }

  const ebit = scaleMonetaryValue(raw.ebit, stmtUnit);
  if (ebit === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'ebit',
      message: 'EBIT (Operating Income) is missing; cannot silently substitute 0.',
    });
  }

  const depreciationAndAmortization = scaleMonetaryValue(raw.depreciationAndAmortization, stmtUnit);
  if (depreciationAndAmortization === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'depreciationAndAmortization',
      message: 'Depreciation & Amortization (D&A) is missing; cannot silently substitute 0.',
    });
  } else if (depreciationAndAmortization < 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'depreciationAndAmortization',
      message: `Depreciation & Amortization cannot be negative (${depreciationAndAmortization}).`,
    });
  }

  const tax = normalizeTaxRate(raw.tax);
  issues.push(...tax.issues);

  const capEx = normalizeCapEx(raw.capEx, raw.capExSignConvention ?? 'positive_outflow', stmtUnit);
  issues.push(...capEx.issues);

  const deltaNwc = normalizeDeltaNwc(raw.deltaNwc, stmtUnit);
  issues.push(...deltaNwc.issues);

  const cash = normalizeTotalCash({
    cashAndEquivalents: raw.cashAndEquivalents,
    marketableSecurities: raw.marketableSecurities,
    cashBasis: raw.cashBasis,
    unit: stmtUnit,
  });
  issues.push(...cash.issues);

  const totalDebt = scaleMonetaryValue(raw.totalDebt, stmtUnit);
  if (totalDebt === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'totalDebt',
      message: 'Total Debt is missing; cannot silently substitute 0.',
    });
  } else if (totalDebt < 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'totalDebt',
      message: `Total Debt cannot be negative (${totalDebt}).`,
    });
  }

  const marketCap = scaleMonetaryValue(raw.marketCap, mcapUnit);
  if (marketCap === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'marketCap',
      message: 'Market Capitalization is missing.',
    });
  } else if (marketCap <= 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'marketCap',
      message: `Market Capitalization must be positive (${marketCap}).`,
    });
  }

  const sharesOutstanding = isFiniteNumber(raw.sharesOutstanding) ? raw.sharesOutstanding : null;
  if (sharesOutstanding === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'sharesOutstanding',
      message: 'Shares Outstanding is missing.',
    });
  } else if (sharesOutstanding <= 0) {
    issues.push({
      code: 'invalid_shares_outstanding',
      severity: 'error',
      field: 'sharesOutstanding',
      message: `Shares Outstanding must be positive (${sharesOutstanding}).`,
    });
  }

  const currentSharePrice = isFiniteNumber(raw.currentSharePrice) ? raw.currentSharePrice : null;
  if (currentSharePrice === null) {
    issues.push({
      code: 'missing_input',
      severity: 'error',
      field: 'currentSharePrice',
      message: 'Current Share Price is missing.',
    });
  } else if (currentSharePrice <= 0) {
    issues.push({
      code: 'invalid_input',
      severity: 'error',
      field: 'currentSharePrice',
      message: `Current Share Price must be positive (${currentSharePrice}).`,
    });
  }

  return {
    symbol: raw.symbol.trim().toUpperCase(),
    statementsCurrency,
    marketDataCurrency,
    currencyMatched,
    periodType: raw.periodType,
    periodEndDate: raw.periodEndDate,
    ebit,
    tax,
    depreciationAndAmortization:
      depreciationAndAmortization !== null && depreciationAndAmortization >= 0
        ? depreciationAndAmortization
        : null,
    capEx,
    deltaNwc,
    cash,
    totalDebt: totalDebt !== null && totalDebt >= 0 ? totalDebt : null,
    marketCap: marketCap !== null && marketCap > 0 ? marketCap : null,
    sharesOutstanding: sharesOutstanding !== null && sharesOutstanding > 0 ? sharesOutstanding : null,
    currentSharePrice: currentSharePrice !== null && currentSharePrice > 0 ? currentSharePrice : null,
    raw,
    issues,
    hasBlockingGlobalErrors: !currencyMatched || hasPeriodMismatch,
  };
}
