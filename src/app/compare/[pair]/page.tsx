import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { prisma } from '@/lib/db/prisma';
import { computeMetrics, fetchPeers, TICKER_SELECT } from '@/services/analysisCompute';
import { getAnalysisQuote } from '@/lib/analysis/pageData';
import {
  computeSharedEndDate,
  computeTrailingReturnPct,
  type DatedClosePoint,
} from '@/lib/analysis/trailingReturn';
import { getCompanyName, dedupeShareClasses } from '@/lib/companyNames';
import { isPublicEquity } from '@/lib/universe/assetClassification';
import { generateBreadcrumbSchema, generatePageMetadata, shortName } from '@/lib/seo/metadata';
import {
  buildCompareFaq,
  buildCompareFaqSchema,
  buildCompareSlug,
  formatMarketCapCompact,
  formatUsdCompact,
  isCuratedCompareSlug,
  parseCompareSlug,
  pickMetricWinner,
  type WinnerSide,
} from '@/lib/seo/comparePairs';
import { formatOrdinal } from '@/lib/utils/format';
import { AnalysisStockSearch } from '@/components/AnalysisStockSearch';
import { ComparePairPicker } from '@/components/ComparePairPicker';
import { StandaloneHeader } from '@/components/StandaloneHeader';
import { TrackPageEvent } from '@/components/analytics/TrackPageEvent';
import {
  CompareAccentCard,
  ComparePaletteProvider,
} from '@/components/compare/ComparePaletteContext';
import { ComparePerformanceChart } from '@/components/compare/ComparePerformanceChart';
import { CompareRadarChart, type ComparePillarSet } from '@/components/compare/CompareRadarChart';
import {
  CompareFundamentalsCharts,
  type CompareAnnualPoint,
  type CompareMarginBar,
} from '@/components/compare/CompareFundamentalsCharts';

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

interface PageProps {
  params: Promise<{ pair: string }>;
}

const baseUrl = 'https://premarketprice.com';
const toJsonLd = (schema: object) => JSON.stringify(schema).replace(/</g, '\\u003c');

interface SideData {
  symbol: string;
  name: string;
  short: string;
  sector: string | null;
  industry: string | null;
  price: number | null;
  changePct: number | null;
  marketCapB: number | null;
  metrics: Awaited<ReturnType<typeof computeMetrics>>;
  peers: string[];
  recentCloses: DatedClosePoint[];
}

async function loadSide(symbol: string): Promise<SideData | null> {
  const cutoff1y = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const [ticker, lastClosedRef, recentValRows] = await Promise.all([
    prisma.ticker.findUnique({
      where: { symbol },
      select: TICKER_SELECT,
    }),
    prisma.dailyRef.findFirst({
      where: { symbol, regularClose: { not: null, gt: 0 } },
      orderBy: { date: 'desc' },
      select: { previousClose: true, regularClose: true },
    }),
    prisma.dailyValuationHistory.findMany({
      where: { symbol, date: { gte: cutoff1y }, closePrice: { not: null, gt: 0 } },
      orderBy: { date: 'asc' },
      select: { date: true, closePrice: true },
    }),
  ]);
  if (!ticker) return null;

  const [metrics, peers] = await Promise.all([
    computeMetrics(symbol, ticker),
    fetchPeers(symbol, ticker.sector ?? null, ticker.name ?? null),
  ]);

  const quote = getAnalysisQuote({
    lastPrice: ticker.lastPrice ?? null,
    lastChangePct: ticker.lastChangePct ?? null,
    lastClosedRef,
  });

  const fullName = ticker.name || getCompanyName(symbol);
  return {
    symbol,
    name: fullName,
    short: shortName(fullName),
    sector: ticker.sector ?? null,
    industry: ticker.industry ?? null,
    price: quote.price ?? ticker.lastPrice ?? null,
    changePct: quote.changePct ?? ticker.lastChangePct ?? null,
    marketCapB: ticker.lastMarketCap ?? null,
    metrics,
    peers,
    recentCloses: recentValRows.map((r) => ({ t: r.date.getTime(), c: r.closePrice! })),
  };
}

function fmtMult(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return 'N/A';
  return `${v.toFixed(1)}x`;
}

function fmtPct(v: number | null | undefined, isRatio = true): string {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  const rawPct = isRatio ? v * 100 : v;
  const pct = Math.abs(rawPct) < 0.05 ? 0 : rawPct;
  return `${pct.toFixed(1)}%`;
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  const norm = Math.abs(v) < 0.05 ? 0 : v;
  return `${norm >= 0 ? '+' : ''}${norm.toFixed(1)}%`;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  return v.toFixed(digits);
}

function fmtScore(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  return `${Math.round(v)}/100`;
}

function scoreColor(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return 'text-gray-500 dark:text-gray-400';
  if (score >= 75) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 55) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { pair } = await params;
  const parsed = parseCompareSlug(pair);
  if (!parsed) {
    return generatePageMetadata({
      title: 'Stock Comparison',
      description: 'Compare US stocks side by side on valuation, growth, profitability and financial health.',
      path: '/compare',
      noIndex: true,
    });
  }

  const [sideA, sideB] = await Promise.all([loadSide(parsed.a), loadSide(parsed.b)]);
  if (!sideA || !sideB) {
    return generatePageMetadata({
      title: `${parsed.a} vs ${parsed.b} Stock Comparison`,
      description: `Compare ${parsed.a} and ${parsed.b} stocks side by side.`,
      path: `/compare/${parsed.canonicalSlug}`,
      noIndex: true,
    });
  }

  const year = new Date().getUTCFullYear();
  const title = `${sideA.symbol} vs ${sideB.symbol} Stock Comparison (${year})`;
  const peA = sideA.metrics?.metrics?.currentPe;
  const peB = sideB.metrics?.metrics?.currentPe;
  const mcA = formatMarketCapCompact(sideA.marketCapB);
  const mcB = formatMarketCapCompact(sideB.marketCapB);
  const scoreA = sideA.metrics?.overallScore;
  const scoreB = sideB.metrics?.overallScore;

  const description =
    `Compare ${sideA.short} (${sideA.symbol}, ${mcA}, P/E ${fmtMult(peA)}) vs ` +
    `${sideB.short} (${sideB.symbol}, ${mcB}, P/E ${fmtMult(peB)}). ` +
    `Side-by-side valuation, growth, ROIC, balance sheet & PMP scores` +
    `${scoreA != null && scoreB != null ? ` (${Math.round(scoreA)} vs ${Math.round(scoreB)})` : ''}.`;

  const thin = !sideA.metrics || !sideB.metrics;
  // Crawl-trap protection: only curated high-intent matchups are indexable.
  // Arbitrary combinations remain fully usable for visitors with `noindex, follow`.
  const curated = isCuratedCompareSlug(parsed.canonicalSlug);

  return generatePageMetadata({
    title,
    description,
    path: `/compare/${parsed.canonicalSlug}`,
    noIndex: thin || !curated,
    keywords: [
      `${sideA.symbol} vs ${sideB.symbol}`,
      `${sideB.symbol} vs ${sideA.symbol}`,
      `${sideA.symbol} vs ${sideB.symbol} stock`,
      `${sideA.short} vs ${sideB.short}`,
      `${sideA.symbol} stock comparison`,
      `${sideB.symbol} stock comparison`,
    ],
  });
}

interface CompareRow {
  label: string;
  valA: string;
  valB: string;
  winner: WinnerSide;
  hint?: string;
}

export default async function CompareStocksPage({ params }: PageProps) {
  const { pair } = await params;
  const parsed = parseCompareSlug(pair);
  if (!parsed) notFound();

  if (!parsed.isCanonical) {
    permanentRedirect(`/compare/${parsed.canonicalSlug}`);
  }

  const [sideA, sideB] = await Promise.all([loadSide(parsed.a), loadSide(parsed.b)]);
  if (!sideA || !sideB) notFound();

  const mA = sideA.metrics;
  const mB = sideB.metrics;

  // Derived net cash (cash - totalDebt; positive = net cash, negative = net debt)
  const netCashA =
    mA?.balanceSheet?.cash != null && mA?.balanceSheet?.totalDebt != null
      ? mA.balanceSheet.cash - mA.balanceSheet.totalDebt
      : null;
  const netCashB =
    mB?.balanceSheet?.cash != null && mB?.balanceSheet?.totalDebt != null
      ? mB.balanceSheet.cash - mB.balanceSheet.totalDebt
      : null;

  // Margins derived from TTM statements (fallback to Finnhub percentages)
  const grossMarginA =
    mA?.ttm?.grossProfit != null && mA?.ttm?.revenue && mA.ttm.revenue > 0
      ? mA.ttm.grossProfit / mA.ttm.revenue
      : mA?.finnhub?.grossMargin != null
        ? mA.finnhub.grossMargin / 100
        : null;
  const grossMarginB =
    mB?.ttm?.grossProfit != null && mB?.ttm?.revenue && mB.ttm.revenue > 0
      ? mB.ttm.grossProfit / mB.ttm.revenue
      : mB?.finnhub?.grossMargin != null
        ? mB.finnhub.grossMargin / 100
        : null;

  const opMarginA =
    mA?.ttm?.ebit != null && mA?.ttm?.revenue && mA.ttm.revenue > 0
      ? mA.ttm.ebit / mA.ttm.revenue
      : mA?.finnhub?.operatingMargin != null
        ? mA.finnhub.operatingMargin / 100
        : null;
  const opMarginB =
    mB?.ttm?.ebit != null && mB?.ttm?.revenue && mB.ttm.revenue > 0
      ? mB.ttm.ebit / mB.ttm.revenue
      : mB?.finnhub?.operatingMargin != null
        ? mB.finnhub.operatingMargin / 100
        : null;

  const netMarginA =
    mA?.ttm?.netIncome != null && mA?.ttm?.revenue && mA.ttm.revenue > 0
      ? mA.ttm.netIncome / mA.ttm.revenue
      : mA?.finnhub?.netMargin != null
        ? mA.finnhub.netMargin / 100
        : null;
  const netMarginB =
    mB?.ttm?.netIncome != null && mB?.ttm?.revenue && mB.ttm.revenue > 0
      ? mB.ttm.netIncome / mB.ttm.revenue
      : mB?.finnhub?.netMargin != null
        ? mB.finnhub.netMargin / 100
        : null;

  // Canonical ROE from computeMetrics (Average Equity, Phase D) first, Finnhub fallback only when unavailable.
  const roeA =
    (mA?.balanceSheet?.totalEquity != null && mA.balanceSheet.totalEquity <= 0) || mA?.metrics?.roeStatus === 'negative_equity'
      ? null
      : (mA?.metrics?.roe ?? (mA?.finnhub?.roe != null ? mA.finnhub.roe / 100 : null));
  const roeB =
    (mB?.balanceSheet?.totalEquity != null && mB.balanceSheet.totalEquity <= 0) || mB?.metrics?.roeStatus === 'negative_equity'
      ? null
      : (mB?.metrics?.roe ?? (mB?.finnhub?.roe != null ? mB.finnhub.roe / 100 : null));

  // Respect sector-inapplicable ROIC gating (banks, insurers, REITs) — never fall back to Finnhub ROIC when suppressed.
  const roicA = mA?.metrics?.roicStatus === 'not_applicable_sector' ? null : (mA?.roic ?? mA?.finnhub?.roic ?? null);
  const roicB = mB?.metrics?.roicStatus === 'not_applicable_sector' ? null : (mB?.roic ?? mB?.finnhub?.roic ?? null);

  // Forensic & capital allocation metrics derived from TTM statements
  const safeRatio = (num: number | null | undefined, den: number | null | undefined) =>
    num != null && den != null && den > 0 ? num / den : null;

  const trueFcfMarginA =
    mA?.ttm?.operatingCashFlow != null && mA?.ttm?.capex != null
      ? safeRatio(mA.ttm.operatingCashFlow - Math.abs(mA.ttm.capex) - (mA.ttm.sbc ?? 0), mA.ttm.revenue)
      : null;
  const trueFcfMarginB =
    mB?.ttm?.operatingCashFlow != null && mB?.ttm?.capex != null
      ? safeRatio(mB.ttm.operatingCashFlow - Math.abs(mB.ttm.capex) - (mB.ttm.sbc ?? 0), mB.ttm.revenue)
      : null;

  const sbcRevA = safeRatio(mA?.ttm?.sbc, mA?.ttm?.revenue);
  const sbcRevB = safeRatio(mB?.ttm?.sbc, mB?.ttm?.revenue);
  const capexRevA = mA?.ttm?.capex != null ? safeRatio(Math.abs(mA.ttm.capex), mA.ttm.revenue) : null;
  const capexRevB = mB?.ttm?.capex != null ? safeRatio(Math.abs(mB.ttm.capex), mB.ttm.revenue) : null;
  const capexOcfA = mA?.ttm?.capex != null ? safeRatio(Math.abs(mA.ttm.capex), mA.ttm.operatingCashFlow) : null;
  const capexOcfB = mB?.ttm?.capex != null ? safeRatio(Math.abs(mB.ttm.capex), mB.ttm.operatingCashFlow) : null;

  const fmtPctile = (p: number | null | undefined) =>
    p != null && Number.isFinite(p) ? `${formatOrdinal(Math.round(p))} pct` : 'N/A';

  const pegA = mA?.finnhub?.pegRatio != null && mA.finnhub.pegRatio > 0 ? mA.finnhub.pegRatio : null;
  const pegB = mB?.finnhub?.pegRatio != null && mB.finnhub.pegRatio > 0 ? mB.finnhub.pegRatio : null;

  const sections: Array<{ title: string; subtitle: string; rows: CompareRow[] }> = [
    {
      title: 'Valuation',
      subtitle: 'Lower multiples, lower historical P/E percentile, and higher FCF yield generally indicate a cheaper entry price.',
      rows: [
        {
          label: 'P/E Ratio (TTM)',
          valA: fmtMult(mA?.metrics?.currentPe),
          valB: fmtMult(mB?.metrics?.currentPe),
          winner: pickMetricWinner(mA?.metrics?.currentPe, mB?.metrics?.currentPe, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'P/E vs. Own 5Y History',
          valA: fmtPctile(mA?.pePercentile),
          valB: fmtPctile(mB?.pePercentile),
          winner: pickMetricWinner(mA?.pePercentile, mB?.pePercentile, { lowerIsBetter: true }),
        },
        {
          label: 'Forward P/E',
          valA: fmtMult(mA?.metrics?.forwardPe),
          valB: fmtMult(mB?.metrics?.forwardPe),
          winner: pickMetricWinner(mA?.metrics?.forwardPe, mB?.metrics?.forwardPe, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'PEG Ratio',
          valA: fmtNum(mA?.metrics?.canonicalPeg ?? pegA, 2),
          valB: fmtNum(mB?.metrics?.canonicalPeg ?? pegB, 2),
          winner: pickMetricWinner(mA?.metrics?.canonicalPeg ?? pegA, mB?.metrics?.canonicalPeg ?? pegB, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'FCF / Share',
          valA: mA?.metrics?.fcfComparable === false ? 'N/A (Sector)' : (mA?.metrics?.fcfPerShare != null ? `$${mA.metrics.fcfPerShare.toFixed(2)}` : '—'),
          valB: mB?.metrics?.fcfComparable === false ? 'N/A (Sector)' : (mB?.metrics?.fcfPerShare != null ? `$${mB.metrics.fcfPerShare.toFixed(2)}` : '—'),
          winner: (mA?.metrics?.fcfComparable === false || mB?.metrics?.fcfComparable === false)
            ? 'tie'
            : pickMetricWinner(mA?.metrics?.fcfPerShare, mB?.metrics?.fcfPerShare),
        },
        {
          label: 'Price / Free Cash Flow',
          valA: fmtMult(mA?.metrics?.priceFreeCashFlow),
          valB: fmtMult(mB?.metrics?.priceFreeCashFlow),
          winner: pickMetricWinner(mA?.metrics?.priceFreeCashFlow, mB?.metrics?.priceFreeCashFlow, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'EV / EBIT',
          valA: fmtMult(mA?.metrics?.evEbit),
          valB: fmtMult(mB?.metrics?.evEbit),
          winner: pickMetricWinner(mA?.metrics?.evEbit, mB?.metrics?.evEbit, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'Price / Sales (TTM)',
          valA: fmtMult(mA?.metrics?.psRatio),
          valB: fmtMult(mB?.metrics?.psRatio),
          winner: pickMetricWinner(mA?.metrics?.psRatio, mB?.metrics?.psRatio, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'Free Cash Flow Yield',
          // fcfYield is stored as a decimal ratio (e.g. 0.025 = 2.5%)
          valA: fmtPct(mA?.metrics?.fcfYield, true),
          valB: fmtPct(mB?.metrics?.fcfYield, true),
          winner: pickMetricWinner(mA?.metrics?.fcfYield, mB?.metrics?.fcfYield),
        },
      ],
    },
    {
      title: 'Growth & Profitability',
      subtitle: 'TTM margins, cash conversion, and multi-year compounding rates from SEC XBRL filings.',
      rows: [
        {
          label: 'Revenue (TTM)',
          valA: formatUsdCompact(mA?.ttm?.revenue),
          valB: formatUsdCompact(mB?.ttm?.revenue),
          winner: pickMetricWinner(mA?.ttm?.revenue, mB?.ttm?.revenue),
        },
        {
          label: 'Revenue CAGR',
          // AnalysisCache.revenueCagr is stored as a percentage (e.g. 11.8 = 11.8%)
          valA: fmtPct(mA?.revenueCagr, false),
          valB: fmtPct(mB?.revenueCagr, false),
          winner: pickMetricWinner(mA?.revenueCagr, mB?.revenueCagr),
        },
        {
          label: 'EPS CAGR (3Y)',
          valA: fmtPct(mA?.metrics?.epsCagr3y, false),
          valB: fmtPct(mB?.metrics?.epsCagr3y, false),
          winner: pickMetricWinner(mA?.metrics?.epsCagr3y, mB?.metrics?.epsCagr3y),
        },
        {
          label: 'Net Income CAGR',
          // AnalysisCache.netIncomeCagr is stored as a percentage (e.g. 14.8 = 14.8%)
          valA: fmtPct(mA?.netIncomeCagr, false),
          valB: fmtPct(mB?.netIncomeCagr, false),
          winner: pickMetricWinner(mA?.netIncomeCagr, mB?.netIncomeCagr),
        },
        {
          label: 'EPS CAGR (5Y)',
          valA: fmtPct(mA?.epsCagr5y, false),
          valB: fmtPct(mB?.epsCagr5y, false),
          winner: pickMetricWinner(mA?.epsCagr5y, mB?.epsCagr5y),
        },
        {
          label: 'Forward Implied EPS Growth',
          valA: fmtSignedPct(mA?.metrics?.forwardImpliedGrowth),
          valB: fmtSignedPct(mB?.metrics?.forwardImpliedGrowth),
          winner: pickMetricWinner(mA?.metrics?.forwardImpliedGrowth, mB?.metrics?.forwardImpliedGrowth),
        },
        {
          label: 'Gross Margin',
          valA: fmtPct(grossMarginA),
          valB: fmtPct(grossMarginB),
          winner: pickMetricWinner(grossMarginA, grossMarginB),
        },
        {
          label: 'Operating Margin',
          valA: fmtPct(opMarginA),
          valB: fmtPct(opMarginB),
          winner: pickMetricWinner(opMarginA, opMarginB),
        },
        {
          label: 'Net Margin',
          valA: fmtPct(netMarginA),
          valB: fmtPct(netMarginB),
          winner: pickMetricWinner(netMarginA, netMarginB),
        },
        {
          label: 'FCF Margin',
          valA: fmtPct(mA?.metrics?.fcfMargin),
          valB: fmtPct(mB?.metrics?.fcfMargin),
          winner: pickMetricWinner(mA?.metrics?.fcfMargin, mB?.metrics?.fcfMargin),
        },
        {
          label: 'True FCF Margin (ex. SBC)',
          valA: fmtPct(trueFcfMarginA),
          valB: fmtPct(trueFcfMarginB),
          winner: pickMetricWinner(trueFcfMarginA, trueFcfMarginB),
        },
        {
          label: 'FCF Conversion (FCF / NI)',
          valA: fmtPct(mA?.fcfConversion),
          valB: fmtPct(mB?.fcfConversion),
          winner: pickMetricWinner(mA?.fcfConversion, mB?.fcfConversion),
        },
        {
          label: 'Margin Stability (EBIT σ)',
          valA: fmtPct(mA?.marginStability),
          valB: fmtPct(mB?.marginStability),
          winner: pickMetricWinner(mA?.marginStability, mB?.marginStability, { lowerIsBetter: true }),
        },
        {
          label: 'ROIC',
          // roicA/roicB are percentages (e.g. 23.1 = 23.1%)
          valA: fmtPct(roicA, false),
          valB: fmtPct(roicB, false),
          winner: pickMetricWinner(roicA, roicB),
        },
        {
          label: 'ROE',
          valA: fmtPct(roeA),
          valB: fmtPct(roeB),
          winner: pickMetricWinner(roeA, roeB),
        },
      ],
    },
    {
      title: 'Shareholder Yield & Capital Allocation',
      subtitle: 'Buybacks vs. dilution, stock-based compensation drag, CapEx intensity, and dividends.',
      rows: [
        {
          label: '5Y Share Count Change',
          valA: fmtSignedPct(mA?.balanceSheet?.dilution5y),
          valB: fmtSignedPct(mB?.balanceSheet?.dilution5y),
          winner: pickMetricWinner(mA?.balanceSheet?.dilution5y, mB?.balanceSheet?.dilution5y, { lowerIsBetter: true }),
        },
        {
          label: 'SBC / Revenue (TTM)',
          valA: fmtPct(sbcRevA),
          valB: fmtPct(sbcRevB),
          winner: pickMetricWinner(sbcRevA, sbcRevB, { lowerIsBetter: true }),
        },
        {
          label: 'SBC / Net Income',
          valA: fmtPct(mA?.balanceSheet?.sbcRatio, false),
          valB: fmtPct(mB?.balanceSheet?.sbcRatio, false),
          winner: pickMetricWinner(mA?.balanceSheet?.sbcRatio, mB?.balanceSheet?.sbcRatio, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'CapEx / Revenue',
          valA: fmtPct(capexRevA),
          valB: fmtPct(capexRevB),
          winner: pickMetricWinner(capexRevA, capexRevB, { lowerIsBetter: true }),
        },
        {
          label: 'CapEx / Operating Cash Flow',
          valA: fmtPct(capexOcfA),
          valB: fmtPct(capexOcfB),
          winner: pickMetricWinner(capexOcfA, capexOcfB, { lowerIsBetter: true }),
        },
        {
          label: 'Dividend Yield',
          valA: mA?.finnhub?.dividendYield != null ? `${mA.finnhub.dividendYield.toFixed(2)}%` : 'N/A',
          valB: mB?.finnhub?.dividendYield != null ? `${mB.finnhub.dividendYield.toFixed(2)}%` : 'N/A',
          winner: pickMetricWinner(mA?.finnhub?.dividendYield, mB?.finnhub?.dividendYield),
        },
        {
          label: 'Payout Ratio',
          valA: mA?.finnhub?.payoutRatio != null ? `${mA.finnhub.payoutRatio.toFixed(1)}%` : 'N/A',
          valB: mB?.finnhub?.payoutRatio != null ? `${mB.finnhub.payoutRatio.toFixed(1)}%` : 'N/A',
          winner: pickMetricWinner(mA?.finnhub?.payoutRatio, mB?.finnhub?.payoutRatio, { lowerIsBetter: true, positiveOnly: true }),
        },
      ],
    },
    {
      title: 'Financial Health & Balance Sheet',
      subtitle: 'Liquidity, leverage, and solvency indicators from the latest reported balance sheet.',
      rows: [
        {
          label: 'Cash & Short-Term Inv.',
          valA: formatUsdCompact(mA?.balanceSheet?.cash),
          valB: formatUsdCompact(mB?.balanceSheet?.cash),
          winner: pickMetricWinner(mA?.balanceSheet?.cash, mB?.balanceSheet?.cash),
        },
        {
          label: 'Total Debt',
          valA: formatUsdCompact(mA?.balanceSheet?.totalDebt),
          valB: formatUsdCompact(mB?.balanceSheet?.totalDebt),
          winner: pickMetricWinner(mA?.balanceSheet?.totalDebt, mB?.balanceSheet?.totalDebt, { lowerIsBetter: true }),
        },
        {
          label: 'Net Cash / (Debt)',
          valA: formatUsdCompact(netCashA),
          valB: formatUsdCompact(netCashB),
          winner: pickMetricWinner(netCashA, netCashB),
        },
        {
          label: 'Current Ratio',
          valA: mA?.metrics?.leverageSector === 'financial_institution' ? 'N/A (Sector)' : (mA?.balanceSheet?.currentRatio != null ? `${mA.balanceSheet.currentRatio.toFixed(2)}x` : 'N/A'),
          valB: mB?.metrics?.leverageSector === 'financial_institution' ? 'N/A (Sector)' : (mB?.balanceSheet?.currentRatio != null ? `${mB.balanceSheet.currentRatio.toFixed(2)}x` : 'N/A'),
          winner: (mA?.metrics?.leverageSector === 'financial_institution' || mB?.metrics?.leverageSector === 'financial_institution')
            ? 'tie'
            : pickMetricWinner(mA?.balanceSheet?.currentRatio, mB?.balanceSheet?.currentRatio),
        },
        {
          label: 'Debt / Equity',
          valA: mA?.balanceSheet?.debtToEquity != null ? `${mA.balanceSheet.debtToEquity.toFixed(2)}x` : 'N/A',
          valB: mB?.balanceSheet?.debtToEquity != null ? `${mB.balanceSheet.debtToEquity.toFixed(2)}x` : 'N/A',
          winner: pickMetricWinner(mA?.balanceSheet?.debtToEquity, mB?.balanceSheet?.debtToEquity, { lowerIsBetter: true, positiveOnly: true }),
        },
        {
          label: 'Altman Z-Score',
          valA: mA?.metrics?.leverageSector === 'financial_institution' ? 'N/A (Sector)' : fmtNum(mA?.metrics?.altmanZ, 2),
          valB: mB?.metrics?.leverageSector === 'financial_institution' ? 'N/A (Sector)' : fmtNum(mB?.metrics?.altmanZ, 2),
          winner: (mA?.metrics?.leverageSector === 'financial_institution' || mB?.metrics?.leverageSector === 'financial_institution')
            ? 'tie'
            : pickMetricWinner(mA?.metrics?.altmanZ, mB?.metrics?.altmanZ),
        },
        {
          label: 'Piotroski F-Score',
          valA: mA?.piotroskiScore != null ? `${mA.piotroskiScore}/9` : 'N/A',
          valB: mB?.piotroskiScore != null ? `${mB.piotroskiScore}/9` : 'N/A',
          winner: pickMetricWinner(mA?.piotroskiScore, mB?.piotroskiScore),
        },
      ],
    },
    {
      title: 'PreMarketPrice Pillar Scores',
      subtitle: 'Composite 0–100 fundamental ratings across six pillars (5 core + Moat).',
      rows: [
        {
          label: 'Overall Score',
          valA: fmtScore(mA?.overallScore),
          valB: fmtScore(mB?.overallScore),
          winner: pickMetricWinner(mA?.overallScore, mB?.overallScore),
        },
        {
          label: 'Financial Health',
          valA: fmtScore(mA?.pillars?.health?.score ?? mA?.healthScore),
          valB: fmtScore(mB?.pillars?.health?.score ?? mB?.healthScore),
          winner: pickMetricWinner(mA?.pillars?.health?.score ?? mA?.healthScore, mB?.pillars?.health?.score ?? mB?.healthScore),
        },
        {
          label: 'Profitability',
          valA: fmtScore(mA?.pillars?.profitability?.score ?? mA?.profitabilityScore),
          valB: fmtScore(mB?.pillars?.profitability?.score ?? mB?.profitabilityScore),
          winner: pickMetricWinner(mA?.pillars?.profitability?.score ?? mA?.profitabilityScore, mB?.pillars?.profitability?.score ?? mB?.profitabilityScore),
        },
        {
          label: 'Growth',
          valA: fmtScore(mA?.pillars?.growth?.score ?? mA?.growthScore),
          valB: fmtScore(mB?.pillars?.growth?.score ?? mB?.growthScore),
          winner: pickMetricWinner(mA?.pillars?.growth?.score ?? mA?.growthScore, mB?.pillars?.growth?.score ?? mB?.growthScore),
        },
        {
          label: 'Valuation',
          valA: fmtScore(mA?.pillars?.valuation?.score ?? mA?.valuationScore),
          valB: fmtScore(mB?.pillars?.valuation?.score ?? mB?.valuationScore),
          winner: pickMetricWinner(mA?.pillars?.valuation?.score ?? mA?.valuationScore, mB?.pillars?.valuation?.score ?? mB?.valuationScore),
        },
        {
          label: 'Quality',
          valA: fmtScore(mA?.pillars?.quality?.score ?? mA?.qualityScore),
          valB: fmtScore(mB?.pillars?.quality?.score ?? mB?.qualityScore),
          winner: pickMetricWinner(mA?.pillars?.quality?.score ?? mA?.qualityScore, mB?.pillars?.quality?.score ?? mB?.qualityScore),
        },
        {
          label: 'Moat',
          valA: fmtScore(mA?.pillars?.moat?.score ?? mA?.moatScore),
          valB: fmtScore(mB?.pillars?.moat?.score ?? mB?.moatScore),
          winner: pickMetricWinner(mA?.pillars?.moat?.score ?? mA?.moatScore, mB?.pillars?.moat?.score ?? mB?.moatScore),
        },
        {
          label: '1Y Stock Performance',
          ...(() => {
            const sharedEnd = computeSharedEndDate(sideA.recentCloses, sideB.recentCloses);
            const p1yA = computeTrailingReturnPct(sideA.recentCloses, '1Y', sharedEnd) ?? mA?.perf1y ?? null;
            const p1yB = computeTrailingReturnPct(sideB.recentCloses, '1Y', sharedEnd) ?? mB?.perf1y ?? null;
            return {
              valA: fmtSignedPct(p1yA),
              valB: fmtSignedPct(p1yB),
              winner: pickMetricWinner(p1yA, p1yB),
            };
          })(),
        },
      ],
    },
  ];

  // Normalize displayed ties: if both formatted strings match (e.g. "0.29x" vs "0.29x"),
  // never award a misleading win checkmark based on invisible floating-point dust.
  let winsA = 0;
  let winsB = 0;
  for (const sec of sections) {
    for (const row of sec.rows) {
      if (row.valA === row.valB) {
        row.winner = 'tie';
      }
      if (row.winner === 'a') winsA++;
      else if (row.winner === 'b') winsB++;
    }
  }

  // Related comparison links built from both tickers' sector peers (public equities only,
  // excluding private/pre-IPO instruments like ANT/SPCX and sibling share classes like GOOGL vs GOOG).
  const relatedMap = new Map<string, { slug: string; a: string; b: string }>();
  const validPeerFor = (anchorSym: string, anchorName: string, otherSym: string, cand: string) => {
    if (cand === anchorSym || cand === otherSym) return false;
    if (!isPublicEquity({ symbol: cand })) return false;
    const deduped = dedupeShareClasses(
      [{ symbol: anchorSym, name: anchorName }, { symbol: cand, name: getCompanyName(cand) }],
      2,
    );
    return deduped.some((d) => d.symbol === cand);
  };
  for (const p of sideA.peers) {
    if (!validPeerFor(sideA.symbol, sideA.name, sideB.symbol, p)) continue;
    const slug = buildCompareSlug(sideA.symbol, p);
    if (!relatedMap.has(slug)) relatedMap.set(slug, { slug, a: sideA.symbol, b: p });
  }
  for (const p of sideB.peers) {
    if (!validPeerFor(sideB.symbol, sideB.name, sideA.symbol, p)) continue;
    const slug = buildCompareSlug(sideB.symbol, p);
    if (!relatedMap.has(slug)) relatedMap.set(slug, { slug, a: sideB.symbol, b: p });
  }
  const relatedPairs = Array.from(relatedMap.values()).slice(0, 8);

  const faqs = buildCompareFaq({
    symA: sideA.symbol,
    nameA: sideA.short,
    symB: sideB.symbol,
    nameB: sideB.short,
    peA: mA?.metrics?.currentPe ?? null,
    peB: mB?.metrics?.currentPe ?? null,
    revCagrA: mA?.revenueCagr ?? null,
    revCagrB: mB?.revenueCagr ?? null,
    healthA: mA?.pillars?.health?.score ?? mA?.healthScore ?? null,
    healthB: mB?.pillars?.health?.score ?? mB?.healthScore ?? null,
    overallA: mA?.overallScore ?? null,
    overallB: mB?.overallScore ?? null,
    netCashA,
    netCashB,
  });
  const faqSchema = buildCompareFaqSchema(faqs);

  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', url: baseUrl },
    { name: 'Stock Analysis', url: `${baseUrl}/analysis` },
    { name: `${sideA.symbol} vs ${sideB.symbol}`, url: `${baseUrl}/compare/${parsed.canonicalSlug}` },
  ]);

  // Build 6-pillar sets for the overlaid radar chart
  const extractPillars = (m: SideData['metrics']): ComparePillarSet | null => {
    if (!m || m.insufficientData) return null;
    const p = m.pillars;
    return {
      valuation: p?.valuation?.score ?? m.valuationScore ?? null,
      growth: p?.growth?.score ?? m.growthScore ?? null,
      profitability: p?.profitability?.score ?? m.profitabilityScore ?? null,
      health: p?.health?.score ?? m.healthScore ?? null,
      quality: p?.quality?.score ?? m.qualityScore ?? null,
      moat: p?.moat?.score ?? m.moatScore ?? null,
    };
  };
  const pillarsA = extractPillars(mA);
  const pillarsB = extractPillars(mB);

  // Build last 5 annual fiscal years for Revenue / FCF / Net Income / SBC comparison bars
  const fyMapA = new Map<number, { rev: number | null; fcf: number | null; ni: number | null; sbc: number | null }>();
  const fyMapB = new Map<number, { rev: number | null; fcf: number | null; ni: number | null; sbc: number | null }>();
  for (const s of mA?.statements ?? []) {
    if (s.fiscalPeriod === 'FY' && !fyMapA.has(s.fiscalYear)) {
      const fcf = s.operatingCashFlow != null && s.capex != null ? s.operatingCashFlow - Math.abs(s.capex) : null;
      fyMapA.set(s.fiscalYear, { rev: s.revenue ?? null, fcf, ni: s.netIncome ?? null, sbc: s.sbc != null ? Math.abs(s.sbc) : null });
    }
  }
  for (const s of mB?.statements ?? []) {
    if (s.fiscalPeriod === 'FY' && !fyMapB.has(s.fiscalYear)) {
      const fcf = s.operatingCashFlow != null && s.capex != null ? s.operatingCashFlow - Math.abs(s.capex) : null;
      fyMapB.set(s.fiscalYear, { rev: s.revenue ?? null, fcf, ni: s.netIncome ?? null, sbc: s.sbc != null ? Math.abs(s.sbc) : null });
    }
  }
  const allYears = Array.from(new Set([...fyMapA.keys(), ...fyMapB.keys()])).sort((x, y) => x - y);
  const recentYears = allYears.slice(-5);
  const annualSeries: CompareAnnualPoint[] = recentYears.map((year) => ({
    year,
    revA: fyMapA.get(year)?.rev ?? null,
    revB: fyMapB.get(year)?.rev ?? null,
    fcfA: fyMapA.get(year)?.fcf ?? null,
    fcfB: fyMapB.get(year)?.fcf ?? null,
    niA: fyMapA.get(year)?.ni ?? null,
    niB: fyMapB.get(year)?.ni ?? null,
    sbcA: fyMapA.get(year)?.sbc ?? null,
    sbcB: fyMapB.get(year)?.sbc ?? null,
  }));

  const marginBars: CompareMarginBar[] = [
    { label: 'Gross Margin', valA: grossMarginA != null ? grossMarginA * 100 : null, valB: grossMarginB != null ? grossMarginB * 100 : null },
    { label: 'Operating Margin', valA: opMarginA != null ? opMarginA * 100 : null, valB: opMarginB != null ? opMarginB * 100 : null },
    { label: 'Net Margin', valA: netMarginA != null ? netMarginA * 100 : null, valB: netMarginB != null ? netMarginB * 100 : null },
    { label: 'FCF Margin', valA: mA?.metrics?.fcfMargin != null ? mA.metrics.fcfMargin * 100 : null, valB: mB?.metrics?.fcfMargin != null ? mB.metrics.fcfMargin * 100 : null },
    { label: 'True FCF Margin (ex. SBC)', valA: trueFcfMarginA != null ? trueFcfMarginA * 100 : null, valB: trueFcfMarginB != null ? trueFcfMarginB * 100 : null },
    { label: 'ROIC', valA: roicA, valB: roicB },
    { label: 'ROE', valA: roeA != null ? roeA * 100 : null, valB: roeB != null ? roeB * 100 : null },
  ];

  const hasRadar = Boolean(pillarsA || pillarsB);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(breadcrumbSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(faqSchema) }} />
      <TrackPageEvent
        name="view_item"
        params={{ item_id: `${sideA.symbol}_vs_${sideB.symbol}`, item_type: 'compare' }}
      />

      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <StandaloneHeader />
        {/* Top utility breadcrumb bar */}
        <nav className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700" aria-label="Breadcrumb">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <ol className="flex items-center space-x-1.5 text-xs sm:text-sm min-w-0">
              <li><Link href="/" className="text-gray-500 hover:text-blue-600 dark:text-gray-400">Home</Link></li>
              <li className="text-gray-400" aria-hidden="true">/</li>
              <li><Link href="/analysis" className="text-gray-500 hover:text-blue-600 dark:text-gray-400">Stock Analysis</Link></li>
              <li className="text-gray-400" aria-hidden="true">/</li>
              <li className="text-gray-900 dark:text-gray-100 font-semibold" aria-current="page">
                {sideA.symbol} vs {sideB.symbol}
              </li>
            </ol>
            <div className="w-full sm:w-64 shrink-0">
              <AnalysisStockSearch placeholder="Search any stock…" />
            </div>
          </div>
        </nav>

        <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {/* Page H1, subtitle & interactive pair switcher */}
          <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
                {sideA.symbol} vs {sideB.symbol}: {sideA.short} vs {sideB.short} Stock Comparison
              </h1>
              <p className="mt-1.5 text-sm text-gray-600 dark:text-gray-400">
                Head-to-head comparison of valuation multiples, revenue growth, profitability margins, balance-sheet strength, and PreMarketPrice fundamental scores.
              </p>
            </div>
            <div className="shrink-0">
              <ComparePairPicker symbolA={sideA.symbol} symbolB={sideB.symbol} />
            </div>
          </header>

          <ComparePaletteProvider>
          {/* Side-by-side Hero Cards */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="Stock overview">
            {[sideA, sideB].map((side, idx) => {
              const score = side.metrics?.overallScore;
              const wins = idx === 0 ? winsA : winsB;
              const isLeader = idx === 0 ? winsA > winsB : winsB > winsA;
              return (
                <CompareAccentCard key={side.symbol} side={idx === 0 ? 'a' : 'b'} isLeader={isLeader}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/logo/${side.symbol}?s=64&prefer=icon`}
                        alt={`${side.short} logo`}
                        width={40}
                        height={40}
                        className="w-10 h-10 rounded-lg object-contain bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 p-1 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/analysis/${side.symbol}`}
                            className="text-lg font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            {side.symbol}
                          </Link>
                          {isLeader && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                              Leads {wins}–{idx === 0 ? winsB : winsA}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{side.short}</p>
                        {side.sector && (
                          <p className="text-[11px] text-gray-400 dark:text-gray-500 truncate">{side.sector}</p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold tabular-nums text-gray-900 dark:text-white">
                        {side.price != null ? `$${side.price.toFixed(2)}` : 'N/A'}
                      </div>
                      {side.changePct != null && (() => {
                        const chg = Math.abs(side.changePct) < 0.005 ? 0 : side.changePct;
                        return (
                          <div
                            className={`text-xs font-semibold tabular-nums ${
                              chg >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {chg >= 0 ? '+' : ''}
                            {chg.toFixed(2)}%
                          </div>
                        );
                      })()}
                      <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        MCap {formatMarketCapCompact(side.marketCapB)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700/70 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-gray-500 dark:text-gray-400">PMP Overall Score: </span>
                      <span className={`font-bold tabular-nums ${scoreColor(score)}`}>
                        {fmtScore(score)}
                      </span>
                    </div>
                    <Link
                      href={`/analysis/${side.symbol}`}
                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Full {side.symbol} Analysis →
                    </Link>
                  </div>
                </CompareAccentCard>
              );
            })}
          </section>

          {/* Visual Comparison Row 1: Dual Performance / Valuation Chart + Overlaid 6-Pillar Radar */}
          <div className={`grid grid-cols-1 gap-4 ${hasRadar ? 'lg:grid-cols-[minmax(0,1.5fr)_22rem]' : ''} lg:items-stretch`}>
            <ComparePerformanceChart
              symbolA={sideA.symbol}
              symbolB={sideB.symbol}
              nameA={sideA.short}
              nameB={sideB.short}
            />
            {hasRadar && (
              <CompareRadarChart
                symbolA={sideA.symbol}
                symbolB={sideB.symbol}
                nameA={sideA.short}
                nameB={sideB.short}
                pillarsA={pillarsA}
                pillarsB={pillarsB}
              />
            )}
          </div>

          {/* Visual Comparison Row 2: 5-Year Annual Revenue/FCF/SBC Bars + Margins & ROIC Bars */}
          <CompareFundamentalsCharts
            symbolA={sideA.symbol}
            symbolB={sideB.symbol}
            annualSeries={annualSeries}
            marginBars={marginBars}
            revCagrA={mA?.revenueCagr ?? null}
            revCagrB={mB?.revenueCagr ?? null}
          />
          </ComparePaletteProvider>

          {/* Executive Scorecard Summary */}
          <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Head-to-Head Scorecard
              </h2>
              <span className="text-xs font-mono text-gray-500 dark:text-gray-400">
                {sideA.symbol}: <strong className="text-gray-900 dark:text-white">{winsA}</strong> wins ·{' '}
                {sideB.symbol}: <strong className="text-gray-900 dark:text-white">{winsB}</strong> wins
              </span>
            </div>
            <p className="mt-2 text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
              Across {winsA + winsB} comparable fundamental metrics,{' '}
              <strong>
                {winsA > winsB
                  ? `${sideA.short} (${sideA.symbol})`
                  : winsB > winsA
                    ? `${sideB.short} (${sideB.symbol})`
                    : `${sideA.symbol} and ${sideB.symbol}`}
              </strong>{' '}
              {winsA === winsB
                ? `are tied at ${winsA} wins each.`
                : `leads ${Math.max(winsA, winsB)} to ${Math.min(winsA, winsB)}.`}{' '}
              {sideA.symbol} trades at a trailing P/E of <strong>{fmtMult(mA?.metrics?.currentPe)}</strong> (Overall{' '}
              <strong>{fmtScore(mA?.overallScore)}</strong>), while {sideB.symbol} trades at{' '}
              <strong>{fmtMult(mB?.metrics?.currentPe)}</strong> (Overall{' '}
              <strong>{fmtScore(mB?.overallScore)}</strong>).
            </p>
          </section>

          {/* Grouped Side-by-Side Comparison Tables */}
          {sections.map((section) => (
            <section
              key={section.title}
              className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 dark:border-gray-700/70">
                <h2 className="text-base font-bold text-gray-900 dark:text-white">{section.title}</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{section.subtitle}</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50/80 dark:bg-gray-900/40 text-xs font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700/70">
                      <th className="text-left py-2.5 px-4 sm:px-5 w-1/2">Metric</th>
                      <th className="text-right py-2.5 px-3 sm:px-5 w-1/4">
                        <Link href={`/analysis/${sideA.symbol}`} className="hover:text-blue-600 dark:hover:text-blue-400">
                          {sideA.symbol}
                        </Link>
                      </th>
                      <th className="text-right py-2.5 px-4 sm:px-5 w-1/4">
                        <Link href={`/analysis/${sideB.symbol}`} className="hover:text-blue-600 dark:hover:text-blue-400">
                          {sideB.symbol}
                        </Link>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
                    {section.rows.map((row) => (
                      <tr key={row.label} className="hover:bg-gray-50/60 dark:hover:bg-gray-700/20">
                        <td className="py-2.5 px-4 sm:px-5 text-gray-700 dark:text-gray-300 font-medium">
                          {row.label}
                        </td>
                        <td
                          className={`py-2.5 px-3 sm:px-5 text-right tabular-nums ${
                            row.winner === 'a'
                              ? 'font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20'
                              : 'text-gray-800 dark:text-gray-200'
                          }`}
                        >
                          {row.valA}
                          {row.winner === 'a' && <span className="ml-1 text-[11px]" aria-label="Better">✓</span>}
                        </td>
                        <td
                          className={`py-2.5 px-4 sm:px-5 text-right tabular-nums ${
                            row.winner === 'b'
                              ? 'font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20'
                              : 'text-gray-800 dark:text-gray-200'
                          }`}
                        >
                          {row.valB}
                          {row.winner === 'b' && <span className="ml-1 text-[11px]" aria-label="Better">✓</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          {/* FAQ Section (matches FAQPage JSON-LD) */}
          <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5">
            <h2 className="text-base font-bold text-gray-900 dark:text-white mb-3">
              Frequently Asked Questions: {sideA.symbol} vs {sideB.symbol}
            </h2>
            <div className="divide-y divide-gray-100 dark:divide-gray-700/60">
              {faqs.map((faq) => (
                <details key={faq.question} className="py-3 group" open>
                  <summary className="cursor-pointer list-none font-semibold text-sm text-gray-900 dark:text-white flex items-center justify-between gap-2">
                    <span>{faq.question}</span>
                    <span className="text-gray-400 text-xs group-open:rotate-180 transition-transform">▾</span>
                  </summary>
                  <p className="mt-1.5 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          {/* Related Peer Comparisons (internal link mesh) */}
          {relatedPairs.length > 0 && (
            <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/90 p-4 sm:p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">
                Related Stock Comparisons
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {relatedPairs.map((rp) => {
                  const rpCurated = isCuratedCompareSlug(rp.slug);
                  return (
                    <Link
                      key={rp.slug}
                      href={`/compare/${rp.slug}`}
                      rel={rpCurated ? undefined : 'nofollow'}
                      className="rounded-lg border border-gray-200/80 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 px-3 py-2 text-xs font-semibold text-gray-800 dark:text-gray-200 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center justify-between"
                    >
                      <span>{rp.a} vs {rp.b}</span>
                      <span className="text-gray-400">→</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </main>
      </div>
    </>
  );
}
