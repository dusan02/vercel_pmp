import { prisma } from '@/lib/db/prisma';
import { shortName } from '@/lib/seo/metadata';

export type ForensicScreenerSlug =
  | 'share-cannibals'
  | 'fcf-exceeds-earnings'
  | 'accounting-red-flags';

export interface ForensicScreenerDef {
  slug: ForensicScreenerSlug;
  title: string;
  h1: string;
  description: string;
  keywords: string[];
  intro: string[];
  methodologyBullets: string[];
  disclaimer?: string;
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  faq: { q: string; a: string }[];
}

export interface ForensicScreenerRow {
  rank: number;
  symbol: string;
  name: string;
  sector: string | null;
  price: number | null;
  changePct: number | null;
  marketCapB: number | null;
  cells: Record<string, string>;
  sortMetric: number;
}

export interface AnnualFilingInput {
  symbol: string;
  fiscalYear: number;
  revenue: number | null;
  netIncome: number | null;
  netIncomeCommon: number | null;
  operatingCashFlow: number | null;
  capex: number | null;
  sharesOutstanding: number | null;
  sbc: number | null;
  totalAssets: number | null;
}

export interface ForensicTickerInput {
  symbol: string;
  name: string;
  sector: string | null;
  industry: string | null;
  price: number | null;
  changePct: number | null;
  marketCapB: number | null;
  healthScore: number | null;
  beneishScore: number | null;
}

/**
 * Staging / SEO experiment guard:
 * Until `FORENSIC_SCREENERS_PUBLIC=true` (scheduled after Jan 8 Wave 1 review),
 * forensic screeners render `noindex, follow` and remain excluded from sitemaps.
 */
export function areForensicScreenersPublic(
  raw: string | undefined = process.env.FORENSIC_SCREENERS_PUBLIC,
): boolean {
  return raw?.trim().toLowerCase() === 'true';
}

const ADR_BDC_UTILITY_NAME_RE =
  /(American Depositary|Depositary Shares|\bADR\b|\bp\.l\.c\.|\bplc\b|\bASA\b|\bA\.G\.|\bAG\b|\bN\.V\.|\bS\.A\.|\bSE\b|Lending Fund|Finance Corp|Capital Corp|Investment Corp|Royalty|Trust\b|\bLP\b|\bL\.P\.|Utilities\b|Emera\b|Fortis\b|Spire\b|Resources Corp)/i;

const NON_USD_REPORTERS = new Set([
  'IMO', 'CNQ', 'SU', 'CVE', 'NTR', 'GFL', 'EQX', 'SHOP', 'TRI',
  'RY', 'TD', 'BMO', 'BNS', 'CM', 'ENB', 'TRP', 'CP', 'CNI', 'FTS', 'EMA',
  'GIB', 'NVS',
]);

const EXCLUDED_SECTORS = new Set(['Financial Services', 'Real Estate', 'Utilities']);

export function isCleanUsOperatingStock(t: ForensicTickerInput, minMcapB = 2.5): boolean {
  if ((t.marketCapB ?? 0) < minMcapB || (t.price ?? 0) <= 0) return false;
  if (t.sector && EXCLUDED_SECTORS.has(t.sector)) return false;
  if (NON_USD_REPORTERS.has(t.symbol.toUpperCase())) return false;
  if (ADR_BDC_UTILITY_NAME_RE.test(t.name)) return false;
  if (t.industry && /utilities|reit|bank|asset management|credit|insurance/i.test(t.industry)) {
    return false;
  }
  return true;
}

/**
 * Deduplicate dual-class share siblings (e.g. FOXA vs FOX, GOOGL vs GOOG),
 * keeping the higher market-cap primary listing.
 */
export function deduplicateDualClassRows<T extends { symbol: string; name: string; marketCapB: number | null }>(
  rows: T[],
): T[] {
  const bestByCorpKey = new Map<string, T>();
  for (const r of rows) {
    const corpKey = shortName(r.name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || r.symbol;
    const prev = bestByCorpKey.get(corpKey);
    if (!prev || (r.marketCapB ?? 0) > (prev.marketCapB ?? 0)) {
      bestByCorpKey.set(corpKey, r);
    }
  }
  const kept = new Set(Array.from(bestByCorpKey.values()).map((r) => r.symbol));
  return rows.filter((r) => kept.has(r.symbol));
}

export function evaluateQuietCannibals(
  tickers: ForensicTickerInput[],
  filingsBySymbol: Map<string, AnnualFilingInput[]>,
): ForensicScreenerRow[] {
  const candidates: Omit<ForensicScreenerRow, 'rank'>[] = [];

  for (const t of tickers) {
    if (!isCleanUsOperatingStock(t, 2.5)) continue;
    if ((t.healthScore ?? 0) < 60) continue;

    const rows = filingsBySymbol.get(t.symbol);
    if (!rows || rows.length < 4) continue;
    const recent4 = rows.slice(-4);
    if (recent4[3]!.fiscalYear - recent4[0]!.fiscalYear !== 3 || recent4[3]!.fiscalYear < 2024) continue;

    const shares = recent4.map((r) => r.sharesOutstanding);
    if (shares.some((s) => s == null || !Number.isFinite(s) || s <= 0)) continue;
    const sArr = shares as number[];

    const yoy = [1, 2, 3].map((i) => (sArr[i]! - sArr[i - 1]!) / sArr[i - 1]!);
    // Reject split artifacts (>22% single-year drop), require organic reduction EVERY year (<= -0.8%/yr),
    // and require active latest-year reduction <= -2.5% (eliminates paused programs coasting on prior-year ASR carry-over, e.g. ADM FY25)
    if (yoy.some((y) => y < -0.22 || y > -0.008) || yoy[2]! > -0.025) continue;

    const net3yPct = ((sArr[3]! - sArr[0]!) / sArr[0]!) * 100;
    if (net3yPct > -8.0) continue;

    const fcfs: number[] = [];
    const sbcs: number[] = [];
    const nis: number[] = [];
    let sbcReportedYears = 0;
    let validCash = true;

    for (const r of recent4.slice(1)) {
      const ni = r.netIncomeCommon ?? r.netIncome;
      if (r.operatingCashFlow == null || r.capex == null || ni == null || ni <= 0 || !r.revenue || r.revenue <= 0) {
        validCash = false;
        break;
      }
      const fcf = r.operatingCashFlow - Math.abs(r.capex);
      if (fcf <= 0) {
        validCash = false;
        break;
      }
      if (r.sbc != null && Number.isFinite(r.sbc)) {
        sbcReportedYears++;
        sbcs.push(Math.abs(r.sbc));
      } else {
        sbcs.push(0);
      }
      fcfs.push(fcf);
      nis.push(ni);
    }
    // Never treat missing NULL SBC tags as $0 SBC
    if (!validCash || sbcReportedYears < 2) continue;

    const sumFcf = fcfs.reduce((a, b) => a + b, 0);
    const sumSbc = sbcs.reduce((a, b) => a + b, 0);
    const sbcPctFcf = (sumSbc / sumFcf) * 100;
    if (sbcPctFcf > 22.0) continue;

    const mcapUsd = (t.marketCapB ?? 0) * 1e9;
    const gaapPe = mcapUsd / nis[2]!;
    const pFcf = mcapUsd / fcfs[2]!;
    if (pFcf < 4 || pFcf > 24 || gaapPe > 30) continue;

    candidates.push({
      symbol: t.symbol,
      name: t.name,
      sector: t.sector,
      price: t.price,
      changePct: t.changePct,
      marketCapB: t.marketCapB,
      sortMetric: net3yPct, // most negative first
      cells: {
        netShares3y: `${net3yPct.toFixed(1)}%`,
        yoySeries: yoy.map((y) => `${(y * 100).toFixed(1)}%`).join(' · '),
        sbcPctFcf: `${sbcPctFcf.toFixed(1)}%`,
        pFcf: `${pFcf.toFixed(1)}×`,
        gaapPe: `${gaapPe.toFixed(1)}×`,
        health: `${Math.round(t.healthScore ?? 0)}`,
      },
    });
  }

  candidates.sort((a, b) => a.sortMetric - b.sortMetric);
  return deduplicateDualClassRows(candidates).map((r, idx) => ({ ...r, rank: idx + 1 }));
}

export function evaluateHiddenFcfMonsters(
  tickers: ForensicTickerInput[],
  filingsBySymbol: Map<string, AnnualFilingInput[]>,
): ForensicScreenerRow[] {
  const candidates: Omit<ForensicScreenerRow, 'rank'>[] = [];

  for (const t of tickers) {
    if (!isCleanUsOperatingStock(t, 2.5)) continue;
    if ((t.healthScore ?? 0) < 60) continue;

    const rows = filingsBySymbol.get(t.symbol);
    if (!rows || rows.length < 3) continue;
    const recent3 = rows.slice(-3);
    if (recent3[2]!.fiscalYear - recent3[0]!.fiscalYear !== 2 || recent3[2]!.fiscalYear < 2024) continue;

    const nis: number[] = [];
    const fcfs: number[] = [];
    const sbcs: number[] = [];
    const revs: number[] = [];
    let sbcReportedYears = 0;
    let valid = true;

    for (const r of recent3) {
      const ni = r.netIncomeCommon ?? r.netIncome;
      if (r.operatingCashFlow == null || r.capex == null || ni == null || ni <= 0 || !r.revenue || r.revenue <= 0) {
        valid = false;
        break;
      }
      // Reject depressed one-off impairment denominators (require GAAP net margin >= 4%)
      if (ni / r.revenue < 0.04) {
        valid = false;
        break;
      }
      const fcf = r.operatingCashFlow - Math.abs(r.capex);
      const ratio = fcf / ni;
      // Structural 1.15x..2.80x band in EVERY year + FCF margin >= 10%
      if (fcf <= 0 || ratio < 1.15 || ratio > 2.8 || fcf / r.revenue < 0.1) {
        valid = false;
        break;
      }
      if (r.sbc != null && Number.isFinite(r.sbc)) {
        sbcReportedYears++;
        sbcs.push(Math.abs(r.sbc));
      } else {
        sbcs.push(0);
      }
      nis.push(ni);
      fcfs.push(fcf);
      revs.push(r.revenue);
    }
    if (!valid || sbcReportedYears < 2) continue;

    const sumNi = nis.reduce((a, b) => a + b, 0);
    const sumFcf = fcfs.reduce((a, b) => a + b, 0);
    const sumSbc = sbcs.reduce((a, b) => a + b, 0);
    const sbcPctFcf = (sumSbc / sumFcf) * 100;
    const fcfExSbcToNi = (sumFcf - sumSbc) / sumNi;

    if (sumFcf / sumNi < 1.25 || fcfExSbcToNi < 1.1 || sbcPctFcf > 22.0) continue;

    const mcapUsd = (t.marketCapB ?? 0) * 1e9;
    const gaapPe = mcapUsd / nis[2]!;
    const pFcf = mcapUsd / fcfs[2]!;
    if (pFcf < 5 || pFcf > 22 || gaapPe > 45 || gaapPe - pFcf < 4.0) continue;

    candidates.push({
      symbol: t.symbol,
      name: t.name,
      sector: t.sector,
      price: t.price,
      changePct: t.changePct,
      marketCapB: t.marketCapB,
      sortMetric: fcfExSbcToNi,
      cells: {
        fcfExSbcToNi: `${fcfExSbcToNi.toFixed(2)}×`,
        yearlyRatios: [0, 1, 2].map((i) => `${(fcfs[i]! / nis[i]!).toFixed(2)}×`).join(' · '),
        pFcf: `${pFcf.toFixed(1)}×`,
        gaapPe: `${gaapPe.toFixed(1)}×`,
        sbcPctFcf: `${sbcPctFcf.toFixed(1)}%`,
        fcfMargin: `${((fcfs[2]! / revs[2]!) * 100).toFixed(1)}%`,
      },
    });
  }

  candidates.sort((a, b) => b.sortMetric - a.sortMetric);
  return deduplicateDualClassRows(candidates).map((r, idx) => ({ ...r, rank: idx + 1 }));
}

export function evaluateForensicRedFlags(
  tickers: ForensicTickerInput[],
  filingsBySymbol: Map<string, AnnualFilingInput[]>,
): ForensicScreenerRow[] {
  const candidates: Omit<ForensicScreenerRow, 'rank'>[] = [];

  for (const t of tickers) {
    if (!isCleanUsOperatingStock(t, 3.0)) continue;

    const rows = filingsBySymbol.get(t.symbol);
    if (!rows || rows.length < 4) continue;
    const recent4 = rows.slice(-4);
    if (recent4[3]!.fiscalYear - recent4[0]!.fiscalYear !== 3 || recent4[3]!.fiscalYear < 2024) continue;

    const shares = recent4.map((r) => r.sharesOutstanding);
    if (shares.some((s) => s == null || !Number.isFinite(s) || s <= 0)) continue;
    const sArr = shares as number[];
    const yoySh = [1, 2, 3].map((i) => (sArr[i]! - sArr[i - 1]!) / sArr[i - 1]!);
    // Reject unadjusted forward/reverse splits (>40% jump or >25% drop in 1 yr)
    if (yoySh.some((y) => y > 0.4 || y < -0.25)) continue;
    const shChg3yPct = ((sArr[3]! - sArr[0]!) / sArr[0]!) * 100;

    const latest = recent4[3]!;
    const prev = recent4[2]!;
    const niLat = latest.netIncomeCommon ?? latest.netIncome;
    const niPrev = prev.netIncomeCommon ?? prev.netIncome;
    if (
      niLat == null ||
      niPrev == null ||
      latest.operatingCashFlow == null ||
      prev.operatingCashFlow == null ||
      !latest.revenue ||
      latest.revenue <= 0 ||
      !latest.totalAssets ||
      latest.totalAssets <= 0
    ) {
      continue;
    }
    if (niLat < 50e6 || niPrev < 20e6) continue;
    // Exclude one-off divestiture / discontinued-ops windfalls
    if (niLat / latest.revenue > 0.4) continue;

    const fcfLat = latest.operatingCashFlow - Math.abs(latest.capex ?? 0);
    const fcfPrev = prev.operatingCashFlow - Math.abs(prev.capex ?? 0);
    const ni2y = niLat + niPrev;
    const fcf2y = fcfLat + fcfPrev;
    const fcfConv2y = fcf2y / ni2y;
    if (fcfConv2y >= 0.5) continue;

    const accrualPct = ((niLat - latest.operatingCashFlow) / latest.totalAssets) * 100;
    const beneish = t.beneishScore;

    const signals: string[] = [];
    if (fcfConv2y < 0.35) signals.push('2Y Cash Conv <35%');
    if (fcfLat < 0) signals.push('Neg FCF');
    if (accrualPct > 3.0) signals.push('High Accruals');
    if (beneish != null && beneish > -1.78) signals.push('Beneish >-1.78');
    if (shChg3yPct > 3.0) signals.push('Dilution');
    if (signals.length < 3) continue;

    candidates.push({
      symbol: t.symbol,
      name: t.name,
      sector: t.sector,
      price: t.price,
      changePct: t.changePct,
      marketCapB: t.marketCapB,
      sortMetric: signals.length * 1000 - fcfConv2y * 100,
      cells: {
        signals: `${signals.length} (${signals.slice(0, 2).join(', ')})`,
        fcfConv2y: `${(fcfConv2y * 100).toFixed(0)}%`,
        gaapNi2y: `$${Math.round(ni2y / 1e6).toLocaleString('en-US')}M`,
        fcf2y: `${fcf2y < 0 ? '-' : ''}$${Math.round(Math.abs(fcf2y) / 1e6).toLocaleString('en-US')}M`,
        beneish: beneish != null ? beneish.toFixed(2) : '—',
        dilution3y: `${shChg3yPct >= 0 ? '+' : ''}${shChg3yPct.toFixed(1)}%`,
      },
    });
  }

  candidates.sort((a, b) => b.sortMetric - a.sortMetric);
  return deduplicateDualClassRows(candidates).map((r, idx) => ({ ...r, rank: idx + 1 }));
}

export const FORENSIC_SCREENERS: ReadonlyArray<ForensicScreenerDef> = [
  {
    slug: 'share-cannibals',
    title: 'Quiet Share Cannibals — Real Net Buybacks After SBC Dilution',
    h1: 'Quiet Share Cannibals (Net of SBC)',
    description:
      'US companies retiring 8%+ of their total diluted shares over 3 consecutive SEC fiscal years even after accounting for Stock-Based Compensation (SBC), with positive FCF and reasonable multiples.',
    keywords: [
      'share cannibals',
      'net buyback screener',
      'buybacks net of sbc',
      'shrinking share count stocks',
      'uber cannibals stocks',
    ],
    intro: [
      'Many companies headline billion-dollar repurchase authorizations while issuing new equity through Stock-Based Compensation (SBC) and option exercises. This forensic SEC XBRL screen ignores press-release authorizations and tracks actual 3-year share-count reduction (weighted-average diluted shares, or combined Class A+B cover-page shares for dual-class issuers).',
      'To pass all 6 rules, a USD-reporting operating company ($2.5B+ market cap) must reduce its share count every single year for 3 straight years (≥ 2.5% in the latest year and ≥ 8% cumulative), report explicit ASC 718 SBC expense ≤ 22% of Free Cash Flow, maintain positive GAAP earnings and FCF in every year, and trade at ≤ 24× P/FCF.',
    ],
    methodologyBullets: [
      '1. Clean USD Universe: Operating stocks ≥ $2.5B market cap (excludes financials, BDCs, REITs, utilities, ADRs, and non-USD 40-F/20-F reporters).',
      '2. Unbroken & Active Reduction: Share count must decline ≥ 0.8% in EVERY fiscal year across a 3-year span, ≥ 2.5% in the latest fiscal year (filters out paused programs coasting on prior-year ASR averaging), and ≥ 8% cumulative.',
      '3. Anti-Split & Dual-Class Guard: Excludes single-year drops > 22% or spikes > 40% (unadjusted split artifacts) and deduplicates dual-class listings (e.g., combined Class A+B Fox Corp equity kept under FOXA).',
      '4. Explicit ASC 718 SBC Guardrail: Requires non-null SEC XBRL SBC tags with 3-year SBC expense ≤ 22% of 3-year FCF. (Note: GAAP SBC expense is amortized grant-date fair value — not dollar-equivalent to market-price cash buybacks — and serves as an economic compensation-intensity ceiling.)',
      '5. Real Cash & Solvency Backing: Positive GAAP Net Income and positive Free Cash Flow (OCF − Capex) in all 3 years, plus composite Health Score ≥ 60/100.',
      '6. Valuation Discipline: Trailing P/FCF ≤ 24× (and ≥ 4×) alongside GAAP P/E ≤ 30×.',
    ],
    columns: [
      { key: 'netShares3y', label: '3Y Net Shares', align: 'right' },
      { key: 'yoySeries', label: 'Yr-by-Yr Δ%', align: 'right' },
      { key: 'sbcPctFcf', label: '3Y SBC / FCF', align: 'right' },
      { key: 'pFcf', label: 'P/FCF', align: 'right' },
      { key: 'gaapPe', label: 'GAAP P/E', align: 'right' },
      { key: 'health', label: 'Health', align: 'right' },
    ],
    faq: [
      {
        q: 'What is the difference between weighted-average diluted shares and period-end shares outstanding?',
        a: 'Weighted-average diluted shares (from the Income Statement) measure the time-weighted share count across the full fiscal year including dilutive unvested RSUs and in-the-money options under the treasury-stock method. Period-end shares (from the Balance Sheet or 10-K cover page) reflect exact common shares outstanding on the final day of the fiscal year. Requiring ≥ 2.5% reduction in the latest year prevents mid-year prior-period ASR averaging from masquerading as an active buyback.',
      },
      {
        q: 'Can you subtract GAAP SBC expense directly from cash spent on buybacks?',
        a: 'No. Cash repurchases reflect actual dollars spent at current market prices, whereas GAAP SBC expense (ASC 718) is grant-date fair value amortized over a multi-year vesting schedule. We therefore never use (Buyback $ − SBC $) as a net-buyback formula; instead, actual share-count change measures net dilution while SBC / FCF ≤ 22% bounds compensation intensity.',
      },
      {
        q: 'How are stock splits prevented from distorting the screen?',
        a: 'Any single-year share drop greater than 22% or spike greater than 40% is automatically excluded as a potential unadjusted reverse/forward split or restructuring artifact.',
      },
    ],
  },
  {
    slug: 'fcf-exceeds-earnings',
    title: 'Hidden FCF Monsters — Free Cash Flow Exceeding GAAP Earnings',
    h1: 'Hidden FCF Monsters (FCF > GAAP Net Income)',
    description:
      'US stocks whose real Free Cash Flow after Capex and Stock-Based Compensation consistently exceeds GAAP Net Income across 3 consecutive fiscal years — trading cheaper on P/FCF than optical P/E.',
    keywords: [
      'free cash flow exceeds net income',
      'low pfcf high pe stocks',
      'hidden free cash flow stocks',
      'fcf vs gaap earnings screener',
    ],
    intro: [
      'Acquisition amortization, conservative depreciation schedules, and upfront customer billings can depress GAAP Net Income for years — making strong cash generators appear optically expensive on a traditional P/E screen.',
      'This screen isolates US operating companies where Free Cash Flow exceeded GAAP Net Income by 15%–180% in every single one of the last 3 fiscal years — and STILL exceeded GAAP Net Income by ≥ 10% even after subtracting 100% of Stock-Based Compensation as a real cash expense.',
    ],
    methodologyBullets: [
      'Structural Consistency: FCF / GAAP Net Income between 1.15× and 2.80× in EVERY single year for 3 straight years (eliminates one-off goodwill impairment spikes).',
      'Ex-SBC Proof: (3Y FCF − 3Y SBC) / 3Y GAAP Net Income ≥ 1.10×, with SBC ≤ 22% of FCF.',
      'Margin & Solvency Floor: GAAP Net Margin ≥ 4%, FCF Margin ≥ 10%, Health Score ≥ 60.',
      'Valuation Arbitrage: Optical GAAP P/E at least 4.0× higher than actual P/FCF (with P/FCF ≤ 22×).',
    ],
    columns: [
      { key: 'fcfExSbcToNi', label: '3Y FCF/NI (ex-SBC)', align: 'right' },
      { key: 'yearlyRatios', label: 'Yr-by-Yr FCF/NI', align: 'right' },
      { key: 'pFcf', label: 'P/FCF', align: 'right' },
      { key: 'gaapPe', label: 'GAAP P/E', align: 'right' },
      { key: 'sbcPctFcf', label: 'SBC / FCF', align: 'right' },
      { key: 'fcfMargin', label: 'FCF Margin', align: 'right' },
    ],
    faq: [
      {
        q: 'Why subtract Stock-Based Compensation from Free Cash Flow?',
        a: 'GAAP Operating Cash Flow adds back SBC as a non-cash charge. High-SBC companies can show inflated FCF while diluting shareholders; subtracting SBC proves the excess cash generation is genuine.',
      },
      {
        q: 'Why cap yearly FCF / Net Income at 2.80×?',
        a: 'Ratios of 10× or 100× almost always reflect a one-time GAAP write-down (shrinking the Net Income denominator near zero) rather than structural cash generation.',
      },
    ],
  },
  {
    slug: 'accounting-red-flags',
    title: 'Forensic Cash & Accrual Watchlist — GAAP Profit vs. Weak Cash Flow',
    h1: 'Forensic Cash-Conversion & Accrual Watchlist',
    description:
      'Quantitative forensic screen flagging US companies reporting positive GAAP profits alongside weak 2-year free-cash-flow conversion, elevated accruals, Beneish M-Score alerts, or share dilution.',
    keywords: [
      'forensic accounting screener',
      'beneish m score stocks',
      'high accruals weak cash flow stocks',
      'earnings quality red flags',
    ],
    intro: [
      'Headline GAAP profitability does not always translate into cash for shareholders. Heavy capital-expenditure cycles, working-capital build-ups, aggressive revenue recognition, or ongoing share issuance can leave Free Cash Flow negative despite strong reported earnings.',
      'This watchlist highlights US operating companies ($3B+ market cap) reporting positive GAAP Net Income over the past 2 fiscal years while converting less than 50% into Free Cash Flow and triggering at least 3 quantitative warning signals.',
    ],
    methodologyBullets: [
      'Universe: US operating stocks ≥ $3B market cap (excludes financials, BDCs, REITs, utilities, and unadjusted stock splits).',
      'Baseline GAAP Profitability: Positive GAAP Net Income in both of the last 2 fiscal years (≥ $50M latest FY).',
      'Multi-Signal Threshold: 2-year cumulative FCF / GAAP NI < 50% PLUS at least 3 of 5 signals: (1) 2Y FCF conversion < 35%, (2) Negative latest FCF, (3) Accruals (NI − OCF) / Assets > 3%, (4) Beneish M-Score > −1.78, (5) 3Y net share dilution > +3%.',
    ],
    disclaimer:
      'Quantitative screening notice: Statistical divergence between GAAP Net Income and Free Cash Flow often reflects legitimate heavy Capex investment cycles (e.g., data-center or fleet expansion) or working-capital timing — NOT proof of accounting impropriety or fraud. Always read the underlying SEC Form 10-K footnotes.',
    columns: [
      { key: 'signals', label: 'Signals Triggered', align: 'left' },
      { key: 'fcfConv2y', label: '2Y Cash Conv.', align: 'right' },
      { key: 'gaapNi2y', label: '2Y GAAP NI', align: 'right' },
      { key: 'fcf2y', label: '2Y FCF', align: 'right' },
      { key: 'beneish', label: 'Beneish M', align: 'right' },
      { key: 'dilution3y', label: '3Y Shares Δ%', align: 'right' },
    ],
    faq: [
      {
        q: 'Does appearing on this watchlist mean a company is committing fraud?',
        a: 'No. Major infrastructure or AI Capex cycles (for example, cloud data-center buildouts) naturally depress Free Cash Flow below GAAP Net Income. Treat these flags as prompts to inspect cash-flow statements and 10-K footnotes.',
      },
      {
        q: 'What is the Beneish M-Score threshold of -1.78?',
        a: 'Developed by Professor Messod Beneish, an M-Score greater than -1.78 indicates financial-statement ratios (receivables, margins, asset quality, accruals) that warrant closer earnings-quality scrutiny.',
      },
    ],
  },
];

const FORENSIC_MAP = new Map<string, ForensicScreenerDef>(
  FORENSIC_SCREENERS.map((d) => [d.slug, d]),
);

export function getForensicScreener(slug: string): ForensicScreenerDef | undefined {
  return FORENSIC_MAP.get(slug);
}

export async function getForensicScreenerRows(
  slug: ForensicScreenerSlug,
  limit = 40,
): Promise<ForensicScreenerRow[]> {
  const rawTickers = await prisma.ticker.findMany({
    where: {
      assetType: 'STOCK',
      lastPrice: { gt: 0 },
      lastMarketCap: { gte: 2.5 },
    },
    select: {
      symbol: true,
      name: true,
      sector: true,
      industry: true,
      lastPrice: true,
      lastChangePct: true,
      lastMarketCap: true,
      analysisCache: {
        select: {
          healthScore: true,
          beneishScore: true,
        },
      },
    },
  });

  const tickers: ForensicTickerInput[] = rawTickers.map((t) => ({
    symbol: t.symbol,
    name: t.name || t.symbol,
    sector: t.sector,
    industry: t.industry,
    price: t.lastPrice,
    changePct: t.lastChangePct,
    marketCapB: t.lastMarketCap,
    healthScore: t.analysisCache?.healthScore ?? null,
    beneishScore: t.analysisCache?.beneishScore ?? null,
  }));

  const eligibleSymbols = tickers.filter((t) => isCleanUsOperatingStock(t, 2.5)).map((t) => t.symbol);
  if (eligibleSymbols.length === 0) return [];

  const rawFilings = await prisma.financialStatement.findMany({
    where: {
      symbol: { in: eligibleSymbols },
      fiscalPeriod: 'FY',
      fiscalYear: { gte: 2020 },
    },
    select: {
      symbol: true,
      fiscalYear: true,
      revenue: true,
      netIncome: true,
      netIncomeCommon: true,
      operatingCashFlow: true,
      capex: true,
      sharesOutstanding: true,
      sbc: true,
      totalAssets: true,
    },
    orderBy: [{ symbol: 'asc' }, { fiscalYear: 'asc' }],
  });

  const filingsBySymbol = new Map<string, AnnualFilingInput[]>();
  for (const f of rawFilings) {
    const arr = filingsBySymbol.get(f.symbol) ?? [];
    arr.push(f);
    filingsBySymbol.set(f.symbol, arr);
  }

  let rows: ForensicScreenerRow[] = [];
  if (slug === 'share-cannibals') {
    rows = evaluateQuietCannibals(tickers, filingsBySymbol);
  } else if (slug === 'fcf-exceeds-earnings') {
    rows = evaluateHiddenFcfMonsters(tickers, filingsBySymbol);
  } else if (slug === 'accounting-red-flags') {
    rows = evaluateForensicRedFlags(tickers, filingsBySymbol);
  }

  return rows.slice(0, limit);
}
