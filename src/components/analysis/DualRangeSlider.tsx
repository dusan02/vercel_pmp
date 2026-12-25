'use client';

import React, { useCallback, useState } from 'react';
import { Info } from 'lucide-react';

/**
 * Compact numeric entry paired with the slider — lets users hit exact
 * values (P/E 15) that are fiddly on a 0–300 track. Holds a local draft
 * while focused so intermediate keystrokes don't fight the controlled
 * value; commits parseable numbers on change, Enter, and blur.
 */
function NumInput({
  value,
  min,
  max,
  step,
  ariaLabel,
  onCommit,
  className,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  ariaLabel: string;
  onCommit: (v: number) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shownStr = String(draft ?? value);
  const widthCls = shownStr.length >= 6 ? 'w-14' : shownStr.length >= 4 ? 'w-11' : 'w-9';

  const commitDraft = (raw: string | null) => {
    if (raw === null) return;
    const v = parseFloat(raw);
    if (Number.isFinite(v)) onCommit(v);
  };

  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) onCommit(v);
      }}
      onBlur={() => {
        commitDraft(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitDraft(draft);
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`${widthCls} text-right text-[11px] font-semibold tabular-nums bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded px-1 py-0.25
        hover:border-gray-300 dark:hover:border-slate-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-400/40 outline-none transition-colors
        [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none
        ${className ?? ''}`}
    />
  );
}

interface DualRangeSliderProps {
  label: string;
  /** Plain-language explanation — shown on hover/tap via native tooltip. */
  hint?: string | undefined;
  min: number;
  max: number;
  step?: number;
  valueMin: number;
  valueMax: number;
  onChangeMin: (val: number) => void;
  onChangeMax: (val: number) => void;
  accentColor?: string;
}

export function DualRangeSlider({
  label,
  hint,
  min,
  max,
  step = 1,
  valueMin,
  valueMax,
  onChangeMin,
  onChangeMax,
  accentColor = 'blue',
}: DualRangeSliderProps) {
  const handleMinChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (val <= valueMax) onChangeMin(val);
  }, [valueMax, onChangeMin]);

  const handleMaxChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (val >= valueMin) onChangeMax(val);
  }, [valueMin, onChangeMax]);

  const minPct = ((valueMin - min) / (max - min)) * 100;
  const maxPct = ((valueMax - min) / (max - min)) * 100;
  const isConstrained = valueMin > min || valueMax < max;

  type AccentStyle = { fill: string; thumb: string; text: string };
  const styles: Record<string, AccentStyle> = {
    blue: { fill: 'bg-blue-500', thumb: '[&::-webkit-slider-thumb]:bg-blue-600 [&::-moz-range-thumb]:bg-blue-600', text: 'text-blue-600 dark:text-blue-400' },
    emerald: { fill: 'bg-emerald-500', thumb: '[&::-webkit-slider-thumb]:bg-emerald-600 [&::-moz-range-thumb]:bg-emerald-600', text: 'text-emerald-600 dark:text-emerald-400' },
    violet: { fill: 'bg-violet-500', thumb: '[&::-webkit-slider-thumb]:bg-violet-600 [&::-moz-range-thumb]:bg-violet-600', text: 'text-violet-600 dark:text-violet-400' },
    amber: { fill: 'bg-amber-500', thumb: '[&::-webkit-slider-thumb]:bg-amber-600 [&::-moz-range-thumb]:bg-amber-600', text: 'text-amber-600 dark:text-amber-400' },
    sky: { fill: 'bg-sky-500', thumb: '[&::-webkit-slider-thumb]:bg-sky-600 [&::-moz-range-thumb]:bg-sky-600', text: 'text-sky-600 dark:text-sky-400' },
    rose: { fill: 'bg-rose-500', thumb: '[&::-webkit-slider-thumb]:bg-rose-600 [&::-moz-range-thumb]:bg-rose-600', text: 'text-rose-600 dark:text-rose-400' },
    indigo: { fill: 'bg-indigo-500', thumb: '[&::-webkit-slider-thumb]:bg-indigo-600 [&::-moz-range-thumb]:bg-indigo-600', text: 'text-indigo-600 dark:text-indigo-400' },
  };
  const activeStyle: AccentStyle = styles[accentColor] ?? { fill: 'bg-blue-500', thumb: '[&::-webkit-slider-thumb]:bg-blue-600 [&::-moz-range-thumb]:bg-blue-600', text: 'text-blue-600 dark:text-blue-400' };
  // Untouched full-range sliders use neutral slate so active filters pop immediately
  const s: AccentStyle = isConstrained
    ? activeStyle
    : {
        fill: 'bg-slate-300 dark:bg-slate-600',
        thumb: '[&::-webkit-slider-thumb]:bg-slate-400 dark:[&::-webkit-slider-thumb]:bg-slate-500 [&::-moz-range-thumb]:bg-slate-400 dark:[&::-moz-range-thumb]:bg-slate-500',
        text: 'text-gray-600 dark:text-gray-300',
      };

  return (
    <div className="flex flex-col gap-0.5 min-w-[110px] flex-1">
      <div className="flex items-center justify-between gap-1">
        <span className={`text-[11px] font-medium tracking-wide flex items-center gap-0.5 ${isConstrained ? 'text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>
          {label}
          {hint && (
            <span title={hint} className="text-gray-300 dark:text-gray-600 hover:text-gray-500 dark:hover:text-gray-400 cursor-help inline-flex">
              <Info size={9} strokeWidth={2.5} />
            </span>
          )}
        </span>
        <div className="flex items-center gap-0.5 text-[11px] font-semibold tabular-nums">
          <NumInput
            value={valueMin}
            min={min}
            max={valueMax}
            step={step}
            ariaLabel={`${label} minimum`}
            onCommit={(v) => onChangeMin(Math.min(Math.max(v, min), valueMax))}
            className={s.text}
          />
          <span className="text-gray-300 dark:text-gray-600">–</span>
          <NumInput
            value={valueMax}
            min={valueMin}
            max={max}
            step={step}
            ariaLabel={`${label} maximum`}
            onCommit={(v) => onChangeMax(Math.max(Math.min(v, max), valueMin))}
            className={s.text}
          />
        </div>
      </div>
      <div className="relative h-5 flex items-center">
        {/* Track */}
        <div className="absolute w-full h-1 bg-gray-200 dark:bg-gray-700 rounded-full" />
        {/* Fill */}
        <div
          className={`absolute h-1 ${s.fill} rounded-full pointer-events-none transition-all`}
          style={{ left: `${minPct}%`, right: `${100 - maxPct}%` }}
        />
        {/* Min input */}
        <input
          type="range"
          aria-label={`${label} minimum slider`}
          min={min}
          max={max}
          step={step}
          value={valueMin}
          onChange={handleMinChange}
          className={`absolute w-full h-5 appearance-none bg-transparent pointer-events-none
            [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none
            [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full
            [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:cursor-grab
            [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:active:scale-125
            [&::-webkit-slider-thumb]:active:cursor-grabbing
            [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:appearance-none
            [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full
            [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:cursor-grab
            [&::-moz-range-thumb]:transition-transform [&::-moz-range-thumb]:active:scale-125
            ${s.thumb}`}
          style={{ zIndex: valueMin > max - (max - min) * 0.15 ? 5 : 3 }}
        />
        {/* Max input */}
        <input
          type="range"
          aria-label={`${label} maximum slider`}
          min={min}
          max={max}
          step={step}
          value={valueMax}
          onChange={handleMaxChange}
          className={`absolute w-full h-5 appearance-none bg-transparent pointer-events-none
            [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none
            [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full
            [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:cursor-grab
            [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:active:scale-125
            [&::-webkit-slider-thumb]:active:cursor-grabbing
            [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:appearance-none
            [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full
            [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:cursor-grab
            [&::-moz-range-thumb]:transition-transform [&::-moz-range-thumb]:active:scale-125
            ${s.thumb}`}
          style={{ zIndex: 4 }}
        />
      </div>
    </div>
  );
}
