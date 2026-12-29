'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface SubNavItem {
  href: string;
  label: string;
  match: (pathname: string) => boolean;
  tone?: 'emerald' | 'rose';
}

const ITEMS: SubNavItem[] = [
  {
    href: '/brief',
    label: 'Brief',
    match: (p) => p === '/brief' || p.startsWith('/brief/'),
  },
  {
    href: '/premarket-movers',
    label: 'Movers Board',
    match: (p) => p === '/premarket-movers' || p.startsWith('/premarket-movers/'),
  },
  {
    href: '/gainers',
    label: 'Top Gainers',
    match: (p) => p === '/gainers',
    tone: 'emerald',
  },
  {
    href: '/losers',
    label: 'Top Losers',
    match: (p) => p === '/losers',
    tone: 'rose',
  },
  {
    href: '/unusual-volume',
    label: 'Unusual Volume',
    match: (p) => p === '/unusual-volume',
  },
  {
    href: '/premarket-gainers',
    label: 'Archive',
    match: (p) =>
      p === '/premarket-gainers' ||
      p.startsWith('/premarket-gainers/') ||
      p === '/premarket-losers' ||
      p.startsWith('/premarket-losers/'),
  },
];

/**
 * Sticky, horizontally scrollable sub-navigation bar shared across Movers,
 * Top Gainers, Top Losers, Market Brief, Unusual Volume, and Daily Archives.
 * Auto-scrolls the active tab into view on narrow mobile screens.
 */
export function MoversSubNav() {
  const pathname = usePathname() || '';
  const activeRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' as ScrollBehavior });
  }, [pathname]);

  return (
    <div className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-screen-2xl mx-auto px-3 sm:px-6">
        <nav
          aria-label="Movers sub-navigation"
          className="flex items-center gap-1.5 overflow-x-auto py-2 no-scrollbar"
        >
          {ITEMS.map((item) => {
            const active = item.match(pathname);
            let activeCls =
              'bg-blue-600 text-white border-blue-600 shadow-xs';
            if (active && item.tone === 'emerald') {
              activeCls =
                'bg-emerald-600 text-white border-emerald-600 shadow-xs';
            } else if (active && item.tone === 'rose') {
              activeCls = 'bg-rose-600 text-white border-rose-600 shadow-xs';
            }

            return (
              <Link
                key={item.href}
                ref={active ? activeRef : undefined}
                href={item.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                  active
                    ? activeCls
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/80 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
