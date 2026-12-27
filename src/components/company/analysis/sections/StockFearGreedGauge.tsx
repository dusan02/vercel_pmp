import type { StockFearGreedResult, SentimentZone } from '@/lib/analysis/stockSentiment';

const ZONE_STYLE: Record<
  SentimentZone,
  { text: string; pill: string; bar: string }
> = {
  extreme_fear: {
    text: 'text-rose-600 dark:text-rose-400',
    pill: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    bar: 'bg-rose-500',
  },
  fear: {
    text: 'text-orange-600 dark:text-orange-400',
    pill: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60',
    bar: 'bg-orange-500',
  },
  neutral: {
    text: 'text-amber-600 dark:text-amber-400',
    pill: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    bar: 'bg-amber-400',
  },
  greed: {
    text: 'text-lime-600 dark:text-lime-400',
    pill: 'bg-lime-50 text-lime-700 border-lime-200 dark:bg-lime-950/40 dark:text-lime-300 dark:border-lime-800/60',
    bar: 'bg-lime-500',
  },
  extreme_greed: {
    text: 'text-emerald-600 dark:text-emerald-400',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    bar: 'bg-emerald-500',
  },
};

const SEGMENTS = [
  { start: 0, end: 24, color: '#ef4444', short: 'Ext. Fear' },
  { start: 25, end: 44, color: '#f97316', short: 'Fear' },
  { start: 45, end: 55, color: '#eab308', short: 'Neutral' },
  { start: 56, end: 75, color: '#84cc16', short: 'Greed' },
  { start: 76, end: 100, color: '#16a34a', short: 'Ext. Greed' },
] as const;

function polar(cx: number, cy: number, r: number, scorePct: number): { x: number; y: number } {
  // 0 → 180° (left), 50 → 90° (top), 100 → 0° (right)
  const rad = Math.PI * (1 - scorePct / 100);
  return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}

function arcSegmentPath(cx: number, cy: number, rOuter: number, rInner: number, s0: number, s1: number): string {
  const p1 = polar(cx, cy, rOuter, s0);
  const p2 = polar(cx, cy, rOuter, s1);
  const p3 = polar(cx, cy, rInner, s1);
  const p4 = polar(cx, cy, rInner, s0);
  return [
    `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
    `L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`,
    `A ${rInner} ${rInner} 0 0 0 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)}`,
    'Z',
  ].join(' ');
}

function factorBarColor(score: number): string {
  if (score <= 24) return 'bg-rose-500';
  if (score <= 44) return 'bg-orange-500';
  if (score <= 55) return 'bg-amber-400';
  if (score <= 75) return 'bg-lime-500';
  return 'bg-emerald-500';
}

export function StockFearGreedGauge({
  ticker,
  sentiment,
}: {
  ticker: string;
  sentiment: StockFearGreedResult;
}) {
  const style = ZONE_STYLE[sentiment.zone];
  const cx = 130;
  const cy = 122;
  const rOuter = 104;
  const rInner = 68;
  const needleRad = Math.PI * (1 - sentiment.score / 100);
  const needleTip = polar(cx, cy, 84, sentiment.score);
  const baseR = 5.5;
  const needleBaseL = {
    x: cx + baseR * Math.cos(needleRad + Math.PI / 2),
    y: cy - baseR * Math.sin(needleRad + Math.PI / 2),
  };
  const needleBaseR = {
    x: cx + baseR * Math.cos(needleRad - Math.PI / 2),
    y: cy - baseR * Math.sin(needleRad - Math.PI / 2),
  };

  return (
    <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3.5 flex flex-col justify-between gap-2.5 h-full">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-gray-900 dark:text-white">
            {ticker} Fear &amp; Greed Index
          </div>
          <div className="text-[10.5px] text-gray-500 dark:text-gray-400">
            Stock sentiment composite ({sentiment.factors.length} live signals)
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap shrink-0 ${style.pill}`}>
          {sentiment.label} · {sentiment.score}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-3 items-center">
        {/* Semi-circular speedometer gauge */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 260 140"
            className="w-full max-w-[225px] h-auto select-none"
            role="img"
            aria-label={`${ticker} Fear and Greed Index: ${sentiment.score} out of 100 (${sentiment.label})`}
          >
            {SEGMENTS.map((seg) => (
              <path
                key={seg.short}
                d={arcSegmentPath(cx, cy, rOuter, rInner, seg.start + 0.5, seg.end - 0.5)}
                fill={seg.color}
                fillOpacity={0.88}
              />
            ))}

            {/* Boundary labels */}
            <text x={22} y={134} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-rose-500">0</text>
            <text x={130} y={12} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-amber-500">50</text>
            <text x={238} y={134} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-emerald-600">100</text>

            {/* Needle */}
            <polygon
              points={`${needleTip.x.toFixed(1)},${needleTip.y.toFixed(1)} ${needleBaseL.x.toFixed(1)},${needleBaseL.y.toFixed(1)} ${needleBaseR.x.toFixed(1)},${needleBaseR.y.toFixed(1)}`}
              className="fill-slate-700 dark:fill-slate-200"
            />
            <circle cx={cx} cy={cy} r={6.5} className="fill-slate-800 dark:fill-slate-100" />
            <circle cx={cx} cy={cy} r={2.8} className="fill-white dark:fill-slate-900" />
          </svg>
          <div className="-mt-1 flex items-center gap-1.5 text-[9.5px] text-gray-500 dark:text-gray-400">
            <span className="text-rose-500 font-semibold">0–24</span>
            <span>·</span>
            <span className="text-orange-500 font-semibold">25–44</span>
            <span>·</span>
            <span className="text-amber-500 font-semibold">45–55</span>
            <span>·</span>
            <span className="text-lime-600 dark:text-lime-400 font-semibold">56–75</span>
            <span>·</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">76–100</span>
          </div>
        </div>

        {/* Live transparent factor breakdown */}
        <div className="space-y-1.5 tabular-nums">
          {sentiment.factors.map((f) => (
            <div key={f.key} className="space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-gray-600 dark:text-gray-300 font-medium truncate">{f.label}</span>
                <span className="text-gray-500 dark:text-gray-400 shrink-0">
                  {f.detail} <strong className="text-gray-900 dark:text-white ml-0.5">{f.score}</strong>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-gray-200/80 dark:bg-gray-700/70 overflow-hidden">
                <div
                  className={`h-full rounded-full ${factorBarColor(f.score)}`}
                  style={{ width: `${Math.max(4, f.score)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Compact Hero-header Fear & Greed speedometer (~108×70px).
 * Clicking scrolls straight to the full Earnings & Sentiment breakdown.
 */
export function HeroFearGreedMini({
  ticker,
  sentiment,
}: {
  ticker: string;
  sentiment: StockFearGreedResult;
}) {
  const style = ZONE_STYLE[sentiment.zone];
  const cx = 60;
  const cy = 54;
  const rOuter = 46;
  const rInner = 29;
  const needleRad = Math.PI * (1 - sentiment.score / 100);
  const needleTip = polar(cx, cy, 38, sentiment.score);
  const baseR = 3.2;
  const needleBaseL = {
    x: cx + baseR * Math.cos(needleRad + Math.PI / 2),
    y: cy - baseR * Math.sin(needleRad + Math.PI / 2),
  };
  const needleBaseR = {
    x: cx + baseR * Math.cos(needleRad - Math.PI / 2),
    y: cy - baseR * Math.sin(needleRad - Math.PI / 2),
  };

  return (
    <a
      href="#tab-earnings"
      title={`${ticker} Fear & Greed: ${sentiment.score}/100 (${sentiment.label}) — click for full 6-signal breakdown`}
      className="group shrink-0 flex flex-col items-center justify-center rounded-xl border border-gray-200/70 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-800/50 hover:border-blue-300 dark:hover:border-blue-700 px-2.5 py-1.5 transition-colors"
    >
      <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 leading-none mb-0.5">
        Fear &amp; Greed
      </span>
      <svg
        viewBox="0 0 120 60"
        width={96}
        height={48}
        className="select-none overflow-visible"
        role="img"
        aria-label={`${ticker} Fear and Greed ${sentiment.score} (${sentiment.label})`}
      >
        {SEGMENTS.map((seg) => (
          <path
            key={seg.short}
            d={arcSegmentPath(cx, cy, rOuter, rInner, seg.start + 0.8, seg.end - 0.8)}
            fill={seg.color}
            fillOpacity={0.9}
          />
        ))}
        <polygon
          points={`${needleTip.x.toFixed(1)},${needleTip.y.toFixed(1)} ${needleBaseL.x.toFixed(1)},${needleBaseL.y.toFixed(1)} ${needleBaseR.x.toFixed(1)},${needleBaseR.y.toFixed(1)}`}
          className="fill-slate-700 dark:fill-slate-100"
        />
        <circle cx={cx} cy={cy} r={4} className="fill-slate-800 dark:fill-slate-100" />
        <circle cx={cx} cy={cy} r={1.6} className="fill-white dark:fill-slate-900" />
      </svg>
      <span className={`-mt-0.5 text-[10.5px] font-bold tabular-nums leading-tight whitespace-nowrap ${style.text}`}>
        {sentiment.score} · {sentiment.label}
      </span>
    </a>
  );
}

/** Mobile-only compact Fear & Greed pill so phone users see Hero sentiment above the fold. */
export function HeroFearGreedPill({
  ticker,
  sentiment,
}: {
  ticker: string;
  sentiment: StockFearGreedResult;
}) {
  const style = ZONE_STYLE[sentiment.zone];
  return (
    <a
      href="#tab-earnings"
      title={`${ticker} Fear & Greed: ${sentiment.score}/100 (${sentiment.label}) — tap for 6-signal breakdown`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-bold tabular-nums whitespace-nowrap shrink-0 ${style.pill}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.bar}`} />
      <span>F&amp;G {sentiment.score} · {sentiment.label}</span>
    </a>
  );
}
