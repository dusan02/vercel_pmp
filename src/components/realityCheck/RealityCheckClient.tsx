'use client';

import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Info,
  Mail,
  Sliders,
} from 'lucide-react';
import {
  calculateDcfValuation,
  runFcffValuation,
  solveImpliedEnterpriseIrr,
  solveReverseDcf,
  type DcfAssumptions,
} from '@/lib/valuation/fcff';
import { buildRawValuationInputsFromSnapshot } from '@/lib/realityCheck/loader';
import {
  evaluateCapExCycleWarning,
  type RealityCheckLiveMarket,
  type RealityCheckSnapshot,
} from '@/lib/realityCheck/types';
import {
  trackRealityCheckChartExport,
  trackRealityCheckEmailSubmit,
  trackRealityCheckScenarioChange,
  type RealityCheckPresetType,
  type RealityCheckRequestType,
} from '@/lib/realityCheck/analytics';
import {
  copyShareCardPng,
  downloadShareCardPng,
  type ShareCardRenderData,
} from '@/lib/realityCheck/renderShareCardPng';

interface RealityCheckClientProps {
  snapshot: RealityCheckSnapshot;
  liveMarket: RealityCheckLiveMarket;
  allTickers: ReadonlyArray<{ symbol: string; companyName: string }>;
}

function fmtUsdCompact(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(0)}M`;
  return `${sign}$${abs.toFixed(0)}`;
}

function fmtPrice(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  return `$${v.toFixed(2)}`;
}

function fmtPct(v: number | null, signed = false): string {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  const s = (v * 100).toFixed(1);
  return signed && v > 0 ? `+${s}%` : `${s}%`;
}

export function RealityCheckClient({
  snapshot,
  liveMarket,
  allTickers,
}: RealityCheckClientProps) {
  const [activePreset, setActivePreset] = useState<RealityCheckPresetType>('base');
  const [sandbox, setSandbox] = useState<DcfAssumptions>(() => ({
    ...snapshot.defaultScenarios.base,
  }));
  const [showFormula, setShowFormula] = useState(false);

  // Export state
  const [exportStatus, setExportStatus] = useState<'idle' | 'downloading' | 'downloaded' | 'copied' | 'copy_unsupported' | 'error'>('idle');

  // Email capture state
  const [email, setEmail] = useState('');
  const [requestedTicker, setRequestedTicker] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submittingEmail, setSubmittingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Reset sandbox cleanly when navigating to a different ticker
  useEffect(() => {
    setActivePreset('base');
    setSandbox({ ...snapshot.defaultScenarios.base });
    setExportStatus('idle');
    setEmailResult(null);
  }, [snapshot.symbol, snapshot.defaultScenarios.base]);

  // Debounced GA4 tracking for sandbox adjustments (800ms)
  const scenarioTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleScenarioTrack = useCallback(
    (presetType: RealityCheckPresetType) => {
      if (scenarioTimerRef.current) clearTimeout(scenarioTimerRef.current);
      scenarioTimerRef.current = setTimeout(() => {
        trackRealityCheckScenarioChange({ ticker: snapshot.symbol, presetType });
      }, 800);
    },
    [snapshot.symbol],
  );
  useEffect(() => {
    return () => {
      if (scenarioTimerRef.current) clearTimeout(scenarioTimerRef.current);
    };
  }, []);

  // Baseline locked valuation (Bear / Base / Bull + Reverse DCF at Base WACC/g_term/N)
  const baseReport = useMemo(() => {
    const raw = buildRawValuationInputsFromSnapshot(snapshot, liveMarket);
    return runFcffValuation(raw, {
      reverseDcf: {
        wacc: snapshot.defaultScenarios.base.wacc,
        terminalGrowthRate: snapshot.defaultScenarios.base.terminalGrowthRate,
        projectionYears: snapshot.defaultScenarios.base.projectionYears,
      },
      scenarios: snapshot.defaultScenarios,
    });
  }, [snapshot, liveMarket]);

  // CapEx Cycle Warning (pure contextual layer; never alters FCFF math)
  const capExWarning = useMemo(
    () => evaluateCapExCycleWarning(snapshot.capEx, snapshot.da),
    [snapshot.capEx, snapshot.da],
  );

  // Live Sandbox calculations (0ms pure client-side using locked engine.ts)
  const sandboxDcf = useMemo(
    () =>
      calculateDcfValuation({
        fcff0: baseReport.fcff.fcff,
        assumptions: sandbox,
        totalDebt: baseReport.normalized.totalDebt,
        totalCashAndMarketableSecurities:
          baseReport.normalized.cash.totalCashAndMarketableSecurities,
        sharesOutstanding: baseReport.normalized.sharesOutstanding,
        currentSharePrice: liveMarket.currentSharePrice,
        currencyMatched: baseReport.normalized.currencyMatched,
      }),
    [baseReport, sandbox, liveMarket.currentSharePrice],
  );

  const sandboxIrr = useMemo(
    () =>
      solveImpliedEnterpriseIrr({
        fcff0: baseReport.fcff.fcff,
        marketEV: baseReport.enterpriseValue.enterpriseValue,
        fcffGrowthRate: sandbox.fcffGrowthRate,
        terminalGrowthRate: sandbox.terminalGrowthRate,
        projectionYears: sandbox.projectionYears,
        currencyMatched: baseReport.normalized.currencyMatched,
      }),
    [baseReport, sandbox],
  );

  const sandboxReverseDcf = useMemo(
    () =>
      solveReverseDcf({
        fcff0: baseReport.fcff.fcff,
        marketEV: baseReport.enterpriseValue.enterpriseValue,
        wacc: sandbox.wacc,
        terminalGrowthRate: sandbox.terminalGrowthRate,
        projectionYears: sandbox.projectionYears,
        currencyMatched: baseReport.normalized.currencyMatched,
      }),
    [baseReport, sandbox.wacc, sandbox.terminalGrowthRate, sandbox.projectionYears],
  );

  const applyPreset = (preset: 'bear' | 'base' | 'bull') => {
    setActivePreset(preset);
    setSandbox({ ...snapshot.defaultScenarios[preset] });
    scheduleScenarioTrack(preset);
  };

  const updateSandboxField = <K extends keyof DcfAssumptions>(
    field: K,
    value: DcfAssumptions[K],
  ) => {
    setActivePreset('custom');
    setSandbox((prev) => ({ ...prev, [field]: value }));
    scheduleScenarioTrack('custom');
  };

  // Visual Bear-Base-Bull range scale positioning
  const bearRes = baseReport.scenarios?.bear;
  const baseRes = baseReport.scenarios?.base;
  const bullRes = baseReport.scenarios?.bull;

  const scaleMetrics = useMemo(() => {
    const bear = bearRes?.impliedSharePrice ?? null;
    const base = baseRes?.impliedSharePrice ?? null;
    const bull = bullRes?.impliedSharePrice ?? null;
    const cur = liveMarket.currentSharePrice;

    if (bear === null || bull === null || !Number.isFinite(bear) || !Number.isFinite(bull) || bull <= bear) {
      return {
        basePct: 50,
        currentPct: 50,
        zone: 'in_range' as 'below_bear' | 'in_range' | 'above_bull',
      };
    }

    const span = bull - bear;
    const basePct =
      base !== null && Number.isFinite(base)
        ? Math.max(0, Math.min(100, ((base - bear) / span) * 100))
        : 50;

    if (cur > bull) {
      return { basePct, currentPct: 100, zone: 'above_bull' as const };
    }
    if (cur < bear) {
      return { basePct, currentPct: 0, zone: 'below_bear' as const };
    }
    return {
      basePct,
      currentPct: Math.max(0, Math.min(100, ((cur - bear) / span) * 100)),
      zone: 'in_range' as const,
    };
  }, [bearRes, baseRes, bullRes, liveMarket.currentSharePrice]);

  // Share Card Render Payload (2× Retina PNG)
  const shareCardData: ShareCardRenderData = useMemo(
    () => ({
      symbol: snapshot.symbol,
      companyName: snapshot.companyName,
      fiscalYear: snapshot.fiscalYear,
      periodEnd: snapshot.periodEnd,
      currentPrice: liveMarket.currentSharePrice,
      marketCap: liveMarket.marketCap,
      enterpriseValue: baseReport.enterpriseValue.enterpriseValue ?? 0,
      netDebt: baseReport.enterpriseValue.netDebt ?? 0,
      fcff: baseReport.fcff.fcff ?? 0,
      ebit: snapshot.ebit,
      taxRate: snapshot.taxRate,
      da: snapshot.da,
      capEx: snapshot.capEx,
      deltaNwc: snapshot.deltaNwc,
      reverseDcfGrowth: baseReport.reverseDcf?.impliedFcffGrowthRate ?? null,
      reverseDcfWacc: snapshot.defaultScenarios.base.wacc,
      reverseDcfTerminalGrowth: snapshot.defaultScenarios.base.terminalGrowthRate,
      reverseDcfYears: snapshot.defaultScenarios.base.projectionYears,
      capExToDaRatio: capExWarning.capExToDaRatio,
      capExWarningTriggered: capExWarning.triggered,
      scenarios: {
        bear: {
          price: bearRes?.impliedSharePrice ?? null,
          upside: bearRes?.upsideDownsidePct ?? null,
          irr: bearRes?.impliedEnterpriseIRR ?? null,
          growth: snapshot.defaultScenarios.bear.fcffGrowthRate,
          wacc: snapshot.defaultScenarios.bear.wacc,
        },
        base: {
          price: baseRes?.impliedSharePrice ?? null,
          upside: baseRes?.upsideDownsidePct ?? null,
          irr: baseRes?.impliedEnterpriseIRR ?? null,
          growth: snapshot.defaultScenarios.base.fcffGrowthRate,
          wacc: snapshot.defaultScenarios.base.wacc,
        },
        bull: {
          price: bullRes?.impliedSharePrice ?? null,
          upside: bullRes?.upsideDownsidePct ?? null,
          irr: bullRes?.impliedEnterpriseIRR ?? null,
          growth: snapshot.defaultScenarios.bull.fcffGrowthRate,
          wacc: snapshot.defaultScenarios.bull.wacc,
        },
      },
    }),
    [snapshot, liveMarket, baseReport, capExWarning, bearRes, baseRes, bullRes],
  );

  const handleDownloadPng = async () => {
    try {
      setExportStatus('downloading');
      await downloadShareCardPng(shareCardData);
      setExportStatus('downloaded');
      trackRealityCheckChartExport({ ticker: snapshot.symbol, exportAction: 'download_png' });
      setTimeout(() => setExportStatus('idle'), 2500);
    } catch {
      setExportStatus('error');
      setTimeout(() => setExportStatus('idle'), 3000);
    }
  };

  const handleCopyPng = async () => {
    try {
      const ok = await copyShareCardPng(shareCardData);
      if (!ok) {
        setExportStatus('copy_unsupported');
        setTimeout(() => setExportStatus('idle'), 3000);
        return;
      }
      setExportStatus('copied');
      trackRealityCheckChartExport({ ticker: snapshot.symbol, exportAction: 'copy_png' });
      setTimeout(() => setExportStatus('idle'), 2500);
    } catch {
      setExportStatus('error');
      setTimeout(() => setExportStatus('idle'), 3000);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingEmail(true);
    setEmailResult(null);

    try {
      const res = await fetch('/api/reality-check/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          requestedTicker: requestedTicker.trim() || undefined,
          currentTicker: snapshot.symbol,
          website: honeypot,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setEmailResult({
          ok: false,
          message: json.error || 'Could not process your request.',
        });
      } else {
        const reqType: RealityCheckRequestType = json.requestType ?? 'alert';
        trackRealityCheckEmailSubmit({
          ticker: snapshot.symbol,
          requestType: reqType,
        });
        setEmail('');
        setRequestedTicker('');
        setEmailResult({
          ok: true,
          message: 'Saved! We will notify you on material valuation shifts and new Quality Growth additions.',
        });
      }
    } catch {
      setEmailResult({ ok: false, message: 'Network error. Please try again.' });
    } finally {
      setSubmittingEmail(false);
    }
  };

  const waccInvalid = sandbox.wacc <= sandbox.terminalGrowthRate;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar + 15-Ticker Switcher (Isolated from main PMP navigation) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <Link
                href="/"
                className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white hover:text-blue-600 transition-colors"
              >
                PreMarket<span className="text-slate-500">Price</span>
              </Link>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Valuation Reality Check
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                FCFF / EV Engine
              </span>
            </div>

            {/* Compact mobile dropdown */}
            <div className="sm:hidden">
              <label htmlFor="rc-ticker-select" className="sr-only">
                Select ticker
              </label>
              <select
                id="rc-ticker-select"
                value={snapshot.symbol}
                onChange={(e) => {
                  window.location.href = `/reality-check/${e.target.value}`;
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm font-semibold"
              >
                {allTickers.map((t) => (
                  <option key={t.symbol} value={t.symbol}>
                    {t.symbol} — {t.companyName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Desktop / tablet 15-ticker horizontal selector */}
          <nav
            aria-label="Quality Growth ticker selector"
            className="hidden sm:flex items-center gap-1.5 overflow-x-auto pt-2.5 pb-0.5 no-scrollbar"
          >
            {allTickers.map((t) => {
              const active = t.symbol === snapshot.symbol;
              return (
                <Link
                  key={t.symbol}
                  href={`/reality-check/${t.symbol}`}
                  aria-current={active ? 'page' : undefined}
                  title={t.companyName}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400'
                  }`}
                >
                  {t.symbol}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* ═══ BLOCK A: Header & Investment Decision Layer ═══ */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-7 space-y-6">
          {/* Company Title + Live Market Snapshot */}
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {snapshot.symbol}
                </h1>
                <span className="text-lg sm:text-xl font-medium text-slate-500 dark:text-slate-400">
                  {snapshot.companyName}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>{snapshot.sector}</span>
                <span>·</span>
                <span>{snapshot.industry}</span>
                <span>·</span>
                <span className="font-mono">
                  FY{snapshot.fiscalYear} ended {snapshot.periodEnd} (SEC XBRL)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-baseline md:flex-col md:items-end gap-x-5 gap-y-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {fmtPrice(liveMarket.currentSharePrice)}
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  {liveMarket.priceSource === 'live_pmp_db' ? 'Live Price' : 'Snapshot'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span>MCap {fmtUsdCompact(liveMarket.marketCap)}</span>
                <span>·</span>
                <span>EV {fmtUsdCompact(baseReport.enterpriseValue.enterpriseValue)}</span>
                <span>·</span>
                <span>
                  {baseReport.enterpriseValue.isNetCash ? 'Net Cash ' : 'Net Debt '}
                  {fmtUsdCompact(
                    baseReport.enterpriseValue.netDebt !== null
                      ? Math.abs(baseReport.enterpriseValue.netDebt)
                      : null,
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Primary 1-sentence Reverse DCF Verdict */}
          <div className="rounded-xl bg-blue-50/90 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 px-4 sm:px-5 py-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 mb-1">
              Market-Implied Reverse DCF Verdict
            </div>
            <p className="text-base sm:text-lg text-slate-900 dark:text-white leading-snug">
              {baseReport.reverseDcf?.status === 'ok' &&
              baseReport.reverseDcf.impliedFcffGrowthRate !== null ? (
                <>
                  At{' '}
                  <span className="font-mono font-bold">
                    {fmtPrice(liveMarket.currentSharePrice)}
                  </span>
                  , the market prices in{' '}
                  <strong className="font-mono text-blue-700 dark:text-blue-300">
                    {(baseReport.reverseDcf.impliedFcffGrowthRate * 100).toFixed(1)}% annual FCFF
                    growth
                  </strong>{' '}
                  for the next {snapshot.defaultScenarios.base.projectionYears} years (at{' '}
                  {(snapshot.defaultScenarios.base.wacc * 100).toFixed(1)}% WACC,{' '}
                  {(snapshot.defaultScenarios.base.terminalGrowthRate * 100).toFixed(1)}% terminal
                  growth).
                </>
              ) : (
                <>
                  At{' '}
                  <span className="font-mono font-bold">
                    {fmtPrice(liveMarket.currentSharePrice)}
                  </span>
                  , the implied FCFF growth rate falls outside standard solver bounds [-50%, +150%].
                </>
              )}
            </p>
          </div>

          {/* Bear / Base / Bull Scenario Cards (STRICTLY NO BUY/HOLD/SELL labels) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(
              [
                {
                  key: 'bear' as const,
                  title: 'Bear Case',
                  res: bearRes,
                  assumptions: snapshot.defaultScenarios.bear,
                  ring: 'border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/15',
                  labelCls: 'text-rose-700 dark:text-rose-400',
                },
                {
                  key: 'base' as const,
                  title: 'Base Case',
                  res: baseRes,
                  assumptions: snapshot.defaultScenarios.base,
                  ring: 'border-blue-300 dark:border-blue-800 bg-slate-50/70 dark:bg-slate-800/40 ring-1 ring-blue-200/70 dark:ring-blue-900/40',
                  labelCls: 'text-blue-700 dark:text-blue-400',
                },
                {
                  key: 'bull' as const,
                  title: 'Bull Case',
                  res: bullRes,
                  assumptions: snapshot.defaultScenarios.bull,
                  ring: 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/15',
                  labelCls: 'text-emerald-700 dark:text-emerald-400',
                },
              ] as const
            ).map(({ key, title, res, assumptions, ring, labelCls }) => {
              const upside = res?.upsideDownsidePct ?? null;
              const upsideCls =
                upside === null
                  ? 'text-slate-500'
                  : upside >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400';
              return (
                <div
                  key={key}
                  className={`rounded-xl border p-4 sm:p-5 flex flex-col justify-between gap-3 ${ring}`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-extrabold uppercase tracking-wider ${labelCls}`}>
                        {title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {assumptions.projectionYears}Y · {(assumptions.fcffGrowthRate * 100).toFixed(0)}% g
                      </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2.5">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                        {fmtPrice(res?.impliedSharePrice ?? null)}
                      </span>
                      <span className={`text-sm font-bold font-mono tabular-nums ${upsideCls}`}>
                        {fmtPct(upside, true)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs">
                    <span
                      className="text-slate-600 dark:text-slate-400 inline-flex items-center gap-1"
                      title="Implied Enterprise IRR is the EV-level discount rate where PV(FCFF + TV) equals current Market EV. It is NOT Shareholder/Equity CAGR."
                    >
                      <span>Enterprise IRR</span>
                      <Info className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {fmtPct(res?.impliedEnterpriseIRR ?? null)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Visual Price Scale Bar (Bear 0% -> Bull 100%; pins at edge with explicit label when outside range) */}
          <div className="pt-1">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
              <div className="flex items-center gap-1.5">
                {scaleMetrics.zone === 'below_bear' && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                    ← Below Bear
                  </span>
                )}
                <span>Bear ({fmtPrice(bearRes?.impliedSharePrice ?? null)})</span>
              </div>

              <span className="font-mono text-slate-700 dark:text-slate-200">
                Current: {fmtPrice(liveMarket.currentSharePrice)}
              </span>

              <div className="flex items-center gap-1.5">
                <span>Bull ({fmtPrice(bullRes?.impliedSharePrice ?? null)})</span>
                {scaleMetrics.zone === 'above_bull' && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                    Above Bull →
                  </span>
                )}
              </div>
            </div>
            <div className="relative h-3 rounded-full bg-gradient-to-r from-rose-400 via-blue-500 to-emerald-500">
              {/* Base case subtle reference tick */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white/80 dark:bg-slate-900/80 -translate-x-1/2"
                style={{ left: `${scaleMetrics.basePct}%` }}
                title={`Base case: ${fmtPrice(baseRes?.impliedSharePrice ?? null)}`}
              />
              {/* Current price marker pin (clamped strictly to 0% for Below Bear, 100% for Above Bull) */}
              <div
                className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900 shadow-sm ${
                  scaleMetrics.zone === 'above_bull'
                    ? '-translate-x-full'
                    : scaleMetrics.zone === 'below_bear'
                      ? 'translate-x-0'
                      : '-translate-x-1/2'
                }`}
                style={{ left: `${scaleMetrics.currentPct}%` }}
                title={
                  scaleMetrics.zone === 'above_bull'
                    ? `Current price ${fmtPrice(liveMarket.currentSharePrice)} is above Bull case (${fmtPrice(bullRes?.impliedSharePrice ?? null)})`
                    : scaleMetrics.zone === 'below_bear'
                      ? `Current price ${fmtPrice(liveMarket.currentSharePrice)} is below Bear case (${fmtPrice(bearRes?.impliedSharePrice ?? null)})`
                      : `Current share price: ${fmtPrice(liveMarket.currentSharePrice)}`
                }
              />
            </div>
            {/* Transparent assumptions strip */}
            <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong className="text-slate-700 dark:text-slate-300">Assumptions:</strong>
              </span>
              <span>
                Bear {(snapshot.defaultScenarios.bear.fcffGrowthRate * 100).toFixed(0)}% g /{' '}
                {(snapshot.defaultScenarios.bear.wacc * 100).toFixed(1)}% WACC /{' '}
                {(snapshot.defaultScenarios.bear.terminalGrowthRate * 100).toFixed(1)}% term
              </span>
              <span>·</span>
              <span>
                Base {(snapshot.defaultScenarios.base.fcffGrowthRate * 100).toFixed(0)}% g /{' '}
                {(snapshot.defaultScenarios.base.wacc * 100).toFixed(1)}% WACC /{' '}
                {(snapshot.defaultScenarios.base.terminalGrowthRate * 100).toFixed(1)}% term
              </span>
              <span>·</span>
              <span>
                Bull {(snapshot.defaultScenarios.bull.fcffGrowthRate * 100).toFixed(0)}% g /{' '}
                {(snapshot.defaultScenarios.bull.wacc * 100).toFixed(1)}% WACC /{' '}
                {(snapshot.defaultScenarios.bull.terminalGrowthRate * 100).toFixed(1)}% term
              </span>
            </div>
          </div>
        </section>

        {/* ═══ BLOCK B: Conditional CapEx Cycle Warning Banner ═══ */}
        {capExWarning.triggered && (
          <section
            role="note"
            aria-label="CapEx Cycle Warning"
            className="rounded-2xl border border-amber-300 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/30 p-4 sm:p-5 flex items-start gap-3.5"
          >
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                {capExWarning.headline}
              </h2>
              <p className="text-xs sm:text-sm text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
                {capExWarning.explanation}
              </p>
            </div>
          </section>
        )}

        {/* ═══ BLOCK C: Interactive Sandbox (Client-side, 0ms latency) ═══ */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Interactive FCFF / EV Sandbox
              </h2>
              {activePreset === 'custom' && (
                <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                  Custom
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {(['bear', 'base', 'bull'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider border transition-colors ${
                    activePreset === p
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Sliders */}
            <div className="lg:col-span-6 space-y-5">
              {/* 1. FCFF Growth */}
              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <label htmlFor="rc-growth" className="font-semibold text-slate-700 dark:text-slate-300">
                    FCFF Growth Rate (Annual)
                  </label>
                  <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {(sandbox.fcffGrowthRate * 100).toFixed(1)}%
                  </span>
                </div>
                <input
                  id="rc-growth"
                  type="range"
                  min={-10}
                  max={45}
                  step={0.5}
                  value={Number((sandbox.fcffGrowthRate * 100).toFixed(1))}
                  onChange={(e) =>
                    updateSandboxField('fcffGrowthRate', Number(e.target.value) / 100)
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                  <span>-10%</span>
                  <span>+15%</span>
                  <span>+45%</span>
                </div>
              </div>

              {/* 2. WACC */}
              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <label htmlFor="rc-wacc" className="font-semibold text-slate-700 dark:text-slate-300">
                    WACC (Discount Rate)
                  </label>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {(sandbox.wacc * 100).toFixed(2)}%
                  </span>
                </div>
                <input
                  id="rc-wacc"
                  type="range"
                  min={5}
                  max={16}
                  step={0.25}
                  value={Number((sandbox.wacc * 100).toFixed(2))}
                  onChange={(e) => updateSandboxField('wacc', Number(e.target.value) / 100)}
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                  <span>5.0%</span>
                  <span>9.0%</span>
                  <span>16.0%</span>
                </div>
              </div>

              {/* 3. Terminal Growth */}
              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <label htmlFor="rc-term" className="font-semibold text-slate-700 dark:text-slate-300">
                    Terminal Growth Rate
                  </label>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {(sandbox.terminalGrowthRate * 100).toFixed(2)}%
                  </span>
                </div>
                <input
                  id="rc-term"
                  type="range"
                  min={1}
                  max={5}
                  step={0.25}
                  value={Number((sandbox.terminalGrowthRate * 100).toFixed(2))}
                  onChange={(e) =>
                    updateSandboxField('terminalGrowthRate', Number(e.target.value) / 100)
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                  <span>1.0%</span>
                  <span>3.0%</span>
                  <span>5.0%</span>
                </div>
              </div>

              {/* 4. Horizon Toggle */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Projection Horizon
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                  {([5, 10] as const).map((yrs) => (
                    <button
                      key={yrs}
                      type="button"
                      onClick={() => updateSandboxField('projectionYears', yrs)}
                      className={`px-3.5 py-1 rounded-md text-xs font-bold transition-colors ${
                        sandbox.projectionYears === yrs
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                      }`}
                    >
                      {yrs}Y
                    </button>
                  ))}
                </div>
              </div>

              {waccInvalid && (
                <div
                  role="alert"
                  className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
                >
                  WACC must be strictly greater than Terminal Growth Rate for Gordon Growth Terminal Value.
                </div>
              )}
            </div>

            {/* Live Sandbox Outputs */}
            <div className="lg:col-span-6 grid grid-cols-2 gap-3 content-start">
              <div className="col-span-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Implied Share Price
                  </div>
                  <div className="mt-1 text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                    {fmtPrice(sandboxDcf.impliedSharePrice)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    vs Current
                  </div>
                  <div
                    className={`mt-1 text-xl font-extrabold font-mono tabular-nums ${
                      sandboxDcf.upsideDownsidePct === null
                        ? 'text-slate-400'
                        : sandboxDcf.upsideDownsidePct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtPct(sandboxDcf.upsideDownsidePct, true)}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Implied EV
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums">
                  {fmtUsdCompact(sandboxDcf.impliedEV)}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Market EV: {fmtUsdCompact(baseReport.enterpriseValue.enterpriseValue)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Implied Equity Value
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums">
                  {fmtUsdCompact(sandboxDcf.impliedEquityValue)}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  TV share: {fmtPct(sandboxDcf.terminalValueShareOfEv)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Implied Enterprise IRR
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  {fmtPct(sandboxIrr.impliedEnterpriseIRR)}
                </div>
                <div className="text-[11px] text-slate-400">
                  EV-level discount rate (not equity CAGR)
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Market-Implied FCFF g
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums">
                  {fmtPct(sandboxReverseDcf.impliedFcffGrowthRate)}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  at {(sandbox.wacc * 100).toFixed(1)}% WACC, {sandbox.projectionYears}Y
                </div>
              </div>
            </div>
          </div>

          {/* 5-Year Historical Fundamentals Table (from SEC snapshot) */}
          {snapshot.history.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                5-Year SEC Fundamental Context (Annual)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-sans uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-3">Fiscal Year</th>
                      <th className="py-2 px-3 text-right">Revenue</th>
                      <th className="py-2 px-3 text-right">EBIT</th>
                      <th className="py-2 px-3 text-right">D&amp;A</th>
                      <th className="py-2 px-3 text-right">CapEx</th>
                      <th className="py-2 pl-3 text-right">CapEx / D&amp;A</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {snapshot.history.map((row) => {
                      const ratio =
                        row.capEx !== null && row.da !== null && row.da > 0
                          ? row.capEx / row.da
                          : null;
                      return (
                        <tr key={row.periodEnd}>
                          <td className="py-2 pr-3 font-sans font-semibold text-slate-700 dark:text-slate-300">
                            FY{row.fiscalYear}{' '}
                            <span className="text-[11px] font-normal text-slate-400">
                              ({row.periodEnd})
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">{fmtUsdCompact(row.revenue)}</td>
                          <td className="py-2 px-3 text-right">{fmtUsdCompact(row.ebit)}</td>
                          <td className="py-2 px-3 text-right">{fmtUsdCompact(row.da)}</td>
                          <td className="py-2 px-3 text-right">{fmtUsdCompact(row.capEx)}</td>
                          <td
                            className={`py-2 pl-3 text-right font-semibold ${
                              ratio !== null && ratio > 1.5
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {ratio !== null ? `${ratio.toFixed(2)}×` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Collapsible Show Formula & Inputs */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              aria-expanded={showFormula}
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              {showFormula ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span>Show Formula &amp; Inputs</span>
            </button>

            {showFormula && (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    FCFF Breakdown (FY{snapshot.fiscalYear})
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    FCFF = EBIT × (1 − T) + D&amp;A − CapEx − ΔNWC
                  </div>
                  <dl className="space-y-1.5 pt-1 font-mono tabular-nums">
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">EBIT</dt>
                      <dd>{fmtUsdCompact(snapshot.ebit)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">
                        Effective Tax Rate ({snapshot.taxRateSource})
                      </dt>
                      <dd>{(snapshot.taxRate * 100).toFixed(2)}%</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">NOPAT = EBIT × (1 − T)</dt>
                      <dd>{fmtUsdCompact(baseReport.fcff.nopat)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">+ D&amp;A</dt>
                      <dd>{fmtUsdCompact(snapshot.da)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">− CapEx (outflow magnitude)</dt>
                      <dd>{fmtUsdCompact(snapshot.capEx)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">− ΔNWC (NWC_t − NWC_t-1)</dt>
                      <dd>{fmtUsdCompact(snapshot.deltaNwc)}</dd>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                      <dt className="font-sans">= Base FCFF</dt>
                      <dd>{fmtUsdCompact(baseReport.fcff.fcff)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Enterprise Value &amp; Equity Bridge
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    EV = Market Cap + Total Debt − (Cash + Marketable Securities)
                  </div>
                  <dl className="space-y-1.5 pt-1 font-mono tabular-nums">
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">Market Cap ({liveMarket.priceSource})</dt>
                      <dd>{fmtUsdCompact(liveMarket.marketCap)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">+ Total Debt</dt>
                      <dd>{fmtUsdCompact(snapshot.totalDebt)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="font-sans text-slate-500">
                        − Cash &amp; Marketable Securities ({snapshot.cashBasis})
                      </dt>
                      <dd>{fmtUsdCompact(snapshot.totalCash)}</dd>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                      <dt className="font-sans">= Enterprise Value (EV)</dt>
                      <dd>{fmtUsdCompact(baseReport.enterpriseValue.enterpriseValue)}</dd>
                    </div>
                    <div className="flex justify-between pt-1">
                      <dt className="font-sans text-slate-500">Shares Outstanding</dt>
                      <dd>{(liveMarket.sharesOutstanding / 1e6).toFixed(2)}M</dd>
                    </div>
                  </dl>
                  <div className="pt-2 text-[11px] text-slate-400 leading-relaxed">
                    Provenance: {snapshot.provenance.ebitConcept} · {snapshot.provenance.daConcept} ·{' '}
                    {snapshot.provenance.capExConcept} · Shares: {snapshot.provenance.sharesSource}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ═══ BLOCK D: Exportable Share Card + 1-Click 2× PNG Export ═══ */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Shareable Reality Check Card
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Export as a crisp 2× Retina PNG (1600×900) formatted for X and Reddit.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPng}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 transition-colors"
              >
                {exportStatus === 'copied' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>Copied PNG</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy PNG</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={exportStatus === 'downloading'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors shadow-xs"
              >
                {exportStatus === 'downloaded' ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Downloaded</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Download PNG</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {exportStatus === 'copy_unsupported' && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Clipboard image copy is not supported in this browser — use Download PNG instead.
            </p>
          )}
          {exportStatus === 'error' && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              PNG export failed. Please try again.
            </p>
          )}

          {/* High-contrast preview of the export-card */}
          <div
            data-testid="export-card"
            className="rounded-xl border border-slate-200 bg-white text-slate-900 p-5 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-blue-600">
                  Quality Growth Valuation · Reality Check
                </div>
                <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-extrabold tracking-tight">{snapshot.symbol}</span>
                  <span className="text-sm text-slate-500">{snapshot.companyName}</span>
                  {capExWarning.triggered && capExWarning.capExToDaRatio !== null && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      CapEx Cycle {capExWarning.capExToDaRatio.toFixed(1)}× D&amp;A
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xl font-extrabold">{fmtPrice(liveMarket.currentSharePrice)}</div>
                <div className="text-[11px] text-slate-500">
                  EV {fmtUsdCompact(baseReport.enterpriseValue.enterpriseValue)} · FY{snapshot.fiscalYear}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs sm:text-sm text-slate-800">
              {baseReport.reverseDcf?.impliedFcffGrowthRate != null ? (
                <>
                  Market prices in{' '}
                  <strong className="font-mono text-blue-700">
                    {(baseReport.reverseDcf.impliedFcffGrowthRate * 100).toFixed(1)}% annual FCFF
                    growth
                  </strong>{' '}
                  over {snapshot.defaultScenarios.base.projectionYears}Y (at{' '}
                  {(snapshot.defaultScenarios.base.wacc * 100).toFixed(1)}% WACC,{' '}
                  {(snapshot.defaultScenarios.base.terminalGrowthRate * 100).toFixed(1)}% terminal).
                </>
              ) : (
                'Implied FCFF growth outside standard bounds.'
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {[
                { label: 'Bear', res: bearRes, tone: 'bg-rose-50 border-rose-200 text-rose-700' },
                { label: 'Base', res: baseRes, tone: 'bg-slate-50 border-blue-300 text-blue-700' },
                { label: 'Bull', res: bullRes, tone: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
              ].map((s) => (
                <div key={s.label} className={`rounded-lg border p-2.5 ${s.tone}`}>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider">{s.label}</div>
                  <div className="mt-1 text-base sm:text-lg font-extrabold font-mono text-slate-900">
                    {fmtPrice(s.res?.impliedSharePrice ?? null)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    Ent. IRR {fmtPct(s.res?.impliedEnterpriseIRR ?? null)}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
              <span className="font-mono">
                FCFF {fmtUsdCompact(baseReport.fcff.fcff)} · EBIT {fmtUsdCompact(snapshot.ebit)} ·
                CapEx {fmtUsdCompact(snapshot.capEx)} · D&amp;A {fmtUsdCompact(snapshot.da)}
              </span>
              <span className="font-bold text-slate-700">premarketprice.com</span>
            </div>
          </div>
        </section>

        {/* ═══ BLOCK E: Unobtrusive Email Capture ═══ */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Want an alert when valuation shifts, or want another Quality Growth ticker added?
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                No spam — only valuation shift alerts or a note when your requested company goes live.
              </p>

              <form
                onSubmit={handleEmailSubmit}
                className="mt-3.5 flex flex-col sm:flex-row gap-2.5"
              >
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  aria-label="Email address"
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="text"
                  value={requestedTicker}
                  onChange={(e) => setRequestedTicker(e.target.value.toUpperCase())}
                  placeholder="Ticker request (optional, e.g. ASML)"
                  aria-label="Requested ticker (optional)"
                  maxLength={10}
                  className="sm:w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm font-mono uppercase text-slate-900 dark:text-white placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {/* Anti-bot honeypot */}
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  className="hidden"
                  aria-hidden="true"
                />
                <button
                  type="submit"
                  disabled={submittingEmail}
                  className="px-4 py-2 rounded-lg text-sm font-bold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-60 transition-colors shrink-0"
                >
                  {submittingEmail ? 'Saving…' : 'Notify Me'}
                </button>
              </form>

              {emailResult && (
                <p
                  role="status"
                  className={`mt-2.5 text-xs font-medium ${
                    emailResult.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {emailResult.message}
                </p>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
