'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { FinancialStatement } from './types';
import { filterStatementsByViewMode } from '@/lib/utils/chartUtils';
import { formatFiscalPeriodLabel } from '@/lib/utils/format';

type StatementKind = 'income' | 'balance' | 'cashflow' | 'shares';
type PeriodMode = 'annual' | 'quarterly';
type ValueMode = 'usd' | 'yoy' | 'pctRev';

interface MetricRowDef {
  key: string;
  label: string;
  bold?: boolean;
  /** Lower values are healthier (shares, SBC, debt) — inverts green/red 5Y trend coloring. */
  lowerIsBetter?: boolean;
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
    { key: 'currentLiabilities', label: 'Total Current Liabilities', lowerIsBetter: true, unit: 'usd', getValue: (s) => s.currentLiabilities ?? null },
    { key: 'totalDebt', label: 'Financial Debt (ex. leases)', lowerIsBetter: true, unit: 'usd', getValue: (s) => s.totalDebt },
    { key: 'totalLiabilities', label: 'Total Liabilities', bold: true, lowerIsBetter: true, unit: 'usd', getValue: getEffectiveLiabilities },
    { key: 'retainedEarnings', label: 'Retained Earnings', unit: 'usd', getValue: (s) => s.retainedEarnings ?? null },
    { key: 'totalEquity', label: "Stockholders' Equity", bold: true, unit: 'usd', getValue: (s) => s.totalEquity ?? null },
    {
      key: 'netDebt',
      label: 'Net Debt (Debt − Cash)',
      lowerIsBetter: true,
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
    { key: 'sbc', label: 'Stock-Based Compensation', lowerIsBetter: true, unit: 'usd', getValue: (s) => s.sbc },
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
  shares: [
    { key: 'shares', label: 'Shares Outstanding', bold: true, lowerIsBetter: true, unit: 'shares', getValue: (s) => s.sharesOutstanding },
    { key: 'sbc', label: 'Stock-Based Compensation', lowerIsBetter: true, unit: 'usd', getValue: (s) => s.sbc },
    {
      key: 'sbcRev',
      label: 'SBC / Revenue %',
      lowerIsBetter: true,
      unit: 'pct',
      getValue: (s) => (s.sbc != null && s.revenue && s.revenue > 0 ? Math.abs(s.sbc) / s.revenue : null),
    },
    {
      key: 'sbcNi',
      label: 'SBC / Net Income %',
      lowerIsBetter: true,
      unit: 'pct',
      getValue: (s) => (s.sbc != null && s.netIncome && s.netIncome > 0 ? Math.abs(s.sbc) / s.netIncome : null),
    },
    { key: 'fcf', label: 'Free Cash Flow (FCF)', unit: 'usd', getValue: getFcf },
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

const STATEMENT_TITLES: Record<StatementKind, string> = {
  income: 'Income Statement',
  balance: 'Balance Sheet',
  cashflow: 'Cash Flow Statement',
  shares: 'Share Count, SBC & True FCF',
};

/** Crisp 92×22 inline SVG sparkline showing the multi-year direction of a statement line item. */
function RowSparkline({ values, lowerIsBetter = false }: { values: Array<number | null>; lowerIsBetter?: boolean }) {
  const pts = values
    .map((v, i) => (v != null && Number.isFinite(v) ? { i, v } : null))
    .filter((p): p is { i: number; v: number } => p !== null);
  if (pts.length < 2) return <span className="inline-block w-[92px] text-center text-gray-300 dark:text-gray-700">—</span>;
  const minV = Math.min(...pts.map((p) => p.v));
  const maxV = Math.max(...pts.map((p) => p.v));
  const spanV = maxV - minV || 1;
  const spanX = Math.max(1, values.length - 1);
  const W = 92, H = 22, padX = 3, padY = 3;
  const mapped = pts.map((p) => ({
    x: padX + (p.i / spanX) * (W - padX * 2),
    y: padY + (1 - (p.v - minV) / spanV) * (H - padY * 2),
  }));
  const coords = mapped.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const first = mapped[0]!;
  const last = mapped[mapped.length - 1]!;
  const areaPath = `M ${first.x.toFixed(1)} ${(H - 1).toFixed(1)} L ${mapped.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} L ${last.x.toFixed(1)} ${(H - 1).toFixed(1)} Z`;
  const delta = pts[pts.length - 1]!.v - pts[0]!.v;
  const good = lowerIsBetter ? delta <= 0 : delta >= 0;
  const stroke = Math.abs(delta) < spanV * 0.02 ? '#94a3b8' : good ? '#10b981' : '#ef4444';
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="inline-block align-middle overflow-visible" aria-hidden="true">
      <path d={areaPath} fill={stroke} fillOpacity={0.1} />
      <polyline fill="none" stroke={stroke} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" points={coords} />
      <circle cx={last.x} cy={last.y} r={2.2} fill={stroke} />
    </svg>
  );
}

/** Compute true annualized 5Y CAGR (for $/perShare/shares) or 5Y delta in pp (for % ratios) over annual columns. */
export function computeFiveYearTrend(
  row: Pick<MetricRowDef, 'unit' | 'lowerIsBetter' | 'getValue'>,
  columns: FinancialStatement[],
): { text: string; tone?: 'pos' | 'neg'; title?: string } | null {
  if (columns.length < 3) return null;
  const endStmt = columns[columns.length - 1]!;
  const endVal = row.getValue(endStmt);
  if (endVal == null || !Number.isFinite(endVal)) return null;

  // Prefer the column ~5 years prior (fallback to oldest available >= 2 years prior)
  const targetYear = endStmt.fiscalYear - 5;
  let startStmt = columns.find((c) => c.fiscalYear === targetYear);
  if (!startStmt) {
    const candidates = columns.filter((c) => endStmt.fiscalYear - c.fiscalYear >= 2 && row.getValue(c) != null);
    if (!candidates.length) return null;
    startStmt = candidates.reduce((best, cur) =>
      Math.abs(cur.fiscalYear - targetYear) < Math.abs(best.fiscalYear - targetYear) ? cur : best,
    );
  }
  const startVal = row.getValue(startStmt);
  const years = endStmt.fiscalYear - startStmt.fiscalYear;
  if (startVal == null || !Number.isFinite(startVal) || years < 2) return null;

  if (row.unit === 'pct') {
    const pp = (endVal - startVal) * 100;
    const good = row.lowerIsBetter ? pp < -0.2 : pp > 0.2;
    const bad = row.lowerIsBetter ? pp > 0.2 : pp < -0.2;
    return {
      text: `${pp >= 0 ? '+' : ''}${pp.toFixed(1)}pp`,
      title: `${years}Y absolute margin change (percentage points)`,
      ...(good ? { tone: 'pos' as const } : bad ? { tone: 'neg' as const } : {}),
    };
  }

  if (row.unit === 'shares') {
    if (startVal <= 0 || endVal <= 0) return null;
    const cagr = (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
    const totalChg = ((endVal - startVal) / startVal) * 100;
    if (!Number.isFinite(cagr)) return null;
    const good = cagr < -0.2;
    const bad = cagr > 0.2;
    return {
      text: `${cagr >= 0 ? '+' : ''}${cagr.toFixed(1)}%`,
      title: `${years}Y annualized share count CAGR (${totalChg >= 0 ? '+' : ''}${totalChg.toFixed(1)}% cumulative ${years}Y change)`,
      ...(good ? { tone: 'pos' as const } : bad ? { tone: 'neg' as const } : {}),
    };
  }

  // Outflow rows displayed as negative (e.g. Capital Expenditures) share a
  // negative sign on both endpoints — compute growth rate on their magnitudes
  // rather than returning null. Mixed-sign endpoints remain null (N/M).
  const bothPositive = startVal > 0 && endVal > 0;
  const bothNegative = startVal < 0 && endVal < 0;
  if (!bothPositive && !bothNegative) return null;
  const cagr = (Math.pow(Math.abs(endVal) / Math.abs(startVal), 1 / years) - 1) * 100;
  if (!Number.isFinite(cagr) || Math.abs(cagr) > 500) return null;
  const good = row.lowerIsBetter ? cagr < -1 : cagr > 1;
  const bad = row.lowerIsBetter ? cagr > 1 : cagr < -1;
  return {
    text: `${cagr >= 0 ? '+' : ''}${cagr.toFixed(1)}%`,
    title: `${years}Y compound annual growth rate (FY${startStmt.fiscalYear}–FY${endStmt.fiscalYear})`,
    ...(good ? { tone: 'pos' as const } : bad ? { tone: 'neg' as const } : {}),
  };
}

export function FinancialStatementsTable({
  ticker,
  statements,
  lockedKind,
  periodMode: controlledPeriodMode,
  onPeriodModeChange,
}: {
  ticker: string;
  statements: FinancialStatement[];
  /** When set, locks the table to one statement kind and hides the redundant internal 3-tab switcher. */
  lockedKind?: StatementKind;
  /** Optional controlled Annual/Quarterly state (syncs with paired charts above). */
  periodMode?: PeriodMode;
  onPeriodModeChange?: (mode: PeriodMode) => void;
}) {
  const [kindState, setKindState] = useState<StatementKind>(lockedKind ?? 'income');
  const kind = lockedKind ?? kindState;
  const [periodModeState, setPeriodModeState] = useState<PeriodMode>('annual');
  const periodMode = controlledPeriodMode ?? periodModeState;
  const setPeriodMode = (next: PeriodMode) => {
    setPeriodModeState(next);
    onPeriodModeChange?.(next);
  };
  const [valueMode, setValueMode] = useState<ValueMode>('usd');
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);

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
    // Pick the 10 most recent annuals (or 12 quarters), then display chronologically:
    // oldest on the left → newest on the right (matching all charts above).
    const sorted = Array.from(byKey.values()).sort(
      (a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime(),
    );
    return {
      columns: sorted.slice(0, periodMode === 'annual' ? 10 : 12).reverse(),
      stmtByPeriodKey: byKey,
    };
  }, [statements, periodMode, kind]);

  const rows = useMemo(
    () =>
      ROWS_BY_KIND[kind].filter((row) =>
        columns.some((c) => {
          const v = row.getValue(c);
          return v != null && Number.isFinite(v);
        }),
      ),
    [kind, columns],
  );
  const canPctRev = kind !== 'balance' && kind !== 'shares';
  const showTrendCols = periodMode === 'annual' && columns.length >= 3;

  // Chronological tables put the latest period on the far right — on narrow screens,
  // scroll right on mount / period switch so users immediately see the most recent figures.
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 4) return;
    el.scrollLeft = el.scrollWidth;
  }, [kind, periodMode, columns.length]);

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
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
        {lockedKind ? (
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">
              {STATEMENT_TITLES[lockedKind]}
            </h3>
            <span className="text-[11px] text-gray-400 dark:text-gray-500">
              · {periodMode === 'annual' ? `${columns.length}Y annual` : `${columns.length}Q quarterly`}
            </span>
          </div>
        ) : (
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
                  setKindState(id);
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
        )}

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
        <div ref={scrollWrapRef} className="overflow-x-auto">
          <table className="w-full text-[11px] sm:text-xs tabular-nums border-collapse">
            <thead className="bg-gray-50/90 dark:bg-gray-800/60 text-[10px] sm:text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 border-b border-gray-200/80 dark:border-gray-700">
              <tr>
                <th scope="col" className="sticky left-0 z-10 bg-gray-50 dark:bg-gray-800 px-2 sm:px-3 py-2 text-left font-semibold min-w-[116px] max-w-[126px] sm:min-w-[180px] sm:max-w-none shadow-[1px_0_0_rgba(0,0,0,0.06)] dark:shadow-[1px_0_0_rgba(255,255,255,0.06)]">
                  Line Item ({periodMode === 'annual' ? `${columns.length}Y` : `${columns.length}Q`})
                </th>
                <th scope="col" className="hidden md:table-cell px-2.5 py-2 text-center font-semibold whitespace-nowrap w-28">
                  Trend
                </th>
                {columns.map((c, idx) => {
                  const endSub = colEndDateShort(c);
                  const isLatest = idx === columns.length - 1;
                  return (
                    <th
                      key={`${c.fiscalYear}-${c.fiscalPeriod}`}
                      scope="col"
                      className={`px-2 sm:px-2.5 py-2 text-right whitespace-nowrap ${
                        isLatest
                          ? 'font-bold text-gray-900 dark:text-white'
                          : 'font-semibold'
                      }`}
                    >
                      <div>{colLabel(c)}</div>
                      {endSub && (
                        <div className="text-[9px] font-normal normal-case tracking-normal text-gray-400 dark:text-gray-500">
                          {endSub}
                        </div>
                      )}
                    </th>
                  );
                })}
                {showTrendCols && (
                  <th
                    scope="col"
                    title="5-year compound annual growth rate (percentage-point delta for margin ratios)"
                    className="px-2 sm:px-2.5 py-2 text-right font-semibold whitespace-nowrap border-l border-gray-200/70 dark:border-gray-700/70"
                  >
                    <div>5Y CAGR</div>
                    <div className="text-[9px] font-normal normal-case tracking-normal text-gray-400 dark:text-gray-500">
                      ann. / pp
                    </div>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
              {rows.map((row) => {
                const rawVals = columns.map((c) => row.getValue(c));
                const trend = showTrendCols ? computeFiveYearTrend(row, columns) : null;
                return (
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
                  <td className="hidden md:table-cell px-2.5 py-1.5 text-center whitespace-nowrap w-28">
                    <RowSparkline values={rawVals} lowerIsBetter={Boolean(row.lowerIsBetter)} />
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
                  {showTrendCols && (
                    <td
                      className={`px-2 sm:px-2.5 py-1.5 sm:py-2 text-right whitespace-nowrap font-semibold border-l border-gray-100 dark:border-gray-800/80 ${
                        trend?.tone === 'pos'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : trend?.tone === 'neg'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      {trend?.text ?? '—'}
                    </td>
                  )}
                </tr>
                );
              })}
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
            ? 'Quarterly income & cash-flow figures are de-cumulated to standalone 3-month quarters. '
            : ''}
          Chronological order: oldest on the left, latest on the right.
        </p>
        <span className="sm:hidden shrink-0 font-medium text-blue-600/80 dark:text-blue-400/80">Swipe →</span>
      </div>
    </div>
  );
}
