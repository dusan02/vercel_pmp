'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { safeGetItem, safeSetItem } from '@/lib/utils/safeStorage';
import { GA_ID } from '@/lib/ga';

interface CookieConsentProps {
  onAccept: () => void;
}

export default function CookieConsent({ onAccept }: CookieConsentProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const checkConsent = () => {
      const consentValue = safeGetItem('pmp-cookie-consent');

      let cookieConsent: string | null = null;
      try {
        const cookies = document.cookie.split(';');
        const consentCookie = cookies.find(c => c.trim().startsWith('pmp-consent='));
        if (consentCookie) {
          cookieConsent = consentCookie.split('=')[1]?.trim() || null;
        }
      } catch {
        // Ignore cookie errors
      }

      const effective = consentValue || cookieConsent;
      if (effective === 'declined' && GA_ID && typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true;
      }

      const hasConsent = effective === 'true' || effective === 'declined';

      if (hasConsent) {
        setIsVisible(false);
        if (cookieConsent && !consentValue) {
          safeSetItem('pmp-cookie-consent', cookieConsent);
        }
        if (consentValue && !cookieConsent) {
          try {
            document.cookie = `pmp-consent=${consentValue}; max-age=31536000; path=/; SameSite=Lax`;
          } catch {
            // Ignore cookie errors
          }
        }
      } else {
        setIsVisible(true);
      }
    };

    checkConsent();
    const timeoutId = setTimeout(checkConsent, 100);
    return () => clearTimeout(timeoutId);
  }, []);

  const handleAccept = () => {
    safeSetItem('pmp-cookie-consent', 'true');
    try {
      document.cookie = 'pmp-consent=true; max-age=31536000; path=/; SameSite=Lax';
    } catch {
      // Ignore cookie errors in private mode
    }
    if (GA_ID && typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = false;
    }
    setIsVisible(false);
    onAccept();
  };

  const handleDecline = () => {
    safeSetItem('pmp-cookie-consent', 'declined');
    try {
      document.cookie = 'pmp-consent=declined; max-age=31536000; path=/; SameSite=Lax';
    } catch {
      // Ignore cookie errors in private mode
    }
    if (GA_ID && typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true;
    }
    setIsVisible(false);
  };

  if (!isVisible) return null;

  return (
    <aside
      aria-label="Cookie preferences"
      className="fixed left-0 right-0 z-[2000] bottom-[calc(var(--tabbar-real-h,var(--tabbar-h,72px))+env(safe-area-inset-bottom,0px))] lg:bottom-4 lg:left-4 lg:right-4 lg:max-w-4xl lg:mx-auto lg:rounded-xl bg-[#0f0f0f]/95 backdrop-blur-md border-t lg:border border-white/15 shadow-2xl px-4 py-3"
    >
      <div className="w-full flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white mb-1 flex items-center gap-2">
            <span aria-hidden="true">🍪</span>
            <span>Cookies &amp; Privacy</span>
          </h3>
          <p className="text-xs text-gray-300 leading-relaxed">
            We use essential storage for your theme, watchlist, and portfolio preferences, plus optional privacy-focused analytics to improve the site.{' '}
            <Link href="/privacy" className="text-blue-400 hover:underline">
              Privacy Policy
            </Link>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={handleDecline}
            className="px-4 py-2 text-xs sm:text-sm font-semibold bg-white/10 text-gray-200 border border-white/15 rounded-lg hover:bg-white/20 transition-colors whitespace-nowrap"
            style={{
              WebkitTapHighlightColor: 'transparent',
              touchAction: 'manipulation',
            }}
          >
            Decline
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="px-5 py-2 text-xs sm:text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 active:bg-blue-800 transition-colors shadow-lg whitespace-nowrap"
            style={{
              WebkitTapHighlightColor: 'transparent',
              touchAction: 'manipulation',
            }}
          >
            Accept
          </button>
        </div>
      </div>
    </aside>
  );
} 