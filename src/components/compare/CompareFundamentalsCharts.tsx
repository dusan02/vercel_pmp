'use client';

import React, { useState } from 'react';
import { useComparePalette } from './ComparePaletteContext';

export interface CompareAnnualPoint {
  year: number;
  revA: number | null;
  revB: number | null;
  fcfA: number | null;
  fcfB: number | null;
  niA: number | null;
  niB: number | null;
  sbcA?: number | null;
  sbcB?: number | null;
}

export interface CompareMarginBar {
  label: string;
  valA: number | null; // percentage value, e.g. 68.5
  valB: number | null;
}

interface CompareFundamentalsChartsProps {
  symbolA: string;
  symbolB: string;
  annualSeries: CompareAnnualPoint[];
  marginBars: CompareMarginBar[];
  revCagrA: number | null;
  revCagrB: number | null;
}

type SeriesKind = 'rev' | 'fcf' | 'ni' | 'sbc';

function fmtUsdShort(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 100e9 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(0)}M`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function CompareFundamentalsCharts({
  symbolA,
  symbolB,
  annualSeries,
  marginBars,
  revCagrA,
  revCagrB,
}: CompareFundamentalsChartsProps) {
  const { colorA, colorB } = useComparePalette();
  const [kind, setKind] = useState<SeriesKind>('rev');

  const hasAnnual = annualSeries.length > 0;
  const hasSbc = annualSeries.some((pt) => pt.sbcA != null || pt.sbcB != null);
  const hasMargins = marginBars.some((m) => m.valA != null || m.valB != null);

  if (!hasAnnual && !hasMargins) return null;

  const getVals = (pt: CompareAnnualPoint): [number | null, number | null] => {
    if (kind === 'rev') return [pt.revA, pt.revB];
    if (kind === 'fcf') return [pt.fcfA, pt.fcfB];
    if (kind === 'ni') return [pt.niA, pt.niB];
    return [pt.sbcA ?? null, pt.sbcB ?? null];
  };

  const maxAbs = Math.max(
    1,
    ...annualSeries.flatMap((pt) => {
      const [a, b] = getVals(pt);
      return [a != null ? Math.abs(a) : 0, b != null ? Math.abs(b) : 0];
    })
  );

  const seriesTabs: Array<readonly [SeriesKind, string]> = hasSbc
    ? [
        ['rev', 'Revenue'],
        ['fcf', 'FCF'],
        ['ni', 'Net Inc.'],
        ['sbc', 'SBC'],
      ]
    : [
        ['rev', 'Revenue'],
        ['fcf', 'FCF'],
        ['ni', 'Net Inc.'],
      ];

  return (
    <section
      aria-label={`Visual financial comparison: ${symbolA} vs ${symbolB}`}
      className="grid grid-cols-1 lg:grid-cols-2 gap-4"
    >
      {/* Left: 5-Year Annual Growth Bars (Revenue / FCF / Net Income / SBC) */}
      {hasAnnual && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  {kind === 'rev'
                    ? '5-Year Revenue Scale'
                    : kind === 'fcf'
                      ? '5-Year Free Cash Flow'
                      : kind === 'ni'
                        ? '5-Year Net Income'
                        : '5-Year Stock-Based Comp (SBC)'}
                </h2>
                {kind === 'rev' && (revCagrA != null || revCagrB != null) && (
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 tabular-nums">
                    CAGR:{' '}
                    <span className="font-semibold" style={{ color: colorA.hex }}>
                      {symbolA} {revCagrA != null ? `${revCagrA >= 0 ? '+' : ''}${revCagrA.toFixed(1)}%` : '—'}
                    </span>
                    {' · '}
                    <span className="font-semibold" style={{ color: colorB.hex }}>
                      {symbolB} {revCagrB != null ? `${revCagrB >= 0 ? '+' : ''}${revCagrB.toFixed(1)}%` : '—'}
                    </span>
                  </p>
                )}
              </div>

              <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-900/70 p-0.5 text-[11px] font-semibold">
                {seriesTabs.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      kind === k
                        ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2 sm:gap-3 items-end h-[185px] pt-6" style={{ gridTemplateColumns: `repeat(${annualSeries.length}, minmax(0, 1fr))` }}>
              {annualSeries.map((pt) => {
                const [vA, vB] = getVals(pt);
                const hA = vA != null ? Math.max(4, Math.round((Math.abs(vA) / maxAbs) * 100)) : 0;
                const hB = vB != null ? Math.max(4, Math.round((Math.abs(vB) / maxAbs) * 100)) : 0;
                return (
                  <div key={pt.year} className="h-full flex flex-col justify-end items-center">
                    <div className="w-full flex-1 flex items-end justify-center gap-1 sm:gap-1.5">
                      <div className="flex-1 max-w-[34px] h-full flex flex-col justify-end items-center">
                        <span
                          className="text-[9px] sm:text-[10px] font-bold tabular-nums mb-1 whitespace-nowrap"
                          style={{ color: colorA.hex }}
                        >
                          {fmtUsdShort(vA)}
                        </span>
                        <div
                          className="w-full rounded-t-md transition-all"
                          style={{
                            height: `${hA}%`,
                            backgroundColor: vA != null && vA < 0 ? colorA.fillRgba : colorA.hex,
                            border: vA != null && vA < 0 ? `1px dashed ${colorA.hex}` : undefined,
                          }}
                          title={`${symbolA} FY${pt.year}: ${fmtUsdShort(vA)}`}
                        />
                      </div>
                      <div className="flex-1 max-w-[34px] h-full flex flex-col justify-end items-center">
                        <span
                          className="text-[9px] sm:text-[10px] font-bold tabular-nums mb-1 whitespace-nowrap"
                          style={{ color: colorB.hex }}
                        >
                          {fmtUsdShort(vB)}
                        </span>
                        <div
                          className="w-full rounded-t-md transition-all"
                          style={{
                            height: `${hB}%`,
                            backgroundColor: vB != null && vB < 0 ? colorB.fillRgba : colorB.hex,
                            border: vB != null && vB < 0 ? `1px dashed ${colorB.hex}` : undefined,
                          }}
                          title={`${symbolB} FY${pt.year}: ${fmtUsdShort(vB)}`}
                        />
                      </div>
                    </div>
                    <div className="mt-2 text-[11px] font-semibold text-gray-500 dark:text-gray-400 tabular-nums">
                      FY{String(pt.year).slice(-2)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-gray-700/70 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
            <div className="flex items-center gap-3 font-semibold">
              <span className="inline-flex items-center gap-1.5" style={{ color: colorA.hex }}>
                <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: colorA.hex }} />
                {symbolA}
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: colorB.hex }}>
                <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: colorB.hex }} />
                {symbolB}
              </span>
            </div>
            <span>Annual SEC 10-K filings</span>
          </div>
        </div>
      )}

      {/* Right: Margins & Capital Efficiency Horizontal Bars */}
      {hasMargins && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Margins &amp; Capital Efficiency (TTM)
              </h2>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span style={{ color: colorA.hex }}>{symbolA}</span>
                <span style={{ color: colorB.hex }}>{symbolB}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              {marginBars.map((row) => {
                const maxVal = Math.max(
                  20,
                  row.valA != null ? Math.abs(row.valA) : 0,
                  row.valB != null ? Math.abs(row.valB) : 0
                );
                const wA = row.valA != null ? Math.max(3, Math.min(100, (Math.max(0, row.valA) / maxVal) * 100)) : 0;
                const wB = row.valB != null ? Math.max(3, Math.min(100, (Math.max(0, row.valB) / maxVal) * 100)) : 0;
                const winA = row.valA != null && row.valB != null && row.valA > row.valB + 0.05;
                const winB = row.valA != null && row.valB != null && row.valB > row.valA + 0.05;

                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-gray-700 dark:text-gray-300">{row.label}</span>
                      <div className="flex items-center gap-2 tabular-nums text-[11px]">
                        <span
                          className={winA ? 'font-bold' : 'font-medium text-gray-600 dark:text-gray-400'}
                          style={winA ? { color: colorA.hex } : undefined}
                        >
                          {symbolA} {row.valA != null ? `${row.valA.toFixed(1)}%` : 'N/A'}
                        </span>
                        <span className="text-gray-300 dark:text-gray-600">·</span>
                        <span
                          className={winB ? 'font-bold' : 'font-medium text-gray-600 dark:text-gray-400'}
                          style={winB ? { color: colorB.hex } : undefined}
                        >
                          {symbolB} {row.valB != null ? `${row.valB.toFixed(1)}%` : 'N/A'}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-700/70 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${wA}%`, backgroundColor: colorA.hex }}
                        />
                      </div>
                      <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-700/70 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${wB}%`, backgroundColor: colorB.hex }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="mt-3 pt-2.5 border-t border-gray-100 dark:border-gray-700/70 text-[11px] text-gray-500 dark:text-gray-400">
            Bars scaled per metric relative to the higher peer; negative margins display at 0%.
          </p>
        </div>
      )}
    </section>
  );
}
