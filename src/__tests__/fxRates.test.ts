import { lookupUsdRate, type FxRateTable } from '@/lib/utils/fxRates';

const mockUpsert = jest.fn();
const mockFindUnique = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    financialStatement: {
      findUnique: (...args: any[]) => mockFindUnique(...args),
      upsert: (...args: any[]) => mockUpsert(...args),
      create: jest.fn(),
      update: jest.fn(),
    },
  },
}));

import { mergeSAPage, type SAData } from '@/services/analysis/financialsSync';

describe('lookupUsdRate', () => {
  const table: FxRateTable = {
    dates: ['2024-06-28', '2025-12-31', '2026-09-25'],
    series: {
      '2024-06-28': { EUR: 0.935, JPY: 160.8 },
      '2025-12-31': { EUR: 0.96, JPY: 157.0 },
      '2026-09-25': { EUR: 0.92, JPY: 161.5 },
    },
    latest: { USD: 1, EUR: 0.921, JPY: 161.3, TWD: 32.9 },
    fetchedAt: Date.now(),
  };

  it('returns 1 for USD', () => {
    expect(lookupUsdRate(table, 'USD', '2026-09-27')).toBe(1);
    expect(lookupUsdRate(table, 'usd')).toBe(1);
  });

  it('picks greatest historical date <= asOfDate', () => {
    expect(lookupUsdRate(table, 'EUR', new Date('2026-09-27T00:00:00Z'))).toBe(0.92);
    expect(lookupUsdRate(table, 'EUR', '2025-12-31')).toBe(0.96);
    expect(lookupUsdRate(table, 'JPY', '2025-01-15')).toBe(160.8);
  });

  it('falls back to spot rate for non-ECB currencies like TWD', () => {
    expect(lookupUsdRate(table, 'TWD', '2026-09-30')).toBe(32.9);
  });

  it('returns null for unknown currencies', () => {
    expect(lookupUsdRate(table, 'XYZ', '2026-09-30')).toBeNull();
  });
});

describe('mergeSAPage FX conversion', () => {
  beforeEach(() => {
    mockUpsert.mockReset();
    mockFindUnique.mockReset();
    mockFindUnique.mockResolvedValue(null);
    mockUpsert.mockResolvedValue({});
  });

  it('converts monetary fields to USD while preserving sharesOutstanding', async () => {
    const income: SAData = {
      datekey: ['2026-09-27'],
      fiscalYear: ['2026'],
      fiscalQuarter: ['FY'],
      currency: 'EUR',
      revenue: [9200_000_000],
      netinccmn: [4600_000_000],
      epsdil: [11.5], // 4.6B / 11.5 = 400M shares (currency-free)
      opinc: [5520_000_000],
      gp: [5060_000_000],
    };
    const balance: SAData = {
      datekey: ['2026-09-27'],
      fiscalYear: ['2026'],
      fiscalQuarter: ['FY'],
      assets: [46000_000_000],
      liabilities: [27600_000_000],
      equity: [18400_000_000],
      debt: [4600_000_000],
      totalcash: [9200_000_000],
    };

    const res = await mergeSAPage('ASML', income, balance, null, {
      quarterly: false,
      gapfill: false,
      fxRateForDate: () => 0.92,
    });

    expect(res.inserted).toBe(1);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    const created = mockUpsert.mock.calls[0]![0].create;
    expect(created.revenue).toBeCloseTo(10_000_000_000, -2);
    expect(created.netIncomeCommon).toBeCloseTo(5_000_000_000, -2);
    expect(created.ebit).toBeCloseTo(6_000_000_000, -2);
    expect(created.totalEquity).toBeCloseTo(20_000_000_000, -2);
    expect(created.totalDebt).toBeCloseTo(5_000_000_000, -2);
    // Shares must NOT be divided by 0.92
    expect(created.sharesOutstanding).toBeCloseTo(400_000_000, -2);
  });
});
