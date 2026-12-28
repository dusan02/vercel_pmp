/**
 * Canonical PEG & EPS Growth Engine (Phase E).
 *
 * Single source of truth for:
 * - EPS CAGR (3Y & 5Y, fiscal-year aligned, negative-EPS protected)
 * - Trailing PEG (GAAP TTM P/E ÷ normalized GAAP EPS growth)
 * - Forward PEG (Forward NTM P/E ÷ normalized Forward EPS growth)
 * - Outlier protection & growth normalization
 *
 * Financial integrity rules:
 * 1. Never mix GAAP TTM P/E with Non-GAAP forward growth inside the same ratio
 *    without explicit basis tagging (Trailing PEG uses GAAP/trailing inputs;
 *    Forward PEG uses Forward NTM P/E + consensus/normalized forward growth).
 * 2. Negative or zero EPS -> CAGR and PEG are strictly `null` (`negative_eps`).
 * 3. Zero or negative growth (<= 1%) -> PEG is strictly `null` (`invalid_growth`)
 *    rather than negative or infinite.
 * 4. Extreme growth rates are normalized/capped at `PEG_GROWTH_CAP_PCT` (50%)
 *    so transient hyper-growth (e.g. 200% cyclical bounce) does not produce an
 *    artificially cheap PEG of 0.05.
 */

export const PEG_GROWTH_CAP_PCT = 50;
export const MIN_PEG_GROWTH_PCT = 1;
export const MIN_VALID_PEG = 0.05;
export const MAX_VALID_PEG = 15.0;
export const MAX_EPS_CAGR_PCT = 300;
export const MIN_EPS_CAGR_PCT = -80;

export type PegStatus =
    | 'ok'
    | 'negative_eps'
    | 'invalid_growth'
    | 'missing_pe'
    | 'out_of_range';

export type PegBasis = 'forward' | 'trailing' | 'unavailable';

export interface AnnualEpsRow {
    fiscalYear: number;
    endDate?: Date | string | null;
    netIncomeCommon?: number | null;
    netIncome?: number | null;
    sharesOutstanding?: number | null;
    /** Optional pre-computed split-adjusted diluted EPS. */
    eps?: number | null;
}

export interface EpsCagrResult {
    cagrPct: number | null;
    spanYears: number | null;
    startYear: number | null;
    endYear: number | null;
    status: 'ok' | 'negative_eps' | 'insufficient_history' | 'outlier';
}

export interface PegInput {
    trailingPe?: number | null;
    forwardPe?: number | null;
    trailingEps?: number | null;
    forwardEps?: number | null;
    /** Consensus forward 1Y EPS growth in percent (e.g. 20 = 20%). */
    forwardEpsGrowthPct?: number | null;
    /** Realized 3Y EPS CAGR in percent. */
    epsCagr3yPct?: number | null;
    /** Realized 5Y EPS CAGR in percent. */
    epsCagr5yPct?: number | null;
    /** Realized 5Y Revenue CAGR in percent (auxiliary stabilizer). */
    revenueCagr5yPct?: number | null;
    /** Optional override for growth cap (defaults to 50%). */
    growthCapPct?: number | null;
}

export interface PegResult {
    trailingPeg: number | null;
    forwardPeg: number | null;
    canonicalPeg: number | null;
    basis: PegBasis;
    status: PegStatus;
    trailingGrowthUsedPct: number | null;
    forwardGrowthUsedPct: number | null;
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

function resolveRowEps(row: AnnualEpsRow): number | null {
    if (isFiniteNum(row.eps)) return row.eps;
    const ni = isFiniteNum(row.netIncomeCommon)
        ? row.netIncomeCommon
        : (isFiniteNum(row.netIncome) ? row.netIncome : null);
    const sh = isFiniteNum(row.sharesOutstanding) && row.sharesOutstanding > 0
        ? row.sharesOutstanding
        : null;
    if (ni === null || sh === null) return null;
    return ni / sh;
}

/**
 * Compute fiscal-year-aligned EPS CAGR over `targetYears` (3 or 5).
 * Handles non-calendar fiscal years identically because alignment is by `fiscalYear`.
 * Strictly returns `null` when either endpoint EPS is <= 0.
 */
export function computeEpsCagr(
    annualRows: readonly AnnualEpsRow[],
    targetYears: 3 | 5,
    minSpanYears: number = Math.min(2, targetYears),
): EpsCagrResult {
    const empty = (status: EpsCagrResult['status']): EpsCagrResult => ({
        cagrPct: null,
        spanYears: null,
        startYear: null,
        endYear: null,
        status,
    });

    if (!annualRows.length) return empty('insufficient_history');

    // Deduplicate by fiscalYear (preferring latest row) and sort descending
    const byYear = new Map<number, AnnualEpsRow>();
    for (const r of annualRows) {
        if (!isFiniteNum(r.fiscalYear)) continue;
        byYear.set(r.fiscalYear, r);
    }
    const sorted = Array.from(byYear.values()).sort((a, b) => b.fiscalYear - a.fiscalYear);
    if (sorted.length < 2) return empty('insufficient_history');

    const latest = sorted[0]!;
    const epsNow = resolveRowEps(latest);
    if (epsNow === null) return empty('insufficient_history');
    if (epsNow <= 0) return empty('negative_eps');

    // Prefer exact `fiscalYear - targetYears`, else closest valid prior row with span >= minSpanYears
    const exactBase = byYear.get(latest.fiscalYear - targetYears) ?? null;
    let base: AnnualEpsRow | null = null;
    let baseEps: number | null = null;

    if (exactBase) {
        const e = resolveRowEps(exactBase);
        if (e !== null) {
            base = exactBase;
            baseEps = e;
        }
    }
    if (!base) {
        const candidates = sorted
            .slice(1)
            .filter((r) => latest.fiscalYear - r.fiscalYear >= minSpanYears)
            .map((r) => ({ row: r, eps: resolveRowEps(r) }))
            .filter((x): x is { row: AnnualEpsRow; eps: number } => x.eps !== null)
            .sort(
                (a, b) =>
                    Math.abs((latest.fiscalYear - a.row.fiscalYear) - targetYears) -
                    Math.abs((latest.fiscalYear - b.row.fiscalYear) - targetYears),
            );
        if (candidates.length > 0) {
            base = candidates[0]!.row;
            baseEps = candidates[0]!.eps;
        }
    }

    if (!base || baseEps === null) return empty('insufficient_history');
    if (baseEps <= 0) return empty('negative_eps');

    const spanYears = latest.fiscalYear - base.fiscalYear;
    if (spanYears < minSpanYears) return empty('insufficient_history');

    const rawCagrPct = (Math.pow(epsNow / baseEps, 1 / spanYears) - 1) * 100;
    if (!Number.isFinite(rawCagrPct) || rawCagrPct > MAX_EPS_CAGR_PCT || rawCagrPct < MIN_EPS_CAGR_PCT) {
        return empty('outlier');
    }

    return {
        cagrPct: rawCagrPct,
        spanYears,
        startYear: base.fiscalYear,
        endYear: latest.fiscalYear,
        status: 'ok',
    };
}

function medianOf(values: number[]): number | null {
    if (values.length === 0) return null;
    const s = [...values].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Normalize a set of growth signals (median, capped at `capPct`).
 * Returns null if no signal exceeds `MIN_PEG_GROWTH_PCT` (1%).
 */
export function normalizeGrowthForPeg(
    signals: Array<number | null | undefined>,
    capPct: number = PEG_GROWTH_CAP_PCT,
): number | null {
    const valid = signals.filter((v): v is number => isFiniteNum(v));
    if (valid.length === 0) return null;
    const med = medianOf(valid);
    if (med === null || med < MIN_PEG_GROWTH_PCT) return null;
    return Math.min(capPct, med);
}

function computeSinglePeg(
    pe: number | null | undefined,
    eps: number | null | undefined,
    growthPct: number | null,
): { peg: number | null; status: PegStatus } {
    if (isFiniteNum(eps) && eps <= 0) {
        return { peg: null, status: 'negative_eps' };
    }
    if (!isFiniteNum(pe) || pe <= 0) {
        return { peg: null, status: isFiniteNum(pe) && pe < 0 ? 'negative_eps' : 'missing_pe' };
    }
    if (growthPct === null || growthPct < MIN_PEG_GROWTH_PCT) {
        return { peg: null, status: 'invalid_growth' };
    }
    const raw = pe / growthPct;
    if (!Number.isFinite(raw) || raw < MIN_VALID_PEG || raw > MAX_VALID_PEG) {
        return { peg: null, status: 'out_of_range' };
    }
    return { peg: raw, status: 'ok' };
}

/**
 * Compute like-for-like Trailing PEG (GAAP) and Forward PEG (Consensus/Forward),
 * plus the canonical preferred PEG with explicit basis and status.
 */
export function computePegMetrics(input: PegInput): PegResult {
    const cap = isFiniteNum(input.growthCapPct) && input.growthCapPct > 0
        ? input.growthCapPct
        : PEG_GROWTH_CAP_PCT;

    // Like-for-like Trailing PEG: GAAP TTM P/E ÷ realized GAAP EPS CAGR (5Y / 3Y)
    const trailingGrowth = normalizeGrowthForPeg(
        [input.epsCagr5yPct, input.epsCagr3yPct],
        cap,
    );
    const trailingRes = computeSinglePeg(input.trailingPe, input.trailingEps, trailingGrowth);

    // Like-for-like Forward PEG: requires a valid positive forward EPS growth assumption.
    // Never silently substitute historical GAAP CAGR when forward growth is missing or <= 0.
    // When forwardEpsGrowthPct is valid (>= 1%), stabilize extreme 1-year spikes via the
    // median with multi-year CAGRs, capped at `cap`.
    const hasValidFwdGrowth = isFiniteNum(input.forwardEpsGrowthPct) && input.forwardEpsGrowthPct >= MIN_PEG_GROWTH_PCT;
    const forwardGrowth = hasValidFwdGrowth
        ? normalizeGrowthForPeg(
            [input.forwardEpsGrowthPct, input.epsCagr5yPct, input.revenueCagr5yPct],
            cap,
        )
        : null;
    const forwardRes = computeSinglePeg(input.forwardPe, input.forwardEps, forwardGrowth);

    if (forwardRes.peg !== null) {
        return {
            trailingPeg: trailingRes.peg,
            forwardPeg: forwardRes.peg,
            canonicalPeg: forwardRes.peg,
            basis: 'forward',
            status: 'ok',
            trailingGrowthUsedPct: trailingGrowth,
            forwardGrowthUsedPct: forwardGrowth,
        };
    }

    if (trailingRes.peg !== null) {
        return {
            trailingPeg: trailingRes.peg,
            forwardPeg: null,
            canonicalPeg: trailingRes.peg,
            basis: 'trailing',
            status: 'ok',
            trailingGrowthUsedPct: trailingGrowth,
            forwardGrowthUsedPct: forwardGrowth,
        };
    }

    const status: PegStatus =
        forwardRes.status === 'negative_eps' || trailingRes.status === 'negative_eps'
            ? 'negative_eps'
            : forwardRes.status === 'invalid_growth' || trailingRes.status === 'invalid_growth'
                ? 'invalid_growth'
                : forwardRes.status === 'out_of_range' || trailingRes.status === 'out_of_range'
                    ? 'out_of_range'
                    : 'missing_pe';

    return {
        trailingPeg: null,
        forwardPeg: null,
        canonicalPeg: null,
        basis: 'unavailable',
        status,
        trailingGrowthUsedPct: trailingGrowth,
        forwardGrowthUsedPct: forwardGrowth,
    };
}
