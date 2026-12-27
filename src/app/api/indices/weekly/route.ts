import { NextRequest, NextResponse } from 'next/server';
import { getCachedData, setCachedData } from '@/lib/redis/operations';
import { prisma } from '@/lib/db/prisma';

export const revalidate = 3600;

const CACHE_TTL = 3600; // 1 hour — the in-progress week keeps updating
const MS_WEEK = 7 * 24 * 60 * 60 * 1000;
const MS_MONDAY_OFFSET = 4 * 24 * 60 * 60 * 1000;

function bucketWeekly(aggs: { t: number; c: number }[]): { t: number; c: number }[] {
  const weekMap = new Map<number, { t: number; c: number }>();
  for (const a of aggs) {
    if (!a || a.c <= 0) continue;
    const wk = Math.floor((a.t - MS_MONDAY_OFFSET) / MS_WEEK);
    const cur = weekMap.get(wk);
    if (!cur) weekMap.set(wk, { t: a.t, c: a.c });
    else cur.c = a.c; // last trading day's close
  }
  return Array.from(weekMap.values()).sort((a, b) => a.t - b.t);
}

/**
 * ~10 years of weekly closes for any benchmark ETF (SPY, QQQ, XLF…) OR stock
 * ticker (GOOGL, MSFT, NVDA…), used by the analysis price chart Compare overlay.
 *
 * Uses Polygon when configured, with an automatic fallback to local
 * DailyValuationHistory so comparing any US stock works even without Polygon.
 */
export async function GET(req: NextRequest) {
  const symbol = (new URL(req.url).searchParams.get('symbol') ?? '').toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,6}$/.test(symbol)) {
    return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
  }

  const cacheKey = `idxweekly:${symbol}`;
  try {
    const cached = await getCachedData(cacheKey);
    if (cached) return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch {}

  const toDate = new Date();
  const fromDate = new Date();
  fromDate.setFullYear(toDate.getFullYear() - 10);

  const apiKey = process.env.POLYGON_API_KEY;
  let points: { t: number; c: number }[] = [];

  if (apiKey) {
    const url =
      `https://api.polygon.io/v2/aggs/ticker/${symbol}/range/1/day/` +
      `${fromDate.toISOString().slice(0, 10)}/${toDate.toISOString().slice(0, 10)}` +
      `?adjusted=true&sort=asc&limit=5000&apiKey=${apiKey}`;

    try {
      const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        const aggs: { t: number; c: number }[] = json.results ?? [];
        points = bucketWeekly(aggs);
      }
    } catch (err) {
      console.error(`Error fetching Polygon weekly benchmark ${symbol}:`, err);
    }
  }

  // Fallback to local DailyValuationHistory (works for any stock in DB & offline dev)
  if (!points.length) {
    try {
      const rows = await prisma.dailyValuationHistory.findMany({
        where: { symbol, date: { gte: fromDate }, closePrice: { gt: 0 } },
        orderBy: { date: 'asc' },
        select: { date: true, closePrice: true },
      });
      if (rows.length) {
        points = bucketWeekly(rows.map((r) => ({ t: r.date.getTime(), c: r.closePrice! })));
      }
    } catch { /* ignore fallback errors */ }
  }

  if (!points.length) {
    return NextResponse.json(
      { error: apiKey ? 'No data' : 'No local history for symbol' },
      { status: 404 },
    );
  }

  const body = { symbol, points };
  try { await setCachedData(cacheKey, body, CACHE_TTL); } catch {}
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
  });
}
