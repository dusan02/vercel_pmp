import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { readSearchIndexSqlite, type ReadonlySearchTickerRow } from '@/lib/db/readonlySqlite';
import {
  normalizeTickerQuery,
  rankSearchEntries,
  type SearchEntry,
} from '@/lib/search/tickerSearch';

const INDEX_TTL_MS = 5 * 60 * 1000;
let cachedIndex: { builtAt: number; entries: SearchEntry[] } | null = null;
let inflightLoad: Promise<SearchEntry[]> | null = null;

function toEntries(rows: ReadonlySearchTickerRow[]): SearchEntry[] {
  return rows.map((r) => {
    const symbolUpper = r.symbol.toUpperCase();
    return {
      symbol: r.symbol,
      symbolUpper,
      symbolNorm: normalizeTickerQuery(symbolUpper),
      name: r.name,
      nameLower: (r.name ?? '').toLowerCase(),
      lastPrice: r.lastPrice,
      lastChangePct: r.lastChangePct,
      assetType: r.assetType,
      lastMarketCap: r.lastMarketCap ?? 0,
      tier: r.tier ?? 3,
    };
  });
}

async function loadSearchIndex(): Promise<SearchEntry[]> {
  if (!inflightLoad) {
    inflightLoad = (async () => {
      const sqliteRes = readSearchIndexSqlite();
      if (sqliteRes.ok) {
        const entries = toEntries(sqliteRes.data);
        cachedIndex = { builtAt: Date.now(), entries };
        return entries;
      }
      const rows = await prisma.ticker.findMany({
        select: {
          symbol: true,
          name: true,
          lastPrice: true,
          lastChangePct: true,
          assetType: true,
          lastMarketCap: true,
          tier: true,
        },
      });
      const entries = toEntries(rows);
      cachedIndex = { builtAt: Date.now(), entries };
      return entries;
    })().finally(() => {
      inflightLoad = null;
    });
  }
  return inflightLoad;
}

async function getSearchIndex(): Promise<SearchEntry[]> {
  if (cachedIndex && Date.now() - cachedIndex.builtAt < INDEX_TTL_MS) {
    return cachedIndex.entries;
  }
  if (cachedIndex) {
    // Stale-while-revalidate: serve immediately, refresh in background
    void loadSearchIndex().catch(() => {});
    return cachedIndex.entries;
  }
  return loadSearchIndex();
}

/**
 * Lightweight ticker autocomplete: GET /api/stocks/search?q=app
 * Uses an in-memory 5-min index read via WAL read-only SQLite (bypassing
 * Prisma's connection_limit=1 queue) so autocomplete stays <5ms under load.
 */
export async function GET(request: NextRequest) {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim();
  if (q.length < 1 || q.length > 40) {
    return NextResponse.json({ data: [] });
  }

  const entries = await getSearchIndex();
  const ranked = rankSearchEntries(entries, q, 8);

  return NextResponse.json(
    { data: ranked },
    { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } }
  );
}
