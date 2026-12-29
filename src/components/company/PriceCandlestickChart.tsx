'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { event as gaEvent } from '@/lib/ga';
import { useSession, signIn } from 'next-auth/react';
import { loadDrawings, saveDrawings, type Drawing, type DrawTool } from './chart/ChartDrawTools';
import { FairValueBreakdown, type FairValueMeta } from './chart/FairValueBreakdown';
import { useTickerNavMode } from '@/components/company/analysis/useTickerNavMode';
import type { SimilarTickers, TickerNav } from '@/lib/analysis/tickerNav';
import { FAIR_CFG, FAIR_METHOD_LABEL, formatFairDollar } from '@/lib/valuation/fairValue';
import {
  type Candle,
  type ChartEventBundle,
  type ChartPoint,
  type ChartStyle,
  type MetricField,
  type MetricDef,
  type MetricStats,
  type PeriodLabel,
  type IndKey,
  type ModeKey,
  METRIC_BY_KEY,
  PERIOD_LABELS,
  DEFAULT_INDS,
  IND_KEY,
  VIEW_KEY,
  TOOL_HINT,
  UP,
  DOWN,
  MA20,
  MA50,
  MA200,
  FAIR_COLOR,
  BM_LINE,
  weekKeyOf,
  fmtMetric,
  impliedPerShare,
  niceTicks,
  enrichCandles,
  attachDrawdown,
} from './chart/priceChartMath';
import {
  ChartNavArrow,
  SimilarChips,
  type PriceReadoutStripHandle,
} from './chart/PriceChartPrimitives';
import { PriceChartHeaderToolbar } from './chart/PriceChartToolbar';
import { PriceCandleCanvas } from './chart/PriceCandleCanvas';
import { MetricAreaCanvas } from './chart/MetricAreaCanvas';
import { exportInteractiveChartPng } from './chart/exportChartPng';

interface PriceCandlestickChartProps {
  ticker: string;
  companyName?: string | null;
  nav?: TickerNav | null;
  similar?: SimilarTickers | null;
  currentPrice?: number | null;
  currentChangePct?: number | null;
  changeLabel?: string;
  onCompareChange?: (label: string | null) => void;
  onModeChange?: (info: {
    mode: ModeKey;
    metricLabel: string;
    granularity: 'daily' | 'weekly';
    period: PeriodLabel;
    chartStyle?: ChartStyle;
    dualLabel?: string | null;
  }) => void;
  compactHeader?: boolean;
  headerTitle?: React.ReactNode;
}

export function PriceCandlestickChart({
  ticker,
  companyName,
  nav,
  similar,
  currentPrice,
  currentChangePct,
  changeLabel = 'day',
  onCompareChange,
  onModeChange,
  compactHeader = false,
  headerTitle,
}: PriceCandlestickChartProps) {
  const { mode: navMode, result: navRes } = useTickerNavMode(nav);
  const [allCandles, setAllCandles] = useState<Candle[] | null>(null);
  const [dailyCandles, setDailyCandles] = useState<Candle[] | null>(null);
  const [valStats, setValStats] = useState<Partial<Record<MetricField, MetricStats>>>({});
  const [evNetDebt, setEvNetDebt] = useState<number | null>(null);
  const [fwdPeNow, setFwdPeNow] = useState<number | null>(null);
  const [fwdPeAsOf, setFwdPeAsOf] = useState<string | null>(null);
  const [fairMeta, setFairMeta] = useState<FairValueMeta | null>(null);
  const [events, setEvents] = useState<ChartEventBundle | null>(null);
  const [fvInfoAnchor, setFvInfoAnchor] = useState<'top' | 'bottom' | null>(null);
  const toggleFvInfo = (anchor: 'top' | 'bottom') =>
    setFvInfoAnchor((cur) => (cur === anchor ? null : anchor));

  const [metric, setMetric] = useState<MetricField>('pe');
  const [mode, setMode] = useState<ModeKey>('price');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candles');
  const [useLog, setUseLog] = useState(false);
  const [dualOverlay, setDualOverlay] = useState<MetricField | null>(null);
  const [showDrawRail, setShowDrawRail] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<PeriodLabel>('5Y');
  const [inds, setInds] = useState<Set<IndKey>>(() => new Set(DEFAULT_INDS));
  const [openMenu, setOpenMenu] = useState<'metric' | 'fundamentals' | 'overlays' | 'compare' | 'draw' | 'tools' | null>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  useEffect(() => { setOpenMenu(null); }, [mode]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(IND_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      setInds(new Set(parsed.map((k) => (k === 'pefair' ? 'fair' : k)) as IndKey[]));
    } catch { /* ignore corrupt value */ }
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(VIEW_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { mode?: unknown; metric?: unknown; period?: unknown; chartStyle?: unknown; useLog?: unknown };
      if (v.mode === 'price' || v.mode === 'pe') setMode(v.mode);
      if (typeof v.metric === 'string' && v.metric in METRIC_BY_KEY) setMetric(v.metric as MetricField);
      if (typeof v.period === 'string' && (PERIOD_LABELS as string[]).includes(v.period)) setPeriod(v.period as PeriodLabel);
      if (v.chartStyle === 'candles' || v.chartStyle === 'area' || v.chartStyle === 'drawdown') setChartStyle(v.chartStyle);
      if (typeof v.useLog === 'boolean') setUseLog(v.useLog);
    } catch { /* ignore corrupt value */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify({ mode, metric, period, chartStyle, useLog })); } catch { /* private mode */ }
  }, [mode, metric, period, chartStyle, useLog]);

  const toggleInd = (k: IndKey) => {
    setInds((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      try { localStorage.setItem(IND_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
      return next;
    });
    gaEvent('chart_indicator', { ind: k, state: inds.has(k) ? 'off' : 'on', ticker });
  };

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    setFairMeta(null);
    setFvInfoAnchor(null);
    setEvents(null);
    fetch(`/api/analysis/${ticker}/candles`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((json) => {
        if (!mounted) return;
        setAllCandles(Array.isArray(json.candles) ? json.candles : []);
        setDailyCandles(Array.isArray(json.dailyCandles) ? json.dailyCandles : []);
        setValStats(json.valuationStats ?? (json.peStats ? { pe: json.peStats } : {}));
        setEvNetDebt(json.evNetDebt ?? null);
        setSectorEtf(json.sectorEtf ?? null);
        setSectorName(json.sector ?? null);
        setFwdPeNow(typeof json.fwdPeNow === 'number' && json.fwdPeNow > 0 ? json.fwdPeNow : null);
        setFwdPeAsOf(typeof json.fwdPeAsOf === 'string' ? json.fwdPeAsOf : null);
        setFairMeta(json.fairValue ?? null);
        if (json.events && (Array.isArray(json.events.earnings) || Array.isArray(json.events.insiders))) {
          setEvents({
            earnings: Array.isArray(json.events.earnings) ? json.events.earnings : [],
            insiders: Array.isArray(json.events.insiders) ? json.events.insiders : [],
          });
        }
      })
      .catch((err) => {
        if (!mounted) return;
        console.error('Failed to load candles:', err);
        setError('Could not load price chart.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, [ticker]);

  const spanYears = useMemo(() => {
    if (!allCandles || allCandles.length < 2) return 0;
    const sorted = [...allCandles].sort((a, b) => a.t - b.t);
    return (sorted[sorted.length - 1]!.t - sorted[0]!.t) / (365.25 * 24 * 60 * 60 * 1000);
  }, [allCandles]);

  const periodChoices = useMemo((): { label: PeriodLabel; years: number }[] => {
    const now = Date.now();
    const jan1 = new Date(new Date(now).getFullYear(), 0, 1).getTime();
    const ytdYears = (now - jan1) / (365.25 * 24 * 60 * 60 * 1000);
    const candidates: { label: PeriodLabel; years: number }[] = [
      { label: '3M', years: 0.25 },
      { label: '6M', years: 0.5 },
      { label: 'YTD', years: ytdYears },
      { label: '1Y', years: 1 },
      { label: '3Y', years: 3 },
      { label: '5Y', years: 5 },
    ];
    const eligible = candidates.filter(
      (p) =>
        (p.years < spanYears - 0.1 || (p.label === '5Y' && spanYears >= 4.5)) &&
        p.years > 0.08 &&
        (p.label !== 'YTD' || Math.abs(p.years - 1) > 0.12),
    );
    const fixed: { label: PeriodLabel; years: number }[] = [];
    for (const p of eligible) {
      const prev = fixed[fixed.length - 1];
      if (!prev || p.years - prev.years > 0.03) fixed.push(p);
    }
    return [...fixed, { label: 'All' as const, years: 99 }];
  }, [spanYears]);

  const activePeriod: PeriodLabel = periodChoices.some((p) => p.label === period) ? period : 'All';
  const peStats = valStats.pe ?? null;
  const activeMetric: MetricDef = METRIC_BY_KEY[metric];
  const metricStats = valStats[metric] ?? null;
  const dualDef: MetricDef | null = dualOverlay && valStats[dualOverlay] ? METRIC_BY_KEY[dualOverlay] : null;

  useEffect(() => {
    if (mode !== 'pe') return;
    const keys = Object.keys(valStats) as MetricField[];
    if (!loading && !keys.length) setMode('price');
    else if (!valStats[metric] && keys.length) setMetric(valStats.pe ? 'pe' : keys[0]!);
  }, [mode, metric, valStats, loading]);

  const enriched: ChartPoint[] = useMemo(() => enrichCandles(allCandles, 'weekly'), [allCandles]);
  const enrichedDaily: ChartPoint[] = useMemo(() => enrichCandles(dailyCandles, 'daily'), [dailyCandles]);

  const metricSeries: ChartPoint[] = useMemo(() => {
    if (!metricStats) return enriched;
    const f = activeMetric.field;
    const band: [number, number] = [metricStats.p25, metricStats.p75];
    return enriched.map((p) =>
      p[f] != null && (activeMetric.allowNegative || (p[f] as number) > 0)
        ? { ...p, band }
        : p,
    );
  }, [enriched, metricStats, activeMetric]);

  const periodCutoffMs = useMemo(() => {
    const years = periodChoices.find((p) => p.label === activePeriod)?.years ?? 99;
    return Date.now() - years * 365.25 * 24 * 60 * 60 * 1000;
  }, [periodChoices, activePeriod]);

  const [sectorEtf, setSectorEtf] = useState<string | null>(null);
  const [sectorName, setSectorName] = useState<string | null>(null);
  const [bmSym, setBmSym] = useState<string | null>(null);
  const [bmSeries, setBmSeries] = useState<{ sym: string; pts: { t: number; c: number }[] } | null>(null);
  const bmCache = useRef(new Map<string, { t: number; c: number }[]>());
  useEffect(() => setBmSym(null), [ticker]);
  useEffect(() => {
    if (!bmSym) { setBmSeries(null); return; }
    const hit = bmCache.current.get(bmSym);
    if (hit) { setBmSeries({ sym: bmSym, pts: hit }); return; }
    let live = true;
    fetch(`/api/indices/weekly?symbol=${encodeURIComponent(bmSym)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        const pts: { t: number; c: number }[] = Array.isArray(j?.points) ? j.points : [];
        bmCache.current.set(bmSym, pts);
        if (live) setBmSeries({ sym: bmSym, pts });
      })
      .catch(() => { if (live) setBmSeries({ sym: bmSym, pts: [] }); });
    return () => { live = false; };
  }, [bmSym]);

  const benchmarkChoices = useMemo(() => {
    const out = [
      { sym: 'SPY', label: 'SPY', title: 'S&P 500 (ETF proxy)' },
      { sym: 'QQQ', label: 'QQQ', title: 'Nasdaq 100 (ETF proxy)' },
    ];
    if (sectorEtf && !out.some((o) => o.sym === sectorEtf)) {
      out.push({ sym: sectorEtf, label: sectorEtf, title: `${sectorName ?? 'Sector'} sector (ETF proxy)` });
    }
    return out;
  }, [sectorEtf, sectorName]);

  const peerCompareChoices = useMemo(() => {
    const seen = new Set<string>([ticker.toUpperCase(), ...benchmarkChoices.map((b) => b.sym)]);
    const out: { sym: string; label: string }[] = [];
    const lists = [similar?.industry ?? [], similar?.sector ?? [], similar?.market_cap ?? []];
    for (const list of lists) {
      for (const item of list) {
        const s = item.symbol.toUpperCase();
        if (!seen.has(s)) {
          seen.add(s);
          out.push({ sym: s, label: s });
          if (out.length >= 4) return out;
        }
      }
    }
    return out;
  }, [similar, ticker, benchmarkChoices]);

  const bmLabel = benchmarkChoices.find((b) => b.sym === bmSym)?.label ?? bmSym ?? '';
  const bmActive = bmSym != null && bmSeries?.sym === bmSym && bmSeries.pts.length > 0;

  const useDaily =
    mode === 'price' &&
    !bmActive &&
    !dualDef &&
    (activePeriod === '3M' || activePeriod === '6M' || activePeriod === 'YTD' || activePeriod === '1Y') &&
    enrichedDaily.length > 0;

  useEffect(() => {
    onCompareChange?.(bmActive ? bmLabel : null);
  }, [bmActive, bmLabel, onCompareChange]);

  useEffect(() => {
    onModeChange?.({
      mode,
      metricLabel: activeMetric.label,
      granularity: useDaily ? 'daily' : 'weekly',
      period: activePeriod,
      chartStyle,
      dualLabel: dualDef?.label ?? null,
    });
  }, [mode, activeMetric.label, useDaily, activePeriod, chartStyle, dualDef, onModeChange]);

  const bmByWeek = useMemo(() => {
    const m = new Map<number, number>();
    if (bmActive && bmSeries) for (const p of bmSeries.pts) m.set(weekKeyOf(p.t), p.c);
    return m;
  }, [bmSeries, bmActive]);

  const data: ChartPoint[] = useMemo(() => {
    const source = useDaily ? enrichedDaily : enriched;
    let w = source.filter((p) => p.t >= periodCutoffMs);
    if (!w.length) return w;

    if (chartStyle === 'drawdown' && !bmActive) {
      w = attachDrawdown(w);
    }

    if (dualDef && !bmActive && chartStyle !== 'drawdown') {
      const f = dualDef.field;
      w = w.map((p) => {
        const raw = p[f];
        const valid = raw != null && Number.isFinite(raw) && (dualDef.allowNegative || (raw as number) > 0);
        return { ...p, dualVal: valid ? (raw as number) : null };
      });
    }

    if (!bmByWeek.size) return w;
    const firstC = w[0]!.c;
    let bmFirst: number | null = null;
    for (const p of w) {
      const b = bmByWeek.get(weekKeyOf(p.t));
      if (b != null && b > 0) { bmFirst = b; break; }
    }
    if (bmFirst == null || bmFirst <= 0 || firstC <= 0) return w;
    return w.map((p) => {
      const b = bmByWeek.get(weekKeyOf(p.t));
      const chg = (p.c / firstC - 1) * 100;
      const bmp = b != null ? (b / bmFirst - 1) * 100 : null;
      const above = bmp != null ? chg >= bmp : null;
      return {
        ...p,
        bm: b ?? null,
        chgPct: chg,
        bmPct: bmp,
        chgUp: above === true ? chg : null,
        chgDn: above === false ? chg : null,
        bandG: above === true ? [bmp!, chg] : null,
        bandR: above === false ? [bmp!, chg] : null,
      };
    });
  }, [enriched, enrichedDaily, useDaily, periodCutoffMs, bmByWeek, bmActive, chartStyle, dualDef]);

  const [peBrush, setPeBrush] = useState<{ startIndex: number; endIndex: number } | null>(null);
  const [peEpoch, setPeEpoch] = useState(0);
  useEffect(() => setPeBrush(null), [activePeriod, ticker]);

  const [drawTool, setDrawTool] = useState<DrawTool>(null);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [drawDirty, setDrawDirty] = useState(false);
  const [drawSave, setDrawSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const { data: session } = useSession();
  const loggedIn = !!session?.user;

  useEffect(() => {
    const loaded = loadDrawings(ticker);
    setDrawings(loaded);
    if (loaded.length > 0) setShowDrawRail(true);
    setDrawTool(null);
    setDrawDirty(false);
  }, [ticker]);

  useEffect(() => {
    if (!loggedIn) return;
    let live = true;
    fetch(`/api/user/drawings?ticker=${encodeURIComponent(ticker)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!live || !j || !Array.isArray(j.drawings)) return;
        const remote = j.drawings as Drawing[];
        const local = loadDrawings(ticker);
        if (remote.length > 0) {
          setDrawings(remote);
          saveDrawings(ticker, remote);
          setShowDrawRail(true);
          setDrawDirty(false);
        } else if (local.length > 0) {
          setDrawDirty(true);
        }
      })
      .catch(() => {});
    return () => { live = false; };
  }, [ticker, loggedIn]);

  const commitDrawings = (next: Drawing[]) => {
    setDrawings(next);
    saveDrawings(ticker, next);
    setDrawDirty(true);
    setDrawSave('idle');
  };
  const addDrawing = (d: Drawing) => { commitDrawings([...drawings, d]); setDrawTool(null); };
  const updateDrawing = (idx: number, d: Drawing) => { commitDrawings(drawings.map((cur, i) => (i === idx ? d : cur))); };
  const removeDrawing = (idx: number) => { commitDrawings(drawings.filter((_, i) => i !== idx)); };
  const clearDrawings = () => { commitDrawings([]); };
  const saveToAccount = async () => {
    if (!loggedIn) { void signIn(); return; }
    setDrawSave('saving');
    try {
      const r = await fetch('/api/user/drawings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, drawings }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setDrawDirty(false);
      setDrawSave('saved');
      gaEvent('chart_draw_save', { ticker, count: drawings.length });
    } catch {
      setDrawSave('error');
    }
  };
  useEffect(() => {
    if (!drawTool) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawTool(null); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [drawTool]);
  const drawActive = mode === 'price' && !bmActive && chartStyle !== 'drawdown' && drawTool != null;

  const readoutRef = useRef<PriceReadoutStripHandle | null>(null);
  const [fading, setFading] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reduceMotion = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const animatedSet = (fn: () => void) => {
    if (reduceMotion) { fn(); return; }
    setFading(true);
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    fadeTimer.current = setTimeout(() => { fn(); setFading(false); }, 120);
  };
  useEffect(() => () => { if (fadeTimer.current) clearTimeout(fadeTimer.current); }, []);

  const pePeriodStart = useMemo(() => {
    const i = enriched.findIndex((p) => p.t >= periodCutoffMs);
    return i < 0 ? 0 : i;
  }, [enriched, periodCutoffMs]);

  const peWindow = useMemo(() => {
    const n = enriched.length;
    if (!n) return { startIndex: 0, endIndex: 0 };
    if (peBrush) {
      const s = Math.max(0, Math.min(peBrush.startIndex, n - 1));
      const e = Math.max(s, Math.min(peBrush.endIndex, n - 1));
      return { startIndex: s, endIndex: e };
    }
    return { startIndex: pePeriodStart, endIndex: n - 1 };
  }, [enriched, peBrush, pePeriodStart]);

  const peVisible = useMemo(
    () => metricSeries.slice(peWindow.startIndex, peWindow.endIndex + 1),
    [metricSeries, peWindow],
  );

  const peUseDayTicks = useMemo(() => {
    if (peVisible.length < 2) return false;
    const spanMs = peVisible[peVisible.length - 1]!.t - peVisible[0]!.t;
    return spanMs <= 210 * 24 * 60 * 60 * 1000;
  }, [peVisible]);

  const hiLo52 = useMemo(() => {
    if (!allCandles?.length) return null;
    const last52 = [...allCandles].sort((a, b) => a.t - b.t).slice(-52);
    let hi = -Infinity, lo = Infinity;
    for (const c of last52) { if (c.h > hi) hi = c.h; if (c.l < lo) lo = c.l; }
    return Number.isFinite(hi) ? { hi, lo } : null;
  }, [allCandles]);

  const maxVolume = useMemo(() => Math.max(...data.map((pt) => pt.v || 0), 1), [data]);

  const peDomain = useMemo((): [number, number] => {
    if (!peVisible.length || !metricStats) return [0, 1];
    const f = activeMetric.field;
    const vals = peVisible
      .map((d) => d[f])
      .filter((v): v is number => v != null && Number.isFinite(v) && (activeMetric.allowNegative || v > 0))
      .sort((a, b) => a - b);
    if (!vals.length) return [0, 1];
    const q95 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))]!;
    const q05 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.05))]!;
    if (activeMetric.category === 'fundamental') {
      const minV = vals[0]!;
      const maxV = vals[vals.length - 1]!;
      const span = Math.max(maxV - minV, 0.04);
      const pad = span * 0.16;
      const rawLo = minV >= 0 ? Math.max(0, minV - pad) : minV - pad;
      const rawHi = Math.max(maxV + pad, metricStats.p75 + pad * 0.5);
      const lo = Math.floor(rawLo * 100) / 100;
      const hi = Math.ceil(rawHi * 100) / 100;
      return [lo, Math.max(hi, lo + 0.01)];
    }
    const lo = Math.min(0, q05 * 1.15);
    let hi = Math.max(q95 * 1.08, metricStats.p75 * 1.6);
    if (metric === 'peFwd' && fwdPeNow != null) hi = Math.max(hi, fwdPeNow * 1.06);
    const round = activeMetric.unit === '%' ? (v: number) => Math.ceil(v * 200) / 200 : Math.ceil;
    return [round(lo), Math.max(round(hi), lo + 0.001)];
  }, [peVisible, metricStats, activeMetric, metric, fwdPeNow]);

  const peHeadline = useMemo(() => {
    if (!enriched.length) return null;
    const f = activeMetric.field;
    const last = enriched[enriched.length - 1]!;
    const lastVal = [...enriched].reverse().find(
      (p) => p[f] != null && (activeMetric.allowNegative || (p[f] as number) > 0),
    );
    const lastV = lastVal?.[f] ?? null;
    let live = lastV != null && lastV > 0 ? lastV : (activeMetric.allowNegative ? lastV : null);
    if (activeMetric.category === 'valuation' && currentPrice != null && lastVal && lastV != null && lastVal.c > 0) {
      if (metric === 'fcfYield') {
        live = lastV * (lastVal.c / currentPrice);
      } else if (metric === 'evEbit' && lastVal.mcap != null && evNetDebt != null) {
        const ebitTTM = (lastVal.mcap + evNetDebt) / lastV;
        const shares = lastVal.mcap / lastVal.c;
        live = ebitTTM > 0 ? (currentPrice * shares + evNetDebt) / ebitTTM : null;
      } else if (metric !== 'evEbit') {
        live = lastV * (currentPrice / lastVal.c);
      }
    }
    const headlineIsConsensus = metric === 'peFwd' && fwdPeNow != null;
    if (headlineIsConsensus) live = fwdPeNow;
    const firstVis = peVisible.find(
      (p) => p[f] != null && (activeMetric.allowNegative || (p[f] as number) > 0),
    );
    const base = firstVis?.[f] ?? null;
    const chgPct = live != null && base != null && base !== 0 ? (live / base - 1) * 100 : null;
    const premVsMedian =
      live != null && metricStats?.median != null && metricStats.median !== 0
        ? ((live - metricStats.median) / Math.abs(metricStats.median)) * 100
        : null;
    const last52 = enriched
      .slice(-52)
      .map((p) => p[f])
      .filter((v): v is number => v != null && Number.isFinite(v) && (activeMetric.allowNegative || v > 0));
    const avg1y = last52.length ? last52.reduce((a, b) => a + b, 0) / last52.length : null;
    const price = currentPrice ?? last.c;
    const perShare = lastVal ? impliedPerShare(lastVal, f) : null;
    return {
      peLive: live,
      chgPct,
      premVsMedian,
      eps: last.eps ?? null,
      avg1y,
      price,
      date: last.date,
      perShare,
      isConsensus: headlineIsConsensus,
      lastRealized: lastV,
    };
  }, [enriched, peVisible, currentPrice, metric, activeMetric, evNetDebt, metricStats, fwdPeNow]);

  const { fairPremium, liveFairGated } = useMemo(() => {
    if (!inds.has('fair') || !data.length) return { fairPremium: null, liveFairGated: false };
    const tail = data[data.length - 1]!;
    const hasRatios = tail.pe != null || tail.ps != null || tail.fcfYield != null || tail.fv != null;
    const anchorIdx = !hasRatios && data.length >= 2 ? data.length - 2 : data.length - 1;
    const last = data[anchorIdx]!;
    if (last.fv == null || last.fv <= 0) return { fairPremium: null, liveFairGated: false };
    const px = currentPrice ?? last.c;
    if (!(px > 0)) return { fairPremium: null, liveFairGated: false };
    const ratio = last.fv / px;
    if (ratio > FAIR_CFG.gate || ratio < FAIR_CFG.gateLow) {
      return { fairPremium: null, liveFairGated: true };
    }
    const undervalPct = ((last.fv - px) / last.fv) * 100;
    return {
      fairPremium: {
        fair: last.fv,
        bear: last.fvBear ?? null,
        bull: last.fvBull ?? null,
        method: last.fvMethod ?? fairMeta?.method ?? null,
        undervalPct,
      },
      liveFairGated: false,
    };
  }, [data, inds, currentPrice, fairMeta]);

  const { yDomain, yTicks, volFrac } = useMemo(() => {
    if (!data.length) return { yDomain: [0, 1] as [number, number], yTicks: [] as number[], volFrac: 0.16 };
    if (bmActive) {
      let mn = Infinity, mx = -Infinity;
      for (const d of data) {
        for (const v of [d.chgPct, d.bmPct]) {
          if (v != null && Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; }
        }
      }
      if (!Number.isFinite(mn)) return { yDomain: [0, 1] as [number, number], yTicks: [] as number[], volFrac: 0 };
      const pad = (mx - mn) * 0.08 || 2;
      const dom: [number, number] = [Math.floor((mn - pad) / 5) * 5, Math.ceil((mx + pad) / 5) * 5];
      return { yDomain: dom, yTicks: niceTicks(dom[0], dom[1], 5), volFrac: 0 };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const d of data) {
      if (d.l < min) min = d.l;
      if (d.h > max) max = d.h;
      if (inds.has('ma20') && d.sma20 != null) { if (d.sma20 < min) min = d.sma20; if (d.sma20 > max) max = d.sma20; }
      if (inds.has('ma50') && d.sma50 != null) { if (d.sma50 < min) min = d.sma50; if (d.sma50 > max) max = d.sma50; }
      if (inds.has('ma200') && d.sma200 != null) { if (d.sma200 < min) min = d.sma200; if (d.sma200 > max) max = d.sma200; }
      if (inds.has('fair') && d.fv != null) { if (d.fv < min) min = d.fv; if (d.fv > max) max = d.fv; }
      if (inds.has('bb')) {
        if (d.bbUp != null && d.bbUp > max) max = d.bbUp;
        if (d.bbLo != null && d.bbLo < min) min = d.bbLo;
      }
    }
    if (inds.has('w52') && hiLo52) {
      if (hiLo52.lo < min) min = hiLo52.lo;
      if (hiLo52.hi > max) max = hiLo52.hi;
    }
    const span = max - min || 1;
    const pad = span * 0.06;
    const hi = max + pad;
    const lo = Math.max(0.01, min - pad);
    const domMin = useLog ? Math.max(0.01, min * 0.94) : Math.max(0, (lo - 0.16 * hi) / 0.84);
    const volFracVal = useLog ? 0 : Math.max(0, Math.min(0.4, (lo - domMin) / (hi - domMin)));
    const rawTicks = niceTicks(lo, hi, 5);
    const domSpan = hi - domMin || 1;
    const headline = currentPrice ?? data[data.length - 1]?.c ?? null;
    const filteredTicks = headline != null
      ? rawTicks.filter((t) => Math.abs(t - headline) / domSpan > 0.065)
      : rawTicks;
    return { yDomain: [domMin, hi] as [number, number], yTicks: filteredTicks, volFrac: volFracVal };
  }, [data, inds, hiLo52, bmActive, currentPrice, useLog]);

  const peYTicks = useMemo(() => niceTicks(peDomain[0], peDomain[1], 5), [peDomain]);

  const bmDelta = useMemo(() => {
    if (!bmActive || !data.length) return null;
    const last = [...data].reverse().find((d) => d.bmPct != null && d.chgPct != null);
    if (!last) return null;
    return { ticker: last.chgPct!, bm: last.bmPct!, label: bmLabel };
  }, [data, bmActive, bmLabel]);

  const cmpEndIdx = useMemo(() => {
    if (!bmActive || !data.length) return { tk: -1, bm: -1 };
    let tk = -1, bm = -1;
    for (let i = data.length - 1; i >= 0; i--) {
      if (tk < 0 && data[i]!.chgPct != null) tk = i;
      if (bm < 0 && data[i]!.bmPct != null) bm = i;
      if (tk >= 0 && bm >= 0) break;
    }
    return { tk, bm };
  }, [data, bmActive]);

  const maDistances = useMemo(() => {
    const last = data[data.length - 1];
    if (!last) return null;
    const px = currentPrice ?? last.c;
    const out: { label: string; pct: number; color: string }[] = [];
    if (inds.has('ma20') && last.sma20) out.push({ label: '20W', pct: ((px - last.sma20) / last.sma20) * 100, color: MA20 });
    if (inds.has('ma50') && last.sma50) out.push({ label: '50W', pct: ((px - last.sma50) / last.sma50) * 100, color: MA50 });
    if (inds.has('ma200') && last.sma200) out.push({ label: '200D', pct: ((px - last.sma200) / last.sma200) * 100, color: MA200 });
    return out.length ? out : null;
  }, [data, inds, currentPrice]);

  const stats = useMemo(() => {
    if (!data.length) return null;
    const first = data[0]!;
    const last = data[data.length - 1]!;
    const change = last.c - first.o;
    const periodChangePct = first.o > 0 ? (change / first.o) * 100 : 0;
    const headline = currentPrice ?? last.c;
    const changePct = currentChangePct ?? periodChangePct;
    return { last: last.c, date: last.date, headline, changePct, up: changePct >= 0 };
  }, [data, currentPrice, currentChangePct]);

  const renderFvBreakdown = (slot: 'top' | 'bottom') => {
    if (mode !== 'price' || bmActive || chartStyle === 'drawdown' || !inds.has('fair') || fvInfoAnchor !== slot || (!fairPremium && !fairMeta)) {
      return null;
    }
    const panel = (
      <FairValueBreakdown
        meta={fairMeta}
        fair={fairPremium?.fair ?? null}
        bear={fairPremium?.bear ?? null}
        bull={fairPremium?.bull ?? null}
        liveGated={liveFairGated}
        onClose={() => setFvInfoAnchor(null)}
      />
    );
    return slot === 'bottom' ? <div className="mt-2.5">{panel}</div> : panel;
  };

  const handleExportPng = () => {
    const title = mode === 'pe'
      ? `${activeMetric.label} History (${activePeriod})`
      : bmActive
        ? `vs ${bmLabel} (${activePeriod})`
        : chartStyle === 'drawdown'
          ? `Drawdown from Peak (${activePeriod})`
          : dualDef
            ? `Price + ${dualDef.label} (${activePeriod})`
            : `Price History (${activePeriod})`;
    const sub = mode === 'pe' && peHeadline?.peLive != null
      ? `${activeMetric.label}: ${fmtMetric(peHeadline.peLive, activeMetric.unit)}${metricStats ? ` · Median: ${fmtMetric(metricStats.median, activeMetric.unit)}` : ''}`
      : stats
        ? `Price: $${stats.headline.toFixed(2)} (${stats.changePct >= 0 ? '+' : ''}${stats.changePct.toFixed(2)}%)`
        : '';
    exportInteractiveChartPng(chartContainerRef.current, title, sub, ticker);
    gaEvent('chart_export_png', { ticker, mode, metric });
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-72">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500" />
      </div>
    );
  }

  if (error || !data.length) {
    return (
      <div className="text-sm text-gray-500 dark:text-gray-500 italic py-12 text-center">
        {error ?? 'No price history available for this ticker.'}
      </div>
    );
  }

  return (
    <div
      ref={chartContainerRef}
      className={
        fullscreen
          ? 'fixed inset-0 z-50 bg-white dark:bg-gray-900 p-4 sm:p-6 overflow-y-auto flex flex-col'
          : 'min-w-0'
      }
    >
      {!compactHeader && (
        <div className="flex items-center gap-0.5 mb-2 -mt-1 min-w-0">
          {navRes && (
            <ChartNavArrow direction="previous" neighbor={navRes.prev} navMode={navMode} fromTicker={ticker} />
          )}
          <div className="flex items-baseline gap-2 min-w-0 flex-1 px-1">
            <span className="text-sm font-bold text-gray-900 dark:text-white tracking-tight shrink-0">{ticker}</span>
            {companyName && (
              <span className="text-xs text-gray-500 dark:text-gray-400 truncate">{companyName}</span>
            )}
          </div>
          {navRes && (
            <ChartNavArrow direction="next" neighbor={navRes.next} navMode={navMode} fromTicker={ticker} />
          )}
        </div>
      )}

      <PriceChartHeaderToolbar
        ticker={ticker}
        compactHeader={compactHeader}
        headerTitle={headerTitle}
        mode={mode}
        metric={metric}
        activeMetric={activeMetric}
        valStats={valStats}
        peHeadline={peHeadline}
        fwdPeAsOf={fwdPeAsOf}
        stats={stats}
        currentPrice={currentPrice}
        currentChangePct={currentChangePct}
        changeLabel={changeLabel}
        activePeriod={activePeriod}
        periodChoices={periodChoices}
        bmActive={bmActive}
        bmSym={bmSym}
        bmLabel={bmLabel}
        benchmarkChoices={benchmarkChoices}
        peerCompareChoices={peerCompareChoices}
        inds={inds}
        chartStyle={chartStyle}
        setChartStyle={setChartStyle}
        useLog={useLog}
        setUseLog={setUseLog}
        dualOverlay={dualOverlay}
        setDualOverlay={setDualOverlay}
        showDrawRail={showDrawRail}
        setShowDrawRail={setShowDrawRail}
        fullscreen={fullscreen}
        setFullscreen={setFullscreen}
        onExportPng={handleExportPng}
        openMenu={openMenu}
        setOpenMenu={setOpenMenu}
        menuWrapRef={menuWrapRef}
        drawTool={drawTool}
        setDrawTool={setDrawTool}
        drawingsCount={drawings.length}
        drawDirty={drawDirty}
        drawSave={drawSave}
        loggedIn={loggedIn}
        saveToAccount={saveToAccount}
        fairPremium={fairPremium}
        fvInfoAnchor={fvInfoAnchor}
        toggleFvInfo={toggleFvInfo}
        animatedSet={animatedSet}
        setMode={setMode}
        setMetric={setMetric}
        setPeriod={setPeriod}
        setPeBrush={setPeBrush}
        setPeEpoch={setPeEpoch}
        setBmSym={setBmSym}
        toggleInd={toggleInd}
      />

      {renderFvBreakdown('top')}

      <div className={`pmp-chart-swap relative${fading ? ' pmp-fading' : ''}`}>
        {mode === 'pe' && metricStats ? (
          <MetricAreaCanvas
            ticker={ticker}
            metric={metric}
            activeMetric={activeMetric}
            metricStats={metricStats}
            metricSeries={metricSeries}
            peEpoch={peEpoch}
            peDomain={peDomain}
            peYTicks={peYTicks}
            pePeriodStart={pePeriodStart}
            peUseDayTicks={peUseDayTicks}
            peHeadline={peHeadline}
            fwdPeNow={fwdPeNow}
            fwdPeAsOf={fwdPeAsOf}
            narrow={narrow}
            fullscreen={fullscreen}
            reduceMotion={reduceMotion}
            onBrushChange={setPeBrush}
          />
        ) : (
          <PriceCandleCanvas
            ticker={ticker}
            data={data}
            stats={stats}
            activePeriod={activePeriod}
            useDaily={useDaily}
            chartStyle={chartStyle}
            useLog={useLog}
            bmActive={bmActive}
            bmLabel={bmLabel}
            cmpEndIdx={cmpEndIdx}
            inds={inds}
            medianPe={peStats?.median ?? null}
            hiLo52={hiLo52}
            dualDef={dualDef}
            events={events}
            yDomain={yDomain}
            yTicks={yTicks}
            volFrac={volFrac}
            maxVolume={maxVolume}
            narrow={narrow}
            compactHeader={compactHeader}
            fullscreen={fullscreen}
            showDrawRail={showDrawRail}
            drawTool={drawTool}
            setDrawTool={setDrawTool}
            drawings={drawings}
            addDrawing={addDrawing}
            updateDrawing={updateDrawing}
            deleteDrawing={removeDrawing}
            clearDrawings={clearDrawings}
            readoutRef={readoutRef}
            onOpenPe={
              Object.keys(valStats).length > 0
                ? () => animatedSet(() => { setMode('pe'); gaEvent('chart_mode', { mode: 'valuation', ticker }); })
                : undefined
            }
          />
        )}
      </div>

      {drawActive && drawTool && (
        <div className="mt-1 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
          {TOOL_HINT[drawTool]} · Esc to cancel
        </div>
      )}

      {mode === 'price' && bmDelta && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
          <span className="w-4 border-t-2" style={{ borderColor: BM_LINE }} />
          <span className="font-semibold text-gray-700 dark:text-gray-200">{ticker}</span>{' '}
          {bmDelta.ticker >= 0 ? '+' : ''}{bmDelta.ticker.toFixed(1)}% vs{' '}
          <span className="font-semibold" style={{ color: BM_LINE }}>{bmDelta.label}</span>{' '}
          {bmDelta.bm >= 0 ? '+' : ''}{bmDelta.bm.toFixed(1)}%
          <span style={{ color: bmDelta.ticker - bmDelta.bm >= 0 ? UP : DOWN }}>
            {' '}({bmDelta.ticker - bmDelta.bm >= 0 ? '+' : ''}{(bmDelta.ticker - bmDelta.bm).toFixed(1)}pp)
          </span>
        </div>
      )}

      {mode === 'price' && !bmActive && chartStyle !== 'drawdown' && fairPremium && (
        <div className="mt-2 text-xs flex items-center gap-x-2.5 gap-y-1 flex-wrap">
          <span className="flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed" style={{ borderColor: FAIR_COLOR }} />
            <span className="font-medium text-gray-700 dark:text-gray-200 tabular-nums">
              Fair value {formatFairDollar(fairPremium.fair)}
            </span>
          </span>
          <span
            title="Gap vs composite Fair Value model (50% trailing multiple + 50% FCF DCF). Distinct from the Verdict card's historical P/E percentile."
            className={`px-2 py-0.5 rounded font-semibold tabular-nums ${
              Math.abs(fairPremium.undervalPct) < 5
                ? 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                : fairPremium.undervalPct > 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : Math.abs(fairPremium.undervalPct) <= 15
                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
            }`}
          >
            {Math.abs(fairPremium.undervalPct) < 5
              ? 'Near FV model'
              : fairPremium.undervalPct > 0
                ? `${fairPremium.undervalPct.toFixed(0)}% below FV model`
                : `${Math.abs(fairPremium.undervalPct).toFixed(0)}% above FV model`}
          </span>
          {fairPremium.bear != null && fairPremium.bull != null && (
            <span className="text-gray-500 dark:text-gray-400 tabular-nums">
              (bear {formatFairDollar(fairPremium.bear)} – bull {formatFairDollar(fairPremium.bull)})
            </span>
          )}
          <span className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: UP, opacity: 0.35 }} />
            Below = Buy
          </span>
          <span className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: DOWN, opacity: 0.3 }} />
            Above = Sell
          </span>
          {fairPremium.method && (
            <button
              type="button"
              onClick={() => toggleFvInfo('bottom')}
              aria-expanded={fvInfoAnchor === 'bottom'}
              className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 transition-colors cursor-pointer"
              title="Show Fair Value calculation details"
            >
              {FAIR_METHOD_LABEL[fairPremium.method]} {fvInfoAnchor === 'bottom' ? '▴' : '▾'}
            </button>
          )}
        </div>
      )}
      {mode === 'price' && !bmActive && chartStyle !== 'drawdown' && inds.has('fair') && !fairPremium && (fairMeta?.gated || liveFairGated) && (
        <div className="mt-2 text-xs flex items-center gap-1.5 flex-wrap text-gray-500 dark:text-gray-400">
          <span className="w-2 h-2 rounded-full bg-gray-400" />
          <span>Fair value hidden — outside reliable range vs price (distorted earnings or extreme multiple).</span>
          <button
            type="button"
            onClick={() => toggleFvInfo('bottom')}
            aria-expanded={fvInfoAnchor === 'bottom'}
            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            How it&apos;s calculated {fvInfoAnchor === 'bottom' ? '▴' : '▾'}
          </button>
        </div>
      )}
      {renderFvBreakdown('bottom')}

      {mode === 'price' && !bmActive && chartStyle !== 'drawdown' && maDistances && (
        <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center gap-3 flex-wrap">
          {maDistances.map((d) => (
            <span key={d.label} className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: d.color }} />
              <span className="tabular-nums font-medium text-gray-700 dark:text-gray-300">
                {d.pct >= 0 ? '+' : ''}{d.pct.toFixed(1)}%
              </span>
              {d.pct >= 0 ? 'above' : 'below'} {d.label} MA
            </span>
          ))}
        </div>
      )}

      <p className="mt-2 text-[11px] leading-snug text-gray-400 dark:text-gray-500">
        Historical prices are adjusted for splits and dividends.
        {mode === 'price' && !bmActive && chartStyle !== 'drawdown' && inds.has('fair') && (fairPremium || fairMeta) && (
          <>
            {' '}Fair value = 50% trailing 5Y historical multiple (growth-capped P/E or P/S) + 50%
            10Y FCF DCF (10% discount, faded to 3%; financials use multiple only); green/red zone = price below/above fair value.
            Point-in-time: steps and dots mark new financial statements, not market moves.
            Illustrative valuation, not a price target.
          </>
        )}
        {mode === 'pe' && metricStats && (
          <>
            {' '}Actual {activeMetric.label} vs its own{' '}
            {activeMetric.category === 'fundamental'
              ? `${metricStats.n}-period`
              : `${Math.max(1, Math.round(metricStats.n / 252))}Y`}{' '}
            median ({fmtMetric(metricStats.median, activeMetric.unit)});{' '}
            {activeMetric.category === 'valuation'
              ? activeMetric.lowerIsBetter
                ? 'green zone = ≤ 25th pct (undervalued), red zone = ≥ 75th pct (overvalued).'
                : 'green zone = ≥ 75th pct (undervalued), red zone = ≤ 25th pct (overvalued).'
              : 'shaded band = 25th–75th percentile.'}{' '}
            {activeMetric.gapNote}
            {activeMetric.explain && <> {activeMetric.explain}</>}
          </>
        )}
      </p>

      {similar && !fullscreen && (
        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/60 flex flex-wrap gap-x-5 gap-y-1 text-[11px]">
          <SimilarChips label="Similar cap" dim="market_cap" items={similar.market_cap} from={ticker} />
          <SimilarChips label={nav?.sector.label ?? 'Sector'} dim="sector" items={similar.sector} from={ticker} />
          <SimilarChips label={nav?.industry.label ?? 'Industry'} dim="industry" items={similar.industry} from={ticker} />
        </div>
      )}
    </div>
  );
}

export default PriceCandlestickChart;
