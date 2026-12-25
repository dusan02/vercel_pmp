import type { PrismaClient } from '@prisma/client';

export interface ParsedCompareSlug {
  a: string;
  b: string;
  canonicalSlug: string;
  isCanonical: boolean;
}

const VALID_SYMBOL_RE = /^[A-Z0-9]{1,6}(?:[.-][A-Z0-9]{1,2})?$/;

/**
 * Normalize two ticker symbols into a canonical lowercase compare slug.
 * Alphabetical ordering guarantees a single canonical URL (`amd-vs-nvda`, never
 * both `amd-vs-nvda` and `nvda-vs-amd`).
 */
export function buildCompareSlug(symA: string, symB: string): string {
  const a = symA.trim().toUpperCase();
  const b = symB.trim().toUpperCase();
  const [first, second] = a <= b ? [a, b] : [b, a];
  return `${first.toLowerCase()}-vs-${second.toLowerCase()}`;
}

/**
 * Parse a `/compare/[pair]` route parameter (e.g. `nvda-vs-amd`).
 * Returns null for malformed slugs or self-comparisons (`nvda-vs-nvda`).
 */
export function parseCompareSlug(rawSlug: string): ParsedCompareSlug | null {
  if (!rawSlug || typeof rawSlug !== 'string') return null;
  const decoded = decodeURIComponent(rawSlug).trim();
  const parts = decoded.toLowerCase().split('-vs-');
  if (parts.length !== 2) return null;

  const rawA = parts[0]!.trim().toUpperCase();
  const rawB = parts[1]!.trim().toUpperCase();
  if (!rawA || !rawB || rawA === rawB) return null;
  if (!VALID_SYMBOL_RE.test(rawA) || !VALID_SYMBOL_RE.test(rawB)) return null;

  const canonicalSlug = buildCompareSlug(rawA, rawB);
  const [a, b] = rawA <= rawB ? [rawA, rawB] : [rawB, rawA];
  return {
    a,
    b,
    canonicalSlug,
    isCanonical: decoded.toLowerCase() === canonicalSlug,
  };
}

/**
 * Format market cap stored in billions cleanly ($2.88T, $450.2B, $850M).
 */
export function formatMarketCapCompact(capBillions: number | null | undefined): string {
  if (capBillions == null || !Number.isFinite(capBillions) || capBillions <= 0) return 'N/A';
  if (capBillions >= 1000) return `$${(capBillions / 1000).toFixed(2)}T`;
  if (capBillions >= 1) return `$${capBillions.toFixed(1)}B`;
  return `$${Math.round(capBillions * 1000)}M`;
}

/**
 * Format dollar amounts stored in raw USD ($81.6B, $420M, -$12.3B).
 */
export function formatUsdCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'N/A';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

export type WinnerSide = 'a' | 'b' | 'tie' | null;

/**
 * Determine which side wins a numeric metric comparison.
 * For valuation multiples (`lowerIsBetter: true`, `positiveOnly: true`),
 * non-positive values (loss-making / negative FCF) cannot beat a positive multiple.
 */
export function pickMetricWinner(
  valA: number | null | undefined,
  valB: number | null | undefined,
  opts: { lowerIsBetter?: boolean; positiveOnly?: boolean; tieThresholdPct?: number } = {},
): WinnerSide {
  const { lowerIsBetter = false, positiveOnly = false, tieThresholdPct = 0.01 } = opts;
  const aValid = valA != null && Number.isFinite(valA) && (!positiveOnly || valA > 0);
  const bValid = valB != null && Number.isFinite(valB) && (!positiveOnly || valB > 0);

  if (!aValid && !bValid) return null;
  if (aValid && !bValid) return 'a';
  if (!aValid && bValid) return 'b';

  const a = valA as number;
  const b = valB as number;
  const denom = Math.max(Math.abs(a), Math.abs(b), 1e-9);
  if (Math.abs(a - b) / denom < tieThresholdPct) return 'tie';

  if (lowerIsBetter) return a < b ? 'a' : 'b';
  return a > b ? 'a' : 'b';
}

/**
 * High-search-volume iconic stock matchups across US equities.
 * All pairs are normalized to canonical alphabetical slugs at export time.
 */
export const CURATED_COMPARE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  // Mega-cap tech & AI
  ['AAPL', 'MSFT'], ['AAPL', 'GOOGL'], ['AAPL', 'AMZN'], ['AAPL', 'NVDA'],
  ['MSFT', 'GOOGL'], ['MSFT', 'AMZN'], ['MSFT', 'NVDA'], ['MSFT', 'META'],
  ['AMZN', 'GOOGL'], ['AMZN', 'META'], ['GOOGL', 'META'], ['META', 'NFLX'],
  // Semiconductors
  ['AMD', 'NVDA'], ['AVGO', 'NVDA'], ['NVDA', 'TSM'], ['AMD', 'INTC'],
  ['AVGO', 'TSM'], ['ASML', 'TSM'], ['AMD', 'AVGO'], ['MU', 'NVDA'],
  ['MU', 'WDC'], ['AMAT', 'LRCX'], ['ASML', 'KLAC'], ['QCOM', 'TXN'],
  ['ADI', 'TXN'], ['ANET', 'CSCO'], ['ARM', 'NVDA'], ['MRVL', 'AVGO'],
  // Software & Cloud & Cyber
  ['CRM', 'ORCL'], ['ORCL', 'MSFT'], ['CRWD', 'PANW'], ['CRWD', 'FTNT'],
  ['PLTR', 'SNOW'], ['ADBE', 'CRM'], ['ADBE', 'INTU'], ['NOW', 'CRM'],
  ['DDOG', 'SNOW'], ['NET', 'CRWD'], ['APP', 'TTD'], ['SHOP', 'AMZN'],
  // Retail, Consumer & E-commerce
  ['AMZN', 'WMT'], ['COST', 'WMT'], ['COST', 'TGT'], ['HD', 'LOW'],
  ['KO', 'PEP'], ['MCD', 'SBUX'], ['NKE', 'ONON'], ['MELI', 'AMZN'],
  ['MELI', 'SHOP'], ['MELI', 'NU'], ['DIS', 'NFLX'], ['BKNG', 'ABNB'],
  // Payments, Banks & Finance
  ['MA', 'V'], ['AXP', 'V'], ['PYPL', 'V'], ['JPM', 'BAC'],
  ['JPM', 'GS'], ['JPM', 'WFC'], ['MS', 'GS'], ['BLK', 'BX'],
  ['SPGI', 'MCO'], ['ICE', 'CME'], ['HOOD', 'SOFI'], ['COIN', 'HOOD'],
  // Healthcare & Pharma
  ['LLY', 'NVO'], ['ABBV', 'JNJ'], ['JNJ', 'PFE'], ['MRK', 'PFE'],
  ['UNH', 'ELV'], ['AMGN', 'GILD'], ['ISRG', 'SYK'], ['ABT', 'MDT'],
  // EV, Autos, Energy, Industrial & Defense
  ['TSLA', 'F'], ['TSLA', 'GM'], ['TSLA', 'RIVN'], ['UBER', 'LYFT'],
  ['XOM', 'CVX'], ['COP', 'XOM'], ['CAT', 'DE'], ['LMT', 'RTX'],
  ['BA', 'GE'], ['UNP', 'CSX'], ['PG', 'CL'], ['T', 'VZ'],
];

/**
 * Canonical slug set for curated, indexable stock comparison pages.
 * Pairs outside this set remain fully functional for users but render
 * `noindex, follow` to prevent combinatorial crawl-budget traps.
 */
export const CURATED_COMPARE_SLUG_SET: ReadonlySet<string> = new Set(
  CURATED_COMPARE_PAIRS.map(([a, b]) => buildCompareSlug(a, b)),
);

/**
 * Check whether a compare slug (canonical or non-canonical) belongs to the
 * curated indexable matchup set.
 */
export function isCuratedCompareSlug(rawSlug: string): boolean {
  const parsed = parseCompareSlug(rawSlug);
  if (!parsed) return false;
  return CURATED_COMPARE_SLUG_SET.has(parsed.canonicalSlug);
}

/**
 * Return curated high-signal peers for a given symbol from CURATED_COMPARE_PAIRS,
 * preserving declaration order and excluding the symbol itself.
 */
export function getCuratedPeers(symbol: string): string[] {
  const sym = symbol.trim().toUpperCase();
  const out: string[] = [];
  const seen = new Set<string>([sym]);
  for (const [a, b] of CURATED_COMPARE_PAIRS) {
    if (a === sym && !seen.has(b)) {
      seen.add(b);
      out.push(b);
    } else if (b === sym && !seen.has(a)) {
      seen.add(a);
      out.push(a);
    }
  }
  return out;
}

/**
 * Build the deduplicated list of canonical compare slugs for sitemap.xml:
 * curated high-intent pairs + top same-sector mega-cap peer pairs (capped at maxPairs).
 */
/**
 * Build the deduplicated list of curated canonical compare slugs for sitemap.
 * Strictly limited to CURATED_COMPARE_PAIRS that have AnalysisCache in DB so
 * uncurated combinatorial pairs never enter the sitemap.
 */
export async function getSitemapComparePairs(
  prisma: PrismaClient,
  maxPairs = 240,
): Promise<string[]> {
  const curatedSymbols = Array.from(
    new Set(CURATED_COMPARE_PAIRS.flatMap(([a, b]) => [a, b])),
  );

  // Verify curated tickers have AnalysisCache (thin-content guard)
  const cached = await prisma.ticker.findMany({
    where: {
      symbol: { in: curatedSymbols },
      assetType: 'STOCK',
      analysisCache: { isNot: null },
      lastMarketCap: { gt: 0 },
    },
    select: { symbol: true },
  });

  const validSet = new Set(cached.map((t) => t.symbol.toUpperCase()));
  const slugs = new Set<string>();

  for (const [a, b] of CURATED_COMPARE_PAIRS) {
    if (slugs.size >= maxPairs) break;
    if (validSet.has(a) && validSet.has(b)) {
      slugs.add(buildCompareSlug(a, b));
    }
  }

  return Array.from(slugs).slice(0, maxPairs);
}

export interface CompareFaqItem {
  question: string;
  answer: string;
}

export interface CompareFaqInput {
  symA: string;
  nameA: string;
  symB: string;
  nameB: string;
  peA: number | null;
  peB: number | null;
  revCagrA: number | null;
  revCagrB: number | null;
  healthA: number | null;
  healthB: number | null;
  overallA: number | null;
  overallB: number | null;
  netCashA: number | null; // cash - debt (positive = net cash)
  netCashB: number | null;
}

/**
 * Build data-driven FAQs for `/compare/[pair]` (rendered both in HTML and FAQPage JSON-LD).
 */
export function buildCompareFaq(input: CompareFaqInput): CompareFaqItem[] {
  const { symA, nameA, symB, nameB } = input;
  const faqs: CompareFaqItem[] = [];

  // 1. Valuation FAQ
  const peWin = pickMetricWinner(input.peA, input.peB, { lowerIsBetter: true, positiveOnly: true });
  const peStrA = input.peA != null && input.peA > 0 ? `${input.peA.toFixed(1)}x` : 'N/A';
  const peStrB = input.peB != null && input.peB > 0 ? `${input.peB.toFixed(1)}x` : 'N/A';
  faqs.push({
    question: `Which stock is cheaper right now, ${symA} or ${symB}?`,
    answer:
      peWin === 'a'
        ? `On a trailing P/E basis, ${nameA} (${symA}) is currently cheaper at ${peStrA} compared to ${nameB} (${symB}) at ${peStrB}.`
        : peWin === 'b'
          ? `On a trailing P/E basis, ${nameB} (${symB}) is currently cheaper at ${peStrB} compared to ${nameA} (${symA}) at ${peStrA}.`
          : `${symA} trades at a trailing P/E of ${peStrA} versus ${symB} at ${peStrB}. Compare EV/EBIT and FCF Yield in the table above for a complete valuation picture.`,
  });

  // 2. Growth FAQ — revenueCagr is stored in percent (e.g. 11.8 = 11.8%)
  const gWin = pickMetricWinner(input.revCagrA, input.revCagrB);
  const fmtCagr = (v: number | null) => {
    if (v == null || !Number.isFinite(v)) return 'N/A';
    const norm = Math.abs(v) < 0.05 ? 0 : v;
    return `${norm.toFixed(1)}%`;
  };
  const gStrA = fmtCagr(input.revCagrA);
  const gStrB = fmtCagr(input.revCagrB);
  faqs.push({
    question: `Which company is growing faster, ${symA} or ${symB}?`,
    answer:
      gWin === 'a'
        ? `${nameA} (${symA}) has the stronger historical revenue CAGR at ${gStrA}, ahead of ${nameB} (${symB}) at ${gStrB}.`
        : gWin === 'b'
          ? `${nameB} (${symB}) has the stronger historical revenue CAGR at ${gStrB}, ahead of ${nameA} (${symA}) at ${gStrA}.`
          : `${symA} (${gStrA}) and ${symB} (${gStrB}) have posted similar multi-year revenue growth rates.`,
  });

  // 3. Financial Health FAQ
  const hWin = pickMetricWinner(input.healthA, input.healthB);
  const hStrA = input.healthA != null ? `${Math.round(input.healthA)}/100` : 'N/A';
  const hStrB = input.healthB != null ? `${Math.round(input.healthB)}/100` : 'N/A';
  const ncA = input.netCashA != null ? `${input.netCashA >= 0 ? 'net cash of ' : 'net debt of '}${formatUsdCompact(Math.abs(input.netCashA))}` : 'balance-sheet data on file';
  const ncB = input.netCashB != null ? `${input.netCashB >= 0 ? 'net cash of ' : 'net debt of '}${formatUsdCompact(Math.abs(input.netCashB))}` : 'balance-sheet data on file';
  faqs.push({
    question: `Which has a stronger balance sheet, ${symA} or ${symB}?`,
    answer:
      hWin === 'a'
        ? `${symA} leads on Financial Health (${hStrA} vs ${hStrB} for ${symB}), holding ${ncA} compared to ${symB}'s ${ncB}.`
        : hWin === 'b'
          ? `${symB} leads on Financial Health (${hStrB} vs ${hStrA} for ${symA}), holding ${ncB} compared to ${symA}'s ${ncA}.`
          : `Both stocks score closely on Financial Health (${symA}: ${hStrA}, ${symB}: ${hStrB}).`,
  });

  // 4. Overall PMP Score FAQ
  const oWin = pickMetricWinner(input.overallA, input.overallB);
  const oStrA = input.overallA != null ? `${Math.round(input.overallA)}/100` : 'N/A';
  const oStrB = input.overallB != null ? `${Math.round(input.overallB)}/100` : 'N/A';
  faqs.push({
    question: `Is ${symA} or ${symB} a better stock overall according to PreMarketPrice?`,
    answer:
      oWin === 'a'
        ? `Based on PreMarketPrice's composite fundamental score (Health, Profitability, Growth, Quality & Valuation), ${nameA} (${symA}) edges ahead with ${oStrA} vs ${oStrB} for ${nameB} (${symB}).`
        : oWin === 'b'
          ? `Based on PreMarketPrice's composite fundamental score (Health, Profitability, Growth, Quality & Valuation), ${nameB} (${symB}) edges ahead with ${oStrB} vs ${oStrA} for ${nameA} (${symA}).`
          : `${symA} (${oStrA}) and ${symB} (${oStrB}) are evenly matched on PreMarketPrice's composite fundamental score.`,
  });

  return faqs;
}

export function buildCompareFaqSchema(faqs: CompareFaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
