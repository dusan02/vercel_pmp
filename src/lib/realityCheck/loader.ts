import snapshotFileJson from '@/data/realityCheckSnapshots.json';
import type { RawValuationInputs } from '@/lib/valuation/fcff';
import {
  REALITY_CHECK_TICKERS,
  type RealityCheckLiveMarket,
  type RealityCheckSnapshot,
  type RealityCheckSnapshotFile,
  type RealityCheckTicker,
} from './types';

const SNAPSHOT_FILE = snapshotFileJson as unknown as RealityCheckSnapshotFile;

export function isSupportedRealityCheckTicker(symbol: string): symbol is RealityCheckTicker {
  const upper = symbol.trim().toUpperCase();
  return (REALITY_CHECK_TICKERS as readonly string[]).includes(upper);
}

export function getRealityCheckSnapshot(rawSymbol: string): RealityCheckSnapshot | null {
  const upper = rawSymbol.trim().toUpperCase();
  if (!isSupportedRealityCheckTicker(upper)) return null;
  return SNAPSHOT_FILE.tickers[upper] ?? null;
}

export function listRealityCheckSnapshots(): RealityCheckSnapshot[] {
  return REALITY_CHECK_TICKERS.map((sym) => SNAPSHOT_FILE.tickers[sym]).filter(
    (s): s is RealityCheckSnapshot => Boolean(s),
  );
}

export function getSnapshotGeneratedAt(): string {
  return SNAPSHOT_FILE.generatedAt;
}

/**
 * Pure adapter converting a static 15-ticker snapshot + live market quote into
 * `RawValuationInputs` for the locked `src/lib/valuation/fcff/engine.ts`.
 *
 * Uses `cashBasis: 'combined_cash_and_securities'` with `snapshot.totalCash`
 * so marketable securities are never double-counted.
 */
export function buildRawValuationInputsFromSnapshot(
  snapshot: RealityCheckSnapshot,
  market: RealityCheckLiveMarket,
): RawValuationInputs {
  return {
    symbol: snapshot.symbol,
    statementsCurrency: snapshot.statementsCurrency,
    marketDataCurrency: snapshot.marketDataCurrency,
    statementsUnit: 'units',
    marketCapUnit: 'units',
    periodType: snapshot.periodType,
    periodEndDate: snapshot.periodEnd,
    ebit: snapshot.ebit,
    tax: {
      reportedEffectiveTaxRate:
        snapshot.taxRateSource === 'reported' ? snapshot.taxRate : undefined,
      incomeTaxExpense: snapshot.incomeTaxExpense,
      pretaxIncome: snapshot.pretaxIncome,
      jurisdiction: snapshot.jurisdiction,
      sourceLabel: snapshot.provenance.taxConcept ?? undefined,
    },
    depreciationAndAmortization: snapshot.da,
    capEx: snapshot.capEx,
    capExSignConvention: 'positive_outflow',
    deltaNwc: {
      rawValue: snapshot.deltaNwc,
      sourceConvention: 'balance_sheet_delta',
      sourceLabel: 'SEC companyfacts classified balance sheets (NWC_t - NWC_{t-1})',
    },
    cashAndEquivalents: snapshot.totalCash,
    marketableSecurities: undefined,
    cashBasis: 'combined_cash_and_securities',
    totalDebt: snapshot.totalDebt,
    marketCap: market.marketCap,
    sharesOutstanding: market.sharesOutstanding,
    currentSharePrice: market.currentSharePrice,
  };
}

/**
 * Server-side read-only hydration of live share price & Market Cap from the
 * existing PMP `Ticker` table (`lastMarketCap` is stored in USD billions -> scaled to raw USD).
 * Gracefully falls back to snapshot price/marketCap when DB is unavailable (e.g. CI builds).
 */
export async function resolveLiveMarketData(
  snapshot: RealityCheckSnapshot,
): Promise<RealityCheckLiveMarket> {
  try {
    const { prisma } = await import('@/lib/db/prisma');
    const row = await prisma.ticker.findUnique({
      where: { symbol: snapshot.symbol },
      select: {
        lastPrice: true,
        lastMarketCap: true,
        sharesOutstanding: true,
        lastPriceUpdated: true,
      },
    });

    if (
      row &&
      typeof row.lastPrice === 'number' &&
      Number.isFinite(row.lastPrice) &&
      row.lastPrice > 0 &&
      typeof row.lastMarketCap === 'number' &&
      Number.isFinite(row.lastMarketCap) &&
      row.lastMarketCap > 0
    ) {
      // PMP DB stores `Ticker.lastMarketCap` in USD billions (e.g. 831.08 = $831.08B).
      const marketCapUnits = row.lastMarketCap * 1e9;
      const shares =
        typeof row.sharesOutstanding === 'number' &&
        Number.isFinite(row.sharesOutstanding) &&
        row.sharesOutstanding > 0
          ? row.sharesOutstanding
          : snapshot.sharesOutstanding;

      return {
        currentSharePrice: row.lastPrice,
        marketCap: marketCapUnits,
        sharesOutstanding: shares,
        priceSource: 'live_pmp_db',
        asOf: row.lastPriceUpdated
          ? row.lastPriceUpdated.toISOString()
          : new Date().toISOString(),
      };
    }
  } catch {
    // Graceful fallback during DB-less builds or offline environments
  }

  return {
    currentSharePrice: snapshot.snapshotPrice,
    marketCap: snapshot.snapshotMarketCap,
    sharesOutstanding: snapshot.sharesOutstanding,
    priceSource: 'snapshot_fallback',
    asOf: snapshot.snapshotAsOf,
  };
}
