/**
 * Centralized Investment Universe Asset Classification (Phase 1.2 / C-04).
 *
 * Provides a single canonical taxonomy across Screener, Heatmap, Analysis peers,
 * and Compare related pairs so private/pre-IPO instruments (ANT, SPCX) and
 * misclassified ETFs (GBTC) never leak into public-equity rankings or peer sets.
 */

export type AssetClass =
  | 'PUBLIC_EQUITY'
  | 'ETF'
  | 'LEVERAGED_ETF'
  | 'PRIVATE_PRE_IPO';

export interface ClassifiableTicker {
  symbol: string;
  assetType?: string | null;
  name?: string | null;
  sector?: string | null;
}

/**
 * Explicitly tracked private / pre-IPO tickers present in the database that do
 * not trade as standard SEC-reporting public equities on NYSE/NASDAQ.
 * Once the Stage 1B/1.2 DB update sets Ticker.assetType = 'PRIVATE_PRE_IPO',
 * both DB-level and read-time classification stay 100% consistent.
 */
export const PRIVATE_PRE_IPO_SYMBOLS: ReadonlySet<string> = new Set([
  'ANT',  // Anthropic, PBC (private)
  'SPCX', // Space Exploration Technologies Corp. (private)
]);

/**
 * Exchange-traded trusts/ETFs occasionally mislabeled as `STOCK` by upstream
 * ticker providers (e.g. Polygon/Finnhub). Never matches regular REITs (DLR,
 * ESS) or public corporations (PL, UCTT).
 */
export const KNOWN_ETF_SYMBOLS: ReadonlySet<string> = new Set([
  'GBTC',
  'ETHE',
  'IBIT',
  'FBTC',
  'ARKB',
  'BITB',
]);

/**
 * Symbols excluded from default public-equity Prisma queries (`symbol: { notIn }`)
 * prior to or alongside DB `assetType` normalization.
 */
export const NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS: readonly string[] = [
  ...Array.from(PRIVATE_PRE_IPO_SYMBOLS),
  ...Array.from(KNOWN_ETF_SYMBOLS),
];

const EXPLICIT_ETF_NAME_RE =
  /(?:\bETF\b|EXCHANGE[- ]TRADED FUND|BITCOIN TRUST ETF|ETHEREUM TRUST ETF|\bUNITED STATES\s+(?:NATURAL GAS|OIL|COMMODITY)\s+FUND\b|\bINVESTMENT MANAGERS SERIES TRUST\b)/i;
const EXPLICIT_LEVERAGED_ETF_NAME_RE =
  /(?:\b[23]X\s+(?:LONG|SHORT|BULL|BEAR)\b|\bDAILY TARGET\b.*\bETF\b|\bULTRA(?:PRO)?\s+(?:SHORT|Q|S&P|DOW)\b|\bPROSHARES\s+ULTRA(?:SHORT|PRO)?\b|\bDIREXION\s+(?:DAILY|SHARES)\b|\bGRANITESHARES\b|\bMICROSECTORS\b|\bDEFIANCE\s+DAILY\b|\bTIDAL\s+TRUST\b)/i;

/**
 * Classifies any ticker record into one of the four canonical AssetClass buckets.
 * Preserves legitimate public REITs (e.g. DLR "Digital Realty Trust"), public
 * benefit corporations (e.g. PL "Planet Labs PBC"), and regular equities (e.g.
 * UCTT "Ultra Clean Holdings").
 */
export function classifyAsset(ticker: ClassifiableTicker): AssetClass {
  const sym = ticker.symbol.trim().toUpperCase();
  const dbType = ticker.assetType?.trim().toUpperCase() ?? '';
  const name = ticker.name?.trim() ?? '';
  const sector = ticker.sector?.trim().toUpperCase() ?? '';

  if (dbType === 'PRIVATE' || dbType === 'PRIVATE_PRE_IPO' || PRIVATE_PRE_IPO_SYMBOLS.has(sym)) {
    return 'PRIVATE_PRE_IPO';
  }
  if (dbType === 'LEVERAGED_ETF' || EXPLICIT_LEVERAGED_ETF_NAME_RE.test(name)) {
    return 'LEVERAGED_ETF';
  }
  if (
    dbType === 'ETF' ||
    sector === 'ETF' ||
    KNOWN_ETF_SYMBOLS.has(sym) ||
    EXPLICIT_ETF_NAME_RE.test(name)
  ) {
    return 'ETF';
  }
  return 'PUBLIC_EQUITY';
}

/** True strictly for publicly traded operating equities / REITs / ADRs (excludes ETFs & private companies). */
export function isPublicEquity(ticker: ClassifiableTicker): boolean {
  return classifyAsset(ticker) === 'PUBLIC_EQUITY';
}

/** True for private / pre-IPO tickers that must never enter public equity rankings or peer lists. */
export function isPrivatePreIpo(ticker: ClassifiableTicker): boolean {
  return classifyAsset(ticker) === 'PRIVATE_PRE_IPO';
}

/** True for ETFs and leveraged single-stock/index ETFs. */
export function isEtfAsset(ticker: ClassifiableTicker): boolean {
  const cls = classifyAsset(ticker);
  return cls === 'ETF' || cls === 'LEVERAGED_ETF';
}

export interface ClassificationAuditEntry {
  symbol: string;
  name: string | null;
  storedAssetType: string | null;
  classifiedAs: AssetClass;
  mismatch: boolean;
}

/**
 * Audits a batch of database ticker rows and returns every ticker whose stored
 * `assetType` disagrees with its canonical `AssetClass`.
 */
export function auditUniverseClassification(
  rows: ClassifiableTicker[],
): ClassificationAuditEntry[] {
  const findings: ClassificationAuditEntry[] = [];
  for (const row of rows) {
    const classifiedAs = classifyAsset(row);
    const stored = row.assetType?.trim().toUpperCase() ?? null;
    const expectedStored =
      classifiedAs === 'PUBLIC_EQUITY' ? 'STOCK' : classifiedAs;
    const mismatch = stored !== expectedStored;
    if (mismatch) {
      findings.push({
        symbol: row.symbol,
        name: row.name ?? null,
        storedAssetType: row.assetType ?? null,
        classifiedAs,
        mismatch: true,
      });
    }
  }
  return findings;
}
