'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, RotateCcw } from 'lucide-react';

export type PaletteKey =
  | 'green'
  | 'orange'
  | 'blue'
  | 'purple'
  | 'rose'
  | 'cyan'
  | 'amber'
  | 'slate';

export interface PaletteColor {
  key: PaletteKey;
  label: string;
  hex: string;
  /** Light translucent fill for radar polygons */
  fillRgba: string;
  /** Soft pill background (inline style safe in both light/dark) */
  softBg: string;
}

export const COMPARE_PALETTE: Record<PaletteKey, PaletteColor> = {
  green: {
    key: 'green',
    label: 'Green',
    hex: '#16a34a',
    fillRgba: 'rgba(22, 163, 74, 0.17)',
    softBg: 'rgba(22, 163, 74, 0.12)',
  },
  orange: {
    key: 'orange',
    label: 'Orange',
    hex: '#ea580c',
    fillRgba: 'rgba(234, 88, 12, 0.17)',
    softBg: 'rgba(234, 88, 12, 0.12)',
  },
  blue: {
    key: 'blue',
    label: 'Blue',
    hex: '#2563eb',
    fillRgba: 'rgba(37, 99, 235, 0.16)',
    softBg: 'rgba(37, 99, 235, 0.12)',
  },
  purple: {
    key: 'purple',
    label: 'Purple',
    hex: '#9333ea',
    fillRgba: 'rgba(147, 51, 234, 0.16)',
    softBg: 'rgba(147, 51, 234, 0.12)',
  },
  rose: {
    key: 'rose',
    label: 'Rose',
    hex: '#e11d48',
    fillRgba: 'rgba(225, 29, 72, 0.16)',
    softBg: 'rgba(225, 29, 72, 0.12)',
  },
  cyan: {
    key: 'cyan',
    label: 'Cyan',
    hex: '#0891b2',
    fillRgba: 'rgba(8, 145, 178, 0.16)',
    softBg: 'rgba(8, 145, 178, 0.12)',
  },
  amber: {
    key: 'amber',
    label: 'Amber',
    hex: '#d97706',
    fillRgba: 'rgba(217, 119, 6, 0.17)',
    softBg: 'rgba(217, 119, 6, 0.12)',
  },
  slate: {
    key: 'slate',
    label: 'Slate',
    hex: '#475569',
    fillRgba: 'rgba(71, 85, 105, 0.18)',
    softBg: 'rgba(71, 85, 105, 0.13)',
  },
};

export const PALETTE_KEYS: PaletteKey[] = [
  'green',
  'orange',
  'blue',
  'purple',
  'rose',
  'cyan',
  'amber',
  'slate',
];

export const DEFAULT_COLOR_A: PaletteKey = 'green';
export const DEFAULT_COLOR_B: PaletteKey = 'orange';
const STORAGE_KEY = 'pmp_compare_colors_v1';

interface ComparePaletteContextValue {
  colorA: PaletteColor;
  colorB: PaletteColor;
  setColorA: (key: PaletteKey) => void;
  setColorB: (key: PaletteKey) => void;
  swapColors: () => void;
  resetColors: () => void;
}

const ComparePaletteContext = createContext<ComparePaletteContextValue>({
  colorA: COMPARE_PALETTE[DEFAULT_COLOR_A],
  colorB: COMPARE_PALETTE[DEFAULT_COLOR_B],
  setColorA: () => {},
  setColorB: () => {},
  swapColors: () => {},
  resetColors: () => {},
});

function isPaletteKey(v: unknown): v is PaletteKey {
  return typeof v === 'string' && v in COMPARE_PALETTE;
}

export function ComparePaletteProvider({ children }: { children: React.ReactNode }) {
  const [keyA, setKeyA] = useState<PaletteKey>(DEFAULT_COLOR_A);
  const [keyB, setKeyB] = useState<PaletteKey>(DEFAULT_COLOR_B);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { a?: unknown; b?: unknown };
      if (isPaletteKey(parsed.a) && isPaletteKey(parsed.b) && parsed.a !== parsed.b) {
        setKeyA(parsed.a);
        setKeyB(parsed.b);
      }
    } catch {
      // Ignore storage errors (private mode / blocked storage)
    }
  }, []);

  const persist = (nextA: PaletteKey, nextB: PaletteKey) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ a: nextA, b: nextB }));
    } catch {
      // Ignore
    }
  };

  const setColorA = (next: PaletteKey) => {
    if (next === keyB) {
      // Swap so both stocks always remain visually distinct
      setKeyA(next);
      setKeyB(keyA);
      persist(next, keyA);
      return;
    }
    setKeyA(next);
    persist(next, keyB);
  };

  const setColorB = (next: PaletteKey) => {
    if (next === keyA) {
      setKeyB(next);
      setKeyA(keyB);
      persist(keyB, next);
      return;
    }
    setKeyB(next);
    persist(keyA, next);
  };

  const swapColors = () => {
    setKeyA(keyB);
    setKeyB(keyA);
    persist(keyB, keyA);
  };

  const resetColors = () => {
    setKeyA(DEFAULT_COLOR_A);
    setKeyB(DEFAULT_COLOR_B);
    persist(DEFAULT_COLOR_A, DEFAULT_COLOR_B);
  };

  return (
    <ComparePaletteContext.Provider
      value={{
        colorA: COMPARE_PALETTE[keyA],
        colorB: COMPARE_PALETTE[keyB],
        setColorA,
        setColorB,
        swapColors,
        resetColors,
      }}
    >
      {children}
    </ComparePaletteContext.Provider>
  );
}

export function useComparePalette(): ComparePaletteContextValue {
  return useContext(ComparePaletteContext);
}

/**
 * Clickable legend swatch (`● AMD` / `● NVDA`) that opens a compact color palette
 * popover and remembers the user's chosen colors across all /compare/* pages.
 */
export function CompareColorChip({
  side,
  symbol,
  name,
}: {
  side: 'a' | 'b';
  symbol: string;
  name?: string;
}) {
  const { colorA, colorB, setColorA, setColorB, swapColors, resetColors } = useComparePalette();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const active = side === 'a' ? colorA : colorB;
  const onSelect = side === 'a' ? setColorA : setColorB;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Change color for ${symbol} (current: ${active.label})`}
        title={`${name ? `${name} — ` : ''}Click to change chart color`}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold transition-colors hover:bg-gray-100 dark:hover:bg-gray-700/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        style={{ color: active.hex }}
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/20"
          style={{ backgroundColor: active.hex }}
          aria-hidden="true"
        />
        <span>{symbol}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Color palette for ${symbol}`}
          className="absolute right-0 top-full mt-1.5 z-40 w-48 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg p-2.5 text-left"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              {symbol} Color
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  swapColors();
                  setOpen(false);
                }}
                title="Swap colors"
                aria-label="Swap colors"
                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400"
              >
                <ArrowLeftRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  resetColors();
                  setOpen(false);
                }}
                title="Reset to Green & Orange"
                aria-label="Reset default colors"
                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {PALETTE_KEYS.map((k) => {
              const p = COMPARE_PALETTE[k];
              const isSelected = active.key === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    onSelect(k);
                    setOpen(false);
                  }}
                  title={p.label}
                  aria-label={`Set ${symbol} color to ${p.label}`}
                  className={`flex items-center justify-center h-8 rounded-lg border transition-transform hover:scale-105 ${
                    isSelected
                      ? 'border-gray-900 dark:border-white bg-gray-50 dark:bg-gray-800'
                      : 'border-gray-200/80 dark:border-gray-700/70 hover:border-gray-400'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: p.hex }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Wrapper for each side-by-side Hero card so its top accent border dynamically
 * tracks the user's selected Compare palette color.
 */
export function CompareAccentCard({
  side,
  isLeader,
  children,
}: {
  side: 'a' | 'b';
  isLeader: boolean;
  children: React.ReactNode;
}) {
  const { colorA, colorB } = useComparePalette();
  const c = side === 'a' ? colorA : colorB;
  return (
    <div
      className={`rounded-xl border border-t-[3px] p-4 sm:p-5 bg-white dark:bg-gray-800/90 ${
        isLeader
          ? 'border-emerald-300 dark:border-emerald-700/70'
          : 'border-gray-200 dark:border-gray-700'
      }`}
      style={{ borderTopColor: c.hex }}
    >
      {children}
    </div>
  );
}
