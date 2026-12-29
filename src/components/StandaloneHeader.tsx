import Link from 'next/link';
import { BrandLogo } from './BrandLogo';
import { ThemeToggle } from './ThemeToggle';

/**
 * Slim brand strip for standalone (non-app-shell) pages — provides brand
 * presence, quick primary nav links on desktop, theme toggle, and back link.
 */
export function StandaloneHeader({ homeHref = '/' }: { homeHref?: string }) {
  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="max-w-screen-2xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        <Link
          href={homeHref}
          prefetch={false}
          aria-label="PreMarketPrice home"
          className="flex items-center gap-2 hover:opacity-80 transition-opacity min-w-0"
        >
          <BrandLogo size={26} className="flex-shrink-0" />
          <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap" aria-hidden="true">
            PreMarket<span className="text-slate-500 dark:text-slate-400">Price</span>
          </span>
        </Link>
        <nav aria-label="Primary sections" className="hidden md:flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
          <Link href="/" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Home</Link>
          <Link href="/analysis" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Analysis</Link>
          <Link href="/premarket-movers" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Movers</Link>
          <Link href="/brief" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Brief</Link>
          <Link href="/earnings" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Earnings</Link>
          <Link href="/screener" prefetch={false} className="hover:text-blue-600 dark:hover:text-blue-400">Screener</Link>
        </nav>
        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle className="text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800" />
          <Link href={homeHref} prefetch={false} className="text-xs sm:text-sm text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap">
            ← Back to app
          </Link>
        </div>
      </div>
    </header>
  );
}
