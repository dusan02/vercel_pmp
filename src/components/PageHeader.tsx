/**
 * Page Header Component
 * Single horizontal row: Brand | Market Indices | Navigation
 * All elements in one compact horizontal line
 */

import Link from 'next/link';
import { BrandLogo } from './BrandLogo';
import { MarketIndices } from './MarketIndices';
import { LoginButton } from './LoginButton';
import { ThemeToggle } from './ThemeToggle';

interface PageHeaderProps {
  navigation?: React.ReactNode;
  /** Right side of the nav row — stock search + fullscreen heatmap button */
  toolbar?: React.ReactNode;
  /** Third header row rendered directly under the nav — heatmap metric chips */
  subnav?: React.ReactNode;
  onLogoClick?: () => void;
  /** Market-session pill (PRE-MARKET/LIVE/…) — rendered next to auth controls */
  statusBadge?: React.ReactNode;
}

export function PageHeader({ navigation, toolbar, subnav, onLogoClick, statusBadge }: PageHeaderProps) {
  const mobileLogoContent = (
    <>
      <BrandLogo size={40} className="flex-shrink-0" />
      <div className="font-sans font-extrabold text-[1.05rem] leading-[1.125rem] tracking-tight m-0 text-gray-900 dark:text-white whitespace-nowrap">
        <span className="flex flex-col sm:block justify-center gap-0">
          <span>PreMarket</span>
          <span className="text-gray-500 dark:text-gray-400"> Price</span>
        </span>
      </div>
    </>
  );

  const desktopLogoContent = (
    <div className="flex items-center gap-3">
      <BrandLogo size={42} className="flex-shrink-0" />
      <div className="font-sans font-extrabold text-2xl leading-none tracking-tight m-0 text-gray-900 dark:text-white whitespace-nowrap">
        <span className="flex items-center gap-1">
          <span>PreMarket</span>
          <span className="text-gray-500 dark:text-gray-400">Price</span>
        </span>
      </div>
    </div>
  );

  return (
    <header className="w-full bg-[var(--clr-surface)] border-b border-[var(--clr-border)] relative z-40 py-2 text-left">
      <div className="flex items-center justify-between w-full max-w-screen-2xl mx-auto px-3 sm:px-6 gap-2 sm:gap-4 flex-wrap lg:flex-nowrap">
        {/* MOBILE: Simple layout - Brand + Sign In */}
        <div className="lg:hidden flex items-center justify-between w-full">
          {onLogoClick ? (
            <button
              type="button"
              aria-label="PreMarket Price home"
              className="flex items-center gap-2 sm:gap-3 cursor-pointer bg-transparent border-0 p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
              onClick={onLogoClick}
            >
              {mobileLogoContent}
            </button>
          ) : (
            <Link
              href="/"
              prefetch={false}
              aria-label="PreMarket Price home"
              className="flex items-center gap-2 sm:gap-3 cursor-pointer hover:opacity-80 transition-opacity"
            >
              {mobileLogoContent}
            </Link>
          )}
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <LoginButton />
          </div>
        </div>

        {/* DESKTOP: New 2-row layout */}
        <div className="hidden lg:flex flex-col w-full gap-2">
          {/* TOP ROW: Brand | Indices | Sign In */}
          <div className="flex items-center justify-between w-full border-b border-[var(--clr-border-subtle)] pb-2">
            {/* Branding */}
            <div className="flex-none min-w-[200px] flex items-center">
              {onLogoClick ? (
                <button
                  type="button"
                  aria-label="PreMarket Price home"
                  className="flex flex-col justify-center cursor-pointer hover:opacity-80 transition-opacity bg-transparent border-0 p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
                  onClick={onLogoClick}
                >
                  {desktopLogoContent}
                </button>
              ) : (
                <Link
                  href="/"
                  prefetch={false}
                  aria-label="PreMarket Price home"
                  className="flex flex-col justify-center cursor-pointer hover:opacity-80 transition-opacity"
                >
                  {desktopLogoContent}
                </Link>
              )}
            </div>

            {/* Indices */}
            <div className="flex-[2] flex items-center px-4 min-w-0">
              <MarketIndices />
            </div>

            {/* Login & Theme */}
            <div className="flex-none flex items-center justify-end gap-2">
              <ThemeToggle />
              <LoginButton />
            </div>
          </div>

          {/* BOTTOM ROW: navigation | session badge + search + fullscreen
              Keeping navigation left-aligned (without a left-side statusBadge) ensures
              the tab bar stays at the exact same X offset on Home and every sub-page. */}
          <div className="flex items-center justify-between w-full pt-1 gap-3">
            <div className="min-w-0 flex-1 overflow-x-auto scrollbar-none">
              {navigation}
            </div>
            {(statusBadge || toolbar) && (
              <div className="flex items-center gap-2 shrink-0">
                {statusBadge}
                {toolbar}
              </div>
            )}
          </div>

          {/* THIRD ROW: sub-navigation (heatmap metric chips) — flush with
              the map below, part of the header chrome instead of the body */}
          {subnav && (
            <div className="w-full border-t border-[var(--clr-border-subtle)] pt-1.5 pb-1">
              {subnav}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
