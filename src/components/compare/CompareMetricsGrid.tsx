'use client';

import Link from 'next/link';
import { useComparePalette } from '@/components/compare/ComparePaletteContext';
import type { WinnerSide } from '@/lib/seo/comparePairs';

export interface CompareMetricRow {
  label: string;
  valA: string;
  valB: string;
  winner: WinnerSide;
  hint?: string;
}

export interface CompareMetricSection {
  title: string;
  subtitle: string;
  rows: CompareMetricRow[];
}

interface CompareMetricsGridProps {
  symbolA: string;
  symbolB: string;
  sections: CompareMetricSection[];
}

function MetricSubTable({
  rows,
  symbolA,
  symbolB,
  colorA,
  colorB,
}: {
  rows: CompareMetricRow[];
  symbolA: string;
  symbolB: string;
  colorA: { hex: string; softBg: string };
  colorB: { hex: string; softBg: string };
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs sm:text-[13px] border-collapse">
        <thead>
          <tr className="bg-gray-50/80 dark:bg-gray-900/40 text-[11px] font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700/70">
            <th className="text-left py-2 pl-4 pr-2 font-semibold">Metric</th>
            <th className="text-right py-2 px-2.5 w-[92px] sm:w-[104px] whitespace-nowrap">
              <Link
                href={`/analysis/${symbolA}`}
                className="inline-flex items-center justify-end gap-1.5 hover:underline"
                style={{ color: colorA.hex }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: colorA.hex }}
                  aria-hidden="true"
                />
                <span>{symbolA}</span>
              </Link>
            </th>
            <th className="text-right py-2 pl-2.5 pr-4 w-[96px] sm:w-[108px] whitespace-nowrap">
              <Link
                href={`/analysis/${symbolB}`}
                className="inline-flex items-center justify-end gap-1.5 hover:underline"
                style={{ color: colorB.hex }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: colorB.hex }}
                  aria-hidden="true"
                />
                <span>{symbolB}</span>
              </Link>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
          {rows.map((row) => {
            const aWins = row.winner === 'a';
            const bWins = row.winner === 'b';
            return (
              <tr
                key={row.label}
                className="hover:bg-gray-50/70 dark:hover:bg-gray-700/20 transition-colors"
              >
                <td className="py-2 pl-4 pr-2 text-gray-700 dark:text-gray-300 font-medium leading-snug">
                  {row.label}
                </td>
                <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                  {aWins ? (
                    <span
                      className="inline-block font-bold px-2 py-0.5 rounded-md"
                      style={{ color: colorA.hex, backgroundColor: colorA.softBg }}
                    >
                      {row.valA}
                    </span>
                  ) : (
                    <span className="text-gray-600 dark:text-gray-400 px-1">
                      {row.valA}
                    </span>
                  )}
                </td>
                <td className="py-1.5 pl-2.5 pr-4 text-right tabular-nums whitespace-nowrap">
                  {bWins ? (
                    <span
                      className="inline-block font-bold px-2 py-0.5 rounded-md"
                      style={{ color: colorB.hex, backgroundColor: colorB.softBg }}
                    >
                      {row.valB}
                    </span>
                  ) : (
                    <span className="text-gray-600 dark:text-gray-400 px-1">
                      {row.valB}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CompareMetricsGrid({
  symbolA,
  symbolB,
  sections,
}: CompareMetricsGridProps) {
  const { colorA, colorB } = useComparePalette();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      {sections.map((section, idx) => {
        const isTrailingOddCard =
          sections.length % 2 === 1 && idx === sections.length - 1;

        let secWinsA = 0;
        let secWinsB = 0;
        for (const r of section.rows) {
          if (r.winner === 'a') secWinsA++;
          else if (r.winner === 'b') secWinsB++;
        }
        const totalDecided = secWinsA + secWinsB;
        const pctA = totalDecided > 0 ? Math.round((secWinsA / totalDecided) * 100) : 50;
        const pctB = totalDecided > 0 ? 100 - pctA : 50;

        const badgeColor =
          secWinsA > secWinsB
            ? colorA
            : secWinsB > secWinsA
              ? colorB
              : null;

        const badgeText =
          secWinsA > secWinsB
            ? `${symbolA} ${secWinsA} : ${secWinsB}`
            : secWinsB > secWinsA
              ? `${symbolB} ${secWinsB} : ${secWinsA}`
              : totalDecided > 0
                ? `Tied ${secWinsA} : ${secWinsB}`
                : 'No edge';

        const mid = Math.ceil(section.rows.length / 2);

        return (
          <section
            key={section.title}
            className={`rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${
              isTrailingOddCard ? 'lg:col-span-2' : ''
            }`}
          >
            {/* Card Header + Category Score Pill */}
            <div className="px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white leading-tight">
                  {section.title}
                </h2>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">
                  {section.subtitle}
                </p>
              </div>
              <span
                className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums border"
                style={
                  badgeColor
                    ? {
                        color: badgeColor.hex,
                        backgroundColor: badgeColor.softBg,
                        borderColor: badgeColor.softBg,
                      }
                    : undefined
                }
              >
                {badgeText}
              </span>
            </div>

            {/* 3px Proportional Split Bar */}
            <div className="h-[3px] w-full flex bg-gray-100 dark:bg-gray-700/60" aria-hidden="true">
              {totalDecided > 0 && (
                <>
                  <div
                    className="h-full transition-all duration-300"
                    style={{ width: `${pctA}%`, backgroundColor: colorA.hex }}
                  />
                  <div
                    className="h-full transition-all duration-300"
                    style={{ width: `${pctB}%`, backgroundColor: colorB.hex }}
                  />
                </>
              )}
            </div>

            {/* Table Body: single table for normal 1/2-width cards; 2-column split for trailing full-width card */}
            {isTrailingOddCard ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-gray-100 dark:lg:divide-gray-700/60">
                <MetricSubTable
                  rows={section.rows.slice(0, mid)}
                  symbolA={symbolA}
                  symbolB={symbolB}
                  colorA={colorA}
                  colorB={colorB}
                />
                <MetricSubTable
                  rows={section.rows.slice(mid)}
                  symbolA={symbolA}
                  symbolB={symbolB}
                  colorA={colorA}
                  colorB={colorB}
                />
              </div>
            ) : (
              <MetricSubTable
                rows={section.rows}
                symbolA={symbolA}
                symbolB={symbolB}
                colorA={colorA}
                colorB={colorB}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}
