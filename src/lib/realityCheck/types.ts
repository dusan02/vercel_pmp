import type {
  BearBaseBullInput,
  CashBasis,
  TaxRateSource,
  ValuationPeriodType,
} from '@/lib/valuation/fcff';

export const REALITY_CHECK_TICKERS = [
  'V',
  'MA',
  'SPGI',
  'BKNG',
  'AAPL',
  'COST',
  'MSFT',
  'GOOGL',
  'META',
  'AMZN',
  'NVDA',
  'KLAC',
  'SNPS',
  'CDNS',
  'FICO',
] as const;

export type RealityCheckTicker = (typeof REALITY_CHECK_TICKERS)[number];

export interface RealityCheckHistoryPoint {
  fiscalYear: number;
  periodEnd: string;
  revenue: number | null;
  ebit: number | null;
  capEx: number | null;
  da: number | null;
  sharesOutstanding: number | null;
}

export interface RealityCheckSnapshot {
  symbol: RealityCheckTicker;
  cik: string;
  companyName: string;
  sector: string;
  industry: string;
  statementsCurrency: 'USD';
  marketDataCurrency: 'USD';
  periodType: ValuationPeriodType;
  fiscalYear: number;
  periodEnd: string;
  priorPeriodEnd: string | null;

  // Normalized FCFF & EV inputs (raw USD units)
  ebit: number;
  taxRate: number;
  taxRateSource: TaxRateSource;
  incomeTaxExpense: number | null;
  pretaxIncome: number | null;
  jurisdiction: string;
  da: number;
  capEx: number;
  deltaNwc: number;
  nwcCurrent: number | null;
  nwcPrevious: number | null;
  shortTermDebt: number | null;
  cashAndEquivalents: number;
  marketableSecurities: number | null;
  totalCash: number;
  cashBasis: CashBasis;
  totalDebt: number;
  sharesOutstanding: number;

  // Fallback market data captured at snapshot generation time (raw USD units)
  snapshotPrice: number;
  snapshotMarketCap: number;
  snapshotAsOf: string;

  // Transparent default scenarios (Bear / Base / Bull)
  defaultScenarios: BearBaseBullInput;

  // 5-year annual SEC history (ascending by fiscalYear)
  history: RealityCheckHistoryPoint[];

  // Audit provenance
  provenance: {
    ebitConcept: string | null;
    taxConcept: string | null;
    daConcept: string | null;
    daNote?: string | undefined;
    capExConcept: string | null;
    cashConcept: string | null;
    debtConcept: string | null;
    shortTermDebtConcept: string | null;
    sharesSource: string;
  };
}

export interface RealityCheckSnapshotFile {
  generatedAt: string;
  tickers: Record<RealityCheckTicker, RealityCheckSnapshot>;
}

export interface RealityCheckLiveMarket {
  currentSharePrice: number;
  marketCap: number;
  sharesOutstanding: number;
  priceSource: 'live_pmp_db' | 'snapshot_fallback';
  asOf: string;
}

export interface CapExCycleWarning {
  triggered: boolean;
  capExToDaRatio: number | null;
  capEx: number;
  da: number;
  headline: string;
  explanation: string;
}

export const CAPEX_CYCLE_WARNING_THRESHOLD = 1.5;

export function evaluateCapExCycleWarning(capEx: number, da: number): CapExCycleWarning {
  const ratio = da > 0 ? capEx / da : null;
  const triggered = ratio !== null && ratio > CAPEX_CYCLE_WARNING_THRESHOLD;
  const fmtB = (v: number) =>
    v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${(v / 1e6).toFixed(0)}M`;

  if (!triggered || ratio === null) {
    return {
      triggered: false,
      capExToDaRatio: ratio,
      capEx,
      da,
      headline: '',
      explanation: '',
    };
  }

  return {
    triggered: true,
    capExToDaRatio: ratio,
    capEx,
    da,
    headline: `High Growth CapEx Cycle: CapEx (${fmtB(capEx)}) is ${ratio.toFixed(1)}× D&A (${fmtB(da)})`,
    explanation: `Current FCFF is heavily depressed by elevated infrastructure spend (CapEx / D&A > ${CAPEX_CYCLE_WARNING_THRESHOLD}×). The pure FCFF Reverse DCF below reflects cash flow before CapEx normalization — use the scenario sliders to stress-test steady-state reinvestment.`,
  };
}
