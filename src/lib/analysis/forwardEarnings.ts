/**
 * Canonical Forward EPS, NTM P/E, and Implied Forward Growth Engine (Phase C).
 *
 * Single source of truth shared across Analysis, KeyMetricsTable, Compare,
 * Screener, Valuation Pillars, Scenario Lab, and metrics sync.
 *
 * Financial methodology:
 * 1. Time-weighted NTM (Next Twelve Months) EPS:
 *      rem = clamp((fy0EndDate - asOfDate) / 365.25d, 0, 1)
 *      - If rem <= FY_ROLLOVER_THRESHOLD (15% ≈ 55 days before FY0 end, or past FY0 end):
 *        roll over cleanly to pure FY+1 EPS (prevents stale FY0 drag on non-calendar
 *        filers like NVDA/CRM/DELL/WMT in Dec–Jan).
 *      - Otherwise: NTM_EPS = rem * FY0_EPS + (1 - rem) * FY1_EPS
 * 2. Forward P/E = currentPrice / NTM_EPS, strictly null when NTM_EPS <= 0
 *    (loss-makers / breakeven) or outside [1, 500].
 * 3. Like-for-like Implied EPS Growth:
 *      - Primary: (FY1_EPS / FY0_EPS - 1) * 100 (same Non-GAAP consensus basis).
 *      - Fallback (only when no FY0/FY1 consensus exists): Finnhub forwardPe vs.
 *        recurring TTM EPS.
 * 4. Explicit guards:
 *      - Stale estimate rejection (> MAX_ESTIMATE_AGE_DAYS).
 *      - Currency mismatch rejection (e.g. USD price vs JPY/TWD/DKK consensus).
 *      - Split factor normalization when consensus pre-dates a split.
 *      - Never substitutes missing estimates with 0; never mislabels trailing EPS as forward.
 */

export type ForwardEpsBasis =
    | 'ntm_weighted'
    | 'fy1_rollover'
    | 'fy1_only'
    | 'finnhub_fallback'
    | 'unavailable';

export type ForwardPeStatus =
    | 'ok'
    | 'negative_eps'
    | 'zero_eps'
    | 'stale_estimates'
    | 'currency_mismatch'
    | 'out_of_range'
    | 'missing_price'
    | 'missing_estimates';

export type ForwardGrowthBasis =
    | 'consensus_fy1_vs_fy0'
    | 'finnhub_vs_ttm'
    | null;

export interface ForwardConsensusInput {
    currentPrice: number | null | undefined;
    /** ISO currency of currentPrice (e.g. 'USD'). */
    priceCurrency?: string | null;
    /** ISO currency of analyst consensus EPS (e.g. 'USD', 'JPY'). */
    estimateCurrency?: string | null;
    /** Current fiscal year consensus EPS (0y / FY0). */
    fy0Eps?: number | null;
    /** Current fiscal year end date (Date or ISO string). */
    fy0EndDate?: Date | string | null;
    /** Next fiscal year consensus EPS (+1y / FY1). */
    fy1Eps?: number | null;
    /** Next fiscal year end date (Date or ISO string). */
    fy1EndDate?: Date | string | null;
    /** Number of covering analysts (optional quality metadata). */
    analystCount?: number | null;
    /** Timestamp when consensus estimates were fetched/updated. */
    estimatesUpdatedAt?: Date | string | number | null;
    /** Fallback Finnhub /stock/metric forwardPE (used only if consensus absent). */
    finnhubForwardPe?: number | null;
    /** Timestamp when Finnhub metrics were fetched. */
    finnhubUpdatedAt?: Date | string | number | null;
    /** Recurring TTM EPS — used ONLY for finnhub_fallback implied growth, never as forward EPS. */
    recurringTtmEps?: number | null;
    /**
     * Split adjustment divisor if consensus EPS was recorded on a pre-split basis
     * (e.g. 10 for a 10-for-1 split → eps / 10). Defaults to 1 (already split-adjusted).
     */
    splitFactor?: number | null;
    /** Maximum allowed age of consensus estimates in days (default 90). */
    maxEstimateAgeDays?: number;
}

export interface ForwardEarningsResult {
    ntmEps: number | null;
    forwardPe: number | null;
    forwardImpliedGrowth: number | null;
    basis: ForwardEpsBasis;
    growthBasis: ForwardGrowthBasis;
    status: ForwardPeStatus;
    /** Weight applied to FY0 in [0, 1] when basis is ntm_weighted or fy1_rollover. */
    fy0Weight: number | null;
    analystCount: number | null;
}

const MS_PER_DAY = 86_400_000;
const DAYS_PER_YEAR = 365.25;
export const DEFAULT_MAX_ESTIMATE_AGE_DAYS = 90;
export const MIN_VALID_FORWARD_PE = 1;
export const MAX_VALID_FORWARD_PE = 500;

function toValidDate(v: Date | string | number | null | undefined): Date | null {
    if (v == null) return null;
    const d = v instanceof Date ? v : new Date(v);
    return Number.isFinite(d.getTime()) ? d : null;
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

function normalizeCurrency(c: string | null | undefined): string | null {
    if (!c || typeof c !== 'string') return null;
    const trimmed = c.trim().toUpperCase();
    return trimmed.length > 0 ? trimmed : null;
}

export function computeNtmConsensus(
    input: ForwardConsensusInput,
    asOfDate: Date = new Date(),
): ForwardEarningsResult {
    const empty = (
        status: ForwardPeStatus,
        overrides: Partial<ForwardEarningsResult> = {},
    ): ForwardEarningsResult => ({
        ntmEps: null,
        forwardPe: null,
        forwardImpliedGrowth: null,
        basis: 'unavailable',
        growthBasis: null,
        status,
        fy0Weight: null,
        analystCount: isFiniteNum(input.analystCount) ? input.analystCount : null,
        ...overrides,
    });

    const price = isFiniteNum(input.currentPrice) && input.currentPrice > 0 ? input.currentPrice : null;
    const maxAgeDays = isFiniteNum(input.maxEstimateAgeDays) && input.maxEstimateAgeDays > 0
        ? input.maxEstimateAgeDays
        : DEFAULT_MAX_ESTIMATE_AGE_DAYS;

    // 1. Currency consistency check (when both currencies are known)
    const pCur = normalizeCurrency(input.priceCurrency);
    const eCur = normalizeCurrency(input.estimateCurrency);
    if (pCur && eCur && pCur !== eCur) {
        return empty('currency_mismatch');
    }

    // 2. Split adjustment factor (must be positive & finite; default 1)
    const splitFactor = isFiniteNum(input.splitFactor) && input.splitFactor > 0 ? input.splitFactor : 1;

    // 3. Consensus freshness check
    const estUpdated = toValidDate(input.estimatesUpdatedAt);
    const estIsStale = estUpdated !== null
        ? (asOfDate.getTime() - estUpdated.getTime()) > maxAgeDays * MS_PER_DAY
        : false;

    const rawFy0 = isFiniteNum(input.fy0Eps) ? input.fy0Eps / splitFactor : null;
    const rawFy1 = isFiniteNum(input.fy1Eps) ? input.fy1Eps / splitFactor : null;
    const hasConsensus = rawFy0 !== null || rawFy1 !== null;

    if (hasConsensus && estIsStale) {
        return empty('stale_estimates');
    }

    // 4. Primary path: structured FY0 / FY1 analyst consensus
    if (hasConsensus) {
        const fy0End = toValidDate(input.fy0EndDate);
        const fy1End = toValidDate(input.fy1EndDate);

        // Fiscal-period staleness guard: detects genuinely abandoned consensus even
        // when freshly fetched (e.g. Yahoo still serving a 2024 FY0 endDate).
        if (fy0End !== null) {
            const daysPastFy0 = (asOfDate.getTime() - fy0End.getTime()) / MS_PER_DAY;
            const fy1ExpiredOrMissing = fy1End === null || asOfDate.getTime() > fy1End.getTime();
            if (daysPastFy0 > maxAgeDays && fy1ExpiredOrMissing) {
                return empty('stale_estimates');
            }
        }

        let ntmEps: number | null = null;
        let basis: ForwardEpsBasis = 'unavailable';
        let fy0Weight: number | null = null;

        if (rawFy0 !== null && rawFy1 !== null && fy0End !== null) {
            // Pure continuous time-weighting down to rem = 0 (eliminates artificial
            // step-function discontinuities near fiscal year end).
            const remainingDays = (fy0End.getTime() - asOfDate.getTime()) / MS_PER_DAY;
            const rem = Math.max(0, Math.min(1, remainingDays / DAYS_PER_YEAR));
            if (rem === 0) {
                // FY0 has ended: smoothly reached 100% FY+1 with zero cliff jump
                ntmEps = rawFy1;
                basis = 'fy1_rollover';
                fy0Weight = 0;
            } else {
                ntmEps = rem * rawFy0 + (1 - rem) * rawFy1;
                basis = 'ntm_weighted';
                fy0Weight = parseFloat(rem.toFixed(4));
            }
        } else if (rawFy1 !== null) {
            ntmEps = rawFy1;
            basis = 'fy1_only';
            fy0Weight = 0;
        } else if (rawFy0 !== null && fy0End !== null) {
            // Only FY0 available — valid ONLY if FY0 has not yet ended
            const remainingDays = (fy0End.getTime() - asOfDate.getTime()) / MS_PER_DAY;
            if (remainingDays > 0) {
                ntmEps = rawFy0;
                basis = 'ntm_weighted';
                fy0Weight = 1;
            }
        }

        // Like-for-like consensus growth (FY+1 vs FY0 — same Non-GAAP basis)
        let forwardImpliedGrowth: number | null = null;
        let growthBasis: ForwardGrowthBasis = null;
        if (rawFy0 !== null && rawFy0 > 0 && rawFy1 !== null) {
            forwardImpliedGrowth = ((rawFy1 / rawFy0) - 1) * 100;
            growthBasis = 'consensus_fy1_vs_fy0';
        }

        if (ntmEps === null) {
            return empty('missing_estimates', { forwardImpliedGrowth, growthBasis });
        }
        if (ntmEps < 0) {
            return empty('negative_eps', { ntmEps, basis, fy0Weight, forwardImpliedGrowth, growthBasis });
        }
        if (ntmEps === 0) {
            return empty('zero_eps', { ntmEps: 0, basis, fy0Weight, forwardImpliedGrowth, growthBasis });
        }
        if (price === null) {
            return empty('missing_price', { ntmEps, basis, fy0Weight, forwardImpliedGrowth, growthBasis });
        }

        const rawForwardPe = price / ntmEps;
        if (!Number.isFinite(rawForwardPe) || rawForwardPe < MIN_VALID_FORWARD_PE || rawForwardPe > MAX_VALID_FORWARD_PE) {
            return empty('out_of_range', { ntmEps, basis, fy0Weight, forwardImpliedGrowth, growthBasis });
        }

        return {
            ntmEps,
            forwardPe: rawForwardPe,
            forwardImpliedGrowth,
            basis,
            growthBasis,
            status: 'ok',
            fy0Weight,
            analystCount: isFiniteNum(input.analystCount) ? input.analystCount : null,
        };
    }

    // 5. Fallback path: Finnhub /stock/metric forwardPE (only when consensus absent)
    const fhUpdated = toValidDate(input.finnhubUpdatedAt);
    const fhIsStale = fhUpdated !== null
        ? (asOfDate.getTime() - fhUpdated.getTime()) > maxAgeDays * MS_PER_DAY
        : false;
    if (fhIsStale) {
        return empty('stale_estimates');
    }

    const fhPe = isFiniteNum(input.finnhubForwardPe) ? input.finnhubForwardPe : null;
    if (fhPe === null) {
        return empty('missing_estimates');
    }
    if (fhPe < MIN_VALID_FORWARD_PE || fhPe > MAX_VALID_FORWARD_PE) {
        return empty('out_of_range');
    }

    const ntmEps = price !== null ? price / fhPe : null;
    const recTtm = isFiniteNum(input.recurringTtmEps) && input.recurringTtmEps > 0 ? input.recurringTtmEps : null;
    const forwardImpliedGrowth = (ntmEps !== null && recTtm !== null)
        ? ((ntmEps / recTtm) - 1) * 100
        : null;

    return {
        ntmEps,
        forwardPe: fhPe,
        forwardImpliedGrowth,
        basis: 'finnhub_fallback',
        growthBasis: forwardImpliedGrowth !== null ? 'finnhub_vs_ttm' : null,
        status: 'ok',
        fy0Weight: null,
        analystCount: null,
    };
}
