'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SectionIcon, SectionIconType } from './SectionIcon';
import { useFavoriteSignals } from '@/hooks/useFavoriteSignals';

export interface SectionNavigationProps {
  /** Optional: called after a tab link is clicked (for side-effects like scroll reset) */
  onTabChange?: (tab: string) => void;
  /** Optional: active tab override when rendered inside HomePage */
  activeTab?: string;
}

interface TabConfig {
  id: string;
  label: string;
  icon: SectionIconType;
  href: string;
}

const TABS: TabConfig[] = [
  { id: 'home',      label: 'Home',       icon: 'home',     href: '/' },
  { id: 'heatmap',   label: 'Heatmap',    icon: 'heatmap',  href: '/heatmap' },
  { id: 'analysis',  label: 'Analysis',   icon: 'analysis', href: '/analysis' },
  { id: 'movers',    label: 'Movers',     icon: 'zap',      href: '/premarket-movers' },
  { id: 'brief',     label: 'Brief',      icon: 'brief',    href: '/brief' },
  { id: 'portfolio', label: 'Portfolio',  icon: 'pie',      href: '/portfolio' },
  { id: 'favorites', label: 'Favorites',  icon: 'star',     href: '/favorites' },
  { id: 'earnings',  label: 'Earnings',   icon: 'calendar', href: '/earnings' },
  { id: 'screener',  label: 'Screener',   icon: 'screener', href: '/screener' },
];

export function SectionNavigation({ onTabChange, activeTab }: SectionNavigationProps) {
  const pathname = usePathname();
  const { signals, signalCount } = useFavoriteSignals();

  const getActiveId = (): string => {
    if (pathname === '/brief') return 'brief';
    if (pathname === '/blog' || pathname.startsWith('/blog/')) return 'blog';
    if (pathname === '/screener' || pathname.startsWith('/screener/')) return 'screener';
    if (pathname === '/trading-ideas' || pathname.startsWith('/trading-ideas/')) return 'ideas';
    if (pathname === '/analysis' || pathname.startsWith('/analysis/')) return 'analysis';
    if (pathname === '/earnings' || pathname.startsWith('/earnings/')) return 'earnings';
    if (
      pathname === '/premarket-movers' ||
      pathname.startsWith('/premarket-movers/') ||
      pathname === '/gainers' ||
      pathname === '/losers' ||
      pathname === '/premarket-gainers' ||
      pathname.startsWith('/premarket-gainers/') ||
      pathname === '/premarket-losers' ||
      pathname.startsWith('/premarket-losers/') ||
      pathname === '/unusual-volume'
    ) return 'movers';
    if (pathname === '/heatmap' || pathname.startsWith('/heatmap/')) return 'heatmap';
    if (pathname === '/favorites' || pathname.startsWith('/favorites/')) return 'favorites';
    if (pathname === '/portfolio' || pathname.startsWith('/portfolio/')) return 'portfolio';
    if (pathname === '/') return activeTab && activeTab !== 'heatmap' ? activeTab : 'home';
    return '';
  };

  const activeId = getActiveId();
  const favSignalTitle =
    signalCount > 0
      ? `Active signals: ${signals.map((s) => `${s.symbol} (${s.label})`).join(', ')}`
      : undefined;

  return (
    <nav className="w-full bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800" aria-label="Section navigation">
      {/* Tabs use natural width (shrink-0) — the wrapper scrolls horizontally
          when the toolbar crowds them, instead of labels bleeding outside. */}
      <div className="flex flex-row">
        {TABS.map((tab) => {
          const isActive = activeId === tab.id;
          const showFavBadge = tab.id === 'favorites' && signalCount > 0;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              prefetch={false}
              title={showFavBadge ? favSignalTitle : undefined}
              onClick={(e) => {
                // Home always navigates to `/` (or resets homepage tab to default view).
                if (tab.id === 'home') {
                  if (onTabChange && pathname === '/') {
                    e.preventDefault();
                    onTabChange('heatmap');
                  }
                  return;
                }
                // When onTabChange is provided (homepage), do client-side tab
                // switching via pushState instead of a full Next.js navigation.
                // Standalone routes (like /brief) navigate normally.
                if (onTabChange && tab.id !== 'brief') {
                  e.preventDefault();
                  onTabChange(tab.id);
                }
              }}
              className={`
                flex-none ${tab.id === 'home' ? 'hidden lg:flex' : 'flex'} items-center justify-center gap-1.5 px-3 py-3 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors relative
                ${isActive
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/10'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'
                }
              `}
              aria-current={isActive ? 'page' : undefined}
            >
              <SectionIcon type={tab.icon} size={16} />
              <span>{tab.label}</span>
              {showFavBadge && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 tabular-nums">
                  {signalCount}
                </span>
              )}
              {isActive && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
              )}
              <div className="absolute right-0 top-3 bottom-3 w-px bg-gray-200 dark:bg-gray-700 pointer-events-none" />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

