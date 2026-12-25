/**
 * @jest-environment node
 */
import { generateMetadata as generatePremarketMetadata } from '@/app/premarket/[symbol]/page';
import { prisma } from '@/lib/db/prisma';
import { WAVE1_PREMARKET_TICKERS } from '@/lib/seo/premarketRollout';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    ticker: {
      findUnique: jest.fn(),
    },
    sessionPrice: {
      findMany: jest.fn(),
    },
  },
}));

const tickerMock = (prisma as any).ticker;
const sessionPriceMock = (prisma as any).sessionPrice;

function mockTicker(symbol: string) {
  return {
    symbol,
    name: `${symbol} Corporation`,
    assetType: 'STOCK',
    sector: 'Technology',
    industry: 'Software',
    lastPrice: 120.5,
    lastChangePct: 3.4,
    lastMarketCap: 50,
    lastMarketCapDiff: 1.5,
    latestPrevClose: 116.5,
    latestMoversZScore: 2.8,
    latestMoversRVOL: 2.2,
    avgVolume20d: 5_000_000,
    moversReason: null,
    moversCategory: null,
    logoUrl: null,
  };
}

function mockMoves(count: number) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(2026, 11, 20 - i));
    rows.push({
      date: d,
      session: 'pre',
      lastPrice: 120,
      changePct: 4.1,
      zScore: 2.6,
      rvol: 2.1,
    });
  }
  return rows;
}

describe('Premarket Wave 1 Canonical Metadata Verification', () => {
  const origEnv = process.env.PREMARKET_SELF_CANONICAL_MODE;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (origEnv === undefined) {
      delete process.env.PREMARKET_SELF_CANONICAL_MODE;
    } else {
      process.env.PREMARKET_SELF_CANONICAL_MODE = origEnv;
    }
  });

  it('emits self-canonical and index:true for all 13 Wave 1 tickers when mode=wave1 and moves>=1', async () => {
    process.env.PREMARKET_SELF_CANONICAL_MODE = 'wave1';

    for (const sym of WAVE1_PREMARKET_TICKERS) {
      tickerMock.findUnique.mockResolvedValueOnce(mockTicker(sym));
      sessionPriceMock.findMany
        .mockResolvedValueOnce(mockMoves(6)) // positive z-score moves
        .mockResolvedValueOnce([]); // negative z-score moves

      const meta = await generatePremarketMetadata({ params: Promise.resolve({ symbol: sym }) });
      expect(meta.alternates?.canonical).toBe(`https://premarketprice.com/premarket/${sym}`);
      expect((meta.robots as any)?.index).toBe(true);
      expect((meta.robots as any)?.follow).toBe(true);
    }
  });

  it('retains cross-canonical to /analysis/[ticker] for non-Wave-1 tickers even when mode=wave1', async () => {
    process.env.PREMARKET_SELF_CANONICAL_MODE = 'wave1';

    for (const control of ['NVDA', 'AAPL', 'GOOGL', 'AMD']) {
      tickerMock.findUnique.mockResolvedValueOnce(mockTicker(control));
      sessionPriceMock.findMany
        .mockResolvedValueOnce(mockMoves(8))
        .mockResolvedValueOnce([]);

      const meta = await generatePremarketMetadata({ params: Promise.resolve({ symbol: control }) });
      expect(meta.alternates?.canonical).toBe(`https://premarketprice.com/analysis/${control}`);
      expect((meta.robots as any)?.index).toBe(true);
    }
  });

  it('applies noindex:true (with self-canonical) if a Wave 1 ticker drops to 0 moves over 90 days', async () => {
    process.env.PREMARKET_SELF_CANONICAL_MODE = 'wave1';
    tickerMock.findUnique.mockResolvedValueOnce(mockTicker('SPCX'));
    sessionPriceMock.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const meta = await generatePremarketMetadata({ params: Promise.resolve({ symbol: 'SPCX' }) });
    expect(meta.alternates?.canonical).toBe('https://premarketprice.com/premarket/SPCX');
    expect((meta.robots as any)?.index).toBe(false);
    expect((meta.robots as any)?.follow).toBe(true);
  });

  it('reverts cleanly to /analysis/[ticker] canonical for Wave 1 tickers on rollback (mode=off)', async () => {
    process.env.PREMARKET_SELF_CANONICAL_MODE = 'off';
    tickerMock.findUnique.mockResolvedValueOnce(mockTicker('SPCX'));
    sessionPriceMock.findMany
      .mockResolvedValueOnce(mockMoves(10))
      .mockResolvedValueOnce([]);

    const meta = await generatePremarketMetadata({ params: Promise.resolve({ symbol: 'SPCX' }) });
    expect(meta.alternates?.canonical).toBe('https://premarketprice.com/analysis/SPCX');
    expect((meta.robots as any)?.index).toBe(true);
  });
});
