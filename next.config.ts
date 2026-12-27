import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev-only: allow the local preview proxy (127.0.0.1:*) to fetch /_next
  // resources — Next 16 blocks cross-origin dev assets by default, which
  // silently breaks hydration + lazy chunks when the page is viewed through
  // any host/port other than localhost:3000.
  allowedDevOrigins: ['127.0.0.1', 'localhost'],

  // Image optimization
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'ui-avatars.com',
        port: '',
        pathname: '/api/**',
      },
      {
        protocol: 'https',
        hostname: 'logo.clearbit.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.google.com',
        port: '',
        pathname: '/s2/favicons/**',
      },
      {
        protocol: 'https',
        hostname: 'icons.duckduckgo.com',
        port: '',
        pathname: '/ip3/**',
      },
    ],
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    formats: ['image/webp', 'image/avif'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 days
  },

  // Strip console.log/info/debug from production client+server bundles.
  // The codebase has ~580 console.log calls in 100+ files — removing them at
  // build time avoids a noisy sweep while keeping console.error/warn.
  compiler: {
    removeConsole: { exclude: ['error', 'warn'] },
  },

  // Experimental features for better performance
  experimental: {
    // optimizeCss: true, // Temporarily disabled due to critters module issue
    optimizePackageImports: ['lucide-react'],
  },

  // External packages (don't bundle server-side Node.js modules)
  serverExternalPackages: ['redis', '@redis/client', 'better-sqlite3'],

  // Turbopack config (empty — silences Next.js 16 warning when webpack config is present)
  turbopack: {},

  // Compression and optimization
  compress: true,
  poweredByHeader: false,
  generateEtags: false,

  // Headers for CDN and caching
  async headers() {
    const baseSecurityHeaders = [
      {
        key: 'X-Content-Type-Options',
        value: 'nosniff',
      },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin',
      },
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains',
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=()',
      },
    ];

    const cspDirectives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https: wss:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
    ];

    return [
      {
        // /embed/* must be iframe-able — no X-Frame-Options, allow frame-ancestors *
        source: '/embed/(.*)',
        headers: [
          ...baseSecurityHeaders,
          {
            key: 'Content-Security-Policy',
            value: [...cspDirectives, 'frame-ancestors *'].join('; '),
          },
        ],
      },
      {
        // All non-embed routes deny framing
        source: '/((?!embed/).*)',
        headers: [
          ...baseSecurityHeaders,
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Content-Security-Policy',
            value: [...cspDirectives, "frame-ancestors 'none'"].join('; '),
          },
        ],
      },
      {
        // Auth session / login routes must never be cached by browsers or shared caches
        source: '/api/auth/(.*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store, no-cache, must-revalidate',
          },
        ],
      },
      {
        // ISR default emits stale-while-revalidate=31535940 (1y) — browsers that
        // honor SWR (Chrome) then serve day/year-old HTML on direct visits until
        // a hard reload. Cap the browser/shared stale window at 60s across all
        // HTML/ISR page routes (static assets below override this with immutable).
        source: '/((?!api/|_next/|logos/|llms\\.txt|sitemap\\.xml|robots\\.txt|manifest\\.json|sw\\.js).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, s-maxage=60, stale-while-revalidate=60',
          },
        ],
      },
      {
        source: '/api/((?!auth/).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
      {
        source: '/:path*.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)',
        headers: [
          {
            key: 'Cache-Control',
            value: process.env.NODE_ENV === 'production'
              ? 'public, max-age=31536000, immutable'
              : 'no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/:path*.(webp|avif)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
          {
            key: 'Vary',
            value: 'Accept',
          },
        ],
      },
    ];
  },

  // Webpack configuration for optimization
  webpack: (config, { dev, isServer }) => {
    // Fix: Redis client imports node: built-in modules which webpack can't bundle
    if (isServer) {
      config.externals = config.externals || [];
      const nodeBuiltins = [
        'node:net', 'node:tls', 'node:fs', 'node:dns', 'node:stream',
        'node:events', 'node:util', 'node:crypto', 'node:child_process',
        'node:os', 'node:path', 'node:url', 'node:zlib', 'node:http',
        'node:https', 'node:assert', 'node:buffer', 'node:querystring',
        'node:diagnostics_channel', 'node:perf_hooks', 'node:timers/promises',
      ];
      for (const mod of nodeBuiltins) {
        config.externals.push({ [mod]: `commonjs ${mod}` });
      }
    }

    // Optimize bundle size
    if (!dev && !isServer) {
      config.optimization.splitChunks = {
        chunks: 'all',
        cacheGroups: {
          vendor: {
            test: /[\\/]node_modules[\\/]/,
            name: 'vendors',
            chunks: 'all',
          },
          common: {
            name: 'common',
            minChunks: 2,
            chunks: 'all',
            enforce: true,
          },
        },
      };
    }

    // SVG optimization — exclude app icons (Next.js metadata loader handles those)
    config.module.rules.push({
      test: /\.svg$/,
      exclude: /src\/app\/(icon|apple-icon|opengraph-image|twitter-image)\.svg$/,
      use: ['@svgr/webpack'],
    });

    return config;
  },

  // Output configuration for static optimization
  output: 'standalone',
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
};

export default nextConfig; 