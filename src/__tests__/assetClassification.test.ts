import {
  NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS,
  auditUniverseClassification,
  classifyAsset,
  isEtfAsset,
  isPrivatePreIpo,
  isPublicEquity,
} from '@/lib/universe/assetClassification';

describe('Phase 1.2 (C-04) — Centralized Investment Universe Asset Classification', () => {
  it('classifies ANT and SPCX as PRIVATE_PRE_IPO even when DB assetType is still STOCK', () => {
    expect(
      classifyAsset({ symbol: 'ANT', name: 'Anthropic, PBC', assetType: 'STOCK' }),
    ).toBe('PRIVATE_PRE_IPO');
    expect(
      classifyAsset({
        symbol: 'SPCX',
        name: 'Space Exploration Technologies Corp. Class A Common Stock',
        assetType: 'STOCK',
      }),
    ).toBe('PRIVATE_PRE_IPO');
    expect(isPrivatePreIpo({ symbol: 'ANT', assetType: 'STOCK' })).toBe(true);
    expect(isPublicEquity({ symbol: 'ANT', assetType: 'STOCK' })).toBe(false);
    expect(isPublicEquity({ symbol: 'SPCX', assetType: 'STOCK' })).toBe(false);
  });

  it('classifies ETFs and LEVERAGED_ETFs accurately, including mislabeled GBTC', () => {
    expect(classifyAsset({ symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', assetType: 'ETF' })).toBe('ETF');
    expect(classifyAsset({ symbol: 'VOO', name: 'Vanguard S&P 500 ETF', assetType: 'ETF' })).toBe('ETF');
    expect(
      classifyAsset({ symbol: 'GBTC', name: 'Grayscale Bitcoin Trust ETF', assetType: 'STOCK' }),
    ).toBe('ETF');
    expect(
      classifyAsset({
        symbol: 'MSTU',
        name: 'T-Rex 2X Long MSTR Daily Target ETF',
        assetType: 'LEVERAGED_ETF',
      }),
    ).toBe('LEVERAGED_ETF');
    expect(isEtfAsset({ symbol: 'GBTC', name: 'Grayscale Bitcoin Trust ETF', assetType: 'STOCK' })).toBe(true);
    expect(isPublicEquity({ symbol: 'GBTC', name: 'Grayscale Bitcoin Trust ETF', assetType: 'STOCK' })).toBe(false);
  });

  it('produces ZERO false positives on real public equities, REITs, PBCs, and semiconductor names', () => {
    const publicEquities = [
      { symbol: 'MSFT', name: 'Microsoft Corp', assetType: 'STOCK' },
      { symbol: 'META', name: 'Meta Platforms, Inc. Class A Common Stock', assetType: 'STOCK' },
      { symbol: 'BRK.B', name: 'BERKSHIRE HATHAWAY Class B', assetType: 'STOCK' },
      { symbol: 'DLR', name: 'Digital Realty Trust, Inc.', assetType: 'STOCK' },
      { symbol: 'NTRS', name: 'Northern Trust Corp', assetType: 'STOCK' },
      { symbol: 'PL', name: 'Planet Labs PBC', assetType: 'STOCK' },
      { symbol: 'UCTT', name: 'Ultra Clean Holdings, Inc.', assetType: 'STOCK' },
      { symbol: 'SKHY', name: 'SK hynix Inc. American Depositary Shares', assetType: 'STOCK' },
    ];
    for (const eq of publicEquities) {
      expect(classifyAsset(eq)).toBe('PUBLIC_EQUITY');
      expect(isPublicEquity(eq)).toBe(true);
      expect(isPrivatePreIpo(eq)).toBe(false);
      expect(isEtfAsset(eq)).toBe(false);
    }
  });

  it('audits a mixed DB snapshot and flags exactly the misclassified rows (ANT, SPCX, GBTC)', () => {
    const sample = [
      { symbol: 'ANT', name: 'Anthropic, PBC', assetType: 'STOCK' },
      { symbol: 'SPCX', name: 'Space Exploration Technologies Corp.', assetType: 'STOCK' },
      { symbol: 'GBTC', name: 'Grayscale Bitcoin Trust ETF', assetType: 'STOCK' },
      { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', assetType: 'ETF' },
      { symbol: 'MSTU', name: 'T-Rex 2X Long MSTR Daily Target ETF', assetType: 'LEVERAGED_ETF' },
      { symbol: 'MSFT', name: 'Microsoft Corp', assetType: 'STOCK' },
      { symbol: 'DLR', name: 'Digital Realty Trust, Inc.', assetType: 'STOCK' },
    ];
    const mismatches = auditUniverseClassification(sample);
    expect(mismatches.map((m) => [m.symbol, m.classifiedAs])).toEqual([
      ['ANT', 'PRIVATE_PRE_IPO'],
      ['SPCX', 'PRIVATE_PRE_IPO'],
      ['GBTC', 'ETF'],
    ]);
    expect(NON_PUBLIC_EQUITY_EXCLUSION_SYMBOLS).toEqual(
      expect.arrayContaining(['ANT', 'SPCX', 'GBTC']),
    );
  });
});
