import { getDateET } from '@/lib/utils/dateET';
import { prisma } from '@/lib/db/prisma';
import { getEligibleAnalysisTickers } from '@/lib/seo/eligibleTickers';
import { LEADERBOARDS } from '@/lib/seo/leaderboards';
import {
  areForensicScreenersPublic,
  FORENSIC_SCREENERS,
} from '@/lib/seo/forensicScreeners';
import { METRIC_PAGES } from '@/lib/heatmap/metricPages';
import { getSitemapComparePairs } from '@/lib/seo/comparePairs';
import {
  evaluatePremarketIndexability,
  PREMARKET_HYSTERESIS_LOOKBACK_DAYS,
} from '@/lib/seo/premarketIndexability';
import {
  getPremarketSelfCanonicalMode,
  WAVE1_PREMARKET_TICKERS,
} from '@/lib/seo/premarketRollout';

export const SITEMAP_BASE_URL = 'https://premarketprice.com';

export const SITEMAP_CHILD_PATHS = [
  '/sitemap-core.xml',
  '/sitemap-analysis.xml',
  '/sitemap-compare.xml',
  '/sitemap-archives.xml',
  '/sitemap-blog.xml',
] as const;

export interface SitemapUrlEntry {
  url: string;
  lastModified: string;
  changeFrequency: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority: number;
  alternates?: Record<string, string>;
}

const SECTORS = [
  'Technology',
  'Healthcare',
  'Financial Services',
  'Consumer Cyclical',
  'Industrials',
  'Communication Services',
  'Consumer Defensive',
  'Energy',
  'Utilities',
  'Real Estate',
  'Basic Materials',
] as const;

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapIndexXml(lastMod = new Date().toISOString().split('T')[0]!): string {
  const items = SITEMAP_CHILD_PATHS.map(
    (path) =>
      `  <sitemap>\n    <loc>${escapeXml(`${SITEMAP_BASE_URL}${path}`)}</loc>\n    <lastmod>${escapeXml(lastMod)}</lastmod>\n  </sitemap>`,
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</sitemapindex>\n`;
}

export function buildUrlsetXml(entries: SitemapUrlEntry[]): string {
  const hasAlternates = entries.some((e) => e.alternates && Object.keys(e.alternates).length > 0);
  const ns = hasAlternates
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

  const body = entries
    .map((e) => {
      const altLines = e.alternates
        ? '\n' +
          Object.entries(e.alternates)
            .map(
              ([lang, href]) =>
                `    <xhtml:link rel="alternate" hreflang="${escapeXml(lang)}" href="${escapeXml(href)}" />`,
            )
            .join('\n')
        : '';
      return (
        `  <url>\n` +
        `    <loc>${escapeXml(e.url)}</loc>${altLines}\n` +
        `    <lastmod>${escapeXml(e.lastModified)}</lastmod>\n` +
        `    <changefreq>${e.changeFrequency}</changefreq>\n` +
        `    <priority>${e.priority.toFixed(2).replace(/0$/, '')}</priority>\n` +
        `  </url>`
      );
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${ns}>\n${body}\n</urlset>\n`;
}

export function xmlResponse(xml: string): Response {
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}

async function fillWithRetry<T>(fn: () => Promise<T[]>, tries = 4): Promise<T[]> {
  for (let i = 0; i < tries; i++) {
    const r = await fn();
    if (r.length > 0) return r;
    if (i < tries - 1) await new Promise((res) => setTimeout(res, 1000));
  }
  return [];
}

/**
 * Core static, hub, metric-heatmap, sector, and curated screener URLs.
 * Every URL is a canonical HTTP 200 indexable page (no redirects, no noindex).
 */
export function getCoreSitemapEntries(currentDate = new Date().toISOString().split('T')[0]!): SitemapUrlEntry[] {
  const b = SITEMAP_BASE_URL;
  return [
    {
      url: b,
      lastModified: currentDate,
      changeFrequency: 'hourly',
      priority: 1.0,
      alternates: { en: b, 'zh-CN': `${b}/zh`, 'x-default': b },
    },
    { url: `${b}/heatmap`, lastModified: currentDate, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${b}/analysis`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.85 },
    { url: `${b}/brief`, lastModified: currentDate, changeFrequency: 'hourly', priority: 0.9 },
    {
      url: `${b}/premarket-movers`,
      lastModified: currentDate,
      changeFrequency: 'hourly',
      priority: 0.9,
      alternates: {
        en: `${b}/premarket-movers`,
        'zh-CN': `${b}/zh/premarket-movers`,
        'x-default': `${b}/premarket-movers`,
      },
    },
    { url: `${b}/unusual-volume`, lastModified: currentDate, changeFrequency: 'hourly', priority: 0.85 },
    { url: `${b}/earnings`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.9 },
    { url: `${b}/gainers`, lastModified: currentDate, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${b}/losers`, lastModified: currentDate, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${b}/premarket-gainers`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.8 },
    { url: `${b}/premarket-losers`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.8 },
    { url: `${b}/screener`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.8 },
    ...LEADERBOARDS.map((l) => ({
      url: `${b}/screener/${l.slug}`,
      lastModified: currentDate,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...(areForensicScreenersPublic()
      ? FORENSIC_SCREENERS.map((f) => ({
          url: `${b}/screener/${f.slug}`,
          lastModified: currentDate,
          changeFrequency: 'daily' as const,
          priority: 0.75,
        }))
      : []),
    ...METRIC_PAGES.map((p) => ({
      url: `${b}/heatmap/${p.slug}`,
      lastModified: currentDate,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    { url: `${b}/sectors`, lastModified: currentDate, changeFrequency: 'weekly', priority: 0.7 },
    ...SECTORS.map((sector) => ({
      url: `${b}/sectors/${encodeURIComponent(sector)}`,
      lastModified: currentDate,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    { url: `${b}/capex-tracker`, lastModified: currentDate, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${b}/stocks`, lastModified: currentDate, changeFrequency: 'daily', priority: 0.8 },
    { url: `${b}/about`, lastModified: currentDate, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${b}/contact`, lastModified: currentDate, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${b}/disclaimer`, lastModified: currentDate, changeFrequency: 'monthly', priority: 0.5 },
    {
      url: `${b}/zh`,
      lastModified: currentDate,
      changeFrequency: 'daily',
      priority: 0.7,
      alternates: { en: b, 'zh-CN': `${b}/zh`, 'x-default': b },
    },
    {
      url: `${b}/zh/premarket-movers`,
      lastModified: currentDate,
      changeFrequency: 'hourly',
      priority: 0.8,
      alternates: {
        en: `${b}/premarket-movers`,
        'zh-CN': `${b}/zh/premarket-movers`,
        'x-default': `${b}/premarket-movers`,
      },
    },
  ];
}

export async function getAnalysisSitemapEntries(): Promise<SitemapUrlEntry[]> {
  const currentDate = new Date().toISOString().split('T')[0]!;
  const allTickers = await fillWithRetry(() => getEligibleAnalysisTickers());

  if (process.env.NEXT_PHASE !== 'phase-production-build' && allTickers.length === 0) {
    throw new Error('sitemap-analysis: ticker list empty — refusing to serve gutted sitemap');
  }

  const tickerUpdates = new Map<string, string>();
  try {
    const tickersFromDB = await prisma.ticker.findMany({
      where: { symbol: { in: allTickers } },
      select: { symbol: true, updatedAt: true },
    });
    for (const t of tickersFromDB) {
      if (t.updatedAt) {
        const ts = t.updatedAt.toISOString().split('T')[0];
        if (ts) tickerUpdates.set(t.symbol, ts);
      }
    }
  } catch {
    // Fallback to currentDate
  }

  return allTickers.map((ticker, idx) => ({
    url: `${SITEMAP_BASE_URL}/analysis/${ticker}`,
    lastModified: tickerUpdates.get(ticker) || currentDate,
    changeFrequency: 'daily',
    priority: idx < 50 ? 0.85 : 0.7,
  }));
}

export async function getCompareSitemapEntries(): Promise<SitemapUrlEntry[]> {
  const currentDate = new Date().toISOString().split('T')[0]!;
  try {
    const slugs = await getSitemapComparePairs(prisma, 240);
    return slugs.map((slug) => ({
      url: `${SITEMAP_BASE_URL}/compare/${slug}`,
      lastModified: currentDate,
      changeFrequency: 'daily',
      priority: 0.75,
    }));
  } catch (e) {
    if (process.env.NEXT_PHASE === 'phase-production-build') return [];
    throw e;
  }
}

export async function getPremarketWaveSitemapEntries(): Promise<SitemapUrlEntry[]> {
  if (getPremarketSelfCanonicalMode() !== 'wave1') {
    return [];
  }

  const currentDate = new Date().toISOString().split('T')[0]!;
  const symbols = [...WAVE1_PREMARKET_TICKERS];
  const existing = await prisma.ticker.findMany({
    where: { symbol: { in: symbols } },
    select: { symbol: true, updatedAt: true },
  });
  if (existing.length === 0) return [];

  const since90 = new Date();
  since90.setUTCDate(since90.getUTCDate() - PREMARKET_HYSTERESIS_LOOKBACK_DAYS);
  const moveRows = await prisma.sessionPrice.findMany({
    where: {
      symbol: { in: existing.map((t) => t.symbol) },
      date: { gte: since90 },
      OR: [{ zScore: { gte: 2.0 } }, { zScore: { lte: -2.0 } }],
    },
    select: { symbol: true, date: true, session: true },
  });

  const moveCounts = new Map<string, Set<string>>();
  for (const r of moveRows) {
    const key = `${r.date.toISOString()}-${r.session}`;
    const set = moveCounts.get(r.symbol) ?? new Set<string>();
    set.add(key);
    moveCounts.set(r.symbol, set);
  }

  const entries: SitemapUrlEntry[] = [];
  for (const t of existing) {
    const count = moveCounts.get(t.symbol)?.size ?? 0;
    const { indexable } = evaluatePremarketIndexability({
      moves90d: count,
      wasPreviouslyIndexable: true,
    });
    if (!indexable) continue;
    entries.push({
      url: `${SITEMAP_BASE_URL}/premarket/${t.symbol}`,
      lastModified: t.updatedAt ? t.updatedAt.toISOString().split('T')[0]! : currentDate,
      changeFrequency: 'hourly',
      priority: 0.8,
    });
  }
  return entries;
}

export async function getArchivesSitemapEntries(): Promise<SitemapUrlEntry[]> {
  const currentDate = new Date().toISOString().split('T')[0]!;
  const entries: SitemapUrlEntry[] = [];

  try {
    const waveEntries = await getPremarketWaveSitemapEntries();
    entries.push(...waveEntries);

    const todayET = getDateET(new Date());

    // Past 60 days of premarket gainers/losers archives — only dates with actual premarket rows
    const since60 = new Date(todayET + 'T00:00:00Z');
    since60.setUTCDate(since60.getUTCDate() - 60);
    const datesWithData = await prisma.sessionPrice.findMany({
      where: { session: 'pre', date: { gte: since60 } },
      select: { date: true },
      distinct: ['date'],
      orderBy: { date: 'desc' },
    });
    for (const row of datesWithData) {
      const dateStr = row.date.toISOString().split('T')[0];
      if (!dateStr) continue;
      const isFresh = dateStr === todayET;
      entries.push(
        {
          url: `${SITEMAP_BASE_URL}/premarket-gainers/${dateStr}`,
          lastModified: isFresh ? currentDate : dateStr,
          changeFrequency: isFresh ? 'hourly' : 'monthly',
          priority: isFresh ? 0.8 : 0.55,
        },
        {
          url: `${SITEMAP_BASE_URL}/premarket-losers/${dateStr}`,
          lastModified: isFresh ? currentDate : dateStr,
          changeFrequency: isFresh ? 'hourly' : 'monthly',
          priority: isFresh ? 0.8 : 0.55,
        },
      );
    }

    // Future 30 days of earnings calendar dates with actual rows
    const end = new Date(todayET + 'T00:00:00Z');
    end.setUTCDate(end.getUTCDate() + 30);
    const endStr = end.toISOString().split('T')[0] ?? '';
    const earningDates = await prisma.earningsCalendar.findMany({
      where: {
        date: {
          gte: new Date(todayET + 'T00:00:00Z'),
          lte: new Date(endStr + 'T23:59:59Z'),
        },
      },
      select: { date: true },
      distinct: ['date'],
      orderBy: { date: 'asc' },
    });
    for (const row of earningDates) {
      const dateStr = row.date.toISOString().split('T')[0];
      if (!dateStr) continue;
      entries.push({
        url: `${SITEMAP_BASE_URL}/earnings/date/${dateStr}`,
        lastModified: currentDate,
        changeFrequency: 'daily',
        priority: 0.6,
      });
    }
  } catch (e) {
    if (process.env.NEXT_PHASE === 'phase-production-build') return [];
    throw e;
  }

  return entries;
}

export async function getBlogSitemapEntries(): Promise<SitemapUrlEntry[]> {
  const currentDate = new Date().toISOString().split('T')[0]!;
  const entries: SitemapUrlEntry[] = [
    {
      url: `${SITEMAP_BASE_URL}/blog`,
      lastModified: currentDate,
      changeFrequency: 'daily',
      priority: 0.8,
    },
  ];

  try {
    const snapshots = await prisma.dailyBlogSnapshot.findMany({
      orderBy: { date: 'desc' },
      take: 60,
      select: { date: true },
    });
    for (const snap of snapshots) {
      const cleanDate = snap.date.replace(/^weekly-/, '');
      const parsed = new Date(`${cleanDate}T12:00:00Z`);
      entries.push({
        url: `${SITEMAP_BASE_URL}/blog/${snap.date}`,
        lastModified: isNaN(parsed.getTime()) ? currentDate : parsed.toISOString().split('T')[0]!,
        changeFrequency: 'monthly',
        priority: snap.date.startsWith('weekly-') ? 0.75 : 0.7,
      });
    }
  } catch (e) {
    if (process.env.NEXT_PHASE === 'phase-production-build') return entries;
    throw e;
  }

  return entries;
}
