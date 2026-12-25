import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://premarketprice.com';
  return {
    rules: [
      {
        userAgent: '*',
        // JS/CSS chunks, image optimizer, RSS feed and logo endpoints stay
        // crawlable so search engines and feed readers work cleanly.
        allow: ['/', '/_next/static/', '/_next/image', '/api/rss', '/api/logo/'],
        disallow: [
          '/api/',
          '/admin/',
          '/_next/data/',
        ],
      },
      // AI search & assistant crawlers — explicitly allowed so answers cite us
      // in ChatGPT, Claude, Perplexity and Google AI Overviews (GEO).
      {
        userAgent: [
          'GPTBot',
          'OAI-SearchBot',
          'ChatGPT-User',
          'ClaudeBot',
          'Claude-Web',
          'anthropic-ai',
          'PerplexityBot',
          'Perplexity-User',
          'Google-Extended',
          'Applebot-Extended',
          'cohere-ai',
          'DuckAssistBot',
        ],
        allow: ['/', '/api/rss', '/api/logo/'],
        disallow: ['/api/', '/admin/'],
      },
      // High-volume zero-referral scrapers — block to preserve crawl & server budget.
      {
        userAgent: [
          'Bytespider',
          'Meta-ExternalAgent',
          'meta-externalagent',
        ],
        disallow: ['/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

