import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';

const SITE_URL = 'https://premarketprice.com';
const SITE_TITLE = 'PreMarketPrice — Daily Market Report';
const SITE_DESCRIPTION = 'Daily pre-market and post-market analysis with AI-generated insights.';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseSnapshotPubDate(dateStr: string): string | null {
  const clean = dateStr.replace(/^weekly-/, '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const d = new Date(`${clean}T09:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toUTCString();
}

function buildFallbackSummary(dateStr: string, overview: Record<string, unknown> | null): string {
  if (!overview) return `Premarket analysis and stock movers report for ${dateStr}.`;
  const parts: string[] = [];
  if (typeof overview.sentiment === 'string' && overview.sentiment) {
    parts.push(`${overview.sentiment} pre-market session.`);
  }
  const totalStocks = typeof overview.totalStocks === 'number' ? overview.totalStocks : null;
  const gainers = typeof overview.gainers === 'number' ? overview.gainers : null;
  const losers = typeof overview.losers === 'number' ? overview.losers : null;
  if (gainers != null && losers != null) {
    parts.push(`${gainers} gainers vs ${losers} losers${totalStocks ? ` across ${totalStocks} tracked US stocks` : ''}.`);
  }
  if (typeof overview.avgChange === 'number' && Number.isFinite(overview.avgChange)) {
    const sign = overview.avgChange >= 0 ? '+' : '';
    parts.push(`Average move: ${sign}${overview.avgChange.toFixed(2)}%.`);
  }
  if (typeof overview.totalMcapChange === 'number' && Number.isFinite(overview.totalMcapChange)) {
    const sign = overview.totalMcapChange >= 0 ? '+' : '-';
    parts.push(`Total market cap change: ${sign}$${Math.round(Math.abs(overview.totalMcapChange)).toLocaleString('en-US')}B.`);
  }
  return parts.length > 0 ? parts.join(' ') : `Premarket analysis and stock movers report for ${dateStr}.`;
}

export async function GET() {
  try {
    const snapshots = await prisma.dailyBlogSnapshot.findMany({
      orderBy: { date: 'desc' },
      take: 40,
      select: { date: true, overviewJson: true },
    });

    const items = snapshots
      .filter(snap => snap.overviewJson != null)
      .map(snap => {
        const pubDate = parseSnapshotPubDate(snap.date);
        if (!pubDate) return null;

        let overview: Record<string, unknown> | null = null;
        try {
          overview = JSON.parse(snap.overviewJson!) as Record<string, unknown>;
        } catch {
          return null;
        }

        const isWeekly = snap.date.startsWith('weekly-') || overview?.type === 'weekly-earnings';
        // Skip empty weekend/holiday daily stubs with zero tracked stocks
        if (!isWeekly && typeof overview?.totalStocks === 'number' && overview.totalStocks <= 0) {
          return null;
        }

        const cleanDate = snap.date.replace(/^weekly-/, '');
        const rawTitle = (overview?.title as string) || (isWeekly
          ? `Weekly Earnings Preview — ${cleanDate}`
          : `Daily Market Report — ${cleanDate}`);
        const rawSummary =
          ((overview?.summary as string) || (overview?.content as string) || '').trim()
          || buildFallbackSummary(cleanDate, overview);
        const url = `${SITE_URL}/blog/${snap.date}`;

        return `    <item>
      <title>${escapeXml(rawTitle)}</title>
      <link>${url}</link>
      <description>${escapeXml(rawSummary.slice(0, 300))}${rawSummary.length > 300 ? '…' : ''}</description>
      <pubDate>${pubDate}</pubDate>
      <guid isPermaLink="true">${url}</guid>
      <category>${isWeekly ? 'Earnings Calendar' : 'Market Analysis'}</category>
    </item>`;
      })
      .filter((item): item is string => item !== null)
      .slice(0, 30)
      .join('\n');

    const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE_TITLE)}</title>
    <link>${SITE_URL}/blog</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${SITE_URL}/api/rss" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

    return new NextResponse(rss, {
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    });
  } catch {
    return new NextResponse('<?xml version="1.0"?><rss version="2.0"><channel><title>PreMarketPrice Blog</title><link>https://premarketprice.com/blog</link></channel></rss>', {
      headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
    });
  }
}
