import {
    DUAL_CLASS_EQUIVALENCE,
    normalizeDualClassShareCount,
    type ShareCountBasis,
} from '@/lib/analysis/shareClassNormalization';

/**
 * Finnhub XBRL extraction module.
 * Extracts and normalizes financial statement metrics from Finnhub report objects.
 */

export const isValidValue = (v: any): boolean =>
    v !== undefined && v !== null && v !== 'N/A' && v !== '' && !Number.isNaN(v);

export function extract(report: any, section: string, concepts: string[]): number | null {
    if (!report || typeof report !== 'object') return null;
    const list = report[section] || [];
    if (!Array.isArray(list)) return null;

    for (const concept of concepts) {
        const found = list.find((item: any) => item && item.concept === concept);
        if (found && isValidValue(found.value)) return Number(found.value);
        const shortConcept = concept.replace(/^(us-gaap_|dei_)/, '');
        const foundShort = list.find((item: any) => item && item.concept === shortConcept);
        if (foundShort && isValidValue(foundShort.value)) return Number(foundShort.value);
        const foundGaap = list.find((item: any) => item && item.concept === `us-gaap_${shortConcept}`);
        if (foundGaap && isValidValue(foundGaap.value)) return Number(foundGaap.value);
        const foundDei = list.find((item: any) => item && item.concept === `dei_${shortConcept}`);
        if (foundDei && isValidValue(foundDei.value)) return Number(foundDei.value);
    }
    return null;
}

export function extractByConceptSuffix(report: any, section: string, suffixes: string[]): number | null {
    if (!report || typeof report !== 'object') return null;
    const list = report[section] || [];
    if (!Array.isArray(list)) return null;

    for (const suffix of suffixes) {
        const cleanSuffix = suffix.replace(/^(us-gaap_|dei_)/, '');
        const found = list.find((item: any) => {
            if (!item || !isValidValue(item.value)) return false;
            const c = item.concept;
            return typeof c === 'string' && (c === cleanSuffix || c.endsWith(`_${cleanSuffix}`) || c.endsWith(cleanSuffix));
        });
        if (found) return Number(found.value);
    }
    return null;
}

export function extractSum(report: any, section: string, concepts: string[]): number | null {
    if (!report || typeof report !== 'object') return null;
    const list = report[section] || [];
    if (!Array.isArray(list)) return null;

    let sum = 0;
    let found = false;
    const seenConcepts = new Set<string>();
    const seenItems = new Set<any>();

    for (const concept of concepts) {
        const shortConcept = concept.replace(/^(us-gaap_|dei_)/, '');
        if (seenConcepts.has(shortConcept)) continue;

        const item =
            list.find((i: any) => i && i.concept === concept) ??
            list.find((i: any) => i && i.concept === shortConcept) ??
            list.find((i: any) => i && i.concept === `us-gaap_${shortConcept}`) ??
            list.find((i: any) => i && i.concept === `dei_${shortConcept}`);

        if (item && !seenItems.has(item) && isValidValue(item.value)) {
            seenConcepts.add(shortConcept);
            seenItems.add(item);
            sum += Number(item.value);
            found = true;
        }
    }
    return found ? sum : null;
}

/**
 * Guard Balance Sheet accounting invariant: cash & short-term investments
 * are a subset of current assets (and total assets), so they can never exceed them.
 */
export function sanitizeCashAndEquivalents(
    cash: number | null | undefined,
    currentAssets: number | null | undefined,
    totalAssets?: number | null | undefined,
): number | null {
    if (cash == null || !Number.isFinite(cash)) return null;
    let out = cash;
    if (currentAssets != null && Number.isFinite(currentAssets) && currentAssets > 0 && out > currentAssets) {
        out = currentAssets;
    }
    if (totalAssets != null && Number.isFinite(totalAssets) && totalAssets > 0 && out > totalAssets) {
        out = totalAssets;
    }
    return out;
}

const NON_CURRENT_OR_EXCLUDED_CASH_RE =
    /noncurrent|non[- ]?current|long[- ]?term|non[- ]?marketable|nonmarketable|restricted|collateral|pledged|receivable|inventory|inventories|prepaid|tax|derivative|hedg|contract|deferred|other\s+current|total\s+current|goodwill|intangible|property|lease/i;

const EXTENSION_MARKETABLE_SEC_RE =
    /marketable\s*(debt|equity)?\s*securit|short[- ]?term\s*invest|debt\s*securit.*available\s*for\s*sale|available\s*for\s*sale.*securit|time\s*deposit/i;

/**
 * Extract Cash & Current Marketable Securities from a Balance Sheet (`report.bs`)
 * with strict accounting boundaries:
 *
 * - Tier 1: Combined Cash + Marketable Securities / Short-Term Investments tag (returns immediately).
 * - Tier 2: Unified standalone Cash & Cash Equivalents (prevents Tier 2/3 bug where small
 *           ShortTermInvestments caused restricted/combined cash fallback to be skipped, e.g. SBUX).
 * - Tier 3a: Combined Current Marketable Securities / ST Investments subtotal (prevents double counting).
 * - Tier 3b: Mutually exclusive Current Debt Securities + Current Equity Securities (e.g. NVDA Q3 FY27).
 *            Ambiguous tags without "Current" in their XBRL name (`EquitySecuritiesFvNi`) are ONLY
 *            accepted when positioned strictly above `us-gaap_AssetsCurrent`.
 * - Tier 3c: Safe company-extension fallback (e.g. `klac_DebtSecuritiesAvailableForSaleAndEquitySecuritiesFairValue`)
 *            ONLY when Tier 3a & 3b are absent AND positioned strictly above `us-gaap_AssetsCurrent`.
 * - Tier 4: Enforces `cashAndEquivalents <= currentAssets` (and `<= totalAssets`). Never includes Noncurrent.
 */
export function extractCashAndMarketableSecurities(
    report: any,
    currentAssets: number | null,
    totalAssets?: number | null,
): number | null {
    if (!report || typeof report !== 'object') return null;
    const bs: any[] = Array.isArray(report.bs) ? report.bs : [];
    if (bs.length === 0) return null;

    // Tier 1: Combined cash + marketable securities / short-term investments tag.
    const combinedCashAndSt = extract(report, 'bs', [
        'us-gaap_CashCashEquivalentsAndMarketableSecuritiesCurrent',
        'us-gaap_CashCashEquivalentsAndMarketableSecurities',
        'us-gaap_CashCashEquivalentsAndShortTermInvestments',
        'us-gaap_CashAndShortTermInvestments',
    ]);
    if (combinedCashAndSt !== null && Number.isFinite(combinedCashAndSt) && combinedCashAndSt >= 0) {
        return sanitizeCashAndEquivalents(combinedCashAndSt, currentAssets, totalAssets);
    }

    // Locate the Current Assets boundary on classified balance sheets.
    const assetsCurrentIdx = bs.findIndex((item: any) => {
        const c = typeof item?.concept === 'string' ? item.concept : '';
        return c === 'us-gaap_AssetsCurrent' || c === 'AssetsCurrent';
    });
    const hasCurrentSection = assetsCurrentIdx > 0;

    // Tier 2: Unified standalone Cash & Cash Equivalents (checked BEFORE ST investments).
    const cashOnly = extract(report, 'bs', [
        'us-gaap_CashAndCashEquivalentsAtCarryingValue',
        'us-gaap_Cash',
        'us-gaap_CashEquivalentsAtCarryingValue',
        'us-gaap_CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents',
    ]);

    // Tier 3a: Combined Current Marketable Securities / Short-Term Investments subtotal.
    // These tags are explicitly Current/Short-Term by XBRL definition, so they are searched
    // across the full BS array (even if a test or filing orders AssetsCurrent differently).
    // Checking this before 3b prevents double-counting when a filer reports both a combined
    // subtotal and individual debt/equity breakdown tags.
    let stInvestments = extract(report, 'bs', [
        'us-gaap_MarketableSecuritiesCurrent',
        'us-gaap_ShortTermInvestments',
        'us-gaap_OtherShortTermInvestments',
        'us-gaap_AvailableForSaleSecuritiesCurrent',
        'us-gaap_TradingSecuritiesCurrent',
    ]);
    if (stInvestments !== null && (!Number.isFinite(stInvestments) || stInvestments < 0)) {
        stInvestments = null;
    }

    // Tier 3b: Mutually exclusive Current Debt Securities + Current Equity Securities.
    if (stInvestments === null) {
        const currentDebtSec = extract(report, 'bs', [
            'us-gaap_DebtSecuritiesCurrent',
            'us-gaap_AvailableForSaleSecuritiesDebtSecuritiesCurrent',
            'us-gaap_DebtSecuritiesAvailableForSaleCurrent',
            'us-gaap_HeldToMaturitySecuritiesCurrent',
        ]);

        let currentEquitySec = extract(report, 'bs', [
            'us-gaap_EquitySecuritiesFvNiCurrent',
            'us-gaap_MarketableEquitySecuritiesCurrent',
        ]);
        // `us-gaap_EquitySecuritiesFvNi` omits "Current" in its XBRL concept name (e.g. NVDA Q3 FY27).
        // Only accept it when it explicitly appears inside the Current Assets section (above AssetsCurrent)
        // and its label does not indicate non-current / non-marketable holdings.
        if (currentEquitySec === null && hasCurrentSection) {
            const eqItem = bs.slice(0, assetsCurrentIdx).find((item: any) => {
                if (!item || !isValidValue(item.value)) return false;
                const c = typeof item.concept === 'string' ? item.concept : '';
                if (c !== 'us-gaap_EquitySecuritiesFvNi' && c !== 'EquitySecuritiesFvNi') return false;
                const label = typeof item.label === 'string' ? item.label : '';
                return !NON_CURRENT_OR_EXCLUDED_CASH_RE.test(label);
            });
            if (eqItem) {
                const v = Number(eqItem.value);
                if (Number.isFinite(v) && v > 0) currentEquitySec = v;
            }
        }

        const validDebt = currentDebtSec !== null && Number.isFinite(currentDebtSec) && currentDebtSec > 0 ? currentDebtSec : null;
        const validEquity = currentEquitySec !== null && Number.isFinite(currentEquitySec) && currentEquitySec > 0 ? currentEquitySec : null;
        if (validDebt !== null || validEquity !== null) {
            stInvestments = (validDebt ?? 0) + (validEquity ?? 0);
        }
    }

    // Tier 3c: Safe company-extension tag fallback (e.g. `klac_DebtSecuritiesAvailableForSaleAndEquitySecuritiesFairValue`).
    // Only runs when no standard Tier 3a/3b tag matched AND we have an explicit Current Assets boundary.
    if (stInvestments === null && hasCurrentSection) {
        const extItem = bs.slice(0, assetsCurrentIdx).find((item: any) => {
            if (!item || !isValidValue(item.value)) return false;
            const c = typeof item.concept === 'string' ? item.concept : '';
            if (!c || c.startsWith('us-gaap_') || c.startsWith('dei_') || !c.includes('_')) return false;
            const label = typeof item.label === 'string' ? item.label : '';
            if (NON_CURRENT_OR_EXCLUDED_CASH_RE.test(c) || NON_CURRENT_OR_EXCLUDED_CASH_RE.test(label)) {
                return false;
            }
            if (!EXTENSION_MARKETABLE_SEC_RE.test(c) && !EXTENSION_MARKETABLE_SEC_RE.test(label)) {
                return false;
            }
            const v = Number(item.value);
            return Number.isFinite(v) && v > 0;
        });
        if (extItem) {
            stInvestments = Number(extItem.value);
        }
    }

    let cashAndEquivalents: number | null = null;
    if (cashOnly !== null || stInvestments !== null) {
        cashAndEquivalents = (cashOnly ?? 0) + (stInvestments ?? 0);
    }

    // Tier 4: Accounting invariant — cash & short-term investments cannot exceed Current Assets.
    if (
        cashAndEquivalents !== null &&
        currentAssets !== null &&
        currentAssets > 0 &&
        cashAndEquivalents > currentAssets
    ) {
        if (cashOnly !== null && cashOnly >= 0 && cashOnly <= currentAssets) {
            cashAndEquivalents = cashOnly;
        } else {
            cashAndEquivalents = currentAssets;
        }
    }
    return sanitizeCashAndEquivalents(cashAndEquivalents, currentAssets, totalAssets);
}

/**
 * Derive Total Liabilities via the balance-sheet accounting identity
 * (Assets − Stockholders' Equity) when a filer omits the standalone
 * `us-gaap_Liabilities` tag (e.g. AMZN and ~498 SEC filers).
 */
export function deriveEffectiveTotalLiabilities(
    totalLiabilities: number | null | undefined,
    totalAssets: number | null | undefined,
    totalEquity: number | null | undefined,
): number | null {
    if (totalLiabilities != null && Number.isFinite(totalLiabilities) && totalLiabilities > 0) {
        return totalLiabilities;
    }
    if (
        totalAssets != null && Number.isFinite(totalAssets) && totalAssets > 0 &&
        totalEquity != null && Number.isFinite(totalEquity) &&
        totalAssets > totalEquity
    ) {
        return totalAssets - totalEquity;
    }
    return null;
}

export function absOrNull(v: number | null): number | null {
    return v === null || v === undefined || Number.isNaN(v) ? null : Math.abs(v);
}

export type RevenueModel =
    | 'COMMERCIAL'
    | 'BANK_NET_INTEREST'
    | 'BANK_GROSS_MINUS_EXPENSE'
    | 'UNKNOWN';

export type NetIncomeCommonStatus =
    | 'REPORTED_COMMON'
    | 'COMPUTED_FROM_NCI'
    | 'REPORTED_CONSOLIDATED_ONLY'
    | 'NOT_AVAILABLE';

export type BalanceStatus =
    | 'VALID_CONSISTENT'
    | 'DERIVED_LIABILITIES'
    | 'DERIVED_EQUITY'
    | 'DERIVED_ASSETS'
    | 'INCONSISTENT'
    | 'INCOMPLETE';

export type CapexSignTransformation =
    | 'REPORTED_POSITIVE'
    | 'INVERTED_FROM_OUTFLOW'
    | 'NULL';

export interface ExtractedFinancials {
    revenue: number | null;
    revenueModel: RevenueModel;
    netIncome: number | null; // Consolidated group profit/loss
    netIncomeCommon: number | null; // Profit/loss attributable specifically to common shareholders
    noncontrollingInterest: number | null;
    netIncomeCommonStatus: NetIncomeCommonStatus;
    grossProfit: number | null;
    ebit: number | null;
    ebitIsReported: boolean;
    operatingCashFlow: number | null;
    capex: number | null; // Normalized positive expenditure convention for FCF = OCF - Capex
    capexRaw: number | null;
    capexSignTransformation: CapexSignTransformation;
    totalAssets: number | null;
    totalLiabilities: number | null;
    currentAssets: number | null;
    currentLiabilities: number | null;
    retainedEarnings: number | null;
    totalEquity: number | null;
    balanceStatus: BalanceStatus;
    balanceDerived: boolean;
    balanceDiff: number;
    sharesOutstanding: number | null;
    /** Accounting basis of extracted sharesOutstanding (weighted_avg_diluted preferred for EPS). */
    shareCountBasis?: ShareCountBasis | null;
    sbc: number | null;
    interestExpense: number | null;
    interestExpenseAccrual: number | null;
    totalDebt: number | null;
    cashAndEquivalents: number | null;
    netPPE: number | null;
}

export interface ExtractionOptions {
    /** Optional canonical ticker symbol (enables explicit dual-class share normalization, e.g. BRK.B 1:1500). */
    symbol?: string | null;
    trustedShares?: number | null;
    /**
     * Set to true ONLY when caller has verified compatible dates, units, contexts, and dimensions.
     * Raw Finnhub report payloads lack contextRef/dimension metadata, so automatic derivation
     * is disabled by default to strictly preserve reported values and prevent false derivations.
     */
    allowDerivation?: boolean;
}

/**
 * Extracts and normalizes statement data from a Finnhub report object.
 */
export function extractFinancialsFromReport(report: any, options: ExtractionOptions = {}): ExtractedFinancials {
    if (!report || typeof report !== 'object') {
        return {
            revenue: null,
            revenueModel: 'UNKNOWN',
            netIncome: null,
            netIncomeCommon: null,
            noncontrollingInterest: null,
            netIncomeCommonStatus: 'NOT_AVAILABLE',
            grossProfit: null,
            ebit: null,
            ebitIsReported: false,
            operatingCashFlow: null,
            capex: null,
            capexRaw: null,
            capexSignTransformation: 'NULL',
            totalAssets: null,
            totalLiabilities: null,
            currentAssets: null,
            currentLiabilities: null,
            retainedEarnings: null,
            totalEquity: null,
            balanceStatus: 'INCOMPLETE',
            balanceDerived: false,
            balanceDiff: 0,
            sharesOutstanding: null,
            shareCountBasis: null,
            sbc: null,
            interestExpense: null,
            interestExpenseAccrual: null,
            totalDebt: null,
            cashAndEquivalents: null,
            netPPE: null,
        };
    }

    // ── 1. Revenue: Commercial Sales vs. Consolidated Total vs. Bank Protection ──
    // Multi-stream companies (e.g. UNH: insurance premiums + Optum contracts; WMT:
    // retail sales + membership income) report a narrower ASC 606 contract-revenue
    // tag alongside consolidated `us-gaap_Revenues`. When both are present on the
    // income statement and consolidated Revenues materially exceeds contract revenue
    // (>2%), consolidated Revenues is the true top line.
    const contractRevenue = extract(report, 'ic', [
        'us-gaap_RevenueFromContractWithCustomerExcludingAssessedTax',
        'RevenueFromContractWithCustomerExcludingAssessedTax',
        'us-gaap_SalesRevenueNet',
        'SalesRevenueNet',
        'us-gaap_HealthCareOrganizationRevenue',
        'HealthCareOrganizationRevenue',
        'us-gaap_RevenueFromContractWithCustomerIncludingAssessedTax',
        'RevenueFromContractWithCustomerIncludingAssessedTax',
        'us-gaap_SalesRevenueServicesNet',
        'SalesRevenueServicesNet',
        'us-gaap_SalesRevenueGoodsNet',
        'SalesRevenueGoodsNet',
        // Utility-specific
        'us-gaap_RegulatedAndUnregulatedOperatingRevenue',
        'RegulatedAndUnregulatedOperatingRevenue',
        'us-gaap_RegulatedOperatingRevenue',
        'RegulatedOperatingRevenue',
    ]);
    const consolidatedRevenue = extract(report, 'ic', [
        // Bank net revenue (NII + noninterest income, net of interest expense) MUST take
        // precedence over gross `Revenues` so banks reporting both never double-count interest.
        'us-gaap_RevenuesNetOfInterestExpense',
        'RevenuesNetOfInterestExpense',
        'us-gaap_Revenues',
        'Revenues',
        'us-gaap_TotalRevenuesAndOtherIncome',
        'TotalRevenuesAndOtherIncome',
    ]);

    let revenue: number | null;
    if (
        consolidatedRevenue !== null &&
        contractRevenue !== null &&
        consolidatedRevenue > contractRevenue * 1.02
    ) {
        revenue = consolidatedRevenue;
    } else {
        revenue = contractRevenue ?? consolidatedRevenue;
    }

    let revenueModel: RevenueModel = revenue !== null ? 'COMMERCIAL' : 'UNKNOWN';

    // Bank fallback: Strictly prevent double counting of gross interest income!
    if (revenue === null) {
        // Preferred bank formula: Net Interest Income (NII) + Noninterest Income
        // CRITICAL: InterestIncomeExpenseAfterProvisionForLoanLoss is strictly EXCLUDED.
        // Provision for loan losses is a credit reserve expense, NOT a top-line revenue deduction.
        const netInterestIncome = extract(report, 'ic', [
            'us-gaap_InterestIncomeExpenseNet',
            'InterestIncomeExpenseNet',
        ]);
        const noninterestIncome = extract(report, 'ic', [
            'us-gaap_NoninterestIncome',
            'NoninterestIncome',
        ]);

        if (netInterestIncome !== null) {
            revenue = netInterestIncome + (noninterestIncome || 0);
            revenueModel = 'BANK_NET_INTEREST';
        } else {
            // Secondary fallback: Gross interest income MINUS interest expense + noninterest income
            const grossInterestIncome = extract(report, 'ic', [
                'us-gaap_InterestAndDividendIncomeOperating',
                'InterestAndDividendIncomeOperating',
                'us-gaap_InterestIncome',
                'InterestIncome',
            ]);
            const interestExpense = extract(report, 'ic', [
                'us-gaap_InterestExpense',
                'InterestExpense',
                'us-gaap_InterestExpenseDebt',
                'InterestExpenseDebt',
            ]);

            if (grossInterestIncome !== null && interestExpense !== null) {
                revenue = (grossInterestIncome - interestExpense) + (noninterestIncome || 0);
                revenueModel = 'BANK_GROSS_MINUS_EXPENSE';
            }
            // CRITICAL: We NEVER sum gross interest without deducting interest expense!
        }
    }

    // ── 2. Net Income: Consolidated vs. Common Shareholders Distinction ──
    const netIncomeCommonReported = extract(report, 'ic', [
        'us-gaap_NetIncomeLossAvailableToCommonStockholdersBasic',
        'NetIncomeLossAvailableToCommonStockholdersBasic',
    ]);
    const netIncomeConsolidatedReported = extract(report, 'ic', [
        'us-gaap_NetIncomeLoss',
        'NetIncomeLoss',
        'us-gaap_ProfitLoss',
        'ProfitLoss',
    ]);
    const noncontrollingInterest = extract(report, 'ic', [
        'us-gaap_NetIncomeLossAttributableToNoncontrollingInterest',
        'NetIncomeLossAttributableToNoncontrollingInterest',
    ]);

    let netIncome: number | null = netIncomeConsolidatedReported;
    let netIncomeCommon: number | null = netIncomeCommonReported;
    let netIncomeCommonStatus: NetIncomeCommonStatus;

    if (netIncomeCommonReported !== null) {
        netIncomeCommonStatus = 'REPORTED_COMMON';
        if (netIncome === null && noncontrollingInterest !== null) {
            netIncome = netIncomeCommonReported + noncontrollingInterest;
        }
        // MANDATORY RULE: Never assume NCI = 0! If consolidated net income was not
        // reported and NCI is null, do NOT substitute common income into consolidated netIncome.
    } else if (netIncomeConsolidatedReported !== null && noncontrollingInterest !== null) {
        netIncomeCommon = netIncomeConsolidatedReported - noncontrollingInterest;
        netIncomeCommonStatus = 'COMPUTED_FROM_NCI';
    } else if (netIncomeConsolidatedReported !== null) {
        // MANDATORY RULE: Never assume missing NCI means zero!
        // Do not silently substitute consolidated Net Income for common Net Income.
        netIncomeCommon = null;
        netIncomeCommonStatus = 'REPORTED_CONSOLIDATED_ONLY';
    } else {
        netIncomeCommonStatus = 'NOT_AVAILABLE';
    }

    // ── 3. Gross Profit ──
    // NOTE: Never fall back to `revenue - CostsAndExpenses` — `CostsAndExpenses`
    // includes R&D, SG&A, and D&A, so subtracting it yields EBIT, not Gross Profit
    // (previously caused Visa GP === EBIT and mixed MCD FY vs quarterly GM).
    let grossProfit = extract(report, 'ic', [
        'us-gaap_GrossProfit',
        'GrossProfit',
    ]);
    if (grossProfit === null && revenue !== null) {
        const cogs = extract(report, 'ic', [
            'us-gaap_CostOfGoodsAndServicesSold', 'us-gaap_CostOfRevenue', 'us-gaap_CostOfGoodsSold',
            'us-gaap_CostOfServices', 'us-gaap_CostOfGoodsSoldExcludingDepreciationDepletionAndAmortization',
            'CostOfGoodsAndServicesSold', 'CostOfRevenue', 'CostOfGoodsSold', 'CostOfServices',
        ]);
        if (cogs !== null) {
            grossProfit = revenue - cogs;
        }
    }
    // Accounting invariant: Gross Profit cannot exceed Revenue (allowing 0.1% rounding).
    if (grossProfit !== null && revenue !== null && revenue > 0 && grossProfit > revenue * 1.001) {
        grossProfit = null;
    }

    // ── 4. EBIT ──
    let ebit = extract(report, 'ic', [
        'us-gaap_OperatingIncomeLoss',
        'us-gaap_OperatingIncomeLossFromContinuingOperations',
        'OperatingIncomeLoss',
    ]);
    const ebitIsReported = ebit !== null;
    if (ebit === null && grossProfit !== null) {
        // Prefer total reported OperatingExpenses before individual R&D/SG&A lines.
        const operatingExpenses = extract(report, 'ic', [
            'us-gaap_OperatingExpenses',
            'OperatingExpenses',
        ]);
        if (operatingExpenses !== null) {
            ebit = grossProfit - operatingExpenses;
        }
    }
    if (ebit === null && revenue !== null) {
        // Total CostsAndExpenses (includes COGS + OpEx) directly derives operating income.
        const costsAndExpenses = extract(report, 'ic', [
            'us-gaap_CostsAndExpenses',
            'CostsAndExpenses',
        ]);
        if (costsAndExpenses !== null) {
            ebit = revenue - costsAndExpenses;
        }
    }
    // NOTE: Partial OpEx subtraction (`grossProfit - R&D - SG&A`) is intentionally
    // disallowed. Filers such as LLY and JNJ report R&D under alternate XBRL tags
    // (e.g. `ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost`) or have
    // separate amortization/restructuring lines; subtracting only SG&A + standard R&D
    // overstated EBIT by +67% (LLY) to +149% (JNJ). Prefer `null` (N/A) over a
    // fabricated EBIT when no complete operating-income or total-OpEx tag is present.

    // ── 5. Operating Cash Flow ──
    const operatingCashFlow = extract(report, 'cf', [
        'us-gaap_NetCashProvidedByUsedInOperatingActivities',
        'us-gaap_NetCashProvidedByUsedInOperatingActivitiesContinuing',
        'us-gaap_NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
        'NetCashProvidedByUsedInOperatingActivities',
        'NetCashProvidedByUsedInOperatingActivitiesContinuing',
        'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
    ]) ?? extractByConceptSuffix(report, 'cf', [
        'NetCashProvidedByUsedInOperatingActivities',
        'NetCashProvidedByUsedInOperatingActivitiesContinuing',
        'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
    ]);

    // ── 6. Capex (normalized to positive expenditure convention) ──
    const capexRaw = extract(report, 'cf', [
        'us-gaap_PaymentsToAcquirePropertyPlantAndEquipment',
        'PaymentsToAcquirePropertyPlantAndEquipment',
        'us-gaap_PaymentsToAcquireProductiveAssets',
        'PaymentsToAcquireProductiveAssets',
        'us-gaap_PaymentsToAcquireOtherPropertyPlantAndEquipment',
        'us-gaap_PaymentsToAcquireOtherProductiveAssets',
        'us-gaap_PaymentsToAcquireOilAndGasPropertyAndEquipment',
        'us-gaap_PaymentsToAcquireOilAndGasProperty',
        'us-gaap_PaymentsToAcquireFurnitureAndFixtures',
        'us-gaap_PaymentsToDevelopRealEstateAssetsAndPaymentsForCapitalExpenditures',
        'us-gaap_PaymentsToAcquireFixedAssets',
        'us-gaap_CapitalExpenditureIncurredForPropertyPlantAndEquipment',
        'CapitalExpenditureIncurredForPropertyPlantAndEquipment',
    ]) ?? extractByConceptSuffix(report, 'cf', [
        'CapitalExpendituresAndInvestments',
        'PaymentsForCapitalImprovements',
    ]);

    let capex: number | null = null;
    let capexSignTransformation: CapexSignTransformation = 'NULL';

    if (capexRaw !== null) {
        if (capexRaw > 0) {
            capex = capexRaw;
            capexSignTransformation = 'REPORTED_POSITIVE';
        } else if (capexRaw < 0) {
            capex = Math.abs(capexRaw);
            capexSignTransformation = 'INVERTED_FROM_OUTFLOW';
        } else {
            capex = 0;
            capexSignTransformation = 'REPORTED_POSITIVE';
        }
    }

    // ── 7. Balance Sheet Assets, Liabilities, Equity ──
    let totalAssets = extract(report, 'bs', [
        'us-gaap_Assets',
        'Assets',
    ]);
    let totalLiabilities = extract(report, 'bs', [
        'us-gaap_Liabilities',
        'Liabilities',
    ]);
    let totalEquity = extract(report, 'bs', [
        'us-gaap_StockholdersEquity',
        'StockholdersEquity',
        'us-gaap_StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
        'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
        'us-gaap_PartnerCapital',
        'PartnerCapital',
        'us-gaap_CommonStockholdersEquity',
        'CommonStockholdersEquity',
    ]);

    let balanceStatus: BalanceStatus = 'INCOMPLETE';
    let balanceDerived = false;
    let balanceDiff = 0;

    // Validate Assets = Liabilities + Equity
    // Note: Legitimate negative equity (MCD, PM) is fully preserved!
    if (totalAssets !== null && totalLiabilities !== null && totalEquity !== null) {
        balanceDiff = Math.abs(totalAssets - (totalLiabilities + totalEquity));
        const tolerance = Math.max(1000, Math.abs(totalAssets) * 0.01); // 1% or $1,000 rounding
        if (balanceDiff <= tolerance) {
            balanceStatus = 'VALID_CONSISTENT';
        } else {
            balanceStatus = 'INCONSISTENT';
            // Do NOT silently overwrite or derive inconsistent source values!
        }
    } else if (options.allowDerivation) {
        // Derivation permitted ONLY across verified compatible dates, units, contexts, and dimensions
        if (totalAssets !== null && totalEquity !== null && totalLiabilities === null) {
            totalLiabilities = totalAssets - totalEquity;
            balanceStatus = 'DERIVED_LIABILITIES';
            balanceDerived = true;
        } else if (totalAssets !== null && totalLiabilities !== null && totalEquity === null) {
            totalEquity = totalAssets - totalLiabilities;
            balanceStatus = 'DERIVED_EQUITY';
            balanceDerived = true;
        } else if (totalLiabilities !== null && totalEquity !== null && totalAssets === null) {
            totalAssets = totalLiabilities + totalEquity;
            balanceStatus = 'DERIVED_ASSETS';
            balanceDerived = true;
        } else {
            balanceStatus = 'INCOMPLETE';
        }
    } else {
        // Finnhub report objects lack XBRL contextRef, dimensions, and unit metadata across concepts.
        // Automatic derivation is DISABLED to strictly preserve reported values.
        balanceStatus = 'INCOMPLETE';
        balanceDerived = false;
    }

    const currentAssets = extract(report, 'bs', [
        'us-gaap_AssetsCurrent',
        'AssetsCurrent',
    ]);
    const currentLiabilities = extract(report, 'bs', [
        'us-gaap_LiabilitiesCurrent',
        'LiabilitiesCurrent',
    ]);
    const retainedEarnings = extract(report, 'bs', [
        'us-gaap_RetainedEarningsAccumulatedDeficit',
        'RetainedEarningsAccumulatedDeficit',
    ]);

    // ── 8. Shares Outstanding (prefer weighted_avg_diluted for Income/EPS parity) ──
    // FinancialStatement.sharesOutstanding is consumed as the denominator for
    // EPS = NetIncome / Shares and historical P/E. Therefore we MUST prefer
    // Income Statement weighted-average diluted shares over Balance Sheet
    // period-end shares, and record the exact ShareCountBasis.
    let shareCountBasis: ShareCountBasis | null = null;
    let sharesOutstandingRaw = extract(report, 'ic', [
        'us-gaap_WeightedAverageNumberOfDilutedSharesOutstanding',
        'WeightedAverageNumberOfDilutedSharesOutstanding',
        'us-gaap_WeightedAverageNumberOfShareOutstandingBasicAndDiluted',
        'WeightedAverageNumberOfShareOutstandingBasicAndDiluted',
    ]);
    if (sharesOutstandingRaw !== null && sharesOutstandingRaw > 0) {
        shareCountBasis = 'weighted_avg_diluted';
    } else {
        sharesOutstandingRaw = extract(report, 'ic', [
            'us-gaap_WeightedAverageNumberOfSharesOutstandingBasic',
            'WeightedAverageNumberOfSharesOutstandingBasic',
        ]);
        if (sharesOutstandingRaw !== null && sharesOutstandingRaw > 0) {
            shareCountBasis = 'weighted_avg_basic';
        }
    }
    if (sharesOutstandingRaw === null || sharesOutstandingRaw <= 0) {
        sharesOutstandingRaw = extract(report, 'bs', [
            'dei_EntityCommonStockSharesOutstanding',
            'EntityCommonStockSharesOutstanding',
        ]);
        if (sharesOutstandingRaw !== null && sharesOutstandingRaw > 0) {
            shareCountBasis = 'period_end';
        }
    }

    const trustedShares = options.trustedShares ?? null;
    if (sharesOutstandingRaw === null || sharesOutstandingRaw <= 0) {
        const eps = extract(report, 'ic', [
            'us-gaap_EarningsPerShareDiluted',
            'us-gaap_EarningsPerShareBasic',
            'EarningsPerShareDiluted',
            'EarningsPerShareBasic',
        ]);
        const isTruncatedIntEps = eps !== null && Number.isInteger(eps) && Math.abs(eps) <= 20;
        if (eps && eps !== 0 && !isTruncatedIntEps && netIncome !== null && netIncome !== 0) {
            const derived = Math.abs(netIncome / eps);
            // Common real-world split factors only (removed 25x/50x that previously accepted
            // GOOG FY16-17 summed-multi-class-EPS half-counts as fake 25:1 splits).
            const SPLIT_MULTS = [1, 2, 3, 4, 5, 7, 10, 20];
            const matchesTrusted = trustedShares == null
                || SPLIT_MULTS.some(m => Math.abs((derived * m) / trustedShares - 1) <= 0.35);
            if (matchesTrusted) {
                sharesOutstandingRaw = derived;
                shareCountBasis = 'weighted_avg_diluted';
            }
        }
    }

    let sharesOutstanding = (sharesOutstandingRaw !== null && sharesOutstandingRaw > 0)
        ? (sharesOutstandingRaw < 10000 ? sharesOutstandingRaw * 1_000_000 : sharesOutstandingRaw)
        : null;

    // Central dual-class share normalization (e.g. BRK.B Class A -> Class B 1:1500)
    // strictly preserving the extracted ShareCountBasis.
    const symUpper = options.symbol?.toUpperCase() ?? null;
    const dualSpec = symUpper ? DUAL_CLASS_EQUIVALENCE[symUpper] : undefined;
    if (dualSpec && sharesOutstanding !== null && shareCountBasis !== null) {
        if (sharesOutstanding <= dualSpec.referenceClassMaxShares) {
            sharesOutstanding = normalizeDualClassShareCount(
                {
                    symbol: dualSpec.canonicalSymbol,
                    value: sharesOutstanding,
                    basis: shareCountBasis,
                    shareClass: dualSpec.referenceClass,
                    periodEnd: 'report',
                    source: 'extractFinancialsFromReport',
                },
                shareCountBasis,
            ).value;
        }
    }

    // ── 9. SBC (normalized to positive magnitude) ──
    const sbcRaw = extract(report, 'cf', [
        'us-gaap_ShareBasedCompensation',
        'us-gaap_AllocatedShareBasedCompensationExpense',
        'us-gaap_ShareBasedCompensationArrangementByShareBasedPaymentAwardOptionsGrantsInPeriodGross',
        'ShareBasedCompensation',
        'AllocatedShareBasedCompensationExpense',
    ]) ?? extract(report, 'ic', [
        'us-gaap_AllocatedShareBasedCompensationExpense',
        'us-gaap_ShareBasedCompensation',
        'AllocatedShareBasedCompensationExpense',
        'ShareBasedCompensation',
    ]);
    const sbc = absOrNull(sbcRaw);

    // ── 10. Interest Expense ──
    const interestExpenseAccrual = extract(report, 'ic', [
        'us-gaap_InterestExpense', 'us-gaap_InterestExpenseDebt',
        'us-gaap_InterestExpenseNonoperating', 'us-gaap_InterestExpenseOperating',
        'InterestExpense', 'InterestExpenseDebt',
        'InterestExpenseNonoperating', 'InterestExpenseOperating',
    ]);
    const interestExpense = interestExpenseAccrual
        ?? extract(report, 'cf', ['us-gaap_InterestPaidNet', 'InterestPaidNet']);

    // ── 11. Total Debt ──
    const longTermDebt = extract(report, 'bs', [
        'us-gaap_LongTermDebtNoncurrent', 'us-gaap_LongTermDebtAndCapitalLeaseObligations', 'us-gaap_LongTermDebt',
        'us-gaap_LongTermDebtFairValue', 'us-gaap_LongTermLineOfCredit',
        'us-gaap_LongTermNotesPayable', 'us-gaap_ConvertibleDebtNoncurrent',
        'us-gaap_SeniorNotesNetOfDebtIssuanceCosts', 'us-gaap_SecuredDebt',
        'LongTermDebtNoncurrent', 'LongTermDebt',
    ]);
    const shortTermDebt = extract(report, 'bs', [
        'us-gaap_DebtCurrent', 'us-gaap_ShortTermBorrowings', 'us-gaap_LongTermDebtAndCapitalLeaseObligationsCurrent',
        'us-gaap_CommercialPaper', 'us-gaap_ShortTermDebt',
        'us-gaap_NotesPayableCurrent',
        'DebtCurrent', 'ShortTermBorrowings',
    ]);
    let totalDebt: number | null = null;
    if (longTermDebt !== null || shortTermDebt !== null) {
        totalDebt = (longTermDebt || 0) + (shortTermDebt || 0);
    }
    if (totalDebt === null) {
        // NOTE: `LiabilitiesNoncurrent` is intentionally excluded — it bundles
        // deferred taxes, operating leases, unearned revenue, and pensions.
        totalDebt = extract(report, 'bs', [
            'us-gaap_DebtLongtermAndShorttermCombined', 'us-gaap_DebtAndCapitalLeaseObligations',
            'us-gaap_LongTermDebtAndShortTermDebt', 'us-gaap_DebtInstrumentCarryingAmount',
            'us-gaap_NotesPayable',
            'DebtLongtermAndShorttermCombined', 'DebtAndCapitalLeaseObligations',
            'LongTermDebtAndShortTermDebt', 'DebtInstrumentCarryingAmount',
            'NotesPayable',
        ]);
    }

    // ── 12. Cash and Current Marketable Securities ──
    const cashAndEquivalents = extractCashAndMarketableSecurities(report, currentAssets, totalAssets);

    // ── 13. Net PPE (includes ASC 842 combined PP&E + finance lease ROU tag used by MU, META, etc.) ──
    const netPPE = extract(report, 'bs', [
        'us-gaap_PropertyPlantAndEquipmentNet',
        'PropertyPlantAndEquipmentNet',
        'us-gaap_PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
        'PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
    ]);

    return {
        revenue,
        revenueModel,
        netIncome,
        netIncomeCommon,
        noncontrollingInterest,
        netIncomeCommonStatus,
        grossProfit,
        ebit,
        ebitIsReported,
        operatingCashFlow,
        capex,
        capexRaw,
        capexSignTransformation,
        totalAssets,
        totalLiabilities,
        currentAssets,
        currentLiabilities,
        retainedEarnings,
        totalEquity,
        balanceStatus,
        balanceDerived,
        balanceDiff,
        sharesOutstanding,
        shareCountBasis,
        sbc,
        interestExpense,
        interestExpenseAccrual,
        totalDebt,
        cashAndEquivalents,
        netPPE,
    };
}
