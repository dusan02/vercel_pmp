'use client';

import React, { useState } from 'react';
import { PINNED_COLUMN, columnLabel } from './screenerColumns';

interface ScreenerColumnPickerProps {
  allColumnKeys: string[];
  activeKeys: string[];
  onToggle: (key: string) => void;
  onMove: (key: string, dir: -1 | 1) => void;
  onResetOverview: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

/**
 * Compact column customizer panel — replaces the 10-row inline wall of 74 pills.
 * Includes quick filter search, Reset to Overview, and Clear all so building a
 * focused custom table takes seconds instead of 60+ clicks.
 */
export function ScreenerColumnPicker({
  allColumnKeys,
  activeKeys,
  onToggle,
  onMove,
  onResetOverview,
  onClearAll,
  onClose,
}: ScreenerColumnPickerProps) {
  const [filterText, setFilterText] = useState('');
  const needle = filterText.trim().toLowerCase();

  const shownKeys = activeKeys.filter((k) => allColumnKeys.includes(k));
  const addableKeys = allColumnKeys.filter(
    (k) => !shownKeys.includes(k) && k !== PINNED_COLUMN && (!needle || columnLabel(k).toLowerCase().includes(needle))
  );

  return (
    <div className="px-3.5 py-3 border-b border-gray-200 dark:border-slate-700 bg-gray-50/90 dark:bg-slate-900/70 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Customize Columns ({shownKeys.length})
          </span>
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter columns…"
            aria-label="Filter available columns"
            className="h-6 w-36 px-2 rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] text-gray-700 dark:text-gray-200 outline-none focus:border-blue-400"
          />
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={onResetOverview}
            className="text-blue-600 dark:text-blue-400 hover:underline"
          >
            Reset to Overview
          </button>
          <span className="text-gray-300 dark:text-slate-600">·</span>
          <button
            type="button"
            onClick={onClearAll}
            className="text-gray-500 dark:text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 hover:underline"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close column picker"
            className="ml-1 px-1.5 py-0.5 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            Done ✓
          </button>
        </div>
      </div>

      <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider w-12 shrink-0">Shown:</span>
          {shownKeys.map((k, i) => {
            const pinned = k === PINNED_COLUMN;
            return (
              <span key={k} className="inline-flex items-center gap-0.5 rounded-full border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-800 text-[11px] pl-2 pr-0.5 py-0.5">
                <span className="text-gray-700 dark:text-gray-200">{columnLabel(k)}</span>
                {!pinned ? (
                  <>
                    <button type="button" onClick={() => onMove(k, -1)} disabled={i <= 1} className="px-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-20" title="Move left">←</button>
                    <button type="button" onClick={() => onMove(k, 1)} disabled={i >= shownKeys.length - 1} className="px-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-20" title="Move right">→</button>
                    <button type="button" onClick={() => onToggle(k)} className="px-1 text-gray-400 hover:text-red-500" title="Remove">×</button>
                  </>
                ) : (
                  <span className="pr-1.5 text-[9px] text-gray-400 dark:text-gray-500">pinned</span>
                )}
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider w-12 shrink-0">Add:</span>
          {addableKeys.length === 0 ? (
            <span className="text-[11px] text-gray-400">
              {needle ? 'No matching columns.' : 'All columns are currently shown.'}
            </span>
          ) : (
            addableKeys.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onToggle(k)}
                className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                + {columnLabel(k)}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
