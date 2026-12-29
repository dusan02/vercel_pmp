/**
 * Quality Growth Valuation — FCFF / EV Valuation Engine Types.
 *
 * Pure data structures separating raw extraction provenance from normalized
 * inputs and deterministic valuation outputs. No UI, DB, or network dependencies.
 */

export type ValuationPeriodType = 'annual' | 'quarterly' | 'ttm';

export type MonetaryUnit = 'units' | 'thousands' | 'millions' | 'billions';

/**
 * Explicit accounting basis for cash inputs to prevent double-counting
 * Current Marketable Securities (e.g., PMP DB `cashAndEquivalents` already
 * combines Cash + Current Marketable Securities after Phase A/B XBRL fix).
 */
export type CashBasis =
  | 'combined_cash_and_securities'
  | 'split_cash_and_securities'
  | 'cash_only';

/** Sign convention of the raw CapEx value supplied by the upstream data source. */
export type CapExSignConvention =
  | 'positive_outflow'
  | 'negative_cashflow_outflow';

/** Sign convention of a scalar ΔNWC value supplied by the upstream data source. */
export type DeltaNwcSourceConvention =
  | 'balance_sheet_delta'
  | 'cash_flow_impact';

export type TaxRateSource = 'reported' | 'fallback_statutory' | 'unavailable';

export type ValidationSeverity = 'error' | 'warning';

export type ValidationIssueCode =
  | 'currency_mismatch'
  | 'period_mismatch'
  | 'missing_input'
  | 'invalid_input'
  | 'tax_rate_unavailable'
  | 'tax_rate_normalized'
  | 'capex_sign_normalized'
  | 'double_count_cash_guarded'
  | 'double_count_cash_risk'
  | 'negative_or_zero_fcff'
  | 'invalid_discount_rate'
  | 'wacc_le_terminal_growth'
  | 'invalid_projection_years'
  | 'invalid_market_ev'
  | 'invalid_shares_outstanding'
  | 'no_convergent_solution'
  | 'extreme_growth_out_of_bounds';

export interface ValidationIssue {
  code: ValidationIssueCode;
  severity: ValidationSeverity;
  field: string;
  message: string;
}

/**
 * Non-cash operating working capital snapshot at a single balance sheet date:
 *   NWC = (CurrentAssets - CashAndMarketableSecurities) - (CurrentLiabilities - ShortTermDebt)
 */
export interface BalanceSheetNwcSnapshot {
  periodEndDate: string;
  currentAssets: number | null | undefined;
  cashAndMarketableSecurities: number | null | undefined;
  currentLiabilities: number | null | undefined;
  /** Short-term debt / current portion of long-term debt (excluded from operating NWC). */
  shortTermDebt: number | null | undefined;
}

export interface RawDeltaNwcInput {
  /**
   * Direct scalar ΔNWC value when supplied directly (e.g. from Cash Flow statement
   * or pre-computed balance sheet delta). Used when `balanceSheetSnapshots` is absent.
   */
  rawValue?: number | null | undefined;
  sourceConvention?: DeltaNwcSourceConvention | undefined;
  /**
   * Preferred institutional computation: derive ΔNWC = NWC_current - NWC_previous
   * from two matched balance sheets (excludes cash/securities and short-term debt).
   */
  balanceSheetSnapshots?: {
    current: BalanceSheetNwcSnapshot;
    previous: BalanceSheetNwcSnapshot;
  } | undefined;
  sourceLabel?: string | undefined;
}

export interface RawTaxRateInput {
  /** Pre-computed effective tax rate as decimal (e.g. 0.18 = 18%), if provided directly. */
  reportedEffectiveTaxRate?: number | null | undefined;
  /** Preferred raw components from Income Statement: T = incomeTaxExpense / pretaxIncome. */
  incomeTaxExpense?: number | null | undefined;
  pretaxIncome?: number | null | undefined;
  /** ISO 3166-1 alpha-2 country code of tax residency (e.g. 'US', 'NL', 'IE'). */
  jurisdiction?: string | null | undefined;
  sourceLabel?: string | undefined;
}

export interface RawValuationInputs {
  symbol: string;
  /** ISO-4217 currency of financial statements (Income Statement, Cash Flow, Balance Sheet). */
  statementsCurrency: string;
  /** ISO-4217 currency of market data (Market Cap, Current Share Price). */
  marketDataCurrency: string;
  /** Monetary scale of raw statement values (default 'units' = raw currency units). */
  statementsUnit?: MonetaryUnit | undefined;
  /** Monetary scale of Market Cap (default 'units'). Share price is always per-share. */
  marketCapUnit?: MonetaryUnit | undefined;
  periodType: ValuationPeriodType;
  periodEndDate: string;

  // Income Statement
  ebit: number | null | undefined;
  ebitPeriodEndDate?: string | undefined;
  tax: RawTaxRateInput;

  // Cash Flow Statement
  depreciationAndAmortization: number | null | undefined;
  daPeriodEndDate?: string | undefined;
  capEx: number | null | undefined;
  capExSignConvention?: CapExSignConvention | undefined;
  capExPeriodEndDate?: string | undefined;
  deltaNwc: RawDeltaNwcInput;

  // Balance Sheet
  cashAndEquivalents: number | null | undefined;
  marketableSecurities?: number | null | undefined;
  /**
   * Explicit cash basis:
   * - 'combined_cash_and_securities': `cashAndEquivalents` already includes current marketable securities.
   * - 'split_cash_and_securities': `cashAndEquivalents` and `marketableSecurities` are disjoint and summed.
   * - 'cash_only': only standalone cash & equivalents is reported (no marketable securities component).
   */
  cashBasis: CashBasis;
  totalDebt: number | null | undefined;

  // Market Data
  marketCap: number | null | undefined;
  sharesOutstanding: number | null | undefined;
  currentSharePrice: number | null | undefined;

  /** Optional provenance metadata for auditability. */
  provenance?: Record<string, string> | undefined;
}

export interface NormalizedTaxRateResult {
  taxRate: number | null;
  taxRateSource: TaxRateSource;
  rawEffectiveTaxRate: number | null;
  jurisdiction: string | null;
  sourceDetail: string;
  issues: ValidationIssue[];
}

export interface NormalizedCapExResult {
  /** Always >= 0 (magnitude of capital expenditure outflow), or null if unavailable/invalid. */
  capEx: number | null;
  rawCapEx: number | null;
  signFlipped: boolean;
  convention: CapExSignConvention;
  issues: ValidationIssue[];
}

export interface NormalizedDeltaNwcResult {
  /** Always defined as NWC_current - NWC_previous (positive = cash outflow), or null if unavailable. */
  deltaNWC: number | null;
  nwcCurrent: number | null;
  nwcPrevious: number | null;
  method: 'balance_sheet_delta' | 'cash_flow_impact_inverted' | 'direct_balance_sheet_delta' | 'unavailable';
  rawValue: number | null;
  issues: ValidationIssue[];
}

export interface NormalizedCashResult {
  /** Combined Cash & Current Marketable Securities without double-counting, or null if missing. */
  totalCashAndMarketableSecurities: number | null;
  cashAndEquivalents: number | null;
  marketableSecurities: number | null;
  cashBasis: CashBasis;
  doubleCountPrevented: boolean;
  issues: ValidationIssue[];
}

export interface NormalizedValuationInputs {
  symbol: string;
  statementsCurrency: string;
  marketDataCurrency: string;
  currencyMatched: boolean;
  periodType: ValuationPeriodType;
  periodEndDate: string;

  // Normalized values (all monetary totals in raw currency units)
  ebit: number | null;
  tax: NormalizedTaxRateResult;
  depreciationAndAmortization: number | null;
  capEx: NormalizedCapExResult;
  deltaNwc: NormalizedDeltaNwcResult;
  cash: NormalizedCashResult;
  totalDebt: number | null;

  marketCap: number | null;
  sharesOutstanding: number | null;
  currentSharePrice: number | null;

  /** Preserved raw inputs for full audit traceability. */
  raw: RawValuationInputs;
  issues: ValidationIssue[];
  /** True iff there are no blocking currency or period errors (field-level checks remain per formula). */
  hasBlockingGlobalErrors: boolean;
}

export interface EnterpriseValueResult {
  status: 'ok' | 'invalid';
  enterpriseValue: number | null;
  netDebt: number | null;
  isNetCash: boolean | null;
  marketCap: number | null;
  totalDebt: number | null;
  totalCashAndMarketableSecurities: number | null;
  currency: string | null;
  issues: ValidationIssue[];
}

export interface FcffResult {
  status: 'ok' | 'invalid';
  fcff: number | null;
  nopat: number | null;
  ebit: number | null;
  taxRate: number | null;
  taxRateSource: TaxRateSource;
  depreciationAndAmortization: number | null;
  capEx: number | null;
  deltaNWC: number | null;
  currency: string;
  periodType: ValuationPeriodType;
  periodEndDate: string;
  issues: ValidationIssue[];
}

export interface DcfAssumptions {
  /** Annual constant FCFF growth rate (decimal, e.g. 0.12 = 12%). */
  fcffGrowthRate: number;
  /** Weighted Average Cost of Capital (decimal, e.g. 0.09 = 9%). */
  wacc: number;
  /** Perpetual terminal FCFF growth rate (decimal, e.g. 0.03 = 3%). */
  terminalGrowthRate: number;
  /** Discrete projection horizon N in whole years (e.g. 5 or 10). */
  projectionYears: number;
}

export interface DcfProjectionYear {
  year: number;
  fcff: number;
  discountFactor: number;
  presentValue: number;
}

export interface DcfValuationResult {
  status: 'ok' | 'invalid';
  assumptions: DcfAssumptions;
  fcff0: number | null;
  projections: DcfProjectionYear[];
  sumPvFcff: number | null;
  terminalValue: number | null;
  pvTerminalValue: number | null;
  impliedEV: number | null;
  impliedEquityValue: number | null;
  impliedSharePrice: number | null;
  upsideDownsidePct: number | null;
  terminalValueShareOfEv: number | null;
  issues: ValidationIssue[];
}

export interface SolverOptions {
  minBound?: number | undefined;
  maxBound?: number | undefined;
  tolerance?: number | undefined;
  maxIterations?: number | undefined;
  /** Minimum spread above terminalGrowthRate for IRR bisection (default 0.0001 = 1 bp). */
  terminalSpreadEpsilon?: number | undefined;
}

export interface ReverseDcfResult {
  status: 'ok' | 'invalid';
  /** Implied constant annual FCFF growth rate `g` such that Implied EV(g) == Market EV. */
  impliedFcffGrowthRate: number | null;
  marketEV: number | null;
  impliedEvAtSolution: number | null;
  residualEv: number | null;
  iterations: number;
  bounds: { minGrowth: number; maxGrowth: number };
  issues: ValidationIssue[];
}

export interface EnterpriseIrrResult {
  status: 'ok' | 'invalid';
  /**
   * Implied Enterprise IRR `r` such that PV(FCFF_1..N, TV_N; r) == Market EV.
   * Explicitly Enterprise-level (EV basis), NOT Equity / Shareholder CAGR.
   */
  impliedEnterpriseIRR: number | null;
  irrBasis: 'enterprise_ev';
  marketEV: number | null;
  impliedEvAtSolution: number | null;
  residualEv: number | null;
  iterations: number;
  bounds: { minRate: number; maxRate: number };
  issues: ValidationIssue[];
}

export interface ScenarioValuationResult {
  name: 'bear' | 'base' | 'bull';
  assumptions: DcfAssumptions;
  status: 'ok' | 'invalid';
  impliedEV: number | null;
  impliedEquityValue: number | null;
  impliedSharePrice: number | null;
  upsideDownsidePct: number | null;
  impliedEnterpriseIRR: number | null;
  dcf: DcfValuationResult;
  irr: EnterpriseIrrResult;
  issues: ValidationIssue[];
}

export interface BearBaseBullInput {
  bear: DcfAssumptions;
  base: DcfAssumptions;
  bull: DcfAssumptions;
}

export interface BearBaseBullResult {
  bear: ScenarioValuationResult;
  base: ScenarioValuationResult;
  bull: ScenarioValuationResult;
}

export interface FullValuationOptions {
  reverseDcf?: {
    wacc: number;
    terminalGrowthRate: number;
    projectionYears: number;
    solver?: SolverOptions | undefined;
  } | undefined;
  scenarios?: BearBaseBullInput | undefined;
  irrSolver?: SolverOptions | undefined;
}

export interface FullValuationReport {
  normalized: NormalizedValuationInputs;
  enterpriseValue: EnterpriseValueResult;
  fcff: FcffResult;
  reverseDcf: ReverseDcfResult | null;
  scenarios: BearBaseBullResult | null;
}
