'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ChevronUp } from 'lucide-react';

type ScrollToTopButtonProps = {
  /** Show button after scrolling this many pixels */
  showAfterPx?: number;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
}

export default function ScrollToTopButton({ showAfterPx = 300 }: ScrollToTopButtonProps) {
  const pathname = usePathname();
  // /analysis/* has a permanent ↑ Top button inside the sticky AnalysisSectionNav on both
  // mobile and desktop, so hiding the floating FAB avoids covering headlines & table cells.
  // /screener hides the floating FAB on mobile (<md) so it never covers card % change values.
  const isAnalysisPage = pathname?.startsWith('/analysis/') ?? false;
  const isScreenerPage = pathname === '/screener';
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let rafId: number | null = null;

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        // Check window/body scroll
        const scrollTop = document.scrollingElement?.scrollTop ?? window.scrollY ?? 0;

        // Also check mobile container if it exists
        const mobileContainer = document.querySelector('.mobile-app-content');
        const mobileScrollTop = mobileContainer ? mobileContainer.scrollTop : 0;

        // Visible if EITHER is scrolled enough
        setVisible(Math.max(scrollTop, mobileScrollTop) >= showAfterPx);
      });
    };

    onScroll(); // init
    window.addEventListener('scroll', onScroll, { passive: true });

    // Attach to mobile container too
    const mobileContainer = document.querySelector('.mobile-app-content');
    if (mobileContainer) {
      mobileContainer.addEventListener('scroll', onScroll, { passive: true });
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      if (mobileContainer) {
        mobileContainer.removeEventListener('scroll', onScroll);
      }
    };
  }, [showAfterPx]);

  const behavior = useMemo(() => (prefersReducedMotion() ? 'auto' : 'smooth'), []);

  // Keep DOM clean
  if (!visible || isAnalysisPage) return null;

  return (
    <button
      type="button"
      onClick={() => {
        // scroll window
        window.scrollTo({ top: 0, behavior });
        // scroll mobile container
        const mobileContainer = document.querySelector('.mobile-app-content');
        if (mobileContainer) {
          mobileContainer.scrollTo({ top: 0, behavior });
        }
      }}
      aria-label="Scroll to top"
      title="Scroll to Top"
      style={{
        zIndex: 99999,
        pointerEvents: 'auto',
      }}
      className={[
        'fixed bottom-[4.5rem] right-2.5 md:bottom-10 md:right-6',
        isScreenerPage ? 'hidden md:flex' : 'flex',
        'rounded-full shadow-md md:shadow-xl',
        'bg-blue-600/75 md:bg-blue-600 backdrop-blur-sm text-white',
        'hover:bg-blue-700 hover:shadow-2xl active:scale-95',
        'transition-all duration-300 ease-in-out',
        'w-8 h-8 md:w-11 md:h-11',
        'items-center justify-center',
        'focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2',
        'dark:focus:ring-offset-slate-900',
        'opacity-100 translate-y-0',
      ].join(' ')}
    >
      <ChevronUp className="w-4 h-4 md:w-6 md:h-6" strokeWidth={2.75} />
    </button>
  );
}


