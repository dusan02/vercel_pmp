/**
 * Read-Only PMP Database Adapter for FCFF / EV Valuation.
 *
 * Maps existing PMP `Ticker` + `FinancialStatement` rows (zero DB schema changes)
 * into `RawValuationInputs`, enforcing two critical PMP-specific invariants:
 *
 * 1. **No double-counting of Marketable Securities:**
 *    After Phase A/B XBRL cash extraction, `FinancialStatement.cashAndEquivalents`
 *    ALREADY combines Cash & Cash Equivalents + Current Marketable Securities.
 *    This adapter therefore sets `cashBasis: 'combined_cash_and_securities'` and
 *    NEVER adds `marketableSecurities` a second time.
 *
 * 2. **PMP `Ticker.lastMarketCap` scale:**
 *    `Ticker.lastMarketCap` is stored in USD billions (e.g. `3444.86` = $3.445T),
 *    while `FinancialStatement` figures are in raw units. This adapter declares
 *    `marketCapUnit: 'billions'` explicitly so the normalization layer scales
 *    `marketCap` cleanly without guessing.
 *
 * 3. **Honest reporting of DB gaps:**
 *    PMP's `FinancialStatement` table does not yet store `depreciationAndAmortization`,
 *    `incomeTaxExpense`, `pretaxIncome`, or `shortTermDebt` / `deltaNWC`. When mapping
 *    purely from DB rows, these fields stay explicitly `null` (never coerced to `0`).
 */

import type { RawValuationInputs, ValuationPeriodType } from './types';

export interface PmpTickerRow {
  symbol: string;
  lastPrice: number | null;
  /** Stored in USD billions in PMP SQLite (`Ticker.lastMarketCap`). */
  lastMarketCap: number | null;
  sharesOutstanding: number | null;
  headquarters?: string | null;
  isAdr?: boolean;
}

export interface PmpFinancialStatementRow {
  fiscalYear: number;
  fiscalPeriod: string;
  endDate: Date | string;
  ebit: number | null;
  capex: number | null;
  cashAndEquivalents: number | null;
  totalDebt: number | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  sharesOutstanding: number | null;
}

function toIsoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

/**
 * Infer ISO-2 tax residency code ONLY from unambiguous US state abbreviations in
 * `Ticker.headquarters` (e.g. "REDMOND, WA" -> "US"). Returns `null` when unknown
 * so the engine never silently assumes US 21% for foreign issuers (e.g. ASML).
 */
const US_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC',
]);

export function inferJurisdictionFromHeadquarters(
  headquarters: string | null | undefined,
  isAdr?: boolean,
): string | null {
  if (isAdr) return null;
  if (!headquarters) return null;
  const match = headquarters.trim().toUpperCase().match(/,\s*([A-Z]{2})$/);
  if (match && US_STATE_CODES.has(match[1]!)) {
    return 'US';
  }
  return null;
}

/**
 * Map PMP DB `Ticker` + latest `FinancialStatement` row into `RawValuationInputs`.
 * Missing DB fields (D&A, Tax Expense/Pretax, ΔNWC) remain strictly `null`.
 */
export function mapPmpDbRowToRawValuationInputs(params: {
  ticker: PmpTickerRow;
  statement: PmpFinancialStatementRow;
  statementsCurrency?: string | undefined;
  marketDataCurrency?: string | undefined;
  jurisdictionOverride?: string | null | undefined;
  /** Optional supplemental marketableSecurities figure — guarded against double-counting. */
  supplementalMarketableSecurities?: number | null | undefined;
}): RawValuationInputs {
  const { ticker, statement } = params;
  const periodType: ValuationPeriodType =
    statement.fiscalPeriod === 'FY' ? 'annual' : 'quarterly';

  const jurisdiction =
    params.jurisdictionOverride !== undefined
      ? params.jurisdictionOverride
      : inferJurisdictionFromHeadquarters(ticker.headquarters, ticker.isAdr);

  return {
    symbol: ticker.symbol,
    statementsCurrency: params.statementsCurrency ?? 'USD',
    marketDataCurrency: params.marketDataCurrency ?? 'USD',
    statementsUnit: 'units',
    marketCapUnit: 'billions',
    periodType,
    periodEndDate: toIsoDate(statement.endDate),
    ebit: statement.ebit,
    tax: {
      incomeTaxExpense: null,
      pretaxIncome: null,
      jurisdiction,
      sourceLabel: 'PMP DB FinancialStatement (tax expense/pretax not stored in schema)',
    },
    depreciationAndAmortization: null,
    capEx: statement.capex,
    capExSignConvention: 'positive_outflow',
    deltaNwc: {
      rawValue: null,
      sourceLabel: 'PMP DB FinancialStatement (ΔNWC / shortTermDebt not stored in schema)',
    },
    // PMP DB cashAndEquivalents ALREADY includes Current Marketable Securities (Phase A/B).
    cashAndEquivalents: statement.cashAndEquivalents,
    marketableSecurities: params.supplementalMarketableSecurities,
    cashBasis: 'combined_cash_and_securities',
    totalDebt: statement.totalDebt,
    marketCap: ticker.lastMarketCap,
    sharesOutstanding: ticker.sharesOutstanding ?? statement.sharesOutstanding,
    currentSharePrice: ticker.lastPrice,
    provenance: {
      source: 'pmp_sqlite_readonly',
      cashNote: 'cashAndEquivalents in PMP DB already includes Current Marketable Securities',
      marketCapScale: 'billions',
    },
  };
}
