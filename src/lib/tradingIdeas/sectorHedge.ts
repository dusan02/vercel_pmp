/**
 * Sector-Aware Inverse Hedge Resolver for Trading Ideas
 *
 * Ensures every ticker receives a sector-matched inverse ETF hedge instead of
 * blindly falling back to `SQQQ` (3× Nasdaq-100 Bear), which is financially
 * inappropriate for Financials / Regional Banks, Energy, REITs, Healthcare,
 * Consumer Staples, or unknown sectors.
 */

import { normalizeSector } from '@/lib/utils/sectorIndustryValidator';

export interface SectorHedgeResolution {
  inverseSymbol: string;
  inverseLeverage: 1 | 2 | 3;
  inverseName: string;
  rationale: string;
}

const FINANCIAL_AND_BANK_SYMBOLS = new Set([
  // Sector & Regional Bank ETFs
  'KRE', 'KBE', 'KBWB', 'IAT', 'XLF', 'VFH', 'IYF', 'DPST', 'FAS',
  // Large-cap & Regional US Banks / Brokers / Custody / Insurers / Payments
  'JPM', 'BAC', 'WFC', 'C', 'GS', 'MS', 'USB', 'PNC', 'TFC',
  'KEY', 'RF', 'CFG', 'FITB', 'HBAN', 'ZION', 'CMA', 'WAL', 'FHN',
  'EWBC', 'CFR', 'PB', 'BOKF', 'OZK', 'SNV', 'VLY', 'MTB', 'NTRS',
  'STT', 'BK', 'SCHW', 'COF', 'DFS', 'AXP', 'SYF', 'ALLY', 'SOFI',
  'BLK', 'BX', 'KKR', 'APO', 'SPGI', 'MCO', 'ICE', 'CME', 'NDAQ',
  'BRK.B', 'BRK.A', 'CB', 'PGR', 'TRV', 'ALL', 'MET', 'PRU', 'AIG',
  'V', 'MA', 'PYPL', 'UBS', 'BCS', 'HSBC', 'RY', 'TD', 'BBVA', 'SAN',
]);

const SEMICONDUCTOR_SYMBOLS = new Set([
  'SOXX', 'SMH', 'SOXL', 'USD',
  'NVDA', 'AMD', 'AVGO', 'INTC', 'MU', 'QCOM', 'TXN', 'ADI',
  'KLAC', 'LRCX', 'AMAT', 'ASML', 'TSM', 'ARM', 'MRVL', 'NXPI',
  'ON', 'MCHP', 'MPWR', 'SWKS', 'QRVO', 'TER', 'ENTG',
]);

const ENERGY_SYMBOLS = new Set([
  'XLE', 'XOP', 'OIH', 'VDE', 'ERX',
  'XOM', 'CVX', 'COP', 'EOG', 'SLB', 'HAL', 'BKR', 'MPC', 'VLO',
  'PSX', 'OXY', 'DVN', 'FANG', 'KMI', 'WMB', 'OKE', 'EQNR', 'SHEL', 'BP',
]);

const REAL_ESTATE_SYMBOLS = new Set([
  'VNQ', 'IYR', 'XLRE', 'DRN',
  'PLD', 'AMT', 'EQIX', 'WELL', 'SPG', 'DLR', 'O', 'PSA', 'CCI', 'VICI', 'CBRE',
]);

const SMALL_CAP_SYMBOLS = new Set([
  'IWM', 'VTWO', 'VB', 'TNA', 'URTY', 'UWM',
]);

const TECH_NASDAQ_SYMBOLS = new Set([
  'QQQ', 'QQQM', 'TQQQ', 'QLD', 'XLK', 'IGV', 'VGT', 'FTEC',
  'MSFT', 'AAPL', 'ORCL', 'CRM', 'ADBE', 'NOW', 'INTU', 'PLTR',
  'PANW', 'CRWD', 'SNPS', 'CDNS', 'CSCO', 'IBM', 'SHOP', 'NET',
  'DDOG', 'SNOW', 'ZS', 'FTNT', 'ANET', 'DELL', 'HPQ', 'ACN', 'APP',
]);

const FINANCIAL_INDUSTRY_RE =
  /\b(bank|banks|banking|financial|insurance|capital markets|asset management|credit services|broker|thrift|mortgage)\b/i;

const SEMICONDUCTOR_INDUSTRY_RE = /\b(semiconductor|chip|wafer|foundry)\b/i;

const REAL_ESTATE_INDUSTRY_RE = /\b(reit|real estate)\b/i;

/**
 * Resolve a financially appropriate inverse ETF hedge given symbol, sector,
 * and industry.
 *
 * Guarantees:
 * - Financial Services & Regional Banks ALWAYS map to `SEF` (1× Short Financials),
 *   NEVER to `SQQQ` (3× Nasdaq-100 Tech Bear).
 * - Non-tech / unknown sectors map to broad-market `SH` (1× Short S&P 500),
 *   NEVER to `SQQQ`.
 * - `SQQQ` is restricted exclusively to Nasdaq-100 / Technology instruments.
 */
export function resolveSectorHedge(params: {
  symbol: string;
  sector?: string | null | undefined;
  industry?: string | null | undefined;
}): SectorHedgeResolution {
  const sym = params.symbol.toUpperCase().trim();
  const normalizedSector = params.sector ? normalizeSector(params.sector) : null;
  const industry = (params.industry ?? '').trim();

  // 1. Financials & Regional Banks — strictly NEVER SQQQ
  if (
    FINANCIAL_AND_BANK_SYMBOLS.has(sym) ||
    normalizedSector === 'Financial Services' ||
    (industry.length > 0 && FINANCIAL_INDUSTRY_RE.test(industry))
  ) {
    return {
      inverseSymbol: 'SEF',
      inverseLeverage: 1,
      inverseName: 'ProShares Short Financials (1×)',
      rationale: 'Financials / banking sector exposure — hedged via 1× Short Financials (SEF), never Nasdaq-100 tech bear (SQQQ).',
    };
  }

  // 2. Semiconductors
  if (
    SEMICONDUCTOR_SYMBOLS.has(sym) ||
    (industry.length > 0 && SEMICONDUCTOR_INDUSTRY_RE.test(industry))
  ) {
    return {
      inverseSymbol: 'SOXS',
      inverseLeverage: 3,
      inverseName: 'Direxion Daily Semiconductor Bear 3X',
      rationale: 'Semiconductor exposure — hedged via 3× Semiconductor Bear (SOXS).',
    };
  }

  // 3. Energy
  if (ENERGY_SYMBOLS.has(sym) || normalizedSector === 'Energy') {
    return {
      inverseSymbol: 'ERY',
      inverseLeverage: 2,
      inverseName: 'Direxion Daily Energy Bear 2X',
      rationale: 'Energy sector exposure — hedged via 2× Energy Bear (ERY).',
    };
  }

  // 4. Real Estate / REITs
  if (
    REAL_ESTATE_SYMBOLS.has(sym) ||
    normalizedSector === 'Real Estate' ||
    (industry.length > 0 && REAL_ESTATE_INDUSTRY_RE.test(industry))
  ) {
    return {
      inverseSymbol: 'SRS',
      inverseLeverage: 2,
      inverseName: 'ProShares UltraShort Real Estate (2×)',
      rationale: 'Real Estate / REIT exposure — hedged via 2× Real Estate Bear (SRS).',
    };
  }

  // 5. Small Caps (Russell 2000)
  if (SMALL_CAP_SYMBOLS.has(sym)) {
    return {
      inverseSymbol: 'RWM',
      inverseLeverage: 1,
      inverseName: 'ProShares Short Russell2000 (1×)',
      rationale: 'Small-cap Russell 2000 exposure — hedged via 1× Short Russell 2000 (RWM).',
    };
  }

  // 6. Technology / Nasdaq-100 only
  if (TECH_NASDAQ_SYMBOLS.has(sym) || normalizedSector === 'Technology') {
    return {
      inverseSymbol: 'SQQQ',
      inverseLeverage: 3,
      inverseName: 'ProShares UltraPro Short QQQ 3X',
      rationale: 'Technology / Nasdaq-100 exposure — hedged via 3× Nasdaq-100 Bear (SQQQ).',
    };
  }

  // 7. Broad Market & Non-Tech sectors (Healthcare, Consumer, Industrials, Utilities, Materials, Comm Services, Unknown)
  return {
    inverseSymbol: 'SH',
    inverseLeverage: 1,
    inverseName: 'ProShares Short S&P 500 (1×)',
    rationale: 'Broad-market or non-technology exposure — hedged conservatively via 1× Short S&P 500 (SH).',
  };
}
