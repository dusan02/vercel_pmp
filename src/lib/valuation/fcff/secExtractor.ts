/**
 * Read-Only SEC EDGAR `companyfacts` XBRL Extractor for FCFF / EV Valuation.
 *
 * Pure parser (`extractSecCompanyFactsForFcff`) + thin read-only HTTP fetcher
 * (`fetchSecCompanyFacts`). Zero database writes, zero schema migrations.
 *
 * Key integrity guarantees:
 * - Detects actual reporting currency directly from SEC `units` keys (e.g. `USD` vs `EUR`
 *   for ASML 20-F) — never assumes USD.
 * - Supports both `us-gaap` and `ifrs-full` taxonomies.
 * - Enforces annual FY duration filtering (~300–400 days for flow facts) and matches
 *   balance-sheet instant dates to the exact FY end date (and prior FY end date for ΔNWC).
 * - Prevents double-counting between combined Cash+MarketableSecurities tags and split tags,
 *   and between combined Debt tags and current/noncurrent components.
 * - Preserves exact source XBRL concept tags and provenance for every extracted field.
 */

import type { CashBasis, RawValuationInputs } from './types';

export const SEC_COMPANYFACTS_USER_AGENT = 'PreMarketPrice valuation-audit@premarketprice.com';

export interface SecFactEntry {
  start?: string;
  end: string;
  val: number;
  accn?: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
  frame?: string;
}

export interface SecConceptFacts {
  label?: string;
  description?: string;
  units: Record<string, SecFactEntry[]>;
}

export interface SecCompanyFactsJson {
  cik?: number | string;
  entityName?: string;
  facts?: {
    'us-gaap'?: Record<string, SecConceptFacts>;
    'ifrs-full'?: Record<string, SecConceptFacts>;
    dei?: Record<string, SecConceptFacts>;
    [taxonomy: string]: Record<string, SecConceptFacts> | undefined;
  };
}

export interface ExtractedFieldProvenance {
  value: number | null;
  currency: string | null;
  concept: string | null;
  endDate: string | null;
  form: string | null;
  note?: string | undefined;
}

export interface SecFcffExtractionResult {
  symbol: string;
  entityName: string | null;
  taxonomy: 'us-gaap' | 'ifrs-full' | 'unknown';
  statementsCurrency: string | null;
  periodEndDate: string | null;
  priorPeriodEndDate: string | null;
  fiscalYear: number | null;

  // Income Statement
  ebit: ExtractedFieldProvenance;
  incomeTaxExpense: ExtractedFieldProvenance;
  pretaxIncome: ExtractedFieldProvenance;
  reportedEffectiveTaxRate: ExtractedFieldProvenance;

  // Cash Flow Statement
  depreciationAndAmortization: ExtractedFieldProvenance;
  capEx: ExtractedFieldProvenance;

  // Balance Sheet (Current FY)
  cashAndEquivalents: ExtractedFieldProvenance;
  marketableSecurities: ExtractedFieldProvenance;
  combinedCashAndSecurities: ExtractedFieldProvenance;
  cashBasis: CashBasis;
  currentAssets: ExtractedFieldProvenance;
  currentLiabilities: ExtractedFieldProvenance;
  shortTermDebt: ExtractedFieldProvenance;
  totalDebt: ExtractedFieldProvenance;

  // Balance Sheet (Prior FY — required for Balance-Sheet ΔNWC)
  priorCurrentAssets: ExtractedFieldProvenance;
  priorCashAndMarketableSecurities: ExtractedFieldProvenance;
  priorCurrentLiabilities: ExtractedFieldProvenance;
  priorShortTermDebt: ExtractedFieldProvenance;

  // Shares (explicitly separated by basis)
  periodEndShares: ExtractedFieldProvenance;
  weightedAvgDilutedShares: ExtractedFieldProvenance;
}

const ANNUAL_FORMS = new Set(['10-K', '20-F', '40-F', '10-K/A', '20-F/A']);
const NON_MONETARY_UNITS = new Set(['shares', 'pure', 'USD/shares', 'EUR/shares', 'CAD/shares']);

function emptyField(note?: string): ExtractedFieldProvenance {
  return {
    value: null,
    currency: null,
    concept: null,
    endDate: null,
    form: null,
    ...(note ? { note } : {}),
  };
}

function daysBetween(start: string, end: string): number {
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return -1;
  return Math.round((e - s) / 86_400_000);
}

function isAnnualDuration(entry: SecFactEntry): boolean {
  if (!entry.start || !entry.end) return false;
  const days = daysBetween(entry.start, entry.end);
  return days >= 300 && days <= 400;
}

function isAnnualForm(entry: SecFactEntry): boolean {
  return Boolean(entry.form && ANNUAL_FORMS.has(entry.form));
}

function pickMonetaryUnit(
  units: Record<string, SecFactEntry[]>,
  preferredCurrency?: string | null,
): { currency: string; rows: SecFactEntry[] } | null {
  if (preferredCurrency && Array.isArray(units[preferredCurrency])) {
    return { currency: preferredCurrency, rows: units[preferredCurrency]! };
  }
  for (const [unitKey, rows] of Object.entries(units)) {
    if (NON_MONETARY_UNITS.has(unitKey) || unitKey.includes('/')) continue;
    if (/^[A-Z]{3}$/.test(unitKey) && Array.isArray(rows) && rows.length > 0) {
      return { currency: unitKey, rows };
    }
  }
  return null;
}

/**
 * Pick the most recently filed annual flow entry for a given concept (optionally
 * pinned to a specific target `endDate`, within ±7 days tolerance for 52/53-week FYs).
 */
function findFlowFact(
  taxonomyFacts: Record<string, SecConceptFacts>,
  taxonomyName: string,
  concepts: readonly string[],
  options: { targetEndDate?: string | null; preferredCurrency?: string | null; unitOverride?: string },
): ExtractedFieldProvenance {
  for (const concept of concepts) {
    const meta = taxonomyFacts[concept];
    if (!meta?.units) continue;

    const unitPick = options.unitOverride
      ? (meta.units[options.unitOverride] ? { currency: options.unitOverride, rows: meta.units[options.unitOverride]! } : null)
      : pickMonetaryUnit(meta.units, options.preferredCurrency);
    if (!unitPick) continue;

    const candidates = unitPick.rows.filter((r) => {
      if (!Number.isFinite(r.val)) return false;
      if (!isAnnualForm(r) || !isAnnualDuration(r)) return false;
      if (options.targetEndDate) {
        const diff = Math.abs(daysBetween(options.targetEndDate, r.end));
        if (diff > 7) return false;
      }
      return true;
    });

    if (candidates.length === 0) continue;

    candidates.sort((a, b) => {
      const endCmp = a.end.localeCompare(b.end);
      if (endCmp !== 0) return endCmp;
      return (a.filed ?? '').localeCompare(b.filed ?? '');
    });
    const best = candidates[candidates.length - 1]!;
    return {
      value: best.val,
      currency: unitPick.currency,
      concept: `${taxonomyName}:${concept}`,
      endDate: best.end,
      form: best.form ?? null,
    };
  }
  return emptyField();
}

/**
 * Pick the most recently filed balance-sheet instant entry for a given concept,
 * matched to `targetEndDate` (within ±7 days tolerance).
 */
function findInstantFact(
  taxonomyFacts: Record<string, SecConceptFacts>,
  taxonomyName: string,
  concepts: readonly string[],
  options: { targetEndDate: string; preferredCurrency?: string | null; unitOverride?: string; maxDayDelta?: number },
): ExtractedFieldProvenance {
  const maxDelta = options.maxDayDelta ?? 7;

  for (const concept of concepts) {
    const meta = taxonomyFacts[concept];
    if (!meta?.units) continue;

    const unitPick = options.unitOverride
      ? (meta.units[options.unitOverride] ? { currency: options.unitOverride, rows: meta.units[options.unitOverride]! } : null)
      : pickMonetaryUnit(meta.units, options.preferredCurrency);
    if (!unitPick) continue;

    const candidates = unitPick.rows.filter((r) => {
      if (!Number.isFinite(r.val)) return false;
      if (r.start) return false; // instant facts have no start date
      if (!isAnnualForm(r)) return false;
      const diff = Math.abs(daysBetween(options.targetEndDate, r.end));
      return diff <= maxDelta;
    });

    if (candidates.length === 0) continue;

    candidates.sort((a, b) => {
      const dA = Math.abs(daysBetween(options.targetEndDate, a.end));
      const dB = Math.abs(daysBetween(options.targetEndDate, b.end));
      if (dA !== dB) return dB - dA; // closer date wins
      return (a.filed ?? '').localeCompare(b.filed ?? '');
    });
    const best = candidates[candidates.length - 1]!;
    return {
      value: best.val,
      currency: unitPick.currency,
      concept: `${taxonomyName}:${concept}`,
      endDate: best.end,
      form: best.form ?? null,
    };
  }
  return emptyField();
}

/** Find the prior FY end date (~330–400 days before `currentEndDate`) from annual Operating Income or AssetsCurrent facts. */
function findPriorFyEndDate(
  taxonomyFacts: Record<string, SecConceptFacts>,
  currentEndDate: string,
  currency: string,
): string | null {
  const probeConcepts = [
    'OperatingIncomeLoss',
    'ProfitLossFromOperatingActivities',
    'AssetsCurrent',
    'CurrentAssets',
  ];
  const candidateDates: string[] = [];

  for (const concept of probeConcepts) {
    const rows = taxonomyFacts[concept]?.units?.[currency];
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      if (!isAnnualForm(r) || !r.end) continue;
      const delta = daysBetween(r.end, currentEndDate);
      if (delta >= 330 && delta <= 400) {
        candidateDates.push(r.end);
      }
    }
    if (candidateDates.length > 0) break;
  }

  if (candidateDates.length === 0) return null;
  candidateDates.sort();
  return candidateDates[candidateDates.length - 1]!;
}

function extractCashAtDate(
  taxonomyFacts: Record<string, SecConceptFacts>,
  taxonomyName: string,
  targetEndDate: string,
  currency: string,
  currentAssetsValue?: number | null,
): {
  cashOnly: ExtractedFieldProvenance;
  marketableSecurities: ExtractedFieldProvenance;
  combined: ExtractedFieldProvenance;
  cashBasis: CashBasis;
} {
  const combined = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    [
      'CashCashEquivalentsAndShortTermInvestments',
      'CashCashEquivalentsAndMarketableSecuritiesCurrent',
      'CashCashEquivalentsAndMarketableSecurities',
      'CashAndShortTermInvestments',
    ],
    { targetEndDate, preferredCurrency: currency },
  );

  const cashOnly = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    [
      'CashAndCashEquivalentsAtCarryingValue',
      'CashAndCashEquivalents',
      'Cash',
      'CashEquivalentsAtCarryingValue',
    ],
    { targetEndDate, preferredCurrency: currency },
  );

  let marketableSecurities = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    [
      'MarketableSecuritiesCurrent',
      'ShortTermInvestments',
      'AvailableForSaleSecuritiesDebtSecuritiesCurrent',
      'DebtSecuritiesAvailableForSaleCurrent',
      'AvailableForSaleSecuritiesCurrent',
      'ShorttermDepositsNotClassifiedAsCashEquivalents',
    ],
    { targetEndDate, preferredCurrency: currency },
  );

  // Guarded fallback for filers (e.g. NVDA FY26) that tag current AFS marketable
  // debt securities under `AvailableForSaleSecuritiesDebtSecurities` without a
  // `Current` suffix: accept ONLY when Cash + AFS + known current operating items
  // strictly fit inside `AssetsCurrent` (never pulls in noncurrent portfolios).
  if (
    combined.value === null &&
    marketableSecurities.value === null &&
    cashOnly.value !== null &&
    currentAssetsValue != null &&
    currentAssetsValue > 0
  ) {
    const afsDebt = findInstantFact(
      taxonomyFacts,
      taxonomyName,
      ['AvailableForSaleSecuritiesDebtSecurities'],
      { targetEndDate, preferredCurrency: currency },
    );
    if (afsDebt.value !== null && afsDebt.value > 0) {
      const ar = findInstantFact(taxonomyFacts, taxonomyName, ['AccountsReceivableNetCurrent'], {
        targetEndDate,
        preferredCurrency: currency,
      });
      const inv = findInstantFact(taxonomyFacts, taxonomyName, ['InventoryNet'], {
        targetEndDate,
        preferredCurrency: currency,
      });
      const prep = findInstantFact(
        taxonomyFacts,
        taxonomyName,
        ['PrepaidExpenseAndOtherAssetsCurrent', 'OtherAssetsCurrent'],
        { targetEndDate, preferredCurrency: currency },
      );
      const knownSum =
        cashOnly.value + afsDebt.value + (ar.value ?? 0) + (inv.value ?? 0) + (prep.value ?? 0);
      // Also require AFS to be a meaningful liquidity holding (>10% of current assets)
      // and strictly fit within AssetsCurrent alongside AR + Inventory + Prepaid.
      if (knownSum <= currentAssetsValue * 1.005 && afsDebt.value / currentAssetsValue >= 0.1) {
        marketableSecurities = {
          ...afsDebt,
          note: 'Accepted via AssetsCurrent balance-sheet fit invariant (Cash + AFS + AR + Inv + Prepaid <= AssetsCurrent)',
        };
      }
    }
  }

  if (combined.value !== null) {
    return {
      cashOnly,
      marketableSecurities,
      combined,
      cashBasis: 'combined_cash_and_securities',
    };
  }

  if (cashOnly.value !== null && marketableSecurities.value !== null) {
    return {
      cashOnly,
      marketableSecurities,
      combined: {
        value: cashOnly.value + marketableSecurities.value,
        currency,
        concept: `${cashOnly.concept} + ${marketableSecurities.concept}`,
        endDate: cashOnly.endDate,
        form: cashOnly.form,
        note: 'Sum of disjoint Cash & Cash Equivalents + Current Marketable Securities',
      },
      cashBasis: 'split_cash_and_securities',
    };
  }

  return {
    cashOnly,
    marketableSecurities,
    combined: cashOnly.value !== null ? { ...cashOnly, note: 'Standalone Cash & Cash Equivalents (no separate current marketable securities tag)' } : emptyField(),
    cashBasis: 'cash_only',
  };
}

function extractShortTermDebtAtDate(
  taxonomyFacts: Record<string, SecConceptFacts>,
  taxonomyName: string,
  targetEndDate: string,
  currency: string,
  hasClassifiedBalanceSheet: boolean,
): ExtractedFieldProvenance {
  // Prefer combined current debt subtotal to avoid double-counting components
  const combinedSt = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['DebtCurrent', 'ShortTermDebtAndCurrentPortionOfLongTermDebt', 'CurrentBorrowings'],
    { targetEndDate, preferredCurrency: currency },
  );
  if (combinedSt.value !== null) return combinedSt;

  // Otherwise sum disjoint current debt components
  const ltCurrent = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['LongTermDebtCurrent', 'LongTermDebtAndCapitalLeaseObligationsCurrent', 'CurrentPortionOfLongtermBorrowings'],
    { targetEndDate, preferredCurrency: currency },
  );
  const stBorrow = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['ShortTermBorrowings'],
    { targetEndDate, preferredCurrency: currency },
  );
  const cp = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['CommercialPaper'],
    { targetEndDate, preferredCurrency: currency },
  );
  const finLeaseCurrent = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['FinanceLeaseLiabilityCurrent'],
    { targetEndDate, preferredCurrency: currency },
  );

  const parts = [ltCurrent, stBorrow, cp, finLeaseCurrent].filter((p) => p.value !== null);
  if (parts.length > 0) {
    const total = parts.reduce((sum, p) => sum + (p.value ?? 0), 0);
    return {
      value: total,
      currency,
      concept: parts.map((p) => p.concept).join(' + '),
      endDate: parts[0]!.endDate,
      form: parts[0]!.form,
    };
  }

  // Only treat as explicit 0 if the filer reported a complete classified balance sheet
  // (CurrentAssets + CurrentLiabilities) with noncurrent debt and zero current debt line items.
  if (hasClassifiedBalanceSheet) {
    return {
      value: 0,
      currency,
      concept: null,
      endDate: targetEndDate,
      form: null,
      note: 'No current debt line item reported on classified balance sheet (treated as 0 short-term debt)',
    };
  }

  return emptyField('Short-term debt unavailable');
}

function extractTotalDebtAtDate(
  taxonomyFacts: Record<string, SecConceptFacts>,
  taxonomyName: string,
  targetEndDate: string,
  currency: string,
  shortTermDebt: ExtractedFieldProvenance,
): ExtractedFieldProvenance {
  const ltNoncurrent = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    [
      'LongTermDebtNoncurrent',
      'UnsecuredLongTermDebt',
      'LongTermNotesPayable',
      'LongTermDebtAndCapitalLeaseObligations',
      'NoncurrentPortionOfNoncurrentBorrowings',
    ],
    { targetEndDate, preferredCurrency: currency },
  );
  const finLeaseNoncurrent = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['FinanceLeaseLiabilityNoncurrent'],
    { targetEndDate, preferredCurrency: currency },
  );

  // Check if combined LongTermDebt tag already equals ST + LT noncurrent
  const combinedLt = findInstantFact(
    taxonomyFacts,
    taxonomyName,
    ['LongTermDebt', 'DebtAndCapitalLeaseObligations'],
    { targetEndDate, preferredCurrency: currency },
  );

  if (ltNoncurrent.value !== null) {
    const stVal = shortTermDebt.value ?? 0;
    const baseDebt = ltNoncurrent.value + stVal;
    // Only add FinanceLeaseLiabilityNoncurrent if not already using LongTermDebtAndCapitalLeaseObligations
    const includesCapLease = ltNoncurrent.concept?.includes('CapitalLeaseObligations') ?? false;
    const leaseAddon = !includesCapLease && finLeaseNoncurrent.value !== null ? finLeaseNoncurrent.value : 0;
    const total = baseDebt + leaseAddon;
    const concepts = [
      shortTermDebt.concept,
      ltNoncurrent.concept,
      leaseAddon > 0 ? finLeaseNoncurrent.concept : null,
    ].filter(Boolean);
    return {
      value: total,
      currency,
      concept: concepts.join(' + '),
      endDate: ltNoncurrent.endDate,
      form: ltNoncurrent.form,
      note: combinedLt.value !== null
        ? `Component sum (ST debt + LT noncurrent${leaseAddon > 0 ? ' + noncurrent finance leases' : ''}); filing LongTermDebt=${combinedLt.value}`
        : undefined,
    };
  }

  if (combinedLt.value !== null) {
    return combinedLt;
  }

  if (shortTermDebt.value !== null && shortTermDebt.concept !== null) {
    return shortTermDebt;
  }

  return emptyField('Total Debt unavailable in SEC companyfacts');
}

/**
 * Pure, deterministic parser extracting latest completed FY FCFF & EV inputs
 * from an SEC EDGAR `companyfacts` JSON document.
 */
export function extractSecCompanyFactsForFcff(
  symbol: string,
  doc: SecCompanyFactsJson,
): SecFcffExtractionResult {
  const facts = doc.facts ?? {};
  const hasUsGaap = Boolean(facts['us-gaap'] && Object.keys(facts['us-gaap']).length > 0);
  const hasIfrs = Boolean(facts['ifrs-full'] && Object.keys(facts['ifrs-full']).length > 0);
  const taxonomy: 'us-gaap' | 'ifrs-full' | 'unknown' = hasUsGaap
    ? 'us-gaap'
    : hasIfrs
      ? 'ifrs-full'
      : 'unknown';

  const taxFacts = (taxonomy !== 'unknown' ? facts[taxonomy] : undefined) ?? {};
  const deiFacts = facts.dei ?? {};

  // 1. Anchor on the newest annual FY end date across EBIT and Revenue (prevents stale
  //    anchor when a filer stops tagging us-gaap:OperatingIncomeLoss in newer 10-Ks, e.g. KLAC).
  const directEbitLatest = findFlowFact(
    taxFacts,
    taxonomy,
    ['OperatingIncomeLoss', 'ProfitLossFromOperatingActivities'],
    {},
  );
  const latestRevenue = findFlowFact(
    taxFacts,
    taxonomy,
    [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'Revenues',
      'SalesRevenueNet',
      'RevenueFromContractWithCustomerIncludingAssessedTax',
    ],
    {},
  );

  let periodEndDate = directEbitLatest.endDate;
  let statementsCurrency = directEbitLatest.currency;
  if (
    latestRevenue.endDate &&
    (!periodEndDate || latestRevenue.endDate > periodEndDate)
  ) {
    periodEndDate = latestRevenue.endDate;
    statementsCurrency = latestRevenue.currency ?? statementsCurrency;
  }

  let ebit =
    periodEndDate && directEbitLatest.endDate === periodEndDate
      ? directEbitLatest
      : periodEndDate
        ? findFlowFact(
            taxFacts,
            taxonomy,
            ['OperatingIncomeLoss', 'ProfitLossFromOperatingActivities'],
            { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
          )
        : directEbitLatest;

  // Derived GAAP EBIT fallback ONLY when direct OperatingIncomeLoss is absent for
  // the latest FY: Revenue - CostOfRevenue - R&D - SG&A (e.g. KLAC FY26).
  if (ebit.value === null && periodEndDate && statementsCurrency) {
    const rev = findFlowFact(
      taxFacts,
      taxonomy,
      [
        'RevenueFromContractWithCustomerExcludingAssessedTax',
        'Revenues',
        'SalesRevenueNet',
      ],
      { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
    );
    const cogs = findFlowFact(
      taxFacts,
      taxonomy,
      ['CostOfRevenue', 'CostOfGoodsAndServicesSold'],
      { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
    );
    const rd = findFlowFact(taxFacts, taxonomy, ['ResearchAndDevelopmentExpense'], {
      targetEndDate: periodEndDate,
      preferredCurrency: statementsCurrency,
    });
    const sga = findFlowFact(
      taxFacts,
      taxonomy,
      ['SellingGeneralAndAdministrativeExpense'],
      { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
    );
    if (rev.value !== null && cogs.value !== null && rd.value !== null && sga.value !== null) {
      ebit = {
        value: rev.value - cogs.value - rd.value - sga.value,
        currency: statementsCurrency,
        concept: `${rev.concept} - ${cogs.concept} - ${rd.concept} - ${sga.concept}`,
        endDate: periodEndDate,
        form: rev.form,
        note: 'Derived GAAP Operating Income (OperatingIncomeLoss tag absent in latest 10-K)',
      };
    }
  }

  const fiscalYear = periodEndDate ? Number.parseInt(periodEndDate.slice(0, 4), 10) : null;

  if (!periodEndDate || !statementsCurrency) {
    return {
      symbol: symbol.toUpperCase(),
      entityName: doc.entityName ?? null,
      taxonomy,
      statementsCurrency,
      periodEndDate,
      priorPeriodEndDate: null,
      fiscalYear,
      ebit,
      incomeTaxExpense: emptyField(),
      pretaxIncome: emptyField(),
      reportedEffectiveTaxRate: emptyField(),
      depreciationAndAmortization: emptyField(),
      capEx: emptyField(),
      cashAndEquivalents: emptyField(),
      marketableSecurities: emptyField(),
      combinedCashAndSecurities: emptyField(),
      cashBasis: 'cash_only',
      currentAssets: emptyField(),
      currentLiabilities: emptyField(),
      shortTermDebt: emptyField(),
      totalDebt: emptyField(),
      priorCurrentAssets: emptyField(),
      priorCashAndMarketableSecurities: emptyField(),
      priorCurrentLiabilities: emptyField(),
      priorShortTermDebt: emptyField(),
      periodEndShares: emptyField(),
      weightedAvgDilutedShares: emptyField(),
    };
  }

  // 2. Tax components (same FY period)
  const incomeTaxExpense = findFlowFact(
    taxFacts,
    taxonomy,
    ['IncomeTaxExpenseBenefit', 'IncomeTaxExpenseContinuingOperations'],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );
  const pretaxIncome = findFlowFact(
    taxFacts,
    taxonomy,
    [
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
      'ProfitLossBeforeTax',
    ],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );
  const reportedEffectiveTaxRate = findFlowFact(
    taxFacts,
    taxonomy,
    ['EffectiveIncomeTaxRateContinuingOperations'],
    { targetEndDate: periodEndDate, unitOverride: 'pure' },
  );

  // 3. D&A (prefer combined tag; fall back to Depreciation + AmortizationOfIntangibleAssets without double-counting)
  let depreciationAndAmortization = findFlowFact(
    taxFacts,
    taxonomy,
    [
      'DepreciationDepletionAndAmortization',
      'DepreciationAndAmortization',
      'DepreciationAmortizationAndAccretionNet',
      'DepreciationAndAmortisationExpense',
      'AdjustmentsForDepreciationAndAmortisationExpense',
    ],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );

  if (depreciationAndAmortization.value === null) {
    const dep = findFlowFact(taxFacts, taxonomy, ['Depreciation', 'DepreciationExpense'], {
      targetEndDate: periodEndDate,
      preferredCurrency: statementsCurrency,
    });
    const amort = findFlowFact(
      taxFacts,
      taxonomy,
      ['AmortizationOfIntangibleAssets', 'AmortisationIntangibleAssetsOtherThanGoodwill'],
      { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
    );

    if (dep.value !== null && amort.value !== null) {
      depreciationAndAmortization = {
        value: dep.value + amort.value,
        currency: statementsCurrency,
        concept: `${dep.concept} + ${amort.concept}`,
        endDate: dep.endDate,
        form: dep.form,
        note: 'Combined D&A tag absent; summed Depreciation + AmortizationOfIntangibleAssets',
      };
    } else if (dep.value !== null) {
      depreciationAndAmortization = {
        ...dep,
        note: 'Combined D&A and intangible amortization tags absent; using us-gaap:Depreciation',
      };
    }
  }

  // 4. CapEx (SEC PaymentsToAcquire* tags are reported as positive cash outflow magnitudes)
  const capEx = findFlowFact(
    taxFacts,
    taxonomy,
    [
      'PaymentsToAcquirePropertyPlantAndEquipment',
      'PaymentsToAcquireProductiveAssets',
      'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
    ],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );

  // 5. Current FY Balance Sheet
  const currentAssets = findInstantFact(
    taxFacts,
    taxonomy,
    ['AssetsCurrent', 'CurrentAssets'],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );
  const currentLiabilities = findInstantFact(
    taxFacts,
    taxonomy,
    ['LiabilitiesCurrent', 'CurrentLiabilities'],
    { targetEndDate: periodEndDate, preferredCurrency: statementsCurrency },
  );
  const hasClassifiedBs = currentAssets.value !== null && currentLiabilities.value !== null;

  const cashNow = extractCashAtDate(
    taxFacts,
    taxonomy,
    periodEndDate,
    statementsCurrency,
    currentAssets.value,
  );
  const shortTermDebt = extractShortTermDebtAtDate(
    taxFacts,
    taxonomy,
    periodEndDate,
    statementsCurrency,
    hasClassifiedBs,
  );
  const totalDebt = extractTotalDebtAtDate(
    taxFacts,
    taxonomy,
    periodEndDate,
    statementsCurrency,
    shortTermDebt,
  );

  // 6. Prior FY Balance Sheet (for exact Balance-Sheet ΔNWC = NWC_t - NWC_{t-1})
  const priorPeriodEndDate = findPriorFyEndDate(taxFacts, periodEndDate, statementsCurrency);
  let priorCurrentAssets = emptyField();
  let priorCashAndMarketableSecurities = emptyField();
  let priorCurrentLiabilities = emptyField();
  let priorShortTermDebt = emptyField();

  if (priorPeriodEndDate) {
    priorCurrentAssets = findInstantFact(
      taxFacts,
      taxonomy,
      ['AssetsCurrent', 'CurrentAssets'],
      { targetEndDate: priorPeriodEndDate, preferredCurrency: statementsCurrency },
    );
    priorCurrentLiabilities = findInstantFact(
      taxFacts,
      taxonomy,
      ['LiabilitiesCurrent', 'CurrentLiabilities'],
      { targetEndDate: priorPeriodEndDate, preferredCurrency: statementsCurrency },
    );
    const priorClassified = priorCurrentAssets.value !== null && priorCurrentLiabilities.value !== null;
    priorCashAndMarketableSecurities = extractCashAtDate(
      taxFacts,
      taxonomy,
      priorPeriodEndDate,
      statementsCurrency,
      priorCurrentAssets.value,
    ).combined;
    priorShortTermDebt = extractShortTermDebtAtDate(
      taxFacts,
      taxonomy,
      priorPeriodEndDate,
      statementsCurrency,
      priorClassified,
    );
  }

  // 7. Shares (strictly separated: period-end vs weighted-average diluted)
  const periodEndShares =
    findInstantFact(taxFacts, taxonomy, ['CommonStockSharesOutstanding'], {
      targetEndDate: periodEndDate,
      unitOverride: 'shares',
    }).value !== null
      ? findInstantFact(taxFacts, taxonomy, ['CommonStockSharesOutstanding'], {
          targetEndDate: periodEndDate,
          unitOverride: 'shares',
        })
      : findInstantFact(deiFacts, 'dei', ['EntityCommonStockSharesOutstanding'], {
          targetEndDate: periodEndDate,
          unitOverride: 'shares',
          maxDayDelta: 45,
        });

  const weightedAvgDilutedShares = findFlowFact(
    taxFacts,
    taxonomy,
    ['WeightedAverageNumberOfDilutedSharesOutstanding'],
    { targetEndDate: periodEndDate, unitOverride: 'shares' },
  );

  return {
    symbol: symbol.toUpperCase(),
    entityName: doc.entityName ?? null,
    taxonomy,
    statementsCurrency,
    periodEndDate,
    priorPeriodEndDate,
    fiscalYear,
    ebit,
    incomeTaxExpense,
    pretaxIncome,
    reportedEffectiveTaxRate,
    depreciationAndAmortization,
    capEx,
    cashAndEquivalents: cashNow.cashOnly,
    marketableSecurities: cashNow.marketableSecurities,
    combinedCashAndSecurities: cashNow.combined,
    cashBasis: cashNow.cashBasis,
    currentAssets,
    currentLiabilities,
    shortTermDebt,
    totalDebt,
    priorCurrentAssets,
    priorCashAndMarketableSecurities,
    priorCurrentLiabilities,
    priorShortTermDebt,
    periodEndShares,
    weightedAvgDilutedShares,
  };
}

/**
 * Convert an extracted SEC `companyfacts` FY snapshot + market data into
 * `RawValuationInputs` ready for `runFcffValuation`.
 *
 * Notice: NEVER fakes currency alignment. If SEC statements are in EUR (e.g. ASML)
 * and market data is in USD, `statementsCurrency: 'EUR'` vs `marketDataCurrency: 'USD'`
 * flows directly into `normalizeValuationInputs`, triggering `currency_mismatch`.
 */
export function buildRawInputsFromSecExtraction(params: {
  sec: SecFcffExtractionResult;
  marketCap: number | null | undefined;
  marketCapUnit?: 'units' | 'billions' | undefined;
  currentSharePrice: number | null | undefined;
  marketDataCurrency?: string | undefined;
  sharesOutstandingOverride?: number | null | undefined;
  jurisdiction?: string | null | undefined;
}): RawValuationInputs {
  const { sec } = params;
  const statementsCurrency = sec.statementsCurrency ?? 'UNKNOWN';
  const marketDataCurrency = params.marketDataCurrency ?? 'USD';

  const useCombinedCash = sec.cashBasis === 'combined_cash_and_securities';
  const hasBothNwcSnapshots =
    sec.periodEndDate !== null &&
    sec.priorPeriodEndDate !== null &&
    sec.currentAssets.value !== null &&
    sec.priorCurrentAssets.value !== null;

  return {
    symbol: sec.symbol,
    statementsCurrency,
    marketDataCurrency,
    statementsUnit: 'units',
    marketCapUnit: params.marketCapUnit ?? 'units',
    periodType: 'annual',
    periodEndDate: sec.periodEndDate ?? '',
    ebit: sec.ebit.value,
    ebitPeriodEndDate: sec.ebit.endDate ?? undefined,
    tax: {
      incomeTaxExpense: sec.incomeTaxExpense.value,
      pretaxIncome: sec.pretaxIncome.value,
      reportedEffectiveTaxRate:
        sec.incomeTaxExpense.value === null || sec.pretaxIncome.value === null
          ? sec.reportedEffectiveTaxRate.value
          : undefined,
      jurisdiction: params.jurisdiction,
      sourceLabel:
        sec.incomeTaxExpense.concept && sec.pretaxIncome.concept
          ? `${sec.incomeTaxExpense.concept} / ${sec.pretaxIncome.concept}`
          : sec.reportedEffectiveTaxRate.concept ?? undefined,
    },
    depreciationAndAmortization: sec.depreciationAndAmortization.value,
    daPeriodEndDate: sec.depreciationAndAmortization.endDate ?? undefined,
    capEx: sec.capEx.value,
    capExSignConvention: 'positive_outflow',
    capExPeriodEndDate: sec.capEx.endDate ?? undefined,
    deltaNwc: hasBothNwcSnapshots
      ? {
          balanceSheetSnapshots: {
            current: {
              periodEndDate: sec.periodEndDate!,
              currentAssets: sec.currentAssets.value,
              cashAndMarketableSecurities: sec.combinedCashAndSecurities.value,
              currentLiabilities: sec.currentLiabilities.value,
              shortTermDebt: sec.shortTermDebt.value,
            },
            previous: {
              periodEndDate: sec.priorPeriodEndDate!,
              currentAssets: sec.priorCurrentAssets.value,
              cashAndMarketableSecurities: sec.priorCashAndMarketableSecurities.value,
              currentLiabilities: sec.priorCurrentLiabilities.value,
              shortTermDebt: sec.priorShortTermDebt.value,
            },
          },
          sourceLabel: 'SEC companyfacts classified balance sheets (NWC_t - NWC_{t-1})',
        }
      : {
          rawValue: null,
          sourceLabel: 'SEC companyfacts balance sheet snapshots incomplete',
        },
    cashAndEquivalents: useCombinedCash
      ? sec.combinedCashAndSecurities.value
      : sec.cashAndEquivalents.value,
    marketableSecurities: useCombinedCash ? undefined : sec.marketableSecurities.value,
    cashBasis: sec.cashBasis,
    totalDebt: sec.totalDebt.value,
    marketCap: params.marketCap,
    sharesOutstanding:
      params.sharesOutstandingOverride ??
      sec.periodEndShares.value ??
      sec.weightedAvgDilutedShares.value,
    currentSharePrice: params.currentSharePrice,
    provenance: {
      extractor: 'sec_companyfacts_readonly',
      taxonomy: sec.taxonomy,
      ebit: sec.ebit.concept ?? 'missing',
      da: sec.depreciationAndAmortization.concept ?? 'missing',
      capEx: sec.capEx.concept ?? 'missing',
      cash: sec.combinedCashAndSecurities.concept ?? sec.cashAndEquivalents.concept ?? 'missing',
      shortTermDebt: sec.shortTermDebt.concept ?? (sec.shortTermDebt.note ?? 'missing'),
      totalDebt: sec.totalDebt.concept ?? 'missing',
    },
  };
}

/**
 * Read-only HTTP fetcher for SEC EDGAR `companyfacts` JSON.
 */
export async function fetchSecCompanyFacts(
  cik: string,
  userAgent: string = SEC_COMPANYFACTS_USER_AGENT,
): Promise<SecCompanyFactsJson> {
  const padded = cik.replace(/^0+/, '').padStart(10, '0');
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${padded}.json`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': userAgent,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`SEC companyfacts HTTP ${res.status} for CIK ${padded}`);
  }
  return (await res.json()) as SecCompanyFactsJson;
}
