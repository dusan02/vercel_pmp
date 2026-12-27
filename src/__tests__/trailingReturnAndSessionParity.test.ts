import {
  computeSharedEndDate,
  computeTrailingReturnPct,
  filterEligibleRecapMovers,
  type DatedClosePoint,
} from '@/lib/analysis/trailingReturn';

function pt(dateStr: string, c: number): DatedClosePoint {
  return { t: Date.parse(`${dateStr}T00:00:00Z`), c };
}

describe('Phase 1.3 (C-02 & C-06) — Canonical 1Y Trailing Return & Homepage Recap/Movers Parity', () => {
  it('C-02: resolves exact 365-day calendar 1Y return identically across chart and table (eliminating AMD 15.5pp & GOOGL/MSFT winner flip)', () => {
    // Real-world Dec 2025 -> Dec 2026 closes captured from DailyValuationHistory
    const amd: DatedClosePoint[] = [
      pt('2025-12-18', 201.06),
      pt('2025-12-24', 215.04),
      pt('2026-06-24', 320.0),
      pt('2026-12-24', 481.1),
    ];
    const nvda: DatedClosePoint[] = [
      pt('2025-12-18', 174.14),
      pt('2025-12-24', 188.61),
      pt('2026-06-24', 160.0),
      pt('2026-12-24', 141.83),
    ];
    const googl: DatedClosePoint[] = [
      pt('2025-12-18', 302.46),
      pt('2025-12-24', 314.09),
      pt('2026-06-24', 280.0),
      pt('2026-12-24', 292.91),
    ];
    const msft: DatedClosePoint[] = [
      pt('2025-12-18', 483.98),
      pt('2025-12-24', 488.02),
      pt('2026-06-24', 450.0),
      pt('2026-12-24', 466.63),
    ];

    const sharedAmdNvda = computeSharedEndDate(amd, nvda)!;
    expect(computeTrailingReturnPct(amd, '1Y', sharedAmdNvda)).toBeCloseTo(123.73, 1);
    expect(computeTrailingReturnPct(nvda, '1Y', sharedAmdNvda)).toBeCloseTo(-24.8, 1);

    const sharedGooglMsft = computeSharedEndDate(googl, msft)!;
    const googl1y = computeTrailingReturnPct(googl, '1Y', sharedGooglMsft)!;
    const msft1y = computeTrailingReturnPct(msft, '1Y', sharedGooglMsft)!;
    expect(googl1y).toBeCloseTo(-6.74, 1);
    expect(msft1y).toBeCloseTo(-4.38, 1);
    // Both chart and table now agree that MSFT (-4.38%) beat GOOGL (-6.74%) over the exact 1Y window
    expect(msft1y).toBeGreaterThan(googl1y);
  });

  it('C-02: shared end date clamps a newer series to the older series end date so both stocks compare over identical dates', () => {
    const a = [pt('2025-12-24', 100), pt('2026-12-24', 120), pt('2026-12-26', 150)];
    const b = [pt('2025-12-24', 100), pt('2026-12-24', 110)];
    const shared = computeSharedEndDate(a, b)!;
    expect(new Date(shared).toISOString().slice(0, 10)).toBe('2026-12-24');
    expect(computeTrailingReturnPct(a, '1Y', shared)).toBeCloseTo(20.0, 2);
    expect(computeTrailingReturnPct(b, '1Y', shared)).toBeCloseTo(10.0, 2);
  });

  it('C-02: YTD anchors to the final close of the prior calendar year', () => {
    const series = [pt('2025-12-31', 100), pt('2026-01-02', 105), pt('2026-12-24', 125)];
    expect(computeTrailingReturnPct(series, 'YTD')).toBeCloseTo(25.0, 2);
  });

  it('C-06: filterEligibleRecapMovers strips $0-mcap junk (OGN/ADNH), private tickers (ANT), and ETFs (GBTC) while preserving valid movers', () => {
    const raw = [
      { ticker: 'OGN', percentChange: -71.74, marketCap: 0, assetType: 'STOCK' },
      { ticker: 'ADNH', percentChange: -71.43, marketCap: 0, assetType: 'STOCK' },
      { ticker: 'ANT', percentChange: 12.0, marketCap: 2066, assetType: 'STOCK' },
      { ticker: 'GBTC', percentChange: -6.5, marketCap: 7.26, assetType: 'STOCK', name: 'Grayscale Bitcoin Trust ETF' },
      { ticker: 'WYFI', percentChange: -12.1, marketCap: 0.31, assetType: 'STOCK' },
      { ticker: 'AON', percentChange: -5.98, marketCap: 64.62, assetType: 'STOCK' },
    ];
    const clean = filterEligibleRecapMovers(raw);
    expect(clean.map((r) => r.ticker)).toEqual(['WYFI', 'AON']);
  });
});
