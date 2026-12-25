'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { safeGetItem, safeSetItem } from '@/lib/utils/safeStorage';

const STORAGE_KEY = 'pmp_recent_tickers';
const MAX_RECENT = 6;

interface RecentTickersBarProps {
  /** When mounted on /analysis/[ticker], records this ticker automatically and hides it from the chip list. */
  currentTicker?: string;
  className?: string;
}

export function RecentTickersBar({ currentTicker, className = '' }: RecentTickersBarProps) {
  const [tickers, setTickers] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = safeGetItem(STORAGE_KEY);
      let list: string[] = [];
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          list = parsed
            .filter((s): s is string => typeof s === 'string' && /^[A-Z0-9.-]{1,10}$/.test(s))
            .slice(0, MAX_RECENT);
        }
      }

      const norm = currentTicker?.trim().toUpperCase();
      if (norm && /^[A-Z0-9.-]{1,10}$/.test(norm)) {
        list = [norm, ...list.filter((t) => t !== norm)].slice(0, MAX_RECENT);
        safeSetItem(STORAGE_KEY, JSON.stringify(list));
      }

      const visible = norm ? list.filter((t) => t !== norm) : list;
      setTickers(visible);
    } catch {
      // Ignore storage errors in private browsing
    }
  }, [currentTicker]);

  if (tickers.length === 0) return null;

  return (
    <div
      className={`flex items-center gap-1.5 overflow-x-auto scrollbar-none text-[11px] ${className}`}
      aria-label="Recently viewed stocks"
    >
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500 shrink-0">
        <Clock className="w-3 h-3" aria-hidden="true" />
        Recent:
      </span>
      {tickers.map((sym) => (
        <Link
          key={sym}
          href={`/analysis/${encodeURIComponent(sym)}`}
          prefetch={false}
          className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800/90 text-gray-700 dark:text-gray-200 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/40 dark:hover:text-blue-300 font-semibold tabular-nums transition-colors shrink-0"
        >
          {sym}
        </Link>
      ))}
    </div>
  );
}
