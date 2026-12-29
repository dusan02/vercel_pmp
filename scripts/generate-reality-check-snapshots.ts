/**
 * Generate `src/data/realityCheckSnapshots.json` for the 15 locked USD Quality Growth tickers.
 *
 * Uses the read-only SEC EDGAR `companyfacts` extractor (`src/lib/valuation/fcff/secExtractor.ts`),
 * pairs with PMP DB live market data (split-adjusted shares, price, market cap),
 * validates every ticker through `runFcffValuation`, and prints a full quality audit table.
 *
 * Usage:
 *   npx tsx scripts/generate-reality-check-snapshots.ts
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildRawInputsFromSecExtraction,
  extractSecCompanyFactsForFcff,
  fetchSecCompanyFacts,
  runFcffValuation,
  type BearBaseBullInput,
  type SecCompanyFactsJson,
  type SecFactEntry,
} from '../src/lib/valuation/fcff';
import {
  evaluateCapExCycleWarning,
  type RealityCheckHistoryPoint,
  type RealityCheckSnapshot,
  type RealityCheckSnapshotFile,
  type RealityCheckTicker,
} from '../src/lib/realityCheck/types';

interface TickerSeed {
  symbol: RealityCheckTicker;
  cik: string;
  companyName: string;
  sector: string;
  industry: string;
  /** Live PMP DB fallback snapshot (captured read-only 2026-12-29; marketCap in raw USD). */
  snapshotPrice: number;
  snapshotMarketCap: number;
  pmpSharesOutstanding: number;
  defaultScenarios: BearBaseBullInput;
}

const STANDARD_QUALITY_SCENARIOS: BearBaseBullInput = {
  bear: { fcffGrowthRate: 0.06, wacc: 0.10, terminalGrowthRate: 0.025, projectionYears: 10 },
  base: { fcffGrowthRate: 0.10, wacc: 0.09, terminalGrowthRate: 0.03, projectionYears: 10 },
  bull: { fcffGrowthRate: 0.14, wacc: 0.085, terminalGrowthRate: 0.03, projectionYears: 10 },
};

const HIGH_GROWTH_QUALITY_SCENARIOS: BearBaseBullInput = {
  bear: { fcffGrowthRate: 0.08, wacc: 0.10, terminalGrowthRate: 0.025, projectionYears: 10 },
  base: { fcffGrowthRate: 0.13, wacc: 0.09, terminalGrowthRate: 0.03, projectionYears: 10 },
  bull: { fcffGrowthRate: 0.18, wacc: 0.085, terminalGrowthRate: 0.03, projectionYears: 10 },
};

const TICKER_SEEDS: readonly TickerSeed[] = [
  { symbol: 'V', cik: '0001403161', companyName: 'Visa Inc.', sector: 'Financial Services', industry: 'Credit Services', snapshotPrice: 445.13, snapshotMarketCap: 831.08e9, pmpSharesOutstanding: 1_867_047_259, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'MA', cik: '0001141391', companyName: 'Mastercard Incorporated', sector: 'Financial Services', industry: 'Credit Services', snapshotPrice: 681.75, snapshotMarketCap: 597.22e9, pmpSharesOutstanding: 876_009_940, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'SPGI', cik: '0000064040', companyName: 'S&P Global Inc.', sector: 'Financial Services', industry: 'Financial Data & Analytics', snapshotPrice: 467.89, snapshotMarketCap: 137.93e9, pmpSharesOutstanding: 294_800_000, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'BKNG', cik: '0001075531', companyName: 'Booking Holdings Inc.', sector: 'Consumer Cyclical', industry: 'Travel Services', snapshotPrice: 153.00, snapshotMarketCap: 114.96e9, pmpSharesOutstanding: 751_380_500, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'AAPL', cik: '0000320193', companyName: 'Apple Inc.', sector: 'Technology', industry: 'Consumer Electronics', snapshotPrice: 343.25, snapshotMarketCap: 5009.45e9, pmpSharesOutstanding: 14_594_180_000, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'COST', cik: '0000909832', companyName: 'Costco Wholesale Corp.', sector: 'Consumer Defensive', industry: 'Discount Stores', snapshotPrice: 1053.08, snapshotMarketCap: 467.02e9, pmpSharesOutstanding: 443_478_804, defaultScenarios: STANDARD_QUALITY_SCENARIOS },
  { symbol: 'MSFT', cik: '0000789019', companyName: 'Microsoft Corporation', sector: 'Technology', industry: 'Software — Infrastructure', snapshotPrice: 463.92, snapshotMarketCap: 3444.86e9, pmpSharesOutstanding: 7_425_545_491, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'GOOGL', cik: '0001652044', companyName: 'Alphabet Inc.', sector: 'Technology', industry: 'Internet Content & Information', snapshotPrice: 289.35, snapshotMarketCap: 3538.73e9, pmpSharesOutstanding: 12_229_934_831, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'META', cik: '0001326801', companyName: 'Meta Platforms, Inc.', sector: 'Technology', industry: 'Internet Content & Information', snapshotPrice: 726.50, snapshotMarketCap: 1850.76e9, pmpSharesOutstanding: 2_547_506_225, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'AMZN', cik: '0001018724', companyName: 'Amazon.com, Inc.', sector: 'Consumer Cyclical', industry: 'Internet Retail & Cloud', snapshotPrice: 272.87, snapshotMarketCap: 2943.26e9, pmpSharesOutstanding: 10_786_313_572, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'NVDA', cik: '0001045810', companyName: 'NVIDIA Corporation', sector: 'Technology', industry: 'Semiconductors', snapshotPrice: 141.96, snapshotMarketCap: 3427.91e9, pmpSharesOutstanding: 24_147_000_000, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'KLAC', cik: '0000319201', companyName: 'KLA Corporation', sector: 'Technology', industry: 'Semiconductor Equipment', snapshotPrice: 141.20, snapshotMarketCap: 184.48e9, pmpSharesOutstanding: 1_306_546_783, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'SNPS', cik: '0000883241', companyName: 'Synopsys, Inc.', sector: 'Technology', industry: 'Electronic Design Automation', snapshotPrice: 420.80, snapshotMarketCap: 80.64e9, pmpSharesOutstanding: 191_636_646, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'CDNS', cik: '0000813672', companyName: 'Cadence Design Systems, Inc.', sector: 'Technology', industry: 'Electronic Design Automation', snapshotPrice: 278.42, snapshotMarketCap: 76.67e9, pmpSharesOutstanding: 275_393_000, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
  { symbol: 'FICO', cik: '0000814547', companyName: 'Fair Isaac Corporation', sector: 'Technology', industry: 'Analytics & Credit Scoring', snapshotPrice: 640.40, snapshotMarketCap: 13.83e9, pmpSharesOutstanding: 21_597_635, defaultScenarios: HIGH_GROWTH_QUALITY_SCENARIOS },
];

const ANNUAL_FORMS = new Set(['10-K', '20-F', '10-K/A']);

function daysBetween(start: string, end: string): number {
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return -1;
  return Math.round((e - s) / 86_400_000);
}

function collectAnnualSeries(
  usGaap: Record<string, { units: Record<string, SecFactEntry[]> }>,
  concepts: readonly string[],
  unitKey: string,
): Map<string, number> {
  // Collect across ALL concepts in priority order — never break early when a
  // deprecated concept has >=5 historical rows from a decade ago (e.g. AMZN
  // switched from PaymentsToAcquirePropertyPlantAndEquipment to
  // PaymentsToAcquireProductiveAssets after FY2017). Higher-priority concepts
  // keep precedence for any endDate they already populate.
  const byEnd = new Map<string, { val: number; filed: string; priority: number }>();

  concepts.forEach((concept, priority) => {
    const rows = usGaap[concept]?.units?.[unitKey];
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      if (!Number.isFinite(r.val) || !r.form || !ANNUAL_FORMS.has(r.form)) continue;
      if (!r.start || !r.end) continue;
      const d = daysBetween(r.start, r.end);
      if (d < 300 || d > 400) continue;
      const existing = byEnd.get(r.end);
      if (
        !existing ||
        priority < existing.priority ||
        (priority === existing.priority && (r.filed ?? '') >= existing.filed)
      ) {
        byEnd.set(r.end, { val: r.val, filed: r.filed ?? '', priority });
      }
    }
  });

  return new Map([...byEnd.entries()].map(([k, v]) => [k, v.val]));
}

function extractFiveYearHistory(doc: SecCompanyFactsJson): RealityCheckHistoryPoint[] {
  const usGaap = doc.facts?.['us-gaap'] ?? {};
  const ebitMap = collectAnnualSeries(usGaap, ['OperatingIncomeLoss'], 'USD');
  const revMap = collectAnnualSeries(
    usGaap,
    [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'Revenues',
      'SalesRevenueNet',
      'RevenueFromContractWithCustomerIncludingAssessedTax',
    ],
    'USD',
  );
  const capExMap = collectAnnualSeries(
    usGaap,
    [
      'PaymentsToAcquirePropertyPlantAndEquipment',
      'PaymentsToAcquireProductiveAssets',
      'PaymentsToAcquireMachineryAndEquipment',
    ],
    'USD',
  );
  const daCombinedMap = collectAnnualSeries(
    usGaap,
    [
      'DepreciationDepletionAndAmortization',
      'DepreciationAndAmortization',
      'DepreciationAmortizationAndAccretionNet',
    ],
    'USD',
  );
  const depMap = collectAnnualSeries(usGaap, ['Depreciation'], 'USD');
  const amortMap = collectAnnualSeries(usGaap, ['AmortizationOfIntangibleAssets'], 'USD');
  const sharesMap = collectAnnualSeries(
    usGaap,
    ['WeightedAverageNumberOfDilutedSharesOutstanding'],
    'shares',
  );

  const cogsMap = collectAnnualSeries(usGaap, ['CostOfRevenue', 'CostOfGoodsAndServicesSold'], 'USD');
  const rdMap = collectAnnualSeries(usGaap, ['ResearchAndDevelopmentExpense'], 'USD');
  const sgaMap = collectAnnualSeries(usGaap, ['SellingGeneralAndAdministrativeExpense'], 'USD');

  const endDates = [...new Set([...ebitMap.keys(), ...revMap.keys()])].sort().slice(-5);
  return endDates.map((endDate) => {
    let ebit: number | null = ebitMap.get(endDate) ?? null;
    if (ebit === null) {
      const r = revMap.get(endDate);
      const c = cogsMap.get(endDate);
      const rd = rdMap.get(endDate);
      const s = sgaMap.get(endDate);
      if (r !== undefined && c !== undefined && rd !== undefined && s !== undefined) {
        ebit = r - c - rd - s;
      }
    }
    let da: number | null = daCombinedMap.get(endDate) ?? null;
    if (da === null) {
      const dep = depMap.get(endDate);
      const amort = amortMap.get(endDate);
      if (dep !== undefined && amort !== undefined) da = dep + amort;
      else if (dep !== undefined) da = dep;
    }
    const rawCapEx = capExMap.get(endDate);
    return {
      fiscalYear: Number.parseInt(endDate.slice(0, 4), 10),
      periodEnd: endDate,
      revenue: revMap.get(endDate) ?? null,
      ebit,
      capEx: rawCapEx !== undefined ? Math.abs(rawCapEx) : null,
      da,
      sharesOutstanding: sharesMap.get(endDate) ?? null,
    };
  });
}

async function main() {
  const generatedAt = new Date().toISOString();
  const tickers = {} as Record<RealityCheckTicker, RealityCheckSnapshot>;
  const summaryRows: Array<Record<string, string>> = [];

  for (const seed of TICKER_SEEDS) {
    process.stdout.write(`Fetching SEC companyfacts for ${seed.symbol} (CIK ${seed.cik})... `);
    const doc = await fetchSecCompanyFacts(seed.cik);
    const sec = extractSecCompanyFactsForFcff(seed.symbol, doc);

    // Use split-adjusted PMP DB sharesOutstanding so EV -> Equity per-share price
    // aligns 1:1 with live/snapshot price & marketCap (critical for recent splits like BKNG, KLAC, NVDA and multi-class V).
    const secEndShares = sec.periodEndShares.value;
    const sharesSource =
      secEndShares === null
        ? 'pmp_db_ticker_shares (SEC companyfacts omitted multi-class period-end shares)'
        : Math.abs(secEndShares - seed.pmpSharesOutstanding) / seed.pmpSharesOutstanding > 0.05
          ? `pmp_db_ticker_shares (split-adjusted vs SEC 10-K ${secEndShares.toLocaleString()})`
          : 'pmp_db_ticker_shares (confirmed aligned with SEC 10-K)';

    const raw = buildRawInputsFromSecExtraction({
      sec,
      marketCap: seed.snapshotMarketCap,
      marketCapUnit: 'units',
      currentSharePrice: seed.snapshotPrice,
      marketDataCurrency: 'USD',
      sharesOutstandingOverride: seed.pmpSharesOutstanding,
      jurisdiction: 'US',
    });

    const report = runFcffValuation(raw, {
      reverseDcf: {
        wacc: seed.defaultScenarios.base.wacc,
        terminalGrowthRate: seed.defaultScenarios.base.terminalGrowthRate,
        projectionYears: seed.defaultScenarios.base.projectionYears,
      },
      scenarios: seed.defaultScenarios,
    });

    const errors = [
      ...report.normalized.issues,
      ...report.enterpriseValue.issues,
      ...report.fcff.issues,
    ].filter((i) => i.severity === 'error');

    if (errors.length > 0 || report.fcff.status !== 'ok' || report.enterpriseValue.status !== 'ok') {
      console.log('ISSUES');
      console.error(`  [${seed.symbol}] Blocking errors:`, errors);
      summaryRows.push({
        Ticker: seed.symbol,
        FY: String(sec.fiscalYear ?? 'n/a'),
        Status: 'ERROR',
        FCFF: 'null',
        'CapEx/DA': 'n/a',
        'RevDCF g': 'null',
        'Base Price': 'null',
        'CapEx Warn': 'n/a',
        Notes: errors.map((e) => `${e.code}:${e.field}`).join(', '),
      });
      await new Promise((r) => setTimeout(r, 200));
      continue;
    }

    const capExWarn = evaluateCapExCycleWarning(
      report.normalized.capEx.capEx!,
      report.normalized.depreciationAndAmortization!,
    );

    const history = extractFiveYearHistory(doc);

    tickers[seed.symbol] = {
      symbol: seed.symbol,
      cik: seed.cik,
      companyName: seed.companyName,
      sector: seed.sector,
      industry: seed.industry,
      statementsCurrency: 'USD',
      marketDataCurrency: 'USD',
      periodType: 'annual',
      fiscalYear: sec.fiscalYear!,
      periodEnd: sec.periodEndDate!,
      priorPeriodEnd: sec.priorPeriodEndDate,
      ebit: report.normalized.ebit!,
      taxRate: report.normalized.tax.taxRate!,
      taxRateSource: report.normalized.tax.taxRateSource,
      incomeTaxExpense: sec.incomeTaxExpense.value,
      pretaxIncome: sec.pretaxIncome.value,
      jurisdiction: 'US',
      da: report.normalized.depreciationAndAmortization!,
      capEx: report.normalized.capEx.capEx!,
      deltaNwc: report.normalized.deltaNwc.deltaNWC!,
      nwcCurrent: report.normalized.deltaNwc.nwcCurrent,
      nwcPrevious: report.normalized.deltaNwc.nwcPrevious,
      shortTermDebt: sec.shortTermDebt.value,
      cashAndEquivalents: sec.cashAndEquivalents.value ?? report.normalized.cash.totalCashAndMarketableSecurities!,
      marketableSecurities: sec.marketableSecurities.value,
      totalCash: report.normalized.cash.totalCashAndMarketableSecurities!,
      cashBasis: sec.cashBasis,
      totalDebt: report.normalized.totalDebt!,
      sharesOutstanding: seed.pmpSharesOutstanding,
      snapshotPrice: seed.snapshotPrice,
      snapshotMarketCap: seed.snapshotMarketCap,
      snapshotAsOf: generatedAt.slice(0, 10),
      defaultScenarios: seed.defaultScenarios,
      history,
      provenance: {
        ebitConcept: sec.ebit.concept,
        taxConcept:
          sec.incomeTaxExpense.concept && sec.pretaxIncome.concept
            ? `${sec.incomeTaxExpense.concept} / ${sec.pretaxIncome.concept}`
            : sec.reportedEffectiveTaxRate.concept,
        daConcept: sec.depreciationAndAmortization.concept,
        ...(sec.depreciationAndAmortization.note ? { daNote: sec.depreciationAndAmortization.note } : {}),
        capExConcept: sec.capEx.concept,
        cashConcept: sec.combinedCashAndSecurities.concept ?? sec.cashAndEquivalents.concept,
        debtConcept: sec.totalDebt.concept,
        shortTermDebtConcept: sec.shortTermDebt.concept ?? sec.shortTermDebt.note ?? null,
        sharesSource,
      },
    };

    const fmtB = (v: number) => `$${(v / 1e9).toFixed(2)}B`;
    console.log(`OK (FY${sec.fiscalYear}, FCFF=${fmtB(report.fcff.fcff!)})`);

    summaryRows.push({
      Ticker: seed.symbol,
      FY: `FY${sec.fiscalYear} (${sec.periodEndDate})`,
      Status: 'ok',
      FCFF: fmtB(report.fcff.fcff!),
      'CapEx/DA': capExWarn.capExToDaRatio !== null ? `${capExWarn.capExToDaRatio.toFixed(2)}x` : 'n/a',
      'RevDCF g':
        report.reverseDcf?.impliedFcffGrowthRate != null
          ? `${(report.reverseDcf.impliedFcffGrowthRate * 100).toFixed(2)}%`
          : 'n/a',
      'Base Price':
        report.scenarios?.base.impliedSharePrice != null
          ? `$${report.scenarios.base.impliedSharePrice.toFixed(2)} (vs $${seed.snapshotPrice.toFixed(2)})`
          : 'n/a',
      'CapEx Warn': capExWarn.triggered ? 'Yes' : 'No',
      Notes: report.normalized.tax.taxRateSource !== 'reported'
        ? `tax=${report.normalized.tax.taxRateSource}`
        : (sec.depreciationAndAmortization.note ? 'D&A fallback' : ''),
    });

    await new Promise((r) => setTimeout(r, 220));
  }

  console.log('\n=== 15-TICKER REALITY CHECK SNAPSHOT AUDIT ===');
  console.table(summaryRows);

  const count = Object.keys(tickers).length;
  if (count !== TICKER_SEEDS.length) {
    throw new Error(`Expected ${TICKER_SEEDS.length} valid snapshots, got ${count}. Fix missing XBRL concept mappings above.`);
  }

  const outPath = path.resolve(process.cwd(), 'src/data/realityCheckSnapshots.json');
  const payload: RealityCheckSnapshotFile = {
    generatedAt,
    tickers,
  };
  await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`\nWrote ${count} snapshots to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
