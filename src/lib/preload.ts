// Resource preloading utilities for performance optimization

interface PreloadOptions {
  as?: 'script' | 'style' | 'image' | 'font' | 'fetch';
  crossorigin?: 'anonymous' | 'use-credentials';
  type?: string;
  media?: string;
}

export function preloadResource(href: string, options: PreloadOptions = {}) {
  if (typeof window === 'undefined') return;

  const link = document.createElement('link');
  link.rel = 'preload';
  link.href = href;
  
  if (options.as) link.setAttribute('as', options.as);
  if (options.crossorigin) link.setAttribute('crossorigin', options.crossorigin);
  if (options.type) link.setAttribute('type', options.type);
  if (options.media) link.setAttribute('media', options.media);

  document.head.appendChild(link);
}

export function preloadImage(src: string) {
  preloadResource(src, { as: 'image' });
}

export function preloadFont(href: string) {
  preloadResource(href, { as: 'font', crossorigin: 'anonymous' });
}

export function preloadScript(src: string) {
  preloadResource(src, { as: 'script' });
}

export function preloadStyle(href: string) {
  preloadResource(href, { as: 'style' });
}

// DNS prefetch for external domains
export function prefetchDNS(domain: string) {
  if (typeof window === 'undefined') return;

  const link = document.createElement('link');
  link.rel = 'dns-prefetch';
  link.href = `//${domain}`;
  document.head.appendChild(link);
}

// Preconnect to external domains
export function preconnect(domain: string, options: { crossorigin?: boolean } = {}) {
  if (typeof window === 'undefined') return;

  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = `//${domain}`;
  if (options.crossorigin) {
    link.setAttribute('crossorigin', 'anonymous');
  }
  document.head.appendChild(link);
}

// Preload critical company logos (no-op: logos are served on-demand via /api/logo/[symbol]
// so eager external Clearbit preloads would trigger unused-preload console warnings).
export function preloadCriticalLogos(_tickers: string[]) {
  // Intentionally no-op
}

// Preload external CDN resources (self-hosted fonts & local logos need no external preconnects)
export function preloadCDNResources() {
  // Intentionally no-op
}

// Lazy load non-critical resources
export function lazyLoadResource(href: string, options: PreloadOptions = {}) {
  if (typeof window === 'undefined') return;

  const link = document.createElement('link');
  link.rel = 'prefetch';
  link.href = href;
  
  if (options.as) link.setAttribute('as', options.as);
  if (options.crossorigin) link.setAttribute('crossorigin', options.crossorigin);
  if (options.type) link.setAttribute('type', options.type);

  document.head.appendChild(link);
}

// Initialize all preloading optimizations
export function initializePreloading() {
  if (typeof window === 'undefined') return;
  // Fonts are self-hosted via next/font/local and images load on demand.
  // Avoid emitting unused <link rel="preload"> hints that browsers warn about.
} 