'use client';

import { useMemo, useState } from 'react';
import type { FinancialStatement } from './types';
import { filterStatementsByViewMode } from '@/lib/utils/chartUtils';
import { formatFiscalPeriodLabel } from '@/lib/utils/format';

type StatementKind = 'income' | 'balance' | 'cashflow';
type PeriodMode = 'annual' | 'quarterly';
type ValueMode = 'usd' | 'yoy' | 'pctRev';

interface MetricRowDef {
  key: string;
  label: string;
  bold?: boolean;
  /** 'usd' = dollar value, 'perShare' = $/sh, 'shares' = share count, 'pct' = ratio */
  unit: 'usd' | 'perShare' | 'shares' | 'pct';
  getValue: (s: FinancialStatement) => number | null;
}

function getFcf(s: FinancialStatement): number | null {
  if (s.operatingCashFlow == null || s.capex == null) return null;
  return s.operatingCashFlow - Math.abs(s.capex);
}

function getEffectiveLiabilities(s: FinancialStatement): number | null {
  if (s.totalLiabilities != null && s.totalLiabilities > 0) return s.totalLiabilities;
  if (s.totalAssets != null && s.totalEquity != null && s.totalAssets > s.totalEquity) {
    return s.totalAssets - s.totalEquity;
  }
  return null;
}

const ROWS_BY_KIND: Record<StatementKind, MetricRowDef[]> = {
  income: [
    { key: 'revenue', label: 'Revenue', bold: true, unit: 'usd', getValue: (s) => s.revenue },
    { key: 'grossProfit', label: 'Gross Profit', unit: 'usd', getValue: (s) => s.grossProfit },
    {
      key: 'grossMargin',
      label: 'Gross Margin %',
      unit: 'pct',
      getValue: (s) => (s.grossProfit != null && s.revenue && s.revenue > 0 ? s.grossProfit / s.revenue : null),
    },
    { key: 'ebit', label: 'Operating Income (EBIT)', bold: true, unit: 'usd', getValue: (s) => s.ebit },
    {
      key: 'opMargin',
      label: 'Operating Margin %',
      unit: 'pct',
      getValue: (s) => (s.ebit != null && s.revenue && s.revenue > 0 ? s.ebit / s.revenue : null),
    },
    { key: 'interestExpense', label: 'Interest Expense', unit: 'usd', getValue: (s) => s.interestExpense ?? null },
    { key: 'netIncome', label: 'Net Income', bold: true, unit: 'usd', getValue: (s) => s.netIncome },
    {
      key: 'netMargin',
      label: 'Net Margin %',
      unit: 'pct',
      getValue: (s) => (s.netIncome != null && s.revenue && s.revenue > 0 ? s.netIncome / s.revenue : null),
    },
    {
      key: 'eps',
      label: 'EPS (Derived)',
      bold: true,
      unit: 'perShare',
      getValue: (s) => {
        const ni = s.netIncomeCommon ?? s.netIncome;
        return ni != null && s.sharesOutstanding != null && s.sharesOutstanding > 0
          ? ni / s.sharesOutstanding
          : null;
      },
    },
    { key: 'shares', label: 'Shares Outstanding', unit: 'shares', getValue: (s) => s.sharesOutstanding },
  ],
  balance: [
    { key: 'cash', label: 'Cash & Short-Term Inv.', bold: true, unit: 'usd', getValue: (s) => s.cashAndEquivalents },
    { key: 'currentAssets', label: 'Total Current Assets', unit: 'usd', getValue: (s) => s.currentAssets ?? null },
    { key: 'netPPE', label: 'Property, Plant & Equip.', unit: 'usd', getValue: (s) => s.netPPE ?? null },
    { key: 'totalAssets', label: 'Total Assets', bold: true, unit: 'usd', getValue: (s) => s.totalAssets ?? null },
    { key: 'currentLiabilities', label: 'Total Current Liabilities', unit: 'usd', getValue: (s) => s.currentLiabilities ?? null },
    { key: 'totalDebt', label: 'Financial Debt (ex. leases)', unit: 'usd', getValue: (s) => s.totalDebt },
    { key: 'totalLiabilities', label: 'Total Liabilities', bold: true, unit: 'usd', getValue: getEffectiveLiabilities },
    { key: 'retainedEarnings', label: 'Retained Earnings', unit: 'usd', getValue: (s) => s.retainedEarnings ?? null },
    { key: 'totalEquity', label: "Stockholders' Equity", bold: true, unit: 'usd', getValue: (s) => s.totalEquity ?? null },
    {
      key: 'netDebt',
      label: 'Net Debt (Debt − Cash)',
      unit: 'usd',
      getValue: (s) => (s.totalDebt != null && s.cashAndEquivalents != null ? s.totalDebt - s.cashAndEquivalents : null),
    },
  ],
  cashflow: [
    { key: 'netIncome', label: 'Net Income', unit: 'usd', getValue: (s) => s.netIncome },
    { key: 'ocf', label: 'Operating Cash Flow', bold: true, unit: 'usd', getValue: (s) => s.operatingCashFlow },
    {
      key: 'capex',
      label: 'Capital Expenditures',
      unit: 'usd',
      getValue: (s) => (s.capex != null ? -Math.abs(s.capex) : null),
    },
    { key: 'fcf', label: 'Free Cash Flow (FCF)', bold: true, unit: 'usd', getValue: getFcf },
    {
      key: 'fcfMargin',
      label: 'FCF Margin %',
      unit: 'pct',
      getValue: (s) => {
        const fcf = getFcf(s);
        return fcf != null && s.revenue && s.revenue > 0 ? fcf / s.revenue : null;
      },
    },
    { key: 'sbc', label: 'Stock-Based Compensation', unit: 'usd', getValue: (s) => s.sbc },
    {
      key: 'trueFcf',
      label: 'True FCF (FCF − SBC)',
      bold: true,
      unit: 'usd',
      getValue: (s) => {
        const fcf = getFcf(s);
        if (fcf == null || s.sbc == null) return null;
        return fcf - Math.abs(s.sbc);
      },
    },
  ],
};

function fmtUsd(v: number): string {
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function fmtShares(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function colLabel(s: FinancialStatement): string {
  return formatFiscalPeriodLabel(s.fiscalPeriod || s.period, s.fiscalYear, s.endDate, { compact: true });
}

function colEndDateShort(s: FinancialStatement): string | null {
  if (!s.endDate) return null;
  const d = new Date(s.endDate);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

/**
 * Match the true prior-year statement by (fiscalYear - 1, fiscalPeriod)
 * rather than positional index arithmetic (which breaks whenever any
 * intermediate quarter or year is missing from history).
 */
export function findPriorYearStatement(
  stmt: FinancialStatement,
  byPeriodKey: ReadonlyMap<string, FinancialStatement>,
): FinancialStatement | undefined {
  return byPeriodKey.get(`${stmt.fiscalYear - 1}-${stmt.fiscalPeriod}`);
}

export function FinancialStatementsTable({
  ticker,
  statements,
}: {
  ticker: string;
  statements: FinancialStatement[];
}) {
  const [kind, setKind] = useState<StatementKind>('income');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('annual');
  const [valueMode, setValueMode] = useState<ValueMode>('usd');

  const { columns, stmtByPeriodKey } = useMemo(() => {
    // Balance sheet items are point-in-time snapshots (never de-cumulate).
    // SEC 10-K year-end balances are stored as `FY` rather than `Q4`, so in
    // quarterly Balance Sheet mode we also map each `FY` row to `Q4` when no
    // explicit Q4 row exists (otherwise Q4 disappears across every fiscal year).
    const source =
      periodMode === 'annual'
        ? statements.filter((s) => s.period === 'annual' || s.fiscalPeriod === 'FY')
        : kind === 'balance'
          ? (() => {
              const qRows = statements.filter(
                (s) => s.period === 'quarterly' || (s.fiscalPeriod && s.fiscalPeriod.startsWith('Q')),
              );
              const yearsWithQ4 = new Set(qRows.filter((s) => s.fiscalPeriod === 'Q4').map((s) => s.fiscalYear));
              const fyAsQ4 = statements
                .filter((s) => (s.period === 'annual' || s.fiscalPeriod === 'FY') && !yearsWithQ4.has(s.fiscalYear))
                .map((s) => ({ ...s, fiscalPeriod: 'Q4', period: 'Q4' }));
              return [...qRows, ...fyAsQ4];
            })()
          : filterStatementsByViewMode(statements, 'quarterly');

    // Deduplicate by fiscalYear+fiscalPeriod (newest endDate wins), sort newest -> oldest
    const byKey = new Map<string, FinancialStatement>();
    for (const s of source) {
      const k = `${s.fiscalYear}-${s.fiscalPeriod}`;
      const existing = byKey.get(k);
      if (!existing || new Date(s.endDate).getTime() > new Date(existing.endDate).getTime()) {
        byKey.set(k, s);
      }
    }
    const sorted = Array.from(byKey.values()).sort(
      (a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime(),
    );
    return {
      columns: sorted.slice(0, periodMode === 'annual' ? 10 : 12),
      stmtByPeriodKey: byKey,
    };
  }, [statements, periodMode, kind]);

  const rows = ROWS_BY_KIND[kind];
  const canPctRev = kind !== 'balance';

  const getCellDisplay = (row: MetricRowDef, colIdx: number): { text: string; tone?: 'pos' | 'neg' | undefined } => {
    const stmt = columns[colIdx]!;
    const val = row.getValue(stmt);
    if (val == null || !Number.isFinite(val)) return { text: '—' };

    if (valueMode === 'yoy') {
      // Compare strictly against the same fiscal period in the prior fiscal year
      const prevStmt = findPriorYearStatement(stmt, stmtByPeriodKey);
      if (!prevStmt) return { text: '—' };
      const prevVal = row.getValue(prevStmt);
      if (prevVal == null || !Number.isFinite(prevVal) || prevVal === 0) return { text: '—' };
      if (row.unit === 'pct') {
        const bpsDiff = (val - prevVal) * 100;
        return {
          text: `${bpsDiff >= 0 ? '+' : ''}${bpsDiff.toFixed(1)}pp`,
          tone: bpsDiff > 0.05 ? 'pos' : bpsDiff < -0.05 ? 'neg' : undefined,
        };
      }
      const yoy = ((val - prevVal) / Math.abs(prevVal)) * 100;
      return {
        text: `${yoy >= 0 ? '+' : ''}${yoy.toFixed(1)}%`,
        tone: yoy > 0.5 ? 'pos' : yoy < -0.5 ? 'neg' : undefined,
      };
    }

    if (valueMode === 'pctRev' && canPctRev && row.unit === 'usd') {
      const rev = stmt.revenue;
      if (!rev || rev <= 0) return { text: '—' };
      return { text: `${((val / rev) * 100).toFixed(1)}%` };
    }

    if (row.unit === 'pct') return { text: `${(val * 100).toFixed(1)}%` };
    if (row.unit === 'perShare') return { text: `${val < 0 ? '-' : ''}$${Math.abs(val).toFixed(2)}` };
    if (row.unit === 'shares') return { text: fmtShares(val) };
    return { text: fmtUsd(val) };
  };

  const handleExportCsv = () => {
    const header = ['Metric', ...columns.map(colLabel)];
    const csvRows = [header.join(',')];
    for (const row of rows) {
      const cells = columns.map((s) => {
        const v = row.getValue(s);
        return v == null || !Number.isFinite(v) ? '' : String(Number(v.toFixed(4)));
      });
      csvRows.push([`"${row.label}"`, ...cells].join(','));
    }
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ticker}_${kind}_${periodMode}_financials.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (columns.length === 0) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-6 text-center text-sm text-gray-500 dark:text-gray-400">
        No {periodMode} financial statements available for {ticker}.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Financial statement type">
          {([
            ['income', 'Income Statement'],
            ['balance', 'Balance Sheet'],
            ['cashflow', 'Cash Flow'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={kind === id}
              onClick={() => {
                setKind(id);
                if (id === 'balance' && valueMode === 'pctRev') setValueMode('usd');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                kind === id
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                  : 'bg-gray-100 text-gray-600 hover:text-gray-900 dark:bg-gray-800 dark:text-gray-400 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Annual / Quarterly */}
          <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 p-0.5 text-[11px] font-semibold">
            {(['annual', 'quarterly'] as const).map((pm) => (
              <button
                key={pm}
                type="button"
                onClick={() => setPeriodMode(pm)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  periodMode === pm
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {pm === 'annual' ? 'Annual' : 'Quarterly'}
              </button>
            ))}
          </div>

          {/* Value mode: $ / YoY% / %Rev */}
          <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 p-0.5 text-[11px] font-semibold">
            {([
              ['usd', '$'],
              ['yoy', 'YoY %'],
              ...(canPctRev ? ([['pctRev', '% Rev']] as const) : []),
            ] as const).map(([vm, lbl]) => (
              <button
                key={vm}
                type="button"
                onClick={() => setValueMode(vm)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  valueMode === vm
                    ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            title="Download raw statement numbers as CSV"
          >
            ↓ CSV
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="relative rounded-lg border border-gray-100 dark:border-gray-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] sm:text-xs tabular-nums border-collapse">
            <thead className="bg-gray-50/90 dark:bg-gray-800/60 text-[10px] sm:text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 border-b border-gray-200/80 dark:border-gray-700">
              <tr>
                <th scope="col" className="sticky left-0 z-10 bg-gray-50 dark:bg-gray-800 px-2 sm:px-3 py-2 text-left font-semibold min-w-[116px] max-w-[126px] sm:min-w-[180px] sm:max-w-none shadow-[1px_0_0_rgba(0,0,0,0.06)] dark:shadow-[1px_0_0_rgba(255,255,255,0.06)]">
                  Line Item ({periodMode === 'annual' ? `${columns.length}Y` : `${columns.length}Q`})
                </th>
                {columns.map((c) => {
                  const endSub = colEndDateShort(c);
                  return (
                    <th key={`${c.fiscalYear}-${c.fiscalPeriod}`} scope="col" className="px-2 sm:px-2.5 py-2 text-right font-semibold whitespace-nowrap">
                      <div>{colLabel(c)}</div>
                      {endSub && (
                        <div className="text-[9px] font-normal normal-case tracking-normal text-gray-400 dark:text-gray-500">
                          {endSub}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className={
                    row.bold
                      ? 'bg-gray-50/40 dark:bg-gray-800/20 hover:bg-gray-100/60 dark:hover:bg-gray-800/50'
                      : 'hover:bg-gray-50/60 dark:hover:bg-gray-800/30'
                  }
                >
                  <td
                    className={`sticky left-0 z-10 bg-white dark:bg-gray-900 px-2 sm:px-3 py-1.5 sm:py-2 max-w-[126px] sm:max-w-none sm:whitespace-nowrap leading-tight shadow-[1px_0_0_rgba(0,0,0,0.06)] dark:shadow-[1px_0_0_rgba(255,255,255,0.06)] ${
                      row.bold
                        ? 'font-semibold text-gray-900 dark:text-white'
                        : 'text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {row.label}
                  </td>
                  {columns.map((c, idx) => {
                    const cell = getCellDisplay(row, idx);
                    const toneCls =
                      cell.tone === 'pos'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : cell.tone === 'neg'
                          ? 'text-rose-600 dark:text-rose-400'
                          : row.bold
                            ? 'text-gray-900 dark:text-white font-semibold'
                            : 'text-gray-700 dark:text-gray-300';
                    return (
                      <td
                        key={`${row.key}-${c.fiscalYear}-${c.fiscalPeriod}`}
                        className={`px-2 sm:px-2.5 py-1.5 sm:py-2 text-right whitespace-nowrap ${toneCls}`}
                      >
                        {cell.text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none sm:hidden absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-white/85 dark:from-gray-900/85 to-transparent"
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-gray-400 dark:text-gray-500">
        <p>
          Source: SEC EDGAR XBRL filings (10-K / 10-Q). Values in USD; fiscal period with calendar period-end date shown.{' '}
          {kind === 'income' ? 'EPS (Derived) = Net Income / Period Shares. ' : ''}
          {periodMode === 'quarterly' && kind !== 'balance'
            ? 'Quarterly income & cash-flow figures are de-cumulated to standalone 3-month quarters.'
            : 'Newest period on the left.'}
        </p>
        <span className="sm:hidden shrink-0 font-medium text-blue-600/80 dark:text-blue-400/80">Swipe →</span>
      </div>
    </div>
  );
}
