/**
 * Yahoo Finance Consensus Earnings Client (Phase C).
 *
 * Fetches structured analyst FY0 (0y) & FY+1 (+1y) EPS consensus estimates
 * with exact fiscal year end dates and currency metadata via `yahoo-finance2`.
 * Designed to run during background metric syncs (NOT on live page requests)
 * with graceful null fallback on network or rate-limit errors.
 */

import { computeNtmConsensus, type ForwardEarningsResult } from '@/lib/analysis/forwardEarnings';

export interface YahooConsensusSnapshot {
    fy0Eps: number | null;
    fy0EndDate: Date | null;
    fy1Eps: number | null;
    fy1EndDate: Date | null;
    analystCount: number | null;
    priceCurrency: string | null;
    estimateCurrency: string | null;
    regularMarketPrice: number | null;
    fetchedAt: Date;
}

function toNumber(v: unknown): number | null {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (v && typeof v === 'object' && 'raw' in v && typeof (v as { raw: unknown }).raw === 'number') {
        const n = (v as { raw: number }).raw;
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function toDate(v: unknown): Date | null {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(v as string | number);
    return Number.isFinite(d.getTime()) ? d : null;
}

const YAHOO_TIMEOUT_MS = 2500;
const CIRCUIT_OPEN_MS = 5 * 60 * 1000; // 5 min cool-down after 3 consecutive failures
const MAX_CONSECUTIVE_FAILURES = 3;
const SNAPSHOT_TTL_MS = 60 * 60 * 1000; // 1h in-memory per-symbol cache (prevents redundant Yahoo calls)

let consecutiveFailures = 0;
let circuitOpenUntil = 0;
const snapshotCache = new Map<string, { expiresAt: number; value: YahooConsensusSnapshot | null }>();
const inFlightRequests = new Map<string, Promise<YahooConsensusSnapshot | null>>();

/** Reset internal cache & circuit state (exported for deterministic unit tests). */
export function resetYahooConsensusState(): void {
    consecutiveFailures = 0;
    circuitOpenUntil = 0;
    snapshotCache.clear();
    inFlightRequests.clear();
}

/**
 * Fetch FY0 / FY+1 EPS consensus from Yahoo Finance `earningsTrend`.
 * Converts dot tickers (`BRK.B`) to Yahoo dash format (`BRK-B`).
 * Guarded by:
 * - True AbortController timeout (2.5s) passed via `fetchOptions.signal` so timed-out
 *   sockets are actually aborted (not merely ignored via Promise.race).
 * - In-flight request deduplication + 1h per-symbol TTL cache.
 * - 5-minute circuit breaker after 3 consecutive failures.
 */
export async function fetchYahooConsensus(symbol: string): Promise<YahooConsensusSnapshot | null> {
    const key = symbol.trim().toUpperCase();
    const now = Date.now();

    const cached = snapshotCache.get(key);
    if (cached && cached.expiresAt > now) {
        return cached.value;
    }
    if (now < circuitOpenUntil) {
        return null;
    }

    const existing = inFlightRequests.get(key);
    if (existing) {
        return existing;
    }

    const run = (async (): Promise<YahooConsensusSnapshot | null> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), YAHOO_TIMEOUT_MS);
        try {
            const yahooSymbol = key.replace(/\./g, '-');
            const mod = await import('yahoo-finance2');
            const YF = mod.default as any;
            const yf = typeof YF === 'function' ? new YF({ suppressNotices: ['yahooSurvey'] }) : YF;

            const qs = await yf.quoteSummary(
                yahooSymbol,
                { modules: ['earningsTrend', 'price', 'financialData'] },
                { fetchOptions: { signal: controller.signal } },
            );
            consecutiveFailures = 0;
            const trends: any[] = qs?.earningsTrend?.trend ?? [];
            const fy0 = trends.find((t: any) => t?.period === '0y');
            const fy1 = trends.find((t: any) => t?.period === '+1y');

            const fy0Eps = toNumber(fy0?.earningsEstimate?.avg);
            const fy1Eps = toNumber(fy1?.earningsEstimate?.avg);
            if (fy0Eps === null && fy1Eps === null) {
                snapshotCache.set(key, { expiresAt: Date.now() + SNAPSHOT_TTL_MS, value: null });
                return null;
            }

            const fy1Analysts = toNumber(fy1?.earningsEstimate?.numberOfAnalysts);
            const fy0Analysts = toNumber(fy0?.earningsEstimate?.numberOfAnalysts);

            const snap: YahooConsensusSnapshot = {
                fy0Eps,
                fy0EndDate: toDate(fy0?.endDate),
                fy1Eps,
                fy1EndDate: toDate(fy1?.endDate),
                analystCount: fy1Analysts ?? fy0Analysts,
                priceCurrency: typeof qs?.price?.currency === 'string' ? qs.price.currency : null,
                estimateCurrency: typeof qs?.financialData?.financialCurrency === 'string'
                    ? qs.financialData.financialCurrency
                    : (typeof qs?.price?.currency === 'string' ? qs.price.currency : null),
                regularMarketPrice: toNumber(qs?.price?.regularMarketPrice),
                fetchedAt: new Date(),
            };
            snapshotCache.set(key, { expiresAt: Date.now() + SNAPSHOT_TTL_MS, value: snap });
            return snap;
        } catch {
            consecutiveFailures += 1;
            if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
                circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
            }
            return null;
        } finally {
            clearTimeout(timer);
            inFlightRequests.delete(key);
        }
    })();

    inFlightRequests.set(key, run);
    return run;
}

/**
 * Compute canonical NTM Forward P/E using Yahoo consensus when available,
 * falling back cleanly to Finnhub forwardPE via `computeNtmConsensus`.
 */
export async function resolveForwardEarningsForSync(
    symbol: string,
    currentPrice: number | null,
    finnhubForwardPe: number | null,
): Promise<ForwardEarningsResult> {
    const snap = await fetchYahooConsensus(symbol);
    const effectivePrice = currentPrice ?? snap?.regularMarketPrice ?? null;
    return computeNtmConsensus({
        currentPrice: effectivePrice,
        priceCurrency: snap?.priceCurrency ?? 'USD',
        estimateCurrency: snap?.estimateCurrency ?? null,
        fy0Eps: snap?.fy0Eps ?? null,
        fy0EndDate: snap?.fy0EndDate ?? null,
        fy1Eps: snap?.fy1Eps ?? null,
        fy1EndDate: snap?.fy1EndDate ?? null,
        analystCount: snap?.analystCount ?? null,
        estimatesUpdatedAt: snap?.fetchedAt ?? null,
        finnhubForwardPe,
    });
}
