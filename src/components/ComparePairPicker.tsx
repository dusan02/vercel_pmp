'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight } from 'lucide-react';

interface ComparePairPickerProps {
  symbolA: string;
  symbolB: string;
}

/**
 * Interactive ticker pair selector for /compare/[pair] — lets visitors change
 * either stock or jump directly to any new 1v1 matchup without editing the URL.
 */
export function ComparePairPicker({ symbolA, symbolB }: ComparePairPickerProps) {
  const router = useRouter();
  const [left, setLeft] = useState(symbolA);
  const [right, setRight] = useState(symbolB);

  const navigatePair = (aRaw: string, bRaw: string) => {
    const a = aRaw.trim().replace(/^\$+/, '').toLowerCase();
    const b = bRaw.trim().replace(/^\$+/, '').toLowerCase();
    if (!a || !b || a === b) return;
    const [first, second] = a < b ? [a, b] : [b, a];
    router.push(`/compare/${encodeURIComponent(first)}-vs-${encodeURIComponent(second)}`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigatePair(left, right);
  };

  const canCompare =
    left.trim().replace(/^\$+/, '').length > 0 &&
    right.trim().replace(/^\$+/, '').length > 0 &&
    left.trim().replace(/^\$+/, '').toUpperCase() !== right.trim().replace(/^\$+/, '').toUpperCase();

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2" aria-label="Change compared stocks">
      <div className="flex items-center gap-1.5">
        <label htmlFor="compare-ticker-a" className="sr-only">First stock ticker</label>
        <input
          id="compare-ticker-a"
          name="tickerA"
          type="text"
          value={left}
          onChange={(e) => setLeft(e.target.value.toUpperCase())}
          placeholder="Ticker A"
          maxLength={10}
          className="h-8 w-24 px-2.5 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-semibold uppercase tracking-wide text-gray-900 dark:text-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 outline-none"
        />
        <span className="text-xs font-semibold text-gray-400">vs</span>
        <label htmlFor="compare-ticker-b" className="sr-only">Second stock ticker</label>
        <input
          id="compare-ticker-b"
          name="tickerB"
          type="text"
          value={right}
          onChange={(e) => setRight(e.target.value.toUpperCase())}
          placeholder="Ticker B"
          maxLength={10}
          className="h-8 w-24 px-2.5 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-semibold uppercase tracking-wide text-gray-900 dark:text-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 outline-none"
        />
      </div>
      <button
        type="submit"
        disabled={!canCompare}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-colors"
      >
        <ArrowLeftRight size={12} />
        <span>Compare</span>
      </button>
    </form>
  );
}
