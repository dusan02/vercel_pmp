export interface SearchEntry {
  symbol: string;
  symbolUpper: string;
  /** Separator-stripped uppercase symbol for alias matching (e.g. BRK.B -> BRKB matches BRK-B & BRKB) */
  symbolNorm: string;
  name: string | null;
  nameLower: string;
  lastPrice: number | null;
  lastChangePct: number | null;
  assetType: string | null;
  lastMarketCap: number;
  tier: number;
}

export function normalizeTickerQuery(raw: string): string {
  return raw.toUpperCase().replace(/[.\-\s]/g, '');
}

export function rankSearchEntries(entries: SearchEntry[], q: string, limit = 8) {
  const upper = q.toUpperCase();
  const upperNorm = normalizeTickerQuery(q);
  const lower = q.toLowerCase();

  // Rank:
  // 0 = exact symbol match (including dot/hyphen aliases: BRK-B / BRKB -> BRK.B)
  // 1 = symbol prefix match (e.g. "SOFI", "SOXL", "FDX")
  // 2 = company name starts with query
  // 3 = symbol contains query
  // 4 = company name contains query
  const matches: Array<SearchEntry & { _rank: number }> = [];
  for (const e of entries) {
    let rank = -1;
    if (e.symbolUpper === upper || (upperNorm.length > 0 && e.symbolNorm === upperNorm)) rank = 0;
    else if (e.symbolUpper.startsWith(upper) || (upperNorm.length > 0 && e.symbolNorm.startsWith(upperNorm))) rank = 1;
    else if (e.nameLower.startsWith(lower)) rank = 2;
    else if (e.symbolUpper.includes(upper) || (upperNorm.length > 0 && e.symbolNorm.includes(upperNorm))) rank = 3;
    else if (e.nameLower.includes(lower)) rank = 4;
    if (rank >= 0) matches.push({ ...e, _rank: rank });
  }

  matches.sort((a, b) => {
    if (a._rank !== b._rank) return a._rank - b._rank;
    const tierDiff = a.tier - b.tier;
    if (tierDiff !== 0) return tierDiff;
    return b.lastMarketCap - a.lastMarketCap;
  });

  return matches.slice(0, limit).map(({ symbol, name, lastPrice, lastChangePct, assetType }) => ({
    symbol,
    name,
    lastPrice,
    lastChangePct,
    assetType,
  }));
}
