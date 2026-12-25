export const PREMARKET_HYSTERESIS_LOOKBACK_DAYS = 90;
export const PREMARKET_INDEX_ON_THRESHOLD = 3;
export const PREMARKET_INDEX_OFF_THRESHOLD = 1;

export type PremarketIndexabilityReason =
  | 'meets_on_threshold'
  | 'hysteresis_hold'
  | 'below_off_threshold';

export interface PremarketIndexabilityResult {
  indexable: boolean;
  reason: PremarketIndexabilityReason;
}

/**
 * Hysteresis rule to prevent `/premarket/[symbol]` from flapping between
 * `index` and `noindex` on rolling windows:
 *  - Turn ON indexability when `moves90d >= 3`
 *  - Turn OFF indexability only when `moves90d < 1` (0 significant moves in 90 days)
 *  - Between 1 and 2 moves (hysteresis band): preserve prior indexable state
 *    (derived deterministically from `wasPreviouslyIndexable`).
 */
export function evaluatePremarketIndexability(input: {
  moves90d: number;
  wasPreviouslyIndexable: boolean;
}): PremarketIndexabilityResult {
  const moves = Number.isFinite(input.moves90d) ? Math.max(0, Math.floor(input.moves90d)) : 0;

  if (moves >= PREMARKET_INDEX_ON_THRESHOLD) {
    return { indexable: true, reason: 'meets_on_threshold' };
  }
  if (moves < PREMARKET_INDEX_OFF_THRESHOLD) {
    return { indexable: false, reason: 'below_off_threshold' };
  }
  return {
    indexable: input.wasPreviouslyIndexable,
    reason: 'hysteresis_hold',
  };
}
