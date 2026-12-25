/**
 * Feature-flagged phased rollout for `/premarket/[symbol]` self-canonical URLs.
 *
 * Modes (`PREMARKET_SELF_CANONICAL_MODE`):
 *  - `off`   (default): `/premarket/[symbol]` canonicalizes to `/analysis/[symbol]`.
 *  - `wave1`: 13 audited tickers with proven GSC premarket impressions & 6-16
 *             significant 90-day moves use self-canonical `/premarket/[symbol]`
 *             governed by 90-day indexability hysteresis.
 *
 * Wave 2 is intentionally NOT enabled here; advancing past Wave 1 requires
 * reviewing the 14-day GSC cannibalization & indexing report first.
 */
export const WAVE1_PREMARKET_TICKERS = [
  'SPCX',
  'TRI',
  'CGC',
  'ARDT',
  'BDX',
  'SMTC',
  'NMRK',
  'MSFT',
  'AUR',
  'BE',
  'QCOM',
  'PSX',
  'CRWV',
] as const;

export const WAVE1_PREMARKET_SET: ReadonlySet<string> = new Set<string>(
  WAVE1_PREMARKET_TICKERS,
);

export type PremarketSelfCanonicalMode = 'off' | 'wave1';

export function getPremarketSelfCanonicalMode(
  raw: string | undefined = process.env.PREMARKET_SELF_CANONICAL_MODE,
): PremarketSelfCanonicalMode {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'wave1') return 'wave1';
  return 'off';
}

export function shouldUsePremarketSelfCanonical(
  symbol: string,
  mode: PremarketSelfCanonicalMode = getPremarketSelfCanonicalMode(),
): boolean {
  if (mode !== 'wave1') return false;
  const upper = symbol.trim().toUpperCase();
  if (!upper) return false;
  return WAVE1_PREMARKET_SET.has(upper);
}
