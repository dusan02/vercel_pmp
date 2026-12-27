/**
 * Stage 1B Idempotent Financial Data Repair Script (DRY-RUN DEFAULT).
 *
 * SAFETY CONTRACT:
 *   - Default mode is strictly READ-ONLY (`--dry-run`).
 *   - Writes require BOTH `--apply` AND `--confirm-stage1b` flags.
 *   - Every FinancialStatement share repair explicitly asserts
 *     `basis === 'weighted_avg_diluted'` via `normalizeDualClassShareCount` /
 *     `assertCompatibleShareBasis` — period-end shares are NEVER substituted.
 *   - Every repair row carries its authoritative SEC filing accession/source,
 *     fiscal period, XBRL concept, units, and exact reason.
 *
 * Usage:
 *   npx tsx scripts/stage1b-repair-financials.ts                  # dry-run via Prisma (read-only)
 *   npx tsx scripts/stage1b-repair-financials.ts --fixtures       # dry-run against Golden-7 JSON fixtures (zero DB access)
 *   npx tsx scripts/stage1b-repair-financials.ts --apply --confirm-stage1b  # NOT AUTHORIZED until Stage 1B approval
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  assertCompatibleShareBasis,
  normalizeDualClassEps,
  normalizeDualClassShareCount,
  type ShareClassCode,
  type ShareCountBasis,
} from '../src/lib/analysis/shareClassNormalization';

export interface StatementRepairItem {
  table: 'FinancialStatement';
  symbol: string;
  period: 'FY' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  fiscalYear: number;
  periodEnd: string;
  field: 'sharesOutstanding' | 'netPPE' | 'capex' | 'interestExpense';
  /** Required for share repairs to enforce weighted_avg_diluted vs period_end separation. */
  shareBasis?: ShareCountBasis;
  sourceShareClass?: ShareClassCode;
  /** Raw SEC value (for BRK.B Class B equivalent or direct USD amount). */
  rawSecValue: number;
  unit: 'shares (pre-split)' | 'shares (Class B equiv)' | 'USD';
  secSource: string;
  xbrlTag: string;
  reason: string;
}

export interface EarningsRepairItem {
  table: 'EarningsCalendar';
  symbol: string;
  quarterDate: string; // YYYY-MM-DD
  fields: Array<'epsEstimate' | 'epsActual'>;
  unit: 'USD/share (Class B equiv)';
  secSource: string;
  reason: string;
}

export type Stage1BRepairItem = StatementRepairItem | EarningsRepairItem;

/**
 * Authoritative Stage 1B repair manifest verified against SEC EDGAR 10-K / 10-Q
 * filings (2026-12-27 read-only forensic verification).
 */
export const STAGE1B_REPAIR_PLAN: ReadonlyArray<Stage1BRepairItem> = [
  // ── 1. GOOG FY2016–FY2017 Weighted-Average Diluted Consolidated Shares ──
  // Verified from Alphabet Inc. FY2018 Form 10-K Note 15 (R66.htm, acc 0001652044-19-000004, filed 2019-02-05):
  //   FY2016: Class A diluted (incl. Class B conversion) 345,131K + Class C diluted 353,575K = 698,706,000
  //   FY2017: Class A diluted (incl. Class B conversion) 345,942K + Class C diluted 357,642K = 703,584,000
  // Note: Distinct from period-end CommonStockSharesOutstanding (691,293,000 / 694,783,000) and basic (687,778,000 / 692,901,000).
  {
    table: 'FinancialStatement',
    symbol: 'GOOG',
    period: 'FY',
    fiscalYear: 2016,
    periodEnd: '2016-12-31',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'consolidated',
    rawSecValue: 698_706_000,
    unit: 'shares (pre-split)',
    secSource: 'SEC Form 10-K FY2018 Note 15 (R66.htm, acc 0001652044-19-000004, filed 2019-02-05)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding [Class A+B + Class C consolidated]',
    reason:
      'Replace Finnhub netIncome/summed-EPS fallback artifact (355.11M = $19.48B/$54.85) with exact SEC 10-K consolidated weighted-average diluted shares (pre-20:1 split).',
  },
  {
    table: 'FinancialStatement',
    symbol: 'GOOG',
    period: 'FY',
    fiscalYear: 2017,
    periodEnd: '2017-12-31',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'consolidated',
    rawSecValue: 703_584_000,
    unit: 'shares (pre-split)',
    secSource: 'SEC Form 10-K FY2018 Note 15 (R66.htm, acc 0001652044-19-000004, filed 2019-02-05)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding [Class A+B + Class C consolidated]',
    reason:
      'Replace Finnhub netIncome/summed-EPS fallback artifact (351.72M = $12.66B/$36.00) with exact SEC 10-K consolidated weighted-average diluted shares (pre-20:1 split).',
  },

  // ── 2. BRK.B 4 Statement Rows: Replace Period-End Class A (~1.46M) with Exact Weighted-Avg Class B Equivalent ──
  // Verified directly from Berkshire Hathaway 10-Q / 10-K Consolidated Statements of Earnings (R4.htm):
  //   Q2-2022 (6M YTD): Class A avg equiv 1,472,628 -> Class B avg equiv 2,208,942,539
  //   Q3-2022 (9M YTD): Class A avg equiv 1,470,714 -> Class B avg equiv 2,206,070,294
  //   FY-2022 (12M FY): Class A avg equiv 1,468,876 -> Class B avg equiv 2,203,313,642
  //   Q3-2023 (9M YTD): Class A avg equiv 1,450,934 -> Class B avg equiv 2,176,400,554
  {
    table: 'FinancialStatement',
    symbol: 'BRK.B',
    period: 'Q2',
    fiscalYear: 2022,
    periodEnd: '2022-06-30',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'class_b',
    rawSecValue: 2_208_942_539,
    unit: 'shares (Class B equiv)',
    secSource: 'SEC Form 10-Q Q2-2022 Consolidated Statements of Earnings (6M YTD, filed 2022-08-08)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic [Equivalent Class B Member, 6M YTD]',
    reason:
      'DB row held period-end Class A shares (1,468,894) while row netIncome (-$38.04B) is 6M YTD; restore exact 6M YTD Class B average equivalent shares.',
  },
  {
    table: 'FinancialStatement',
    symbol: 'BRK.B',
    period: 'Q3',
    fiscalYear: 2022,
    periodEnd: '2022-09-30',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'class_b',
    rawSecValue: 2_206_070_294,
    unit: 'shares (Class B equiv)',
    secSource: 'SEC Form 10-Q Q3-2022 Consolidated Statements of Earnings (9M YTD, filed 2022-11-07)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic [Equivalent Class B Member, 9M YTD]',
    reason:
      'DB row held period-end Class A shares (1,466,479) while row netIncome (-$40.84B) is 9M YTD; restore exact 9M YTD Class B average equivalent shares.',
  },
  {
    table: 'FinancialStatement',
    symbol: 'BRK.B',
    period: 'FY',
    fiscalYear: 2022,
    periodEnd: '2022-12-31',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'class_b',
    rawSecValue: 2_203_313_642,
    unit: 'shares (Class B equiv)',
    secSource: 'SEC Form 10-K FY2022 R4.htm (acc 0000950170-23-004451, filed 2023-02-27)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic [Equivalent Class B Member, 12M FY]',
    reason:
      'DB row held period-end Class A shares (1,460,167) instead of 12M weighted-average Class B equivalent shares (1,468,876 x 1500 = 2,203,313,642).',
  },
  {
    table: 'FinancialStatement',
    symbol: 'BRK.B',
    period: 'Q3',
    fiscalYear: 2023,
    periodEnd: '2023-09-30',
    field: 'sharesOutstanding',
    shareBasis: 'weighted_avg_diluted',
    sourceShareClass: 'class_b',
    rawSecValue: 2_176_400_554,
    unit: 'shares (Class B equiv)',
    secSource: 'SEC Form 10-Q Q3-2023 Consolidated Statements of Earnings (9M YTD, filed 2023-11-06)',
    xbrlTag: 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic [Equivalent Class B Member, 9M YTD]',
    reason:
      'DB row held period-end Class A shares (1,445,982) while row netIncome ($58.65B) is 9M YTD; restore exact 9M YTD Class B average equivalent shares ($58.65B/2.1764B = $26.95 EPS).',
  },

  // ── 3. BRK.B EarningsCalendar: 4 Class A Operating EPS Quarters -> Class B (/ 1500) ──
  {
    table: 'EarningsCalendar',
    symbol: 'BRK.B',
    quarterDate: '2026-09-30',
    fields: ['epsEstimate', 'epsActual'],
    unit: 'USD/share (Class B equiv)',
    secSource: 'Finnhub EarningsCalendar Class A -> Class B (/1500 per 10-K Footnote [1])',
    reason: 'Normalize Class A quarterly Operating EPS ($9,253.77 est / $8,909.54 act) to Class B scale.',
  },
  {
    table: 'EarningsCalendar',
    symbol: 'BRK.B',
    quarterDate: '2026-06-30',
    fields: ['epsEstimate', 'epsActual'],
    unit: 'USD/share (Class B equiv)',
    secSource: 'Finnhub EarningsCalendar Class A -> Class B (/1500 per 10-K Footnote [1])',
    reason: 'Normalize Class A quarterly Operating EPS ($7,594.57 est / $9,038.30 act) to Class B scale.',
  },
  {
    table: 'EarningsCalendar',
    symbol: 'BRK.B',
    quarterDate: '2026-03-31',
    fields: ['epsEstimate', 'epsActual'],
    unit: 'USD/share (Class B equiv)',
    secSource: 'Finnhub EarningsCalendar Class A -> Class B (/1500 per 10-K Footnote [1])',
    reason: 'Normalize Class A quarterly Operating EPS ($8,078.52 est / $7,889.45 act) to Class B scale.',
  },
  {
    table: 'EarningsCalendar',
    symbol: 'BRK.B',
    quarterDate: '2025-12-31',
    fields: ['epsEstimate', 'epsActual'],
    unit: 'USD/share (Class B equiv)',
    secSource: 'Finnhub EarningsCalendar Class A -> Class B (/1500 per 10-K Footnote [1])',
    reason: 'Normalize Class A quarterly Operating EPS ($8,431.76 est / $7,093.19 act) to Class B scale.',
  },

  // ── 4. MU FY2020–FY2026 Net PP&E (ASC 842 combined PP&E + finance lease ROU tag) ──
  ...[
    { fy: 2020, end: '2020-09-03', val: 31_031_000_000, filed: '2021-10-08' },
    { fy: 2021, end: '2021-09-02', val: 33_213_000_000, filed: '2022-10-07' },
    { fy: 2022, end: '2022-09-01', val: 38_549_000_000, filed: '2023-10-06' },
    { fy: 2023, end: '2023-08-31', val: 37_928_000_000, filed: '2024-10-04' },
    { fy: 2024, end: '2024-08-29', val: 39_749_000_000, filed: '2025-10-03' },
    { fy: 2025, end: '2025-08-28', val: 46_590_000_000, filed: '2026-10-09' },
    { fy: 2026, end: '2026-09-03', val: 63_310_000_000, filed: '2026-10-09' },
  ].map(
    (r): StatementRepairItem => ({
      table: 'FinancialStatement',
      symbol: 'MU',
      period: 'FY',
      fiscalYear: r.fy,
      periodEnd: r.end,
      field: 'netPPE',
      rawSecValue: r.val,
      unit: 'USD',
      secSource: `SEC EDGAR CompanyFacts CIK0000723125 10-K (filed ${r.filed})`,
      xbrlTag:
        'us-gaap:PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
      reason: 'Backfill missing post-ASC-842 Net PP&E (Micron migrated off PropertyPlantAndEquipmentNet in FY20).',
    }),
  ),

  // ── 4B. META FY2019–FY2025 Net PP&E (C-05: identical ASC 842 tag migration after FY18) ──
  ...[
    { fy: 2019, end: '2019-12-31', val: 35_323_000_000, filed: '2021-01-28' },
    { fy: 2020, end: '2020-12-31', val: 45_633_000_000, filed: '2022-02-03' },
    { fy: 2021, end: '2021-12-31', val: 57_809_000_000, filed: '2023-02-02' },
    { fy: 2022, end: '2022-12-31', val: 79_518_000_000, filed: '2024-02-02' },
    { fy: 2023, end: '2023-12-31', val: 96_587_000_000, filed: '2025-01-30' },
    { fy: 2024, end: '2024-12-31', val: 121_346_000_000, filed: '2026-01-29' },
    { fy: 2025, end: '2025-12-31', val: 176_400_000_000, filed: '2026-01-29' },
  ].map(
    (r): StatementRepairItem => ({
      table: 'FinancialStatement',
      symbol: 'META',
      period: 'FY',
      fiscalYear: r.fy,
      periodEnd: r.end,
      field: 'netPPE',
      rawSecValue: r.val,
      unit: 'USD',
      secSource: `SEC EDGAR CompanyFacts CIK0001326801 10-K (filed ${r.filed})`,
      xbrlTag:
        'us-gaap:PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
      reason: 'Backfill missing post-ASC-842 Net PP&E (Meta migrated off PropertyPlantAndEquipmentNet in FY19).',
    }),
  ),

  // ── 5. NVDA FY2020–FY2023 CapEx (stale null DB rows; tag PaymentsToAcquireProductiveAssets already in parser) ──
  ...[
    {
      fy: 2020,
      end: '2020-01-26',
      val: 489_000_000,
      src: 'SEC Form 10-K FY2022 Investing CF (filed 2022-03-18)',
      tag: 'Purchases related to property and equipment and intangible assets',
    },
    {
      fy: 2021,
      end: '2021-01-31',
      val: 1_128_000_000,
      src: 'SEC Form 10-K FY2022 Investing CF (filed 2022-03-18)',
      tag: 'Purchases related to property and equipment and intangible assets',
    },
    {
      fy: 2022,
      end: '2022-01-30',
      val: 976_000_000,
      src: 'SEC EDGAR CompanyFacts CIK0001045810 10-K (filed 2024-02-21)',
      tag: 'us-gaap:PaymentsToAcquireProductiveAssets',
    },
    {
      fy: 2023,
      end: '2023-01-29',
      val: 1_833_000_000,
      src: 'SEC EDGAR CompanyFacts CIK0001045810 10-K (filed 2025-02-26)',
      tag: 'us-gaap:PaymentsToAcquireProductiveAssets',
    },
  ].map(
    (r): StatementRepairItem => ({
      table: 'FinancialStatement',
      symbol: 'NVDA',
      period: 'FY',
      fiscalYear: r.fy,
      periodEnd: r.end,
      field: 'capex',
      rawSecValue: r.val,
      unit: 'USD',
      secSource: r.src,
      xbrlTag: r.tag,
      reason: 'Backfill stale null CapEx (positive expenditure convention matching FY24–FY26 rows).',
    }),
  ),

  // ── 6. MSFT FY2023–FY2026 Interest Expense (omitted by Finnhub; present in SEC CompanyFacts) ──
  ...[
    { fy: 2023, end: '2023-06-30', val: 1_968_000_000, filed: '2025-07-30' },
    { fy: 2024, end: '2024-06-30', val: 2_935_000_000, filed: '2026-07-29' },
    { fy: 2025, end: '2025-06-30', val: 2_385_000_000, filed: '2026-07-29' },
    { fy: 2026, end: '2026-06-30', val: 3_051_000_000, filed: '2026-07-29' },
  ].map(
    (r): StatementRepairItem => ({
      table: 'FinancialStatement',
      symbol: 'MSFT',
      period: 'FY',
      fiscalYear: r.fy,
      periodEnd: r.end,
      field: 'interestExpense',
      rawSecValue: r.val,
      unit: 'USD',
      secSource: `SEC EDGAR CompanyFacts CIK0000789019 10-K (filed ${r.filed})`,
      xbrlTag: 'us-gaap:InterestExpenseNonoperating',
      reason:
        'Backfill Finnhub-omitted accrual interest expense so EBIT / InterestExpense computes own Interest Coverage (~50.9x in FY26) instead of falling back to Finnhub.',
    }),
  ),
];

/**
 * Validates and resolves the exact target value for any StatementRepairItem.
 * Enforces weighted_avg_diluted basis on every FinancialStatement.sharesOutstanding repair.
 */
export function resolveStatementRepairValue(item: StatementRepairItem): number {
  if (item.field === 'sharesOutstanding') {
    if (!item.shareBasis || !item.sourceShareClass) {
      throw new Error(
        `Missing shareBasis/sourceShareClass metadata for ${item.symbol} ${item.period} ${item.fiscalYear}`,
      );
    }
    const fact = {
      symbol: item.symbol,
      value: item.rawSecValue,
      basis: item.shareBasis,
      shareClass: item.sourceShareClass,
      periodEnd: item.periodEnd,
      source: item.secSource,
    };
    assertCompatibleShareBasis(fact, 'weighted_avg_diluted');
    return normalizeDualClassShareCount(fact, 'weighted_avg_diluted').value;
  }
  if (!Number.isFinite(item.rawSecValue) || item.rawSecValue <= 0) {
    throw new Error(`Invalid positive USD repair value for ${item.symbol} ${item.field}`);
  }
  return item.rawSecValue;
}

export interface DryRunRow {
  table: string;
  symbol: string;
  period: string;
  field: string;
  before: number | null;
  after: number | null;
  wouldChange: boolean;
  unit: string;
  source: string;
  reason: string;
}

/**
 * Pure read-only dry-run evaluator against sanitized Golden-7 fixture JSONs
 * (zero database connection required).
 */
export function runFixtureDryRun(fixturesDir: string): DryRunRow[] {
  const fileMap: Record<string, string> = {
    GOOG: 'goog.json',
    'BRK.B': 'brk-b.json',
    MU: 'mu.json',
    NVDA: 'nvda.json',
    MSFT: 'msft.json',
  };
  const cache: Record<string, any> = {};
  const load = (sym: string) => {
    const file = fileMap[sym];
    if (!file) return null;
    if (!cache[sym]) {
      cache[sym] = JSON.parse(
        fs.readFileSync(path.join(fixturesDir, file), 'utf8'),
      );
    }
    return cache[sym];
  };

  const rows: DryRunRow[] = [];
  for (const item of STAGE1B_REPAIR_PLAN) {
    const fx = load(item.symbol);
    if (item.table === 'FinancialStatement') {
      const stmt = (fx?.statements ?? []).find(
        (s: any) => s.period === item.period && s.fiscalYear === item.fiscalYear,
      );
      const before: number | null = stmt ? (stmt[item.field] ?? null) : null;
      const after = resolveStatementRepairValue(item);
      const wouldChange =
        before == null || Math.abs(before - after) / Math.max(1, Math.abs(after)) > 0.001;
      rows.push({
        table: item.table,
        symbol: item.symbol,
        period: `${item.period} ${item.fiscalYear} (${item.periodEnd})`,
        field: item.field,
        before,
        after,
        wouldChange,
        unit: item.unit,
        source: item.secSource,
        reason: item.reason,
      });
    } else {
      const ec = (fx.earnings ?? fx.earningsCalendar ?? []).find(
        (e: any) => String(e.date ?? '').slice(0, 10) === item.quarterDate,
      );
      for (const f of item.fields) {
        const before: number | null = ec ? (ec[f] ?? null) : null;
        const norm = normalizeDualClassEps(item.symbol, before);
        const after = norm ? norm.value : null;
        const wouldChange = Boolean(norm?.converted);
        rows.push({
          table: item.table,
          symbol: item.symbol,
          period: item.quarterDate,
          field: f,
          before,
          after,
          wouldChange,
          unit: item.unit,
          source: item.secSource,
          reason: item.reason,
        });
      }
    }
  }
  return rows;
}

/**
 * Generates an explicit pre-apply SQLite backup & rollback procedure so
 * every production DB repair is 100% reversible in seconds.
 */
export function buildBackupAndRollbackProcedure(
  dbPath: string,
  rows: DryRunRow[],
  timestamp = new Date().toISOString().replace(/[:.]/g, '-'),
): { backupCommand: string; rollbackCommand: string; rollbackSql: string[] } {
  const backupFile = `${dbPath}.bak-stage1b-${timestamp}`;
  const backupCommand = `sqlite3 "${dbPath}" ".backup '${backupFile}'" && ls -lh "${backupFile}"`;
  const rollbackCommand = `pm2 stop all && cp "${backupFile}" "${dbPath}" && pm2 restart all`;
  const rollbackSql = rows
    .filter((r) => r.wouldChange && r.table === 'FinancialStatement')
    .map((r) => {
      const [period, fyStr] = r.period.split(' ');
      const beforeSql = r.before == null ? 'NULL' : String(r.before);
      return `UPDATE FinancialStatement SET ${r.field} = ${beforeSql} WHERE symbol = '${r.symbol}' AND period = '${period}' AND fiscalYear = ${fyStr};`;
    });
  return { backupCommand, rollbackCommand, rollbackSql };
}

export interface SqliteDryRunRow extends DryRunRow {
  rowId: string | null;
  missingRow: boolean;
}

/**
 * Evaluates (and optionally applies in a single transaction) the authorized
 * STAGE1B_REPAIR_PLAN directly against a SQLite database file.
 * Default `apply = false` opens the database in strict `{ readonly: true }` mode.
 */
export function runSqliteRepair(
  dbPath: string,
  options: { apply: boolean },
): { rows: SqliteDryRunRow[]; appliedCount: number; missingCount: number } {
  // Lazy CJS require (works in both ESM tsx and CJS Jest) so unit tests never touch SQLite bindings.
  const req = createRequire(path.join(process.cwd(), 'package.json'));
  const Database = req('better-sqlite3');
  const db = new Database(dbPath, { readonly: !options.apply });

  try {
    const stmtSelect = db.prepare(
      'SELECT id, sharesOutstanding, netPPE, capex, interestExpense FROM FinancialStatement WHERE symbol = ? AND period = ? AND fiscalYear = ? LIMIT 1',
    );
    const ecSelectAll = db.prepare(
      'SELECT id, date, epsEstimate, epsActual FROM EarningsCalendar WHERE ticker = ? ORDER BY date DESC',
    );

    const rows: SqliteDryRunRow[] = [];
    const pendingOps: Array<{ table: 'FinancialStatement' | 'EarningsCalendar'; id: string; field: string; value: number }> = [];

    const ecCache = new Map<string, Array<{ id: string; dateStr: string; epsEstimate: number | null; epsActual: number | null }>>();
    const loadEc = (sym: string) => {
      if (!ecCache.has(sym)) {
        const raw = ecSelectAll.all(sym) as Array<{ id: string; date: number | string; epsEstimate: number | null; epsActual: number | null }>;
        ecCache.set(
          sym,
          raw.map((r) => ({
            id: r.id,
            dateStr:
              typeof r.date === 'number'
                ? new Date(r.date).toISOString().slice(0, 10)
                : String(r.date).slice(0, 10),
            epsEstimate: r.epsEstimate,
            epsActual: r.epsActual,
          })),
        );
      }
      return ecCache.get(sym)!;
    };

    for (const item of STAGE1B_REPAIR_PLAN) {
      if (item.table === 'FinancialStatement') {
        const existing = stmtSelect.get(item.symbol, item.period, item.fiscalYear) as Record<string, any> | undefined;
        const after = resolveStatementRepairValue(item);
        const before: number | null = existing ? (existing[item.field] ?? null) : null;
        const missingRow = !existing;
        const wouldChange =
          !missingRow &&
          (before == null || Math.abs(before - after) / Math.max(1, Math.abs(after)) > 0.001);
        rows.push({
          rowId: existing?.id ?? null,
          missingRow,
          table: item.table,
          symbol: item.symbol,
          period: `${item.period} ${item.fiscalYear} (${item.periodEnd})`,
          field: item.field,
          before,
          after,
          wouldChange,
          unit: item.unit,
          source: item.secSource,
          reason: item.reason,
        });
        if (wouldChange && existing?.id) {
          pendingOps.push({ table: 'FinancialStatement', id: existing.id, field: item.field, value: after });
        }
      } else {
        const ec = loadEc(item.symbol).find((e) => e.dateStr === item.quarterDate);
        for (const f of item.fields) {
          const before: number | null = ec ? (ec[f] ?? null) : null;
          const norm = normalizeDualClassEps(item.symbol, before);
          const after = norm ? norm.value : null;
          const missingRow = !ec;
          const wouldChange = !missingRow && Boolean(norm?.converted) && after != null;
          rows.push({
            rowId: ec?.id ?? null,
            missingRow,
            table: item.table,
            symbol: item.symbol,
            period: item.quarterDate,
            field: f,
            before,
            after,
            wouldChange,
            unit: item.unit,
            source: item.secSource,
            reason: item.reason,
          });
          if (wouldChange && ec?.id && after != null) {
            pendingOps.push({ table: 'EarningsCalendar', id: ec.id, field: f, value: after });
          }
        }
      }
    }

    const ALLOWED_FS_FIELDS = new Set(['sharesOutstanding', 'netPPE', 'capex', 'interestExpense']);
    const ALLOWED_EC_FIELDS = new Set(['epsEstimate', 'epsActual']);

    let appliedCount = 0;
    if (options.apply && pendingOps.length > 0) {
      const tx = db.transaction(() => {
        for (const op of pendingOps) {
          if (op.table === 'FinancialStatement') {
            if (!ALLOWED_FS_FIELDS.has(op.field)) throw new Error(`Disallowed FS field: ${op.field}`);
            const info = db
              .prepare(`UPDATE FinancialStatement SET ${op.field} = ?, updatedAt = ? WHERE id = ?`)
              .run(op.value, Date.now(), op.id);
            appliedCount += info.changes;
          } else {
            if (!ALLOWED_EC_FIELDS.has(op.field)) throw new Error(`Disallowed EC field: ${op.field}`);
            const info = db
              .prepare(`UPDATE EarningsCalendar SET ${op.field} = ?, updatedAt = ? WHERE id = ?`)
              .run(op.value, Date.now(), op.id);
            appliedCount += info.changes;
          }
        }
      });
      tx();
    }

    return {
      rows,
      appliedCount,
      missingCount: rows.filter((r) => r.missingRow).length,
    };
  } finally {
    db.close();
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const applyRequested = args.has('--apply');
  const confirmRequested = args.has('--confirm-stage1b');
  const dbArg = argv.find((a) => a.startsWith('--db='));
  const dbPath = dbArg ? dbArg.slice('--db='.length) : null;

  if (applyRequested && !confirmRequested) {
    console.error('Refusing --apply without explicit --confirm-stage1b flag.');
    process.exit(1);
  }

  if (dbPath) {
    const modeLabel = applyRequested ? 'APPLY' : 'DRY-RUN | READ-ONLY';
    const res = runSqliteRepair(dbPath, { apply: applyRequested });
    const changing = res.rows.filter((r) => r.wouldChange);
    console.log(
      `[STAGE 1B ${modeLabel}] DB=${dbPath} | Evaluated=${res.rows.length} | ${applyRequested ? 'Applied' : 'WouldChange'}=${applyRequested ? res.appliedCount : changing.length} | Skipped=${res.rows.length - changing.length - res.missingCount} | MissingRows=${res.missingCount}`,
    );
    for (const r of res.rows) {
      const tag = r.missingRow ? 'MISS  ' : r.wouldChange ? (applyRequested ? 'APPLIED' : 'UPDATE') : 'SKIP  ';
      console.log(
        `  ${tag} | ${r.table} | ${r.symbol} | ${r.period} | ${r.field}: ${r.before ?? 'NULL'} -> ${r.after} (${r.unit}) [id=${r.rowId ?? 'NONE'}]`,
      );
    }
    return;
  }

  if (applyRequested) {
    console.error('Refusing --apply without explicit --db=<sqlite-path>.');
    process.exit(1);
  }

  const fixturesDir = path.resolve(
    process.cwd(),
    'src/__tests__/fixtures/golden7',
  );
  const rows = runFixtureDryRun(fixturesDir);
  const changing = rows.filter((r) => r.wouldChange);
  console.log(
    `[STAGE 1B DRY-RUN | FIXTURES | READ-ONLY] Evaluated ${rows.length} candidate field updates; ${changing.length} would change, ${rows.length - changing.length} already clean (idempotent).`,
  );
  for (const r of rows) {
    console.log(
      `  ${r.wouldChange ? 'UPDATE' : 'SKIP  '} | ${r.table} | ${r.symbol} | ${r.period} | ${r.field}: ${r.before ?? 'NULL'} -> ${r.after} (${r.unit})`,
    );
  }
}

const isDirectCli =
  typeof process !== 'undefined' &&
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).endsWith('stage1b-repair-financials.ts');

if (isDirectCli) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
