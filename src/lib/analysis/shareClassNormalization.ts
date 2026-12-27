/**
 * Central Share-Basis & Dual-Class Normalization Module (Stage 1B preparation).
 *
 * Enforces two institutional accounting invariants:
 *   1. Share-count basis separation: `period_end` shares (Balance Sheet instant,
 *      e.g. us-gaap:CommonStockSharesOutstanding) must NEVER be silently written
 *      into a `weighted_avg_diluted` slot (Income Statement duration, consumed
 *      for EPS = NetIncome / Shares and historical P/E).
 *   2. Explicit dual-class conversion: Class A <-> Class B scaling (e.g. BRK.B
 *      1:1500 per Berkshire Hathaway 10-K Footnote [1]) applies ONLY to symbols
 *      explicitly registered in DUAL_CLASS_EQUIVALENCE, preserves the exact
 *      ShareCountBasis, is strictly idempotent, and NEVER uses current
 *      `Ticker.sharesOutstanding` as a historical backfill fallback.
 */

export type ShareCountBasis =
  | 'weighted_avg_diluted'
  | 'weighted_avg_basic'
  | 'period_end';

export type ShareClassCode = 'primary' | 'class_a' | 'class_b' | 'class_c' | 'consolidated';

export interface ShareCountFact {
  symbol: string;
  value: number;
  basis: ShareCountBasis;
  shareClass: ShareClassCode;
  periodEnd: string;
  source: string;
}

export interface DualClassSpec {
  canonicalSymbol: string;
  referenceClass: ShareClassCode;
  targetClass: ShareClassCode;
  /** Number of target-class shares economically equivalent to 1 reference-class share. */
  sharesPerReferenceShare: number;
  /** Upper bound below which a raw share count is unambiguously in reference-class (Class A) units. */
  referenceClassMaxShares: number;
  /** Lower bound above which a raw share count is already in target-class (Class B) units. */
  targetClassMinShares: number;
  /** Threshold above which a quarterly/annual EPS figure is unambiguously in reference-class (Class A) units. */
  referenceClassMinAbsEps: number;
  authorityNote: string;
}

export const DUAL_CLASS_EQUIVALENCE: Readonly<Record<string, DualClassSpec>> = {
  'BRK.B': {
    canonicalSymbol: 'BRK.B',
    referenceClass: 'class_a',
    targetClass: 'class_b',
    sharesPerReferenceShare: 1500,
    referenceClassMaxShares: 5_000_000,
    targetClassMinShares: 500_000_000,
    referenceClassMinAbsEps: 500,
    authorityNote:
      'Berkshire Hathaway Form 10-K Footnote [1]: Class B shares are economically equivalent to 1/1,500th of a Class A share.',
  },
};

/**
 * Throws if a caller attempts to write a share count of one accounting basis
 * (e.g. `period_end`) into a target slot expecting a different basis
 * (e.g. `weighted_avg_diluted`).
 */
export function assertCompatibleShareBasis(
  fact: Pick<ShareCountFact, 'symbol' | 'basis' | 'periodEnd' | 'source'>,
  expectedBasis: ShareCountBasis,
): void {
  if (fact.basis !== expectedBasis) {
    throw new Error(
      `ShareCountBasis mismatch for ${fact.symbol} (${fact.periodEnd}, ${fact.source}): ` +
        `received "${fact.basis}" but target field requires "${expectedBasis}". ` +
        `Do not substitute period-end shares for weighted-average shares.`,
    );
  }
}

/**
 * Classifies an XBRL concept name into its exact accounting share basis.
 * Returns null for unrecognized / non-share tags so callers never guess.
 */
export function classifyXbrlShareTag(concept: string): ShareCountBasis | null {
  const short = concept.replace(/^(us-gaap_|dei_|us-gaap:|dei:)/, '');
  if (
    short === 'WeightedAverageNumberOfDilutedSharesOutstanding' ||
    short === 'WeightedAverageNumberOfShareOutstandingBasicAndDiluted'
  ) {
    return 'weighted_avg_diluted';
  }
  if (short === 'WeightedAverageNumberOfSharesOutstandingBasic') {
    return 'weighted_avg_basic';
  }
  if (
    short === 'EntityCommonStockSharesOutstanding' ||
    short === 'CommonStockSharesOutstanding'
  ) {
    return 'period_end';
  }
  return null;
}

export interface NormalizedShareResult {
  value: number;
  basis: ShareCountBasis;
  shareClass: ShareClassCode;
  converted: boolean;
  conversionFactor: number;
  reason: string;
}

/**
 * Converts a share count fact to the canonical ticker's share-class unit while
 * strictly preserving `basis` (weighted_avg_diluted stays weighted_avg_diluted;
 * period_end stays period_end). Strictly idempotent.
 */
export function normalizeDualClassShareCount(
  fact: ShareCountFact,
  expectedBasis: ShareCountBasis,
): NormalizedShareResult {
  assertCompatibleShareBasis(fact, expectedBasis);

  if (!Number.isFinite(fact.value) || fact.value <= 0) {
    throw new Error(
      `Invalid share count for ${fact.symbol} (${fact.periodEnd}): ${fact.value}`,
    );
  }

  const spec = DUAL_CLASS_EQUIVALENCE[fact.symbol.toUpperCase()];
  if (!spec) {
    return {
      value: fact.value,
      basis: fact.basis,
      shareClass: fact.shareClass,
      converted: false,
      conversionFactor: 1,
      reason: 'No dual-class conversion ratio registered; preserved as reported.',
    };
  }

  // Already in target class (Class B equivalent) — idempotent no-op
  if (fact.shareClass === spec.targetClass && fact.value >= spec.targetClassMinShares) {
    return {
      value: fact.value,
      basis: fact.basis,
      shareClass: spec.targetClass,
      converted: false,
      conversionFactor: 1,
      reason: `Already in ${spec.targetClass} equivalent (${fact.basis}); idempotent no-op.`,
    };
  }

  // Explicitly Class A equivalent (or unambiguously Class A magnitude) -> multiply by 1500
  if (
    fact.shareClass === spec.referenceClass &&
    fact.value <= spec.referenceClassMaxShares
  ) {
    return {
      value: fact.value * spec.sharesPerReferenceShare,
      basis: fact.basis,
      shareClass: spec.targetClass,
      converted: true,
      conversionFactor: spec.sharesPerReferenceShare,
      reason: `Converted ${spec.referenceClass} -> ${spec.targetClass} (x${spec.sharesPerReferenceShare}) preserving basis="${fact.basis}".`,
    };
  }

  throw new Error(
    `Ambiguous share-class magnitude for ${fact.symbol} (${fact.periodEnd}): ` +
      `value=${fact.value}, shareClass=${fact.shareClass}, basis=${fact.basis}. ` +
      `Refusing to guess conversion factor.`,
  );
}

export interface NormalizedEpsResult {
  value: number;
  converted: boolean;
  divisor: number;
  reason: string;
}

/**
 * Normalizes a dual-class EPS value (e.g. Finnhub BRK.B EarningsCalendar rows
 * erroneously reporting Class A Operating EPS $7,093-$9,253) onto the canonical
 * Class B per-share basis (dividing by 1500). Strictly idempotent.
 */
export function normalizeDualClassEps(
  symbol: string,
  eps: number | null,
): NormalizedEpsResult | null {
  if (eps == null || !Number.isFinite(eps)) return null;
  const spec = DUAL_CLASS_EQUIVALENCE[symbol.toUpperCase()];
  if (!spec) {
    return {
      value: eps,
      converted: false,
      divisor: 1,
      reason: 'No dual-class EPS conversion registered.',
    };
  }

  if (Math.abs(eps) >= spec.referenceClassMinAbsEps) {
    return {
      value: Number((eps / spec.sharesPerReferenceShare).toFixed(4)),
      converted: true,
      divisor: spec.sharesPerReferenceShare,
      reason: `Converted ${spec.referenceClass} EPS -> ${spec.targetClass} EPS (/${spec.sharesPerReferenceShare}).`,
    };
  }

  return {
    value: eps,
    converted: false,
    divisor: 1,
    reason: `Already on ${spec.targetClass} EPS scale; idempotent no-op.`,
  };
}
