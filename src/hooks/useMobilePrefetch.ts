'use client';

/**
 * Mobile navigation pushes directly to standalone routes (/screener, /earnings,
 * /analysis, etc.) rather than mounting hidden tabs inside HomePage, so firing
 * background /api/stocks and /api/earnings/today requests on mobile homepage
 * wastes bandwidth and server capacity. Kept as a no-op hook for API stability.
 */
export function useMobilePrefetch(_activeView: string) {
  // Intentionally no-op: mobile tabs navigate to SSR standalone routes.
}
