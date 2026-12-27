import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
// Note: Cannot use Redis in edge runtime, using in-memory rate limiting instead
// import { checkRateLimit, getClientIP } from './lib/redisRateLimiter';
// Temporarily disable rateLimiter import to test if it causes Edge Runtime issues
import { rateLimit } from '@/lib/api/rateLimiter';

// Simple IP extraction for edge runtime
function getClientIP(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstIP = forwarded.split(',')[0];
    if (firstIP) {
      return firstIP.trim();
    }
  }
  
  const realIP = request.headers.get('x-real-ip');
  if (realIP) {
    return realIP;
  }
  
  return 'unknown';
}

// Static allowed origins (Edge Runtime compatible)
// Note: process.env is not available at module level in Edge Runtime
// Dynamic origins would need to be accessed inside middleware function
const ALLOWED_ORIGINS = [
  'https://premarketprice.com',
  'https://www.premarketprice.com',
  'https://capmovers.com',
  'https://gainerslosers.com',
  'https://stockcv.com',
  'http://localhost:3000'
];

export async function middleware(request: NextRequest) {
  // Avoid running middleware logic for Next.js internals and static assets.
  // (This replaces the old `config.matcher` which is now deprecated in Next 16 "middleware → proxy" migration.)
  const pathname = request.nextUrl.pathname;
  if (
    pathname.startsWith('/_next/static') ||
    pathname.startsWith('/_next/image') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  const response = NextResponse.next();

  // Redirect www → non-www (301)
  // www.premarketprice.com served 200 → duplicate host diluting ranking signals.
  const hostHeader = (request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.hostname || '').split(':')[0];
  if (hostHeader === 'www.premarketprice.com') {
    const canonicalUrl = new URL(request.nextUrl.pathname + request.nextUrl.search, 'https://premarketprice.com');
    return NextResponse.redirect(canonicalUrl, 301);
  }

  // Strip punctuation glued onto shared links (301)
  // Markdown/social shares produce URLs like /premarket-gainers/2026-10-01)
  // — GA4: ~23 sessions/7d landed on trailing-paren variants. The dynamic
  // segment swallows the char and the page renders, but it's a non-canonical
  // duplicate URL. Strip trailing ) ] . , ; ! — no legit route ends with
  // these (all end in alnum or '/').
  const cleanPath = pathname.replace(/[)\].,;!]+$/, '');
  if (cleanPath !== pathname && cleanPath.length > 1) {
    const redirectUrl = new URL(cleanPath + request.nextUrl.search, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect /company/[ticker] → /analysis/[ticker] (301)
  // Old sitemap had /company/ URLs; Google still has them in index → 404s.
  if (pathname.startsWith('/company/')) {
    const ticker = pathname.replace('/company/', '');
    const redirectUrl = new URL(`/analysis/${ticker}`, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect /stock/[ticker] → /analysis/[ticker] (301)
  // External sites link tickers via the common /stock/X pattern; Google assigned
  // impressions to these 404s (e.g. /stock/SHEL ~365 imp). Capture the equity.
  if (pathname.startsWith('/stock/')) {
    const ticker = pathname.replace('/stock/', '');
    const redirectUrl = new URL(`/analysis/${ticker}`, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect bare /movers (and /movers/null junk) → /premarket-movers (301)
  // /movers is a tab-only concept; the canonical standalone page is
  // /premarket-movers.
  if (pathname === '/movers' || pathname === '/movers/null' || pathname === '/premarket-movers/weekly') {
    const redirectUrl = new URL('/premarket-movers', request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect deprecated /valuation/[ticker] & /financials/[ticker] → /analysis/[ticker] (301)
  // All valuation history and financial statements live on the unified /analysis/[ticker] page.
  const consolidatedTickerMatch = pathname.match(/^\/(?:valuation|financials)\/([A-Za-z0-9._-]+)$/);
  if (consolidatedTickerMatch?.[1]) {
    const redirectUrl = new URL(`/analysis/${consolidatedTickerMatch[1].toUpperCase()}`, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect /movers/[symbol] → /premarket/[symbol] (301)
  // Insight pages moved to the keyword-matching /premarket/* namespace —
  // GSC shows "{ticker} premarket" is our top query class.
  if (pathname.startsWith('/movers/')) {
    const symbol = pathname.replace('/movers/', '');
    const redirectUrl = new URL(`/premarket/${symbol.toUpperCase()}`, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Canonicalize dot-ticker aliases (/analysis/BRK-B, /analysis/BRKB → /analysis/BRK.B)
  // at the edge with HTTP 308 BEFORE Next.js Streaming Suspense (`loading.tsx`) flushes HTTP 200
  // and before ISR permanentRedirect() can emit duplicate Location headers in Next 16.
  const DOT_TICKER_ALIASES: Readonly<Record<string, string>> = {
    'BRK-B': 'BRK.B',
    BRKB: 'BRK.B',
    'BRK-A': 'BRK.A',
    BRKA: 'BRK.A',
    'BF-B': 'BF.B',
    BFB: 'BF.B',
    'HEI-A': 'HEI.A',
    HEIA: 'HEI.A',
    'MOG-A': 'MOG.A',
    MOGA: 'MOG.A',
  };
  const analysisAliasMatch = pathname.match(/^\/analysis\/([A-Za-z0-9._-]+)$/);
  if (analysisAliasMatch?.[1]) {
    const canonicalTicker = DOT_TICKER_ALIASES[analysisAliasMatch[1].toUpperCase()];
    if (canonicalTicker) {
      return NextResponse.redirect(
        new URL(`/analysis/${canonicalTicker}${request.nextUrl.search}`, request.url),
        308,
      );
    }
  }

  // Canonicalize /compare/B-vs-A → /compare/a-vs-b at the edge BEFORE Next.js ISR runs.
  // Calling permanentRedirect() inside an ISR page emits a duplicate `Location` header
  // on cache MISS in Next 16, which browsers join into `/compare/a-vs-b, /compare/a-vs-b` (404).
  const compareMatch = pathname.match(/^\/compare\/([A-Za-z0-9.-]+)-vs-([A-Za-z0-9.-]+)$/i);
  if (compareMatch?.[1] && compareMatch?.[2]) {
    const a = compareMatch[1].toLowerCase();
    const b = compareMatch[2].toLowerCase();
    if (a !== b) {
      const [first, second] = a < b ? [a, b] : [b, a];
      const canonicalPath = `/compare/${first}-vs-${second}`;
      if (pathname !== canonicalPath) {
        return NextResponse.redirect(new URL(canonicalPath + request.nextUrl.search, request.url), 308);
      }
    }
  }

  // Redirect /sector/[name] → /sectors/[name] (301)
  // Singular form is not a valid route; redirect to plural.
  if (pathname.startsWith('/sector/') && !pathname.startsWith('/sectors/')) {
    const rest = pathname.replace('/sector/', '');
    const redirectUrl = new URL(`/sectors/${rest}`, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // Redirect /?tab=analysis&ticker=X → /analysis/X (301)
  // Homepage tab variant duplicates the standalone analysis page.
  if (pathname === '/' && request.nextUrl.searchParams.get('tab') === 'analysis') {
    const ticker = request.nextUrl.searchParams.get('ticker');
    if (ticker) {
      const redirectUrl = new URL(`/analysis/${ticker.toUpperCase()}`, request.url);
      return NextResponse.redirect(redirectUrl, 301);
    }
  }

  // Old homepage tabs → standalone pages (301). /stocks is a live SSR index
  // hub again — it carries the internal links to every eligible /analysis
  // and /valuation page (fixes the orphan-page gap found by the crawler).
  if (pathname === '/' && request.nextUrl.searchParams.get('tab') === 'allStocks') {
    return NextResponse.redirect(new URL('/stocks', request.url), 301);
  }
  if (pathname === '/' && request.nextUrl.searchParams.get('tab') === 'screener') {
    return NextResponse.redirect(new URL('/screener', request.url), 301);
  }

  // Redirect homepage tab variants that have standalone pages (301)
  // GSC shows /?tab=movers collecting ~650 impressions split off the canonical
  // /premarket-movers — consolidate the signals onto the standalone URL.
  //
  // Cache-Control: no-cache — a bare 301 is heuristically cacheable forever by
  // browsers; without this, clients pin the redirect and never re-check.
  // Clear-Site-Data: "cache" — evicts stale browser-cache entries for the old
  // ?tab=* HTML documents so cached copies of the pre-redirect page cannot be
  // served again (fixes persistent stale-design reports).
  if (pathname === '/') {
    const tab = request.nextUrl.searchParams.get('tab');
    const tabTarget =
      tab === 'movers' ? '/premarket-movers'
      : tab === 'heatmap' ? '/heatmap'
      : tab === 'earnings' ? '/earnings'
      : tab === 'blog' ? '/blog'
      : tab === 'analysis' ? '/analysis'
      : tab === 'ideas' ? '/trading-ideas'
      : tab === 'portfolio' ? '/portfolio'
      : tab === 'favorites' ? '/favorites'
      : tab === 'pricing' ? '/pricing'
      : null;
    if (tabTarget) {
      const redirect = NextResponse.redirect(new URL(tabTarget, request.url), 301);
      redirect.headers.set('Cache-Control', 'no-cache');
      redirect.headers.set('Clear-Site-Data', '"cache"');
      return redirect;
    }
  }

  // Redirect trailing slash → no slash (301) for non-root paths
  // Prevents /stocks/ vs /stocks duplicate-content issues.
  if (pathname.length > 1 && pathname.endsWith('/')) {
    const newPath = pathname.replace(/\/+$/, '');
    const redirectUrl = new URL(newPath, request.url);
    return NextResponse.redirect(redirectUrl, 301);
  }

  // CORS headers
  // Note: In Edge Runtime, we can't use process.env at module level
  // For dynamic origins, we'd need to use Edge Config or similar
  const origin = request.headers.get('origin');
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }

  // Security headers
  response.headers.set('X-Content-Type-Options', 'nosniff');
  // /embed/* is designed to be iframed by third-party sites (newsletter
  // widgets) — sending DENY would make the widget useless.
  if (!request.nextUrl.pathname.startsWith('/embed/')) {
    response.headers.set('X-Frame-Options', 'DENY');
  }
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // Auth endpoints must never be cached
  if (request.nextUrl.pathname.startsWith('/api/auth/')) {
    response.headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  }
  // Don't expose version info
  response.headers.delete('X-Powered-By');

  // Rate limiting for API routes (Edge-safe, in-memory best effort).
  // Exempt internal/sensitive operational endpoints that are already protected via CRON auth.
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const path = request.nextUrl.pathname;

    const exempt =
      path.startsWith('/api/cron/') ||
      path.startsWith('/api/health') ||
      path.startsWith('/api/metrics') ||
      path.startsWith('/api/websocket');

    if (!exempt) {
      try {
        const ip = getClientIP(request);
        const isLocalhost =
          ip === '127.0.0.1' ||
          ip === '::1' ||
          ip === 'unknown' ||
          request.nextUrl.hostname === 'localhost';

        // Skip rate limiting for localhost (SSR pre-fetch, keep-warm scripts)
        if (isLocalhost) {
          return NextResponse.next({
            headers: response.headers,
          });
        }

        // Heatmap endpoint has higher limits (DB-heavy, but no external API calls)
        const isHeatmapEndpoint = path === '/api/heatmap';

        let maxRequests: number;
        if (isHeatmapEndpoint) {
          maxRequests = isLocalhost ? 1000 : 500; // per minute
        } else {
          maxRequests = isLocalhost ? 300 : 120; // per minute
        }
        const windowMs = 60_000;

        const isAllowed = rateLimit(`${ip}:${path.split('/').slice(0, 3).join('/')}`, { maxRequests, windowMs });

        if (!isAllowed) {
          return NextResponse.json(
            {
              success: false,
              error: 'Rate limit exceeded',
              message: `Too many requests. Limit: ${maxRequests} per minute.`
            },
            {
              status: 429,
              headers: {
                'Retry-After': '60',
                'X-RateLimit-Limit': maxRequests.toString(),
                'X-RateLimit-Remaining': '0'
              }
            }
          );
        }
      } catch {
        // If rate limiting fails, allow request (best-effort).
      }
    }
  }

  return response;
}

