/**
 * PMP Data Hygiene, Signal Logic & UI Fix Pack — Unit & Regression Tests
 *
 * Covers all 5 areas of the strict SEO-freeze compliant fix pack:
 *  A. Market Calendar Handling (weekends, Sunday evening, US holidays incl. 2027-01-01, pre/live/after)
 *  B. GICS Sector Hygiene (central normalizeSector, toGicsSectorName, SIC mapping, BK/EA overrides)
 *  C. Sector-Aware Hedging Recommendations (Regional Banks / Financials NEVER receive SQQQ)
 *  D. Trading Calculator & Capitulation Signal Logic (200W SMA RSI 25-30 gap, zero/NaN guards, 1x/2x/3x hedge)
 *  E. UI Navigation Header Hygiene (no duplicate StandaloneHeader under PageHeader layout)
 */

import fs from 'fs';
import path from 'path';
import { describe, it, expect } from '@jest/globals';

import {
  detectSession,
  isMarketHoliday,
  getSessionDateStr,
} from '@/lib/utils/timeUtils';
import { getPricingState, PriceState } from '@/lib/utils/pricingStateMachine';
import {
  normalizeSector,
  toGicsSectorName,
  VALID_SECTORS,
} from '@/lib/utils/sectorIndustryValidator';
import { getSectorFromSic } from '@/lib/utils/sectorMapping';
import { SECTOR_INDUSTRY_OVERRIDES } from '@/data/sectorIndustryOverrides';
import { resolveSectorHedge } from '@/lib/tradingIdeas/sectorHedge';
import {
  resolvePairConfig,
  type TrancheLevelPlan,
} from '@/lib/tradingIdeas/dipTypesAndMath';
import { evaluateAntiFomoSemafor } from '@/lib/tradingIdeas/dipEngine';
import { calculateWeightedTranches } from '@/lib/tradingIdeas/dipClientMath';

// ============================================================================
// AREA A — MARKET CALENDAR HANDLING (Weekends & US Holidays)
// ============================================================================

describe('Area A — Market Calendar Handling', () => {
  it('returns closed and WEEKEND_FROZEN on Saturday', () => {
    const saturdayNoonET = new Date('2026-12-26T12:00:00-05:00'); // Saturday
    expect(detectSession(saturdayNoonET)).toBe('closed');
    const state = getPricingState(saturdayNoonET);
    expect(state.state).toBe(PriceState.WEEKEND_FROZEN);
    expect(state.canOverwrite).toBe(false);
  });

  it('returns closed and WEEKEND_FROZEN all day Sunday (including Sunday evening 19:00 ET)', () => {
    const sundayMorningET = new Date('2026-12-27T09:00:00-05:00');
    const sundayEveningET = new Date('2026-12-27T19:00:00-05:00');
    const sundayLateET = new Date('2026-12-27T22:30:00-05:00');

    for (const dt of [sundayMorningET, sundayEveningET, sundayLateET]) {
      expect(detectSession(dt)).toBe('closed');
      const state = getPricingState(dt);
      expect(state.state).toBe(PriceState.WEEKEND_FROZEN);
      expect(state.canOverwrite).toBe(false);
    }
  });

  it('returns closed and WEEKEND_FROZEN on New Year Day 2027-01-01 (Friday) and major US holidays', () => {
    const newYears2027Pre = new Date('2027-01-01T07:30:00-05:00');
    const newYears2027Mid = new Date('2027-01-01T11:00:00-05:00');
    const mlk2027 = new Date('2027-01-18T11:00:00-05:00');
    const christmas2026 = new Date('2026-12-25T11:00:00-05:00');

    for (const dt of [newYears2027Pre, newYears2027Mid, mlk2027, christmas2026]) {
      expect(isMarketHoliday(dt)).toBe(true);
      expect(detectSession(dt)).toBe('closed');
      const state = getPricingState(dt);
      expect(state.state).toBe(PriceState.WEEKEND_FROZEN);
      expect(state.canOverwrite).toBe(false);
    }
  });

  it('detects standard weekday pre-market, regular live hours, and after-hours accurately', () => {
    const pre = new Date('2026-12-29T06:30:00-05:00'); // Tuesday pre-market
    const live = new Date('2026-12-29T11:00:00-05:00'); // Tuesday regular hours
    const after = new Date('2026-12-29T17:30:00-05:00'); // Tuesday after-hours
    const overnight = new Date('2026-12-29T21:30:00-05:00'); // Tuesday overnight

    expect(isMarketHoliday(pre)).toBe(false);
    expect(detectSession(pre)).toBe('pre');
    expect(getPricingState(pre).state).toBe(PriceState.PRE_MARKET_LIVE);

    expect(detectSession(live)).toBe('live');
    expect(getPricingState(live).state).toBe(PriceState.LIVE);

    expect(detectSession(after)).toBe('after');
    expect(getPricingState(after).state).toBe(PriceState.AFTER_HOURS_LIVE);

    expect(detectSession(overnight)).toBe('closed');
    expect(getPricingState(overnight).state).toBe(PriceState.OVERNIGHT_FROZEN);
  });

  it('computes ET session date without UTC day-rollover drift', () => {
    // 2026-12-29 21:00 ET is already 2026-12-30 02:00 UTC
    const lateEveningET = new Date('2026-12-29T21:00:00-05:00');
    expect(getSessionDateStr(lateEveningET)).toBe('2026-12-29');
  });
});

// ============================================================================
// AREA B — GICS SECTOR HYGIENE
// ============================================================================

describe('Area B — GICS Sector Hygiene', () => {
  it('normalizes all 11 official GICS sector names to PMP canonical sectors', () => {
    expect(normalizeSector('Information Technology')).toBe('Technology');
    expect(normalizeSector('Financials')).toBe('Financial Services');
    expect(normalizeSector('Health Care')).toBe('Healthcare');
    expect(normalizeSector('Consumer Discretionary')).toBe('Consumer Cyclical');
    expect(normalizeSector('Consumer Staples')).toBe('Consumer Defensive');
    expect(normalizeSector('Communication Services')).toBe('Communication Services');
    expect(normalizeSector('Industrials')).toBe('Industrials');
    expect(normalizeSector('Energy')).toBe('Energy');
    expect(normalizeSector('Materials')).toBe('Basic Materials');
    expect(normalizeSector('Real Estate')).toBe('Real Estate');
    expect(normalizeSector('Utilities')).toBe('Utilities');
  });

  it('handles case, whitespace, underscores, provider aliases, and rejects garbage/unknown values cleanly', () => {
    expect(normalizeSector('TECHNOLOGY')).toBe('Technology');
    expect(normalizeSector('HEALTH_CARE')).toBe('Healthcare');
    expect(normalizeSector('  regional banks  ')).toBe('Financial Services');
    expect(normalizeSector('Telecommunication Services')).toBe('Communication Services');
    expect(normalizeSector('Exchange-Traded Fund')).toBe('ETF');

    // Garbage / placeholders must NOT collide with real sectors via substring match
    expect(normalizeSector('Unknown')).toBe('Other');
    expect(normalizeSector('Unrecognized')).toBe('Other');
    expect(normalizeSector('N/A')).toBe('Other');
    expect(normalizeSector('Services')).toBe('Other');
    expect(normalizeSector('est')).toBe('Other');
    expect(normalizeSector('K')).toBe('Other');
    expect(normalizeSector(null)).toBe('Other');
    expect(normalizeSector('')).toBe('Other');

    // Every normalized value is strictly inside VALID_SECTORS
    for (const raw of ['Information Technology', 'Financials', 'Health Care', 'Unknown', 'ETF']) {
      expect(VALID_SECTORS).toContain(normalizeSector(raw));
    }
  });

  it('converts canonical sectors to official GICS sector labels', () => {
    expect(toGicsSectorName('Technology')).toBe('Information Technology');
    expect(toGicsSectorName('Financial Services')).toBe('Financials');
    expect(toGicsSectorName('Healthcare')).toBe('Health Care');
    expect(toGicsSectorName('Consumer Cyclical')).toBe('Consumer Discretionary');
    expect(toGicsSectorName('Consumer Defensive')).toBe('Consumer Staples');
    expect(toGicsSectorName('Basic Materials')).toBe('Materials');
  });

  it('maps SIC codes accurately without dead branches (Food Stores -> Consumer Defensive, Motion Pictures -> Comm Services)', () => {
    expect(getSectorFromSic(5411)).toBe('Consumer Defensive'); // Grocery / Food Stores (previously swallowed by 5200-5999)
    expect(getSectorFromSic(7812)).toBe('Communication Services'); // Motion Picture & Video Production
    expect(getSectorFromSic(2711)).toBe('Communication Services'); // Newspapers / Publishing
    expect(getSectorFromSic(6021)).toBe('Financial Services'); // National Commercial Banks
    expect(getSectorFromSic(6798)).toBe('Real Estate'); // REITs
  });

  it('provides clean overrides for previously Unknown DB tickers (BK, EA)', () => {
    expect(SECTOR_INDUSTRY_OVERRIDES['BK']?.sector).toBe('Financial Services');
    expect(SECTOR_INDUSTRY_OVERRIDES['EA']?.sector).toBe('Communication Services');
  });
});

// ============================================================================
// AREA C — SECTOR-AWARE HEDGING RECOMMENDATIONS (NO SQQQ FOR BANKS/NON-TECH)
// ============================================================================

describe('Area C — Sector-Aware Hedging Recommendations', () => {
  it('NEVER assigns SQQQ to Regional Banks, Bank ETFs, or Financial Services tickers', () => {
    const financialCases = [
      { symbol: 'KRE', sector: 'ETF', industry: 'Regional Banks' },
      { symbol: 'KBE', sector: 'ETF', industry: 'Banks' },
      { symbol: 'XLF', sector: 'ETF', industry: 'Financials' },
      { symbol: 'ZION', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'KEY', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'RF', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'CFG', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'FITB', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'HBAN', sector: 'Financial Services', industry: 'Banks - Regional' },
      { symbol: 'JPM', sector: 'Financial Services', industry: 'Banks' },
      { symbol: 'BAC', sector: 'Financial Services', industry: 'Banks' },
      { symbol: 'CUSTOMBANK', sector: 'Financials', industry: 'Regional Banks' },
      { symbol: 'UNK_FIN', sector: null, industry: 'State Commercial Banks' },
    ];

    for (const c of financialCases) {
      const hedge = resolveSectorHedge(c);
      expect(hedge.inverseSymbol).not.toBe('SQQQ');
      expect(hedge.inverseSymbol).toBe('SEF');
      expect(hedge.inverseLeverage).toBe(1);

      const resolved = resolvePairConfig(c.symbol, { sector: c.sector, industry: c.industry });
      expect(resolved.config.inverseSymbol).not.toBe('SQQQ');
      expect(resolved.config.inverseSymbol).toBe('SEF');
      expect(resolved.config.inverseLeverage).toBe(1);
    }
  });

  it('routes Energy, Real Estate, Semiconductors, Tech, and Broad/Unknown sectors to matched hedges', () => {
    expect(resolveSectorHedge({ symbol: 'XOM', sector: 'Energy' }).inverseSymbol).toBe('ERY');
    expect(resolveSectorHedge({ symbol: 'O', sector: 'Real Estate', industry: 'REIT - Retail' }).inverseSymbol).toBe('SRS');
    expect(resolveSectorHedge({ symbol: 'KLAC', sector: 'Technology', industry: 'Semiconductors' }).inverseSymbol).toBe('SOXS');
    expect(resolveSectorHedge({ symbol: 'CRM', sector: 'Technology', industry: 'Software' }).inverseSymbol).toBe('SQQQ');

    // Non-tech and unknown sectors must NEVER fall back to SQQQ
    expect(resolveSectorHedge({ symbol: 'LLY', sector: 'Healthcare' }).inverseSymbol).toBe('SH');
    expect(resolveSectorHedge({ symbol: 'WMT', sector: 'Consumer Defensive' }).inverseSymbol).toBe('SH');
    expect(resolveSectorHedge({ symbol: 'UNKNOWN_CO', sector: null, industry: null }).inverseSymbol).toBe('SH');

    // MELI (Consumer Cyclical e-commerce) must no longer use SQQQ
    const meli = resolvePairConfig('MELI');
    expect(meli.config.inverseSymbol).not.toBe('SQQQ');
    expect(meli.config.inverseSymbol).toBe('SH');
    expect(meli.config.inverseLeverage).toBe(1);
  });
});

// ============================================================================
// AREA D — TRADING CALCULATOR & CAPITULATION SIGNAL LOGIC
// ============================================================================

describe('Area D — Trading Calculator & Capitulation Signal Logic', () => {
  const baseSemaforParams = {
    dailyRsi: 50,
    prevDailyRsi: 50,
    weeklyRsi: 50,
    zScoreDailyRsi: 0,
    relVolume: 1.0,
    prevRelVolume: 1.0,
    currentPrice: 100,
    premarketPrice: null,
    prevClose: 100,
    prevLow: 98,
    masterPrice: 100,
    masterWeeklySma50: 110,
    masterWeeklySma200: 90,
  };

  it('eliminates the contradictory RSI 25–30 gap below 200W SMA', () => {
    // Price is below 200W SMA (85 < 100), RSI = 28 (previously slipped into WATCH_APPROACHING)
    const rsi28Below200W = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 28,
      prevDailyRsi: 31,
      zScoreDailyRsi: -1.9,
      masterPrice: 85,
      masterWeeklySma200: 100,
    });
    expect(rsi28Below200W.status).toBe('BROKEN_200W_NO_CAPITULATION');

    // Price is below 200W SMA, RSI = 26 (previously falsely fired BUY_TRANCHE_1 despite "wait for RSI <= 25")
    const rsi26Below200W = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 26,
      prevDailyRsi: 29,
      zScoreDailyRsi: -2.0,
      masterPrice: 85,
      masterWeeklySma200: 100,
    });
    expect(rsi26Below200W.status).toBe('BROKEN_200W_NO_CAPITULATION');

    // Once RSI actually hits <= 25 below 200W SMA, capitulation buy DOES trigger
    const rsi24Below200W = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 24,
      prevDailyRsi: 28,
      zScoreDailyRsi: -2.3,
      masterPrice: 85,
      masterWeeklySma200: 100,
    });
    expect(rsi24Below200W.status).toBe('BUY_TRANCHE_1');
  });

  it('guards against zero/invalid prices and contradictory inputs in semafor', () => {
    // Zero prevClose & zero currentPrice must NEVER produce $0.00 - $0.00 limitBuyRange
    const zeroPriceBuy = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 22,
      prevDailyRsi: 24,
      zScoreDailyRsi: -2.5,
      currentPrice: 0,
      prevClose: 0,
      prevLow: 0,
      masterPrice: 0,
    });
    expect(zeroPriceBuy.status).toBe('BUY_TRANCHE_1');
    expect(zeroPriceBuy.limitBuyRange).toBeNull();

    // Anti-FOMO guard triggers WAIT_RETEST on > 4% rebound after capitulation
    const rebound = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 26,
      prevDailyRsi: 24,
      zScoreDailyRsi: -2.2,
      currentPrice: 106,
      premarketPrice: 106,
      prevClose: 100,
      prevLow: 98,
    });
    expect(rebound.status).toBe('WAIT_RETEST');
    expect(rebound.isAntiFomoTriggered).toBe(true);
    expect(rebound.limitBuyRange).toEqual({ min: 100, max: 102 });

    // Contradictory oversold RSI + synthetic high Z-score must NOT trigger TAKE_PROFIT_HEDGE
    const contradictory = evaluateAntiFomoSemafor({
      ...baseSemaforParams,
      dailyRsi: 24,
      prevDailyRsi: 25,
      zScoreDailyRsi: 2.5,
    });
    expect(contradictory.status).not.toBe('TAKE_PROFIT_HEDGE');
  });

  it('safely handles invalid targetPrice, NaN entries, tax clamping, and 1x/2x/3x hedge capital in calculateWeightedTranches', () => {
    const levels: [TrancheLevelPlan, TrancheLevelPlan, TrancheLevelPlan] = [
      {
        trancheNumber: 1,
        weightPct: 28,
        labelSk: 'T1',
        triggerConditionSk: 'T1',
        masterTriggerPrice: 100,
        masterDropFromCurrentPct: 0,
        slaveEntryPrice: 100,
        slaveDropFromCurrentPct: 0,
        allocatedCapitalUsd: 0,
      },
      {
        trancheNumber: 2,
        weightPct: 28,
        labelSk: 'T2',
        triggerConditionSk: 'T2',
        masterTriggerPrice: 85,
        masterDropFromCurrentPct: -15,
        slaveEntryPrice: 85,
        slaveDropFromCurrentPct: -15,
        allocatedCapitalUsd: 0,
      },
      {
        trancheNumber: 3,
        weightPct: 44,
        labelSk: 'T3',
        triggerConditionSk: 'T3',
        masterTriggerPrice: 70,
        masterDropFromCurrentPct: -30,
        slaveEntryPrice: 70,
        slaveDropFromCurrentPct: -30,
        allocatedCapitalUsd: 0,
      },
    ];

    // Standard case checks 1x, 2x, 3x hedge simulation consistency
    const normal = calculateWeightedTranches({
      capitalUsd: 10000,
      targetPrice: 120,
      levels,
      taxRatePct: 15,
    });
    expect(normal.totalShares).toBeGreaterThan(0);
    expect(normal.hedgeSimulation.capitalNeededFor1xInverseUsd).toBe(
      normal.hedgeSimulation.positionValueAtTargetUsd
    );
    expect(normal.hedgeSimulation.capitalNeededFor2xInverseUsd).toBeCloseTo(
      normal.hedgeSimulation.positionValueAtTargetUsd / 2,
      2
    );
    expect(normal.hedgeSimulation.capitalNeededFor3xInverseUsd).toBeCloseTo(
      normal.hedgeSimulation.positionValueAtTargetUsd / 3,
      2
    );

    // Edge cases: targetPrice <= 0, NaN custom entry, out-of-range tax rate (>100% or <0%)
    const edge = calculateWeightedTranches({
      capitalUsd: Number.NaN,
      targetPrice: -50,
      levels,
      customEntryPrices: [Number.NaN, 0, 70],
      taxRatePct: 250,
    });
    expect(Number.isFinite(edge.totalInvestedUsd)).toBe(true);
    expect(Number.isFinite(edge.finalWeightedAvgPrice)).toBe(true);
    expect(Number.isFinite(edge.hedgeSimulation.positionValueAtTargetUsd)).toBe(true);
    expect(edge.rows.every((r) => Number.isFinite(r.grossProfitUsd) && Number.isFinite(r.netProfitAfter15PctTaxUsd))).toBe(true);
  });
});

// ============================================================================
// AREA E — UI NAVIGATION HEADER HYGIENE
// ============================================================================

describe('Area E — UI Navigation Header Hygiene', () => {
  it('does not render duplicate StandaloneHeader inside /screener/[slug] (already wrapped by /screener/layout PageHeader)', () => {
    const screenerLayout = fs.readFileSync(
      path.join(process.cwd(), 'src/app/screener/layout.tsx'),
      'utf-8'
    );
    const screenerSlugPage = fs.readFileSync(
      path.join(process.cwd(), 'src/app/screener/[slug]/page.tsx'),
      'utf-8'
    );

    expect(screenerLayout).toContain('<PageHeader');
    expect(screenerSlugPage).not.toContain('StandaloneHeader');
  });

  it('uses unified max-w-screen-2xl container width in StandaloneHeader', () => {
    const standaloneHeader = fs.readFileSync(
      path.join(process.cwd(), 'src/components/StandaloneHeader.tsx'),
      'utf-8'
    );
    expect(standaloneHeader).toContain('max-w-screen-2xl');
  });
});
