/**
 * Shared Section Loader Component
 * Used across all sections for consistent loading states
 */

import React from 'react';

interface SectionLoaderProps {
  message?: string;
}

export function SectionLoader({ message = 'Loading...' }: SectionLoaderProps) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 p-8 rounded-lg bg-slate-50/80 dark:bg-slate-900/60"
      role="status"
      aria-live="polite"
    >
      <div
        className="animate-spin rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-blue-600 dark:border-t-blue-400"
        style={{
          width: '32px',
          height: '32px',
        }}
        aria-hidden="true"
      />
      <span className="text-sm text-slate-600 dark:text-slate-300">
        {message}
      </span>
    </div>
  );
}

