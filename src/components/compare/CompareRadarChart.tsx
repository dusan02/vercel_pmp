import React from 'react';

export interface ComparePillarSet {
  valuation: number | null;
  growth: number | null;
  profitability: number | null;
  health: number | null;
  quality: number | null;
  moat: number | null;
}

interface CompareRadarChartProps {
  symbolA: string;
  symbolB: string;
  nameA: string;
  nameB: string;
  pillarsA: ComparePillarSet | null;
  pillarsB: ComparePillarSet | null;
}

const AXES = [
  { key: 'valuation', label: 'Valuation' },
  { key: 'growth', label: 'Growth' },
  { key: 'profitability', label: 'Profitability' },
  { key: 'health', label: 'Health' },
  { key: 'quality', label: 'Quality' },
  { key: 'moat', label: 'Moat' },
] as const;

const CX = 160;
const CY = 118;
const R = 70;
const LABEL_R = 92;

function axisAngle(i: number): number {
  return (-90 + i * (360 / AXES.length)) * (Math.PI / 180);
}

function point(i: number, radius: number): [number, number] {
  const a = axisAngle(i);
  return [CX + radius * Math.cos(a), CY + radius * Math.sin(a)];
}

function ringPoints(frac: number): string {
  return AXES.map((_, i) => point(i, R * frac).join(',')).join(' ');
}

function smoothClosedPath(values: number[]): string {
  const pts = values.map((v, i) => point(i, (Math.max(0, Math.min(100, v)) / 100) * R));
  const n = pts.length;
  let d = `M ${pts[0]![0].toFixed(2)},${pts[0]![1].toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return `${d} Z`;
}

function hasAnyScore(p: ComparePillarSet | null): boolean {
  if (!p) return false;
  return AXES.some((a) => p[a.key] != null && Number.isFinite(p[a.key]));
}

export function CompareRadarChart({
  symbolA,
  symbolB,
  nameA,
  nameB,
  pillarsA,
  pillarsB,
}: CompareRadarChartProps) {
  const hasA = hasAnyScore(pillarsA);
  const hasB = hasAnyScore(pillarsB);

  if (!hasA && !hasB) {
    return null;
  }

  const valsA = AXES.map((a) => Math.round(pillarsA?.[a.key] ?? 0));
  const valsB = AXES.map((a) => Math.round(pillarsB?.[a.key] ?? 0));

  const pathA = hasA ? smoothClosedPath(valsA) : null;
  const pathB = hasB ? smoothClosedPath(valsB) : null;

  return (
    <section
      aria-label={`6-pillar radar comparison: ${symbolA} vs ${symbolB}`}
      className="h-full flex flex-col justify-between rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5"
    >
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            6-Pillar Radar Overlay
          </h2>
          <div className="flex items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400" title={nameA}>
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
              {symbolA}
            </span>
            <span className="inline-flex items-center gap-1.5 text-purple-600 dark:text-purple-400" title={nameB}>
              <span className="w-2.5 h-2.5 rounded-full bg-purple-600 dark:bg-purple-400" aria-hidden="true" />
              {symbolB}
            </span>
          </div>
        </div>

        <svg
          viewBox="0 0 320 238"
          className="w-full max-w-[330px] mx-auto block select-none"
          role="img"
          aria-label={`Radar chart overlaying ${symbolA} and ${symbolB} across Valuation, Growth, Profitability, Health, Quality, and Moat`}
        >
          {/* Reference hexagon rings */}
          {[0.25, 0.5, 0.75, 1].map((frac) => (
            <polygon
              key={frac}
              points={ringPoints(frac)}
              fill="none"
              className="stroke-gray-200 dark:stroke-gray-700"
              strokeWidth={frac === 1 ? 1.2 : 0.8}
              strokeDasharray={frac === 1 ? undefined : '2 2'}
            />
          ))}

          {/* Axis spokes */}
          {AXES.map((axis, i) => {
            const [x, y] = point(i, R);
            return (
              <line
                key={axis.key}
                x1={CX}
                y1={CY}
                x2={x}
                y2={y}
                className="stroke-gray-200 dark:stroke-gray-700"
                strokeWidth={0.8}
              />
            );
          })}

          {/* Ring scale markers */}
          {[50, 100].map((v) => (
            <text
              key={v}
              x={CX + 3}
              y={CY - (v / 100) * R + 3}
              className="fill-gray-400 dark:fill-gray-500 text-[8px] font-mono"
            >
              {v}
            </text>
          ))}

          {/* Company B polygon (drawn first so Company A border sits cleanly on top) */}
          {pathB && (
            <path
              d={pathB}
              fill="rgba(147, 51, 234, 0.16)"
              stroke="#9333ea"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}

          {/* Company A polygon */}
          {pathA && (
            <path
              d={pathA}
              fill="rgba(37, 99, 235, 0.16)"
              stroke="#2563eb"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}

          {/* Vertex dots */}
          {hasB &&
            valsB.map((v, i) => {
              const [x, y] = point(i, (v / 100) * R);
              return (
                <circle
                  key={`b-${AXES[i]!.key}`}
                  cx={x}
                  cy={y}
                  r={3}
                  fill="#9333ea"
                  className="stroke-white dark:stroke-gray-900"
                  strokeWidth={1.2}
                >
                  <title>{`${symbolB} ${AXES[i]!.label}: ${v}/100`}</title>
                </circle>
              );
            })}

          {hasA &&
            valsA.map((v, i) => {
              const [x, y] = point(i, (v / 100) * R);
              return (
                <circle
                  key={`a-${AXES[i]!.key}`}
                  cx={x}
                  cy={y}
                  r={3}
                  fill="#2563eb"
                  className="stroke-white dark:stroke-gray-900"
                  strokeWidth={1.2}
                >
                  <title>{`${symbolA} ${AXES[i]!.label}: ${v}/100`}</title>
                </circle>
              );
            })}

          {/* Axis labels + dual scores */}
          {AXES.map((axis, i) => {
            const [lx, ly] = point(i, LABEL_R);
            const anchor =
              Math.abs(lx - CX) < 8 ? 'middle' : lx > CX ? 'start' : 'end';
            const yOffset = i === 0 ? -4 : i === 3 ? 6 : 0;
            const scoreA = pillarsA?.[axis.key];
            const scoreB = pillarsB?.[axis.key];
            return (
              <g key={axis.key}>
                <text
                  x={lx}
                  y={ly + yOffset}
                  textAnchor={anchor}
                  className="fill-gray-700 dark:fill-gray-300 text-[10px] font-bold"
                >
                  {axis.label}
                </text>
                <text
                  x={lx}
                  y={ly + yOffset + 12}
                  textAnchor={anchor}
                  className="text-[10px] font-bold tabular-nums"
                >
                  <tspan className="fill-blue-600 dark:fill-blue-400">
                    {scoreA != null ? Math.round(scoreA) : '—'}
                  </tspan>
                  <tspan className="fill-gray-400 dark:fill-gray-500"> vs </tspan>
                  <tspan className="fill-purple-600 dark:fill-purple-400">
                    {scoreB != null ? Math.round(scoreB) : '—'}
                  </tspan>
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact 6-pillar edge breakdown */}
      <div className="mt-2 pt-3 border-t border-gray-100 dark:border-gray-700/70 space-y-1.5">
        {AXES.map((axis) => {
          const a = pillarsA?.[axis.key];
          const b = pillarsB?.[axis.key];
          const rA = a != null ? Math.round(a) : null;
          const rB = b != null ? Math.round(b) : null;
          const diff = rA != null && rB != null ? rA - rB : null;
          return (
            <div key={axis.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-gray-600 dark:text-gray-400 font-medium w-24 shrink-0">
                {axis.label}
              </span>
              <div className="flex-1 flex items-center gap-1.5">
                <div className="flex-1 h-1.5 rounded-full bg-gray-100 dark:bg-gray-700/80 overflow-hidden flex justify-end">
                  <div
                    className="h-full rounded-full bg-blue-500 dark:bg-blue-400"
                    style={{ width: `${Math.max(0, Math.min(100, rA ?? 0))}%` }}
                  />
                </div>
                <div className="flex-1 h-1.5 rounded-full bg-gray-100 dark:bg-gray-700/80 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-purple-500 dark:bg-purple-400"
                    style={{ width: `${Math.max(0, Math.min(100, rB ?? 0))}%` }}
                  />
                </div>
              </div>
              <span className="w-16 text-right font-mono text-[11px] font-semibold tabular-nums shrink-0">
                {diff == null ? (
                  <span className="text-gray-400">—</span>
                ) : diff > 0 ? (
                  <span className="text-blue-600 dark:text-blue-400">{symbolA} +{diff}</span>
                ) : diff < 0 ? (
                  <span className="text-purple-600 dark:text-purple-400">{symbolB} +{Math.abs(diff)}</span>
                ) : (
                  <span className="text-gray-400">Tie</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
