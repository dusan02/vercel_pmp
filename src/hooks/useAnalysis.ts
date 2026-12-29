import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { AnalysisData } from '../components/company/analysis/types';

const ANALYSIS_STEPS = [
    'Fetching Finnhub financial data...',
    'Syncing XBRL financial statements...',
    'Fetching 10Y daily price aggregates...',
    'Computing valuation multiples & P/E bands...',
    'Calculating Altman Z-Score & Beneish M-Score...',
    'Running Piotroski F-Score analysis...',
    'Finalizing AI Verdict...',
] as const;

const ANALYSIS_INFLIGHT = new Map<string, Promise<any>>();
const ANALYSIS_CACHE = new Map<string, { data: any; ts: number }>();
const HISTORY_INFLIGHT = new Map<string, Promise<any>>();
const HISTORY_CACHE = new Map<string, { data: any; ts: number }>();
const SINGLE_FLIGHT_TTL_MS = 5_000;

/**
 * Single-flight client fetcher for `/api/analysis/[ticker]`.
 * Deduplicates concurrent requests fired by sibling client islands
 * (`KeyMetricsSection` + `FinancialResearchWorkspace`) on cold SSR pages.
 */
export async function fetchAnalysisSingleFlight(ticker: string): Promise<{ ok: boolean; status: number; json: any }> {
    const key = ticker.toUpperCase();
    const cached = ANALYSIS_CACHE.get(key);
    if (cached && Date.now() - cached.ts < SINGLE_FLIGHT_TTL_MS) {
        return { ok: true, status: 200, json: cached.data };
    }
    let pending = ANALYSIS_INFLIGHT.get(key);
    if (!pending) {
        pending = fetch(`/api/analysis/${encodeURIComponent(key)}`)
            .then(async (res) => {
                const json = res.ok ? await res.json().catch(() => null) : null;
                if (res.ok && json && !json.error) {
                    ANALYSIS_CACHE.set(key, { data: json, ts: Date.now() });
                }
                return { ok: res.ok, status: res.status, json };
            })
            .finally(() => {
                ANALYSIS_INFLIGHT.delete(key);
            });
        ANALYSIS_INFLIGHT.set(key, pending);
    }
    return pending;
}

export async function fetchAnalysisHistorySingleFlight(ticker: string): Promise<any> {
    const key = ticker.toUpperCase();
    const cached = HISTORY_CACHE.get(key);
    if (cached && Date.now() - cached.ts < SINGLE_FLIGHT_TTL_MS) {
        return cached.data;
    }
    let pending = HISTORY_INFLIGHT.get(key);
    if (!pending) {
        pending = fetch(`/api/analysis/${encodeURIComponent(key)}/history`)
            .then(async (res) => {
                const json = res.ok ? await res.json().catch(() => ({})) : {};
                if (res.ok && json) {
                    HISTORY_CACHE.set(key, { data: json, ts: Date.now() });
                }
                return json;
            })
            .catch(() => ({}))
            .finally(() => {
                HISTORY_INFLIGHT.delete(key);
            });
        HISTORY_INFLIGHT.set(key, pending);
    }
    return pending;
}

function mergeAnalysisPayload(json: any, histJson: any = {}): AnalysisData | null {
    if (!json) return null;
    const h = histJson ?? {};
    const historyExtras = {
        priceHistory: h.priceHistory ?? [],
        impliedPricePS: h.impliedPricePS ?? [],
        impliedPricePE: h.impliedPricePE ?? [],
        correlation: h.correlation ?? undefined,
        valuationHistory: h.valuationHistory ?? [],
        valuationHistoryPE: h.valuationHistoryPE ?? [],
        valuationHistoryPS: h.valuationHistoryPS ?? [],
        valuationBasis: h.valuationBasis ?? null,
        fairValueMethod: h.fairValueMethod ?? null,
        valuationSummary: h.valuationSummary ?? null,
        valuationSummaryPE: h.valuationSummaryPE ?? null,
        valuationSummaryPS: h.valuationSummaryPS ?? null,
        valuationForecast: h.valuationForecast ?? [],
        valuationForecastPE: h.valuationForecastPE ?? [],
        valuationForecastPS: h.valuationForecastPS ?? [],
        peHistory: h.peHistory ?? [],
        psHistory: h.psHistory ?? [],
        valuationCurrent: h.current ?? null,
        valuationStats: h.stats ?? null,
        epsCagr3y: h.epsCagr3y ?? null,
        epsCagr5y: h.epsCagr5y ?? null,
        trendSignal: h.trendSignal ?? null,
    };
    if (json.primary) {
        return { ...json.primary, ...historyExtras, peers: json.peers || [], finnhub: json.primary.finnhub ?? null } as AnalysisData;
    }
    return { ...json, ...historyExtras, finnhub: json.finnhub ?? null } as AnalysisData;
}

export function useAnalysis(ticker: string, initialAnalysisData?: any, initialHistoryData?: any, onAutoComplete?: () => void) {
    // Build initial data from SSR pre-fetched API responses
    const ssrData = useMemo(
        () => mergeAnalysisPayload(initialAnalysisData, initialHistoryData),
        [initialAnalysisData, initialHistoryData]
    );

    const [data, setData] = useState<AnalysisData | null>(() => ssrData);
    const [loading, setLoading] = useState(() => !ssrData);
    const [analyzing, setAnalyzing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [analysisStep, setAnalysisStep] = useState<string>('');
    const autoTriggered = useRef<string | null>(null);
    const fetchIdRef = useRef(0);
    // Tracks the ticker whose responses may still mutate state — stale-ticker
    // responses (user switched tickers mid-flight) are discarded.
    const tickerRef = useRef(ticker);
    const abortRef = useRef<AbortController | null>(null);
    // Mirrors `data` for use inside fetchAnalysis — lets a background refresh
    // skip the full loading state and keep the last good data on failure.
    const dataRef = useRef<AnalysisData | null>(ssrData);
    useEffect(() => { dataRef.current = data; }, [data]);

    useEffect(() => {
        const switched = tickerRef.current !== ticker;
        tickerRef.current = ticker;
        if (switched) {
            // New ticker — drop the previous ticker's data so the loading
            // state shows instead of stale charts from the other company.
            dataRef.current = null;
            setData(null);
            setLoading(true);
        }
    }, [ticker]);

    // Abort in-flight requests on unmount
    useEffect(() => () => { abortRef.current?.abort(); }, []);

    useEffect(() => {
        let timer: ReturnType<typeof setInterval> | undefined;
        if (analyzing) {
            let step = 0;
            setAnalysisStep(ANALYSIS_STEPS[0]);
            timer = setInterval(() => {
                step = (step + 1) % ANALYSIS_STEPS.length;
                setAnalysisStep(ANALYSIS_STEPS[step] ?? ANALYSIS_STEPS[0]);
            }, 3000);
        } else {
            setAnalysisStep('');
        }
        return () => clearInterval(timer);
    }, [analyzing]);

    const fetchAnalysis = useCallback(async () => {
        const reqTicker = ticker;
        const controller = new AbortController();
        // Abort the previous in-flight request (prevents duplicate network work)
        abortRef.current?.abort();
        abortRef.current = controller;
        // Track the latest request so stale responses are discarded
        const reqId = ++fetchIdRef.current;
        try {
            // Full loading state only when nothing is on screen yet — a
            // background refresh keeps mounted charts (and their local
            // state like the Annual/Quarterly toggle) alive.
            if (!dataRef.current) setLoading(true);
            setError(null);

            // Fetch main analysis + history via single-flight deduplication so sibling
            // components (KeyMetricsSection + FinancialResearchWorkspace) never fire
            // duplicate concurrent requests for the same ticker.
            const [res, histJson] = await Promise.all([
                fetchAnalysisSingleFlight(reqTicker),
                fetchAnalysisHistorySingleFlight(reqTicker),
            ]);

            // Ticker changed while this request was in flight → discard entirely
            if (tickerRef.current !== reqTicker || controller.signal.aborted) return;

            if (!res.ok || !res.json) {
                if (reqId !== fetchIdRef.current) return; // stale
                if (dataRef.current) {
                    // Background refresh failed — keep showing the last good
                    // data instead of unmounting into the error screen.
                    console.warn(`Analysis refresh failed (${res.status}); keeping previous data.`);
                    return;
                }
                setData(null);
                if (res.status === 404) {
                    setError('No analysis data available for this ticker.');
                } else {
                    setError(`Analysis request failed (${res.status}). Please try again.`);
                }
                return;
            }
            const json = res.json;
            if (tickerRef.current !== reqTicker) return;

            // Discard if a newer request was started
            if (reqId !== fetchIdRef.current) return;

            setData(mergeAnalysisPayload(json, histJson));
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            if (tickerRef.current !== reqTicker) return;
            if (reqId !== fetchIdRef.current) return; // stale
            console.error(err);
            if (dataRef.current) {
                console.warn('Analysis refresh failed; keeping previous data.');
                return;
            }
            setError('Could not load analysis data. Please try again later.');
        } finally {
            if (reqId === fetchIdRef.current) {
                setLoading(false);
            }
        }
    }, [ticker]);

    const hasCompleteSsrHistory = Boolean(
        initialHistoryData &&
        typeof initialHistoryData === 'object' &&
        (
            (Array.isArray(initialHistoryData.priceHistory) && initialHistoryData.priceHistory.length > 0) ||
            (Array.isArray(initialHistoryData.valuationHistory) && initialHistoryData.valuationHistory.length > 0) ||
            (Array.isArray(initialHistoryData.peHistory) && initialHistoryData.peHistory.length > 0)
        )
    );

    useEffect(() => {
        autoTriggered.current = null;
        if (ssrData) {
            // Skip duplicate background refetch when SSR already delivered complete analysis + history.
            if (hasCompleteSsrHistory && !ssrData.insufficientData) return;
            // SSR history was partial/empty (e.g. timeout) — backfill quietly in background.
            const timer = setTimeout(() => fetchAnalysis(), 5000);
            return () => clearTimeout(timer);
        }
        fetchAnalysis();
    }, [ticker, fetchAnalysis, ssrData, hasCompleteSsrHistory]);

    // Auto-run deep analysis when no cached data exists for this ticker (or stub cache with 0 statements).
    // Use per-ticker guard to avoid re-triggering on the same ticker.
    useEffect(() => {
        const needsBackfill = data === null || (Boolean(data.insufficientData) && (data.statements?.length ?? 0) === 0);
        if (!loading && needsBackfill && !analyzing && !error && autoTriggered.current !== ticker) {
            autoTriggered.current = ticker;
            runDeepAnalysis(true);
        }
    }, [loading, data, analyzing, error, ticker]);

    const runDeepAnalysis = async (isAuto = false) => {
        const reqTicker = ticker;
        try {
            setAnalyzing(true);
            setError(null);
            const res = await fetch(`/api/analysis/${ticker}`, { method: 'POST' });
            if (tickerRef.current !== reqTicker) return; // user switched tickers mid-flight
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                const msg = body?.details || body?.error || `Analysis failed (${res.status})`;
                throw new Error(msg);
            }
            await res.json();
            // POST response lacks historyExtras (priceHistory, valuationHistory, etc.)
            // Fetch full data (including /history endpoint) to populate all charts correctly
            await fetchAnalysis();
            if (isAuto && onAutoComplete) {
                onAutoComplete();
            }
        } catch (err: any) {
            if (tickerRef.current !== reqTicker) return;
            console.error(err);
            setError(err?.message || 'An error occurred during deep analysis.');
        } finally {
            if (tickerRef.current === reqTicker) setAnalyzing(false);
        }
    };

    return {
        data,
        loading,
        analyzing,
        error,
        analysisStep,
        runDeepAnalysis: () => runDeepAnalysis(false),
    };
}
