'use client';

import React, { useMemo, useState } from 'react';
import { useXAxisScale, usePlotArea } from 'recharts';
import {
  fmtVol,
  type ChartPoint,
  type ChartEventBundle,
  type ChartEarningsEvent,
  type ChartInsiderEvent,
} from './priceChartMath';

interface ResolvedMarker {
  id: string;
  kind: 'earnings' | 'insider';
  x: number;
  date: string;
  label: 'E' | 'I';
  bg: string;
  title: string;
  lines: string[];
}

function nearestBarDate(t: number, data: ChartPoint[], maxDeltaMs: number): string | null {
  if (!data.length) return null;
  // Binary search for closest candle timestamp
  let lo = 0;
  let hi = data.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (data[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  const candA = data[lo]!;
  const candB = lo > 0 ? data[lo - 1]! : null;
  const diffA = Math.abs(candA.t - t);
  const diffB = candB ? Math.abs(candB.t - t) : Infinity;
  const best = diffB < diffA ? candB! : candA;
  return Math.min(diffA, diffB) <= maxDeltaMs ? best.date : null;
}

/**
 * Interactive Earnings ("E") and Open-Market Insider ("I") markers anchored along
 * the bottom edge of the price plot — TradingView / Koyfin style.
 */
export function ChartEventMarkers({
  data,
  events,
}: {
  data: ChartPoint[];
  events: ChartEventBundle | null;
}) {
  const xs = useXAxisScale();
  const plot = usePlotArea();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const markers = useMemo((): ResolvedMarker[] => {
    if (!xs || !plot || !data.length || !events) return [];
    const minT = data[0]!.t;
    const maxT = data[data.length - 1]!.t;
    const avgStep = data.length > 1 ? (maxT - minT) / (data.length - 1) : 7 * 86400_000;
    const maxSnap = Math.max(avgStep * 1.1, 8 * 86400_000);

    const raw: ResolvedMarker[] = [];

    for (const e of events.earnings ?? ([] as ChartEarningsEvent[])) {
      if (e.t < minT - maxSnap || e.t > maxT + maxSnap) continue;
      const barDate = nearestBarDate(e.t, data, maxSnap);
      if (!barDate) continue;
      const x = xs(barDate, { position: 'middle' });
      if (typeof x !== 'number' || !Number.isFinite(x)) continue;
      const beat = e.surprisePct != null ? e.surprisePct >= 0 : null;
      const bg = beat === true ? '#10b981' : beat === false ? '#ef4444' : '#64748b';
      const detail =
        e.epsActual != null && e.epsEstimate != null
          ? `EPS $${e.epsActual.toFixed(2)} vs $${e.epsEstimate.toFixed(2)} est`
          : e.epsActual != null
            ? `EPS $${e.epsActual.toFixed(2)}`
            : e.epsEstimate != null
              ? `Est EPS $${e.epsEstimate.toFixed(2)}`
              : 'Earnings report';
      const surp =
        e.surprisePct != null
          ? `${e.surprisePct >= 0 ? '+' : ''}${e.surprisePct.toFixed(1)}% ${e.surprisePct >= 0 ? 'beat' : 'miss'}`
          : '';
      raw.push({
        id: `e-${e.date}`,
        kind: 'earnings',
        x,
        date: e.date,
        label: 'E',
        bg,
        title: `Earnings (${e.date}) — ${detail}${surp ? ` (${surp})` : ''}`,
        lines: [`Earnings · ${e.date}`, detail, ...(surp ? [surp] : [])],
      });
    }

    for (const ins of events.insiders ?? ([] as ChartInsiderEvent[])) {
      if (ins.t < minT - maxSnap || ins.t > maxT + maxSnap) continue;
      const barDate = nearestBarDate(ins.t, data, maxSnap);
      if (!barDate) continue;
      const x = xs(barDate, { position: 'middle' });
      if (typeof x !== 'number' || !Number.isFinite(x)) continue;
      const bg = ins.kind === 'buy' ? '#2563eb' : '#d97706';
      const verb = ins.kind === 'buy' ? 'Insider Buy' : 'Insider Sell';
      const valStr = ins.totalValue != null && ins.totalValue > 0 ? `$${fmtVol(ins.totalValue)}` : `${fmtVol(ins.netShares)} sh`;
      const who = ins.topName ? `${ins.topName}${ins.count > 1 ? ` +${ins.count - 1}` : ''}` : `${ins.count} trade${ins.count === 1 ? '' : 's'}`;
      raw.push({
        id: `i-${ins.date}-${ins.kind}`,
        kind: 'insider',
        x,
        date: ins.date,
        label: 'I',
        bg,
        title: `${verb} (${ins.date}) — ${valStr} · ${who}`,
        lines: [`${verb} · ${ins.date}`, `${valStr} · ${who}`],
      });
    }

    // Thin markers that would overlap horizontally (prefer Earnings when both land on the same bar)
    raw.sort((a, b) => a.x - b.x || (a.kind === 'earnings' ? -1 : 1));
    const kept: ResolvedMarker[] = [];
    for (const m of raw) {
      const prev = kept[kept.length - 1];
      if (prev && Math.abs(m.x - prev.x) < 17) continue;
      kept.push(m);
    }
    return kept;
  }, [xs, plot, data, events]);

  if (!plot || !markers.length) return null;

  const cy = plot.y + plot.height - 11;
  const hovered = hoveredId ? markers.find((m) => m.id === hoveredId) ?? null : null;

  return (
    <g className="pmp-event-markers">
      {markers.map((m) => {
        const isHov = hovered?.id === m.id;
        return (
          <g
            key={m.id}
            transform={`translate(${m.x}, ${cy})`}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoveredId(m.id)}
            onMouseLeave={() => setHoveredId((cur) => (cur === m.id ? null : cur))}
          >
            <title>{m.title}</title>
            <circle
              r={isHov ? 8.5 : 7}
              fill={m.bg}
              fillOpacity={isHov ? 1 : 0.9}
              stroke="#ffffff"
              strokeWidth={1.3}
            />
            <text
              y={3.2}
              textAnchor="middle"
              fontSize={9}
              fontWeight={700}
              fill="#ffffff"
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              {m.label}
            </text>
          </g>
        );
      })}
      {hovered && (() => {
        const boxW = Math.min(220, Math.max(138, Math.max(...hovered.lines.map((l) => l.length)) * 6.2 + 18));
        const boxH = hovered.lines.length * 14 + 12;
        const bx = Math.min(Math.max(plot.x + 4, hovered.x - boxW / 2), plot.x + plot.width - boxW - 4);
        const by = Math.max(plot.y + 4, cy - boxH - 14);
        return (
          <g style={{ pointerEvents: 'none' }}>
            <rect
              x={bx}
              y={by}
              width={boxW}
              height={boxH}
              rx={7}
              fill="#0f172a"
              fillOpacity={0.94}
              stroke={hovered.bg}
              strokeWidth={1}
            />
            {hovered.lines.map((line, idx) => (
              <text
                key={idx}
                x={bx + 9}
                y={by + 16 + idx * 14}
                fontSize={idx === 0 ? 10 : 10.5}
                fontWeight={idx === 0 ? 700 : 500}
                fill={idx === 0 ? '#e2e8f0' : '#ffffff'}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })()}
    </g>
  );
}
