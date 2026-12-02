import fs from 'fs';
import path from 'path';

/**
 * FX rate helper for converting non-USD financial statements into USD.
 *
 * Primary source: Frankfurter (ECB reference rates, 2015..present, 29 currencies,
 * no API key). Fallback for non-ECB currencies (notably TWD for TSM/ASX/UMC):
 * open.er-api.com latest USD rates.
 *
 * Rates are expressed as "units of foreign currency per 1 USD" (e.g. EUR ≈ 0.92,
 * JPY ≈ 160, TWD ≈ 32.9), so `usdAmount = localAmount / rate`.
 */

export interface FxRateTable {
  /** Sorted YYYY-MM-DD dates ascending for Frankfurter time series. */
  dates: string[];
  /** Map of date -> { EUR: 0.92, JPY: 160, ... }. */
  series: Record<string, Record<string, number>>;
  /** Latest spot rates (includes non-ECB currencies like TWD). */
  latest: Record<string, number>;
  fetchedAt: number;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DISK_CACHE_PATH = path.join('/tmp', 'pmp-fx-rates-cache.json');

let memoryCache: FxRateTable | null = null;
let inflightLoad: Promise<FxRateTable> | null = null;

/** Look up `units per 1 USD` for `currency` on or before `asOfDate`. Pure helper for tests. */
export function lookupUsdRate(
  table: FxRateTable,
  currency: string,
  asOfDate?: Date | string | null,
): number | null {
  const code = currency.trim().toUpperCase();
  if (!code) return null;
  if (code === 'USD') return 1;

  const targetDate = asOfDate
    ? (typeof asOfDate === 'string' ? asOfDate.slice(0, 10) : asOfDate.toISOString().slice(0, 10))
    : null;

  if (targetDate && table.dates.length > 0) {
    // Binary search for greatest date <= targetDate
    let lo = 0;
    let hi = table.dates.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (table.dates[mid]! <= targetDate) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    // Walk backwards a few entries in case the exact date lacks this currency
    const startIdx = best >= 0 ? best : 0;
    for (let i = startIdx; i >= Math.max(0, startIdx - 10); i--) {
      const d = table.dates[i]!;
      const r = table.series[d]?.[code];
      if (typeof r === 'number' && Number.isFinite(r) && r > 0) {
        return r;
      }
    }
    // If targetDate predates the series start, try walking forward to earliest available
    if (best < 0) {
      for (let i = 0; i < Math.min(table.dates.length, 10); i++) {
        const d = table.dates[i]!;
        const r = table.series[d]?.[code];
        if (typeof r === 'number' && Number.isFinite(r) && r > 0) {
          return r;
        }
      }
    }
  }

  const spot = table.latest[code];
  if (typeof spot === 'number' && Number.isFinite(spot) && spot > 0) {
    return spot;
  }
  return null;
}

function readDiskCache(): FxRateTable | null {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(DISK_CACHE_PATH, 'utf8')) as FxRateTable;
    if (
      raw &&
      typeof raw.fetchedAt === 'number' &&
      Date.now() - raw.fetchedAt < CACHE_TTL_MS &&
      Array.isArray(raw.dates) &&
      raw.latest &&
      typeof raw.latest === 'object'
    ) {
      return raw;
    }
  } catch {
    // Ignore corrupt disk cache
  }
  return null;
}

function writeDiskCache(table: FxRateTable): void {
  try {
    fs.writeFileSync(DISK_CACHE_PATH, JSON.stringify(table), 'utf8');
  } catch {
    // Non-fatal in read-only environments
  }
}

async function fetchFxTable(): Promise<FxRateTable> {
  const series: Record<string, Record<string, number>> = {};
  const latest: Record<string, number> = { USD: 1 };

  // 1. Historical ECB series via Frankfurter (2014..present covers 10Y+ statements)
  try {
    const resp = await fetch('https://api.frankfurter.dev/v1/2014-01-01..?base=USD', {
      signal: AbortSignal.timeout(15_000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { rates?: Record<string, Record<string, number>> };
      if (json.rates && typeof json.rates === 'object') {
        for (const [d, map] of Object.entries(json.rates)) {
          if (map && typeof map === 'object') {
            series[d] = map;
          }
        }
      }
    }
  } catch (e) {
    console.warn('[fxRates] Frankfurter historical fetch failed:', e instanceof Error ? e.message : e);
  }

  const dates = Object.keys(series).sort();
  if (dates.length > 0) {
    const lastMap = series[dates[dates.length - 1]!]!;
    for (const [k, v] of Object.entries(lastMap)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) latest[k] = v;
    }
  }

  // 2. Broad spot rates (covers TWD, CLP, COP, PEN, ARS, etc.)
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(10_000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { rates?: Record<string, number> };
      if (json.rates && typeof json.rates === 'object') {
        for (const [k, v] of Object.entries(json.rates)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0 && latest[k] == null) {
            latest[k] = v;
          }
        }
      }
    }
  } catch (e) {
    console.warn('[fxRates] open.er-api spot fetch failed:', e instanceof Error ? e.message : e);
  }

  return { dates, series, latest, fetchedAt: Date.now() };
}

export async function loadFxRateTable(): Promise<FxRateTable> {
  if (memoryCache && Date.now() - memoryCache.fetchedAt < CACHE_TTL_MS) {
    return memoryCache;
  }
  const disk = readDiskCache();
  if (disk) {
    memoryCache = disk;
    return disk;
  }
  if (!inflightLoad) {
    inflightLoad = fetchFxTable()
      .then((table) => {
        // Only cache if we got at least some rates
        if (Object.keys(table.latest).length > 1 || table.dates.length > 0) {
          memoryCache = table;
          writeDiskCache(table);
        }
        return table;
      })
      .finally(() => {
        inflightLoad = null;
      });
  }
  return inflightLoad;
}

/**
 * Returns `units of currency per 1 USD` on or before `asOfDate`, or null if unknown.
 */
export async function getUsdRate(currency: string, asOfDate?: Date | string | null): Promise<number | null> {
  if (currency.trim().toUpperCase() === 'USD') return 1;
  const table = await loadFxRateTable();
  return lookupUsdRate(table, currency, asOfDate);
}
