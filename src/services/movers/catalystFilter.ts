import { shortName } from '@/lib/seo/metadata';

export const MIN_CATALYST_MOVE_PCT = 2.0;
export const MAX_NEWS_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours in UTC
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000; // 5 minutes clock skew tolerance
export const NO_CATALYST_LABEL = 'Price movement detected — no confirmed news catalyst.';

export type CatalystStatus = 'confirmed_news' | 'possible_catalyst' | 'none';

export interface RawFinnhubNewsItem {
  headline?: unknown;
  summary?: unknown;
  source?: unknown;
  url?: unknown;
  datetime?: unknown;
  related?: unknown;
}

export interface VerifiedNewsItem {
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  datetimeSec: number;
  publishedAtIso: string;
}

const GENERIC_NAME_TOKENS = new Set([
  'inc', 'corp', 'corporation', 'ltd', 'limited', 'llc', 'plc', 'group',
  'holdings', 'holding', 'company', 'companies', 'class', 'common', 'stock',
  'shares', 'trust', 'fund', 'etf', 'international', 'global', 'american',
  'united', 'states', 'the', 'and', 'for', 'with', 'new', 'systems',
  'technologies', 'technology', 'solutions', 'services', 'financial', 'energy',
  'capital', 'partners', 'industries', 'enterprises', 'therapeutics', 'pharma',
]);

/**
 * Only moves of at least 2.0% are eligible for AI catalyst generation.
 */
export function isEligibleMoveForCatalyst(changePct: number | null | undefined): boolean {
  return changePct != null && Number.isFinite(changePct) && Math.abs(changePct) >= MIN_CATALYST_MOVE_PCT;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Check whether a news headline/summary topically relates to the given ticker or company.
 * Prevents attributing a stock's move to unrelated broad-market roundups.
 */
export function isNewsTopicallyRelevant(
  headline: string,
  summary: string,
  symbol: string,
  companyName?: string | null,
): boolean {
  const haystack = `${headline} ${summary}`.trim();
  if (!haystack) return false;

  const sym = symbol.trim().toUpperCase();
  if (sym) {
    // Match ticker symbol as standalone word or cashtag ($NVDA, (NVDA), NVDA)
    const symRegex = new RegExp(`(?:^|[^A-Za-z0-9])\\$?${escapeRegExp(sym)}(?:$|[^A-Za-z0-9])`, 'i');
    if (symRegex.test(haystack)) return true;
  }

  if (companyName) {
    const cleaned = shortName(companyName);
    const tokens = cleaned
      .split(/[\s,.\-/&()]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t.toLowerCase()));

    for (const token of tokens) {
      const tokenRegex = new RegExp(`(?:^|[^A-Za-z0-9])${escapeRegExp(token)}(?:$|[^A-Za-z0-9])`, 'i');
      if (tokenRegex.test(haystack)) return true;
    }
  }

  return false;
}

/**
 * Strictly filter Finnhub news items to:
 *  1. Valid UTC Unix timestamp (finite positive number, not in the future, within `maxAgeMs` = 6h).
 *  2. Non-empty headline.
 *  3. Topically relevant to the ticker or company name.
 * Sorted newest-first, capped at `limit`.
 */
export function filterRelevantRecentNews(
  rawNews: unknown,
  opts: {
    symbol: string;
    companyName?: string | null;
    nowMs?: number;
    maxAgeMs?: number;
    limit?: number;
  },
): VerifiedNewsItem[] {
  if (!Array.isArray(rawNews) || rawNews.length === 0) return [];

  const nowMs = opts.nowMs ?? Date.now();
  const maxAgeMs = opts.maxAgeMs ?? MAX_NEWS_AGE_MS;
  const limit = opts.limit ?? 5;
  const minAllowedMs = nowMs - maxAgeMs;
  const maxAllowedMs = nowMs + MAX_FUTURE_SKEW_MS;

  const verified: VerifiedNewsItem[] = [];

  for (const item of rawNews as RawFinnhubNewsItem[]) {
    if (!item || typeof item !== 'object') continue;

    // Validate timestamp strictly (Finnhub uses Unix epoch seconds)
    if (typeof item.datetime !== 'number' || !Number.isFinite(item.datetime) || item.datetime <= 0) {
      continue;
    }
    const tsMs = item.datetime * 1000;
    if (tsMs < minAllowedMs || tsMs > maxAllowedMs) {
      continue;
    }

    const headline = typeof item.headline === 'string' ? item.headline.trim() : '';
    if (!headline) continue;

    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    if (!isNewsTopicallyRelevant(headline, summary, opts.symbol, opts.companyName)) {
      continue;
    }

    const source = typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'News';
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    const url = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : null;

    verified.push({
      headline,
      summary: summary.substring(0, 200),
      source,
      url,
      datetimeSec: item.datetime,
      publishedAtIso: new Date(tsMs).toISOString(),
    });
  }

  verified.sort((a, b) => b.datetimeSec - a.datetimeSec);
  return verified.slice(0, limit);
}
