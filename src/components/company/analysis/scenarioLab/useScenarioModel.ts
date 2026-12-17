'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { RatioStats } from '../types';
import { clamp, GROWTH_FLOOR, PE_ABSOLUTE_CAP, PE_DERATING_THRESHOLD, PE_DERATING_PREMIUM, getScaleGrowthCaps } from './format';
import { fmtPe } from './format';

/** Format a raw growth number for flag text (null-safe). */
function fmtPctRaw(n: number | null): string {
    return n === null ? 'N/A' : `${n.toFixed(1)}%`;
}

export interface PricePoint {
    date: string;
    price: number;
}

export type Mode = 'manual' | 'dataDriven';

export interface ScenarioModelProps {
    ticker: string;
    currentEps: number;
    currentPe: number;
    currentPrice: number;
    priceHistory?: PricePoint[] | undefined;
    forwardPe?: number | null | undefined;
    forwardEps?: number | null | undefined;
    forwardImpliedGrowth?: number | null | undefined;
    peStats?: RatioStats | null | undefined;
    epsCagr3y?: number | null | undefined;
    epsCagr5y?: number | null | undefined;
    /** Market cap in USD (absolute dollars) for scale-aware base-case growth damping */
    marketCap?: number | null | undefined;
}

/**
 * All ScenarioLab math in one hook:
 * manual scenario, data-driven scenarios (bear/base/bull),
 * P/E normalization, confidence flags and chart series.
 */
export function useScenarioModel({
    ticker,
    currentEps,
    currentPe,
    currentPrice,
    priceHistory: propPriceHistory,
    forwardPe,
    forwardEps,
    forwardImpliedGrowth,
    peStats,
    epsCagr3y,
    epsCagr5y,
    marketCap,
}: ScenarioModelProps) {
    const [mode, setMode] = useState<Mode>('dataDriven');
    const [priceHistory, setPriceHistory] = useState<PricePoint[]>(propPriceHistory ?? []);

    // ── Manual mode state ──
    const [epsGrowth, setEpsGrowth] = useState<number>(10);
    const [exitPe, setExitPe] = useState<number>(Math.max(5, Math.min(100, currentPe || 20)));
    const [years, setYears] = useState<number>(5);

    // ── Data-Driven mode state ──
    const [ddYears, setDdYears] = useState<number>(5);
    const [showMethodology, setShowMethodology] = useState<boolean>(false);

    // ── Growth inputs ──
    const rawGrowth5y = epsCagr5y ?? null;
    const rawGrowth3y = epsCagr3y ?? null;
    const fwdImplied = forwardImpliedGrowth ?? null;
    const { baseCap, bullCap, tierLabel } = getScaleGrowthCaps(marketCap);

    const normalizedBaseGrowth = clamp(rawGrowth5y ?? rawGrowth3y ?? 10, -10, baseCap);
    const growthWasCapped = (rawGrowth5y !== null && rawGrowth5y > baseCap) || (rawGrowth5y === null && rawGrowth3y !== null && rawGrowth3y > baseCap);

    const rawBear = Math.min(rawGrowth3y ?? normalizedBaseGrowth, rawGrowth5y ?? normalizedBaseGrowth);
    const rawBull = Math.max(rawGrowth3y ?? normalizedBaseGrowth, rawGrowth5y ?? normalizedBaseGrowth);
    const defaultBaseGrowth = normalizedBaseGrowth;
    const defaultBearGrowth = clamp(
        rawBear < defaultBaseGrowth ? rawBear : defaultBaseGrowth - 4,
        GROWTH_FLOOR, baseCap
    );
    const defaultBullGrowth = clamp(
        rawBull > defaultBaseGrowth ? rawBull : defaultBaseGrowth + 4,
        -10, bullCap
    );

    const [bearGrowth, setBearGrowth] = useState<number>(defaultBearGrowth);
    const [baseGrowth, setBaseGrowth] = useState<number>(defaultBaseGrowth);
    const [bullGrowth, setBullGrowth] = useState<number>(defaultBullGrowth);

    // ── Sync defaults when analysis data arrives async ──
    // useState initializers run before the parent's data resolves, so
    // exitPe/bear/base/bull would stay on generic fallbacks (20×, 10%)
    // instead of the company's real values. Sync until the user touches
    // a control — after that their manual input wins.
    const touched = useRef({ exitPe: false, bear: false, base: false, bull: false });

    useEffect(() => {
        if (!touched.current.exitPe && currentPe > 0) {
            setExitPe(Math.max(5, Math.min(100, currentPe)));
        }
    }, [currentPe]);

    useEffect(() => {
        if (touched.current.bear) return;
        setBearGrowth(defaultBearGrowth);
    }, [defaultBearGrowth]);

    useEffect(() => {
        if (touched.current.base) return;
        setBaseGrowth(defaultBaseGrowth);
    }, [defaultBaseGrowth]);

    useEffect(() => {
        if (touched.current.bull) return;
        setBullGrowth(defaultBullGrowth);
    }, [defaultBullGrowth]);

    const setExitPeTouched = useCallback((v: number) => {
        touched.current.exitPe = true;
        setExitPe(v);
    }, []);
    const setBearGrowthTouched = useCallback((v: number) => { touched.current.bear = true; setBearGrowth(v); }, []);
    const setBaseGrowthTouched = useCallback((v: number) => { touched.current.base = true; setBaseGrowth(v); }, []);
    const setBullGrowthTouched = useCallback((v: number) => { touched.current.bull = true; setBullGrowth(v); }, []);

    useEffect(() => {
        if (propPriceHistory && propPriceHistory.length > 0) return;
        let cancelled = false;
        fetch(`/api/analysis/${ticker}/history`)
            .then(r => r.json())
            .then(d => { if (!cancelled && d.priceHistory) setPriceHistory(d.priceHistory); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [ticker, propPriceHistory]);

    const isNegativePe = !currentPe || currentPe <= 0;

    const baseEps = (currentEps > 0) ? currentEps
        : (currentPe > 0 && currentPrice > 0) ? (currentPrice / currentPe)
        : currentEps;

    // ── Manual mode calculations ──
    // Loss-making base EPS makes a compounded projection meaningless —
    // report null rather than a negative target price.
    const projectedEps = baseEps > 0 ? baseEps * Math.pow(1 + epsGrowth / 100, years) : null;
    const targetPrice = projectedEps !== null ? projectedEps * exitPe : null;
    const manualCagr = (currentPrice > 0 && targetPrice !== null && targetPrice > 0)
        ? (Math.pow(targetPrice / currentPrice, 1 / years) - 1) * 100
        : null;
    const isMarketBeating = manualCagr !== null && manualCagr > 15;

    // ── Data-Driven: P/E normalization ──
    const rawBearPe = peStats?.p25 ?? null;
    const rawBasePe = peStats?.median ?? null;
    const rawBullPe = peStats?.p75 ?? null;

    const isDerating = !!(forwardPe && forwardPe > 0 && rawBasePe && rawBasePe > forwardPe * PE_DERATING_THRESHOLD);
    const peWasNormalized = isDerating;

    // Proportional de-rating: scale the whole p25/median/p75 distribution so
    // the median lands at forwardP/E × premium. A flat min(cap) would collapse
    // all three scenarios onto the same multiple — the spread carries signal.
    const peDeratingScale = (isDerating && forwardPe && forwardPe > 0 && rawBasePe)
        ? (forwardPe * PE_DERATING_PREMIUM) / rawBasePe
        : null;

    function normalizePe(rawPe: number | null): number | null {
        if (rawPe === null) return null;
        if (peDeratingScale !== null) {
            return Math.min(rawPe * peDeratingScale, PE_ABSOLUTE_CAP);
        }
        return Math.min(rawPe, PE_ABSOLUTE_CAP);
    }

    const effectiveBearPe = normalizePe(rawBearPe) ?? (currentPe > 0 ? currentPe * 0.8 : null);
    const effectiveBasePe = normalizePe(rawBasePe) ?? currentPe ?? null;
    const effectiveBullPe = normalizePe(rawBullPe) ?? (currentPe > 0 ? currentPe * 1.2 : null);

    // Forward EPS is a NEXT-year estimate — it already embeds one year of
    // growth, so projecting it N years forward double-counts year one.
    // ddGrowthLag removes that extra year from the compounding exponent.
    const ddBaseIsForward = !!(forwardEps && forwardEps > 0);
    const ddBaseEps = ddBaseIsForward ? forwardEps : baseEps;
    const ddGrowthLag = ddBaseIsForward ? 1 : 0;
    const ddGrowthYears = Math.max(0, ddYears - ddGrowthLag);

    const bearProjEps = ddBaseEps * Math.pow(1 + bearGrowth / 100, ddGrowthYears);
    const baseProjEps = ddBaseEps * Math.pow(1 + baseGrowth / 100, ddGrowthYears);
    const bullProjEps = ddBaseEps * Math.pow(1 + bullGrowth / 100, ddGrowthYears);

    const bearPrice = (effectiveBearPe && effectiveBearPe > 0) ? bearProjEps * effectiveBearPe : null;
    const basePrice = (effectiveBasePe && effectiveBasePe > 0) ? baseProjEps * effectiveBasePe : null;
    const bullPrice = (effectiveBullPe && effectiveBullPe > 0) ? bullProjEps * effectiveBullPe : null;

    const bearCagr = (bearPrice && currentPrice > 0) ? (Math.pow(bearPrice / currentPrice, 1 / ddYears) - 1) * 100 : null;
    const baseCagr = (basePrice && currentPrice > 0) ? (Math.pow(basePrice / currentPrice, 1 / ddYears) - 1) * 100 : null;
    const bullCagr = (bullPrice && currentPrice > 0) ? (Math.pow(bullPrice / currentPrice, 1 / ddYears) - 1) * 100 : null;

    const hasDataDrivenData = !!(ddBaseEps > 0 && effectiveBasePe && effectiveBasePe > 0);
    const targetYear = new Date().getFullYear() + ddYears;

    const isHighGrowth = baseCagr !== null && baseCagr > 25;
    const confidenceFlags: string[] = [];
    // "raw" in the flag = whichever input actually exceeded the cap (5Y preferred, else 3Y)
    const cappedRawGrowth = rawGrowth5y ?? rawGrowth3y;
    if (growthWasCapped) {
        confidenceFlags.push(
            tierLabel
                ? `Base growth damped to ${baseCap}% (${tierLabel} scale cap; raw: ${fmtPctRaw(cappedRawGrowth)})`
                : `Growth capped at ${baseCap}% (raw: ${fmtPctRaw(cappedRawGrowth)})`
        );
    }
    if (peWasNormalized) confidenceFlags.push(`P/E mean-reverted (raw median: ${fmtPe(rawBasePe)} → ${fmtPe(effectiveBasePe)})`);
    if (isHighGrowth) confidenceFlags.push(`Base CAGR > 25% — high-growth projection`);
    if (fwdImplied !== null && fwdImplied > 50) confidenceFlags.push(`Forward implied growth ${fwdImplied.toFixed(0)}% — market expects extreme near-term growth`);
    const hasConfidenceWarning = confidenceFlags.length > 0;

    // ── Chart data ──
    const chartData = useMemo(() => {
        const activeYears = mode === 'manual' ? years : ddYears;
        const fiveYearsAgo = new Date();
        fiveYearsAgo.setFullYear(fiveYearsAgo.getFullYear() - 5);
        const cutoff = fiveYearsAgo.toISOString().slice(0, 10);

        const hist = priceHistory
            .filter(p => p.date >= cutoff)
            .map(p => ({
                date: p.date,
                timestamp: new Date(p.date).getTime(),
                historical: p.price,
                projection: null as number | null,
                bear: null as number | null,
                base: null as number | null,
                bull: null as number | null,
                projected: false,
            }));

        if (hist.length === 0 && currentPrice > 0) {
            const d = new Date().toISOString().slice(0, 10);
            hist.push({ date: d, timestamp: new Date(d).getTime(), historical: currentPrice, projection: null, bear: null, base: null, bull: null, projected: false });
        }

        if (hist.length > 0) {
            const bridgePrice = currentPrice > 0 ? currentPrice : hist[hist.length - 1]!.historical;
            hist[hist.length - 1]!.historical = bridgePrice;
            hist[hist.length - 1]!.projection = bridgePrice;
            if (mode === 'dataDriven') {
                hist[hist.length - 1]!.bear = bridgePrice;
                hist[hist.length - 1]!.base = bridgePrice;
                hist[hist.length - 1]!.bull = bridgePrice;
            }
        }

        const lastDate = hist.length > 0 ? hist[hist.length - 1]!.date : new Date().toISOString().slice(0, 10);
        const today = new Date(lastDate);
        const projPoints: typeof hist = [];

        for (let y = 1; y <= activeYears; y++) {
            const futureDate = new Date(today);
            futureDate.setFullYear(futureDate.getFullYear() + y);
            const label = futureDate.toISOString().slice(0, 10);

            if (mode === 'manual') {
                let priceAtYear: number | null;
                if (currentPe > 0 && baseEps > 0) {
                    const peAtYear = currentPe + (exitPe - currentPe) * (y / activeYears);
                    priceAtYear = baseEps * Math.pow(1 + epsGrowth / 100, y) * peAtYear;
                } else if (targetPrice !== null) {
                    priceAtYear = currentPrice + (targetPrice - currentPrice) * (y / activeYears);
                } else {
                    priceAtYear = null; // loss-making EPS — no meaningful projection
                }
                projPoints.push({ date: label, timestamp: futureDate.getTime(), historical: null as any, projection: priceAtYear, bear: null, base: null, bull: null, projected: true });
            } else {
                // Glide each scenario GEOMETRICALLY from the current price to
                // its horizon target: currentPrice × (target/currentPrice)^(y/N).
                // Composing year-1 forward EPS with today's trailing multiple
                // mixed valuation bases — for stocks where forward EPS is well
                // above TTM (AMD), the first projected point visibly jumped
                // above the last historical price. The geometric path is
                // continuous by construction: y→0 is exactly the current price
                // and y=N matches the table's target price.
                const glidePrice = (target: number | null): number | null => {
                    if (target === null || target <= 0) return null;
                    if (currentPrice > 0) {
                        return currentPrice * Math.pow(target / currentPrice, y / activeYears);
                    }
                    return target;
                };
                const bearP = glidePrice(bearPrice);
                const baseP = glidePrice(basePrice);
                const bullP = glidePrice(bullPrice);
                projPoints.push({ date: label, timestamp: futureDate.getTime(), historical: null as any, projection: null, bear: bearP, base: baseP, bull: bullP, projected: true });
            }
        }

        return [...hist, ...projPoints];
    }, [priceHistory, currentPrice, mode, years, ddYears, currentPe, baseEps, exitPe, epsGrowth, targetPrice, bearPrice, basePrice, bullPrice]);

    return {
        mode, setMode,
        epsGrowth, setEpsGrowth,
        exitPe, setExitPe: setExitPeTouched,
        years, setYears,
        ddYears, setDdYears,
        showMethodology, setShowMethodology,
        bearGrowth, setBearGrowth: setBearGrowthTouched,
        baseGrowth, setBaseGrowth: setBaseGrowthTouched,
        bullGrowth, setBullGrowth: setBullGrowthTouched,
        baseEps,
        projectedEps, targetPrice, manualCagr, isMarketBeating,
        bearProjEps, baseProjEps, bullProjEps,
        bearPrice, basePrice, bullPrice,
        bearCagr, baseCagr, bullCagr,
        hasDataDrivenData, targetYear,
        isNegativePe,
        effectiveBearPe, effectiveBasePe, effectiveBullPe,
        rawBearPe, rawBasePe, rawBullPe,
        rawGrowth3y, rawGrowth5y, fwdImplied, cappedRawGrowth, ddBaseIsForward,
        growthWasCapped, peWasNormalized, isHighGrowth,
        confidenceFlags, hasConfidenceWarning,
        chartData,
    };
}
