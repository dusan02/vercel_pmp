'use client';

/**
 * Global mobile bottom navigation — rendered on every page EXCEPT the
 * homepage (the homepage has its own section-switching BottomNavigation).
 *
 * Inner pages (gainers, earnings, stocks, analysis, blog, …) previously had
 * NO navigation at all on mobile — users were stranded with only the footer.
 * This bar gives every page one-tap access to the main sections.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutGrid, BarChart3, PieChart, Star, Calendar, Zap, SlidersHorizontal } from 'lucide-react';
import { useFavoriteSignals } from '@/hooks/useFavoriteSignals';

const NAV_ITEMS = [
  { label: 'Heatmap', icon: LayoutGrid, path: '/', match: (p: string) => p === '/' || p.startsWith('/heatmap') },
  {
    label: 'Analysis',
    icon: BarChart3,
    path: '/analysis',
    match: (p: string) => p.startsWith('/analysis') || p.startsWith('/valuation') || p.startsWith('/financials'),
  },
  { label: 'Portfolio', icon: PieChart, path: '/portfolio', match: (p: string) => p.startsWith('/portfolio') },
  { label: 'Favorites', icon: Star, path: '/favorites', match: (p: string) => p.startsWith('/favorites') },
  { label: 'Earnings', icon: Calendar, path: '/earnings', match: (p: string) => p.startsWith('/earnings') },
  {
    label: 'Movers',
    icon: Zap,
    path: '/premarket-movers',
    match: (p: string) =>
      p.startsWith('/premarket-movers') ||
      p.startsWith('/premarket-gainers') ||
      p.startsWith('/premarket-losers') ||
      p.startsWith('/premarket/') ||
      p.startsWith('/gainers') ||
      p.startsWith('/losers') ||
      p.startsWith('/biggest-movers') ||
      p.startsWith('/unusual-volume') ||
      p.startsWith('/movers'),
  },
  {
    label: 'Screener',
    icon: SlidersHorizontal,
    path: '/screener',
    match: (p: string) => p.startsWith('/stocks') || p.startsWith('/screener'),
  },
];

export function GlobalBottomNav() {
  const pathname = usePathname();
  const isHidden = pathname === '/' || pathname?.startsWith('/embed/');
  const { signalCount } = useFavoriteSignals(!isHidden);

  // Homepage renders its own section-switching BottomNavigation; embeds render zero chrome
  if (isHidden) return null;

  return (
    <>
      {/* Spacer clears the fixed 64px bar so it doesn't cover footer content on mobile */}
      <div className="h-16 lg:hidden" aria-hidden="true" />
      <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 w-full border-t border-gray-200 dark:border-gray-800 z-[110] bg-white dark:bg-[#0f0f0f]"
      style={{
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0.5rem)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <div className="flex justify-around items-center h-16">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          const showFavBadge = item.label === 'Favorites' && signalCount > 0;

          return (
            <Link
              key={item.label}
              href={item.path}
              prefetch={false}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center w-full h-full transition-all rounded-lg gap-0.5
                ${active
                  ? 'text-blue-600 bg-blue-600/10'
                  : 'text-gray-500 dark:text-gray-400 active:bg-gray-100 dark:active:bg-gray-800'
                }`}
              style={{ minWidth: 0, minHeight: '44px' }}
            >
              <div className="relative">
                <Icon size={20} strokeWidth={active ? 2.5 : 2} />
                {showFavBadge && (
                  <span className="absolute -top-1.5 -right-2.5 inline-flex items-center justify-center min-w-[15px] h-[15px] px-1 text-[9px] font-bold rounded-full bg-emerald-500 text-white tabular-nums">
                    {signalCount}
                  </span>
                )}
              </div>
              <span className={`text-[10px] sm:text-xs leading-none truncate max-w-full px-0.5 ${active ? 'font-semibold' : 'font-normal'}`}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
      </nav>
    </>
  );
}
