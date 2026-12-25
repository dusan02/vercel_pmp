/**
 * @jest-environment node
 */
import {
  areForensicScreenersPublic,
  deduplicateDualClassRows,
  evaluateForensicRedFlags,
  evaluateHiddenFcfMonsters,
  evaluateQuietCannibals,
  type AnnualFilingInput,
  type ForensicTickerInput,
} from '@/lib/seo/forensicScreeners';
import { getCoreSitemapEntries } from '@/lib/seo/sitemapData';

function makeTicker(overrides: Partial<ForensicTickerInput> & { symbol: string }): ForensicTickerInput {
  return {
    symbol: overrides.symbol,
    name: overrides.name ?? `${overrides.symbol} Corp.`,
    sector: overrides.sector ?? 'Industrials',
    industry: overrides.industry ?? 'Machinery',
    price: overrides.price ?? 100,
    changePct: overrides.changePct ?? 0.5,
    marketCapB: overrides.marketCapB ?? 15,
    healthScore: overrides.healthScore ?? 85,
    beneishScore: overrides.beneishScore ?? -2.4,
  };
}

function makeFiling(overrides: Partial<AnnualFilingInput> & { symbol: string; fiscalYear: number }): AnnualFilingInput {
  return {
    symbol: overrides.symbol,
    fiscalYear: overrides.fiscalYear,
    revenue: overrides.revenue ?? 5_000_000_000,
    netIncome: overrides.netIncome ?? 900_000_000,
    netIncomeCommon: overrides.netIncomeCommon ?? null,
    operatingCashFlow: overrides.operatingCashFlow ?? 1_500_000_000,
    capex: overrides.capex ?? -300_000_000,
    sharesOutstanding: overrides.sharesOutstanding ?? 100_000_000,
    sbc: overrides.sbc !== undefined ? overrides.sbc : 40_000_000,
    totalAssets: overrides.totalAssets ?? 8_000_000_000,
  };
}

describe('Forensic SEC XBRL Screeners (Quiet Cannibals, Hidden FCF, Red Flags)', () => {
  describe('Staging & SEO Wave 1 protection guard', () => {
    const orig = process.env.FORENSIC_SCREENERS_PUBLIC;
    afterEach(() => {
      if (orig === undefined) delete process.env.FORENSIC_SCREENERS_PUBLIC;
      else process.env.FORENSIC_SCREENERS_PUBLIC = orig;
    });

    it('keeps forensic screeners excluded from sitemap by default during Wave 1 experiment', () => {
      delete process.env.FORENSIC_SCREENERS_PUBLIC;
      expect(areForensicScreenersPublic()).toBe(false);
      const urls = new Set(getCoreSitemapEntries('2026-12-25').map((e) => e.url));
      expect(urls.has('https://premarketprice.com/screener/share-cannibals')).toBe(false);
      expect(urls.has('https://premarketprice.com/screener/fcf-exceeds-earnings')).toBe(false);
      expect(urls.has('https://premarketprice.com/screener/accounting-red-flags')).toBe(false);
    });

    it('includes all 3 forensic screeners in core sitemap once FORENSIC_SCREENERS_PUBLIC=true', () => {
      process.env.FORENSIC_SCREENERS_PUBLIC = 'true';
      expect(areForensicScreenersPublic()).toBe(true);
      const urls = new Set(getCoreSitemapEntries('2026-12-25').map((e) => e.url));
      expect(urls.has('https://premarketprice.com/screener/share-cannibals')).toBe(true);
      expect(urls.has('https://premarketprice.com/screener/fcf-exceeds-earnings')).toBe(true);
      expect(urls.has('https://premarketprice.com/screener/accounting-red-flags')).toBe(true);
    });
  });

  describe('Quiet Share Cannibals', () => {
    it('passes genuine net share-count reducers with low explicit SBC and rejects NULL SBC, reverse splits, or paused latest-year ASR carry-over', () => {
      const tickers = [
        makeTicker({ symbol: 'GOOD', name: 'Clean Cannibal Inc.', marketCapB: 15, healthScore: 88 }),
        makeTicker({ symbol: 'NULLSBC', name: 'Null SBC Corp.', marketCapB: 15, healthScore: 88 }),
        makeTicker({ symbol: 'SPLIT', name: 'Reverse Split Co.', marketCapB: 15, healthScore: 88 }),
        makeTicker({ symbol: 'PAUSED', name: 'Paused ASR Carryover Co.', marketCapB: 15, healthScore: 88 }),
      ];
      const map = new Map<string, AnnualFilingInput[]>([
        [
          'GOOD',
          [
            makeFiling({ symbol: 'GOOD', fiscalYear: 2022, sharesOutstanding: 200e6 }),
            makeFiling({ symbol: 'GOOD', fiscalYear: 2023, sharesOutstanding: 188e6, sbc: 40e6 }),
            makeFiling({ symbol: 'GOOD', fiscalYear: 2024, sharesOutstanding: 176e6, sbc: 42e6 }),
            makeFiling({ symbol: 'GOOD', fiscalYear: 2025, sharesOutstanding: 164e6, sbc: 45e6 }),
          ],
        ],
        [
          'NULLSBC',
          [
            makeFiling({ symbol: 'NULLSBC', fiscalYear: 2022, sharesOutstanding: 200e6, sbc: null }),
            makeFiling({ symbol: 'NULLSBC', fiscalYear: 2023, sharesOutstanding: 185e6, sbc: null }),
            makeFiling({ symbol: 'NULLSBC', fiscalYear: 2024, sharesOutstanding: 172e6, sbc: null }),
            makeFiling({ symbol: 'NULLSBC', fiscalYear: 2025, sharesOutstanding: 160e6, sbc: null }),
          ],
        ],
        [
          'SPLIT',
          [
            makeFiling({ symbol: 'SPLIT', fiscalYear: 2022, sharesOutstanding: 200e6 }),
            makeFiling({ symbol: 'SPLIT', fiscalYear: 2023, sharesOutstanding: 90e6 }), // -55% reverse split artifact
            makeFiling({ symbol: 'SPLIT', fiscalYear: 2024, sharesOutstanding: 88e6 }),
            makeFiling({ symbol: 'SPLIT', fiscalYear: 2025, sharesOutstanding: 85e6 }),
          ],
        ],
        [
          'PAUSED',
          [
            makeFiling({ symbol: 'PAUSED', fiscalYear: 2022, sharesOutstanding: 563e6 }),
            makeFiling({ symbol: 'PAUSED', fiscalYear: 2023, sharesOutstanding: 542e6 }),
            makeFiling({ symbol: 'PAUSED', fiscalYear: 2024, sharesOutstanding: 493e6 }),
            makeFiling({ symbol: 'PAUSED', fiscalYear: 2025, sharesOutstanding: 484e6 }), // -1.8% carry-over (< 2.5% active floor)
          ],
        ],
      ]);

      const rows = evaluateQuietCannibals(tickers, map);
      expect(rows.map((r) => r.symbol)).toEqual(['GOOD']);
      expect(rows[0]!.cells.netShares3y).toBe('-18.0%');
    });

    it('deduplicates dual-class share siblings keeping the higher market-cap listing', () => {
      const deduped = deduplicateDualClassRows([
        { symbol: 'FOX', name: 'Fox Corporation Class B Common Stock', marketCapB: 27.8 },
        { symbol: 'FOXA', name: 'Fox Corporation Class A Common Stock', marketCapB: 31.2 },
      ]);
      expect(deduped.map((r) => r.symbol)).toEqual(['FOXA']);
    });

    it('excludes foreign-currency 40-F/20-F reporters (e.g. GIB CAD and Novartis AG CHF)', () => {
      const tickers = [
        makeTicker({ symbol: 'GIB', name: 'CGI Inc.', sector: 'Technology', marketCapB: 25, healthScore: 85 }),
        makeTicker({ symbol: 'NVS', name: 'Novartis AG', sector: 'Healthcare', marketCapB: 200, healthScore: 85 }),
      ];
      const filings = [2022, 2023, 2024, 2025].map((fy, idx) => ({
        fiscalYear: fy,
        sharesOutstanding: (200 - idx * 12) * 1e6,
      }));
      const map = new Map<string, AnnualFilingInput[]>([
        ['GIB', filings.map((f) => makeFiling({ symbol: 'GIB', ...f }))],
        ['NVS', filings.map((f) => makeFiling({ symbol: 'NVS', ...f }))],
      ]);
      expect(evaluateQuietCannibals(tickers, map)).toHaveLength(0);
    });
  });

  describe('Hidden FCF Monsters', () => {
    it('passes structural FCF > GAAP NI (even ex-SBC) and rejects one-off impairment spikes', () => {
      const tickers = [
        makeTicker({ symbol: 'FTV', name: 'Fortive Corp.', sector: 'Technology', marketCapB: 18, healthScore: 75 }),
        makeTicker({ symbol: 'IMPAIR', name: 'Impaired Co.', sector: 'Energy', marketCapB: 18, healthScore: 75 }),
      ];
      const map = new Map<string, AnnualFilingInput[]>([
        [
          'FTV',
          [
            makeFiling({ symbol: 'FTV', fiscalYear: 2023, revenue: 6e9, netIncome: 750e6, operatingCashFlow: 1350e6, capex: -120e6, sbc: 85e6 }),
            makeFiling({ symbol: 'FTV', fiscalYear: 2024, revenue: 6.2e9, netIncome: 780e6, operatingCashFlow: 1420e6, capex: -120e6, sbc: 90e6 }),
            makeFiling({ symbol: 'FTV', fiscalYear: 2025, revenue: 6.4e9, netIncome: 800e6, operatingCashFlow: 1450e6, capex: -120e6, sbc: 95e6 }),
          ],
        ],
        [
          'IMPAIR',
          [
            makeFiling({ symbol: 'IMPAIR', fiscalYear: 2023, revenue: 10e9, netIncome: 1e9, operatingCashFlow: 1.5e9, capex: -300e6, sbc: 30e6 }),
            makeFiling({ symbol: 'IMPAIR', fiscalYear: 2024, revenue: 10e9, netIncome: 1e9, operatingCashFlow: 1.5e9, capex: -300e6, sbc: 30e6 }),
            // One-off goodwill write-down shrinks NI to $20M -> 60x FCF/NI fluke!
            makeFiling({ symbol: 'IMPAIR', fiscalYear: 2025, revenue: 10e9, netIncome: 20e6, operatingCashFlow: 1.5e9, capex: -300e6, sbc: 30e6 }),
          ],
        ],
      ]);

      const rows = evaluateHiddenFcfMonsters(tickers, map);
      expect(rows.map((r) => r.symbol)).toEqual(['FTV']);
    });
  });

  describe('Forensic Cash & Accrual Watchlist', () => {
    it('flags multi-signal earnings-vs-cash divergence while rejecting 2-for-1 forward stock splits and BDCs', () => {
      const tickers = [
        makeTicker({ symbol: 'WARN', name: 'Accrual Heavy Corp.', marketCapB: 10, beneishScore: -1.2 }),
        makeTicker({ symbol: 'SPLIT2X', name: 'Split Builder Corp.', marketCapB: 10, beneishScore: -1.1 }),
        makeTicker({ symbol: 'BDC', name: 'Blue Owl Technology Finance Corp.', marketCapB: 10, beneishScore: -1.1 }),
      ];
      const map = new Map<string, AnnualFilingInput[]>([
        [
          'WARN',
          [
            makeFiling({ symbol: 'WARN', fiscalYear: 2022, sharesOutstanding: 100e6 }),
            makeFiling({ symbol: 'WARN', fiscalYear: 2023, sharesOutstanding: 104e6 }),
            makeFiling({ symbol: 'WARN', fiscalYear: 2024, sharesOutstanding: 108e6, netIncome: 300e6, operatingCashFlow: 100e6, capex: -120e6, totalAssets: 3e9 }),
            makeFiling({ symbol: 'WARN', fiscalYear: 2025, sharesOutstanding: 112e6, netIncome: 350e6, operatingCashFlow: 80e6, capex: -140e6, totalAssets: 3e9 }),
          ],
        ],
        [
          'SPLIT2X',
          [
            makeFiling({ symbol: 'SPLIT2X', fiscalYear: 2022, sharesOutstanding: 100e6 }),
            makeFiling({ symbol: 'SPLIT2X', fiscalYear: 2023, sharesOutstanding: 101e6 }),
            makeFiling({ symbol: 'SPLIT2X', fiscalYear: 2024, sharesOutstanding: 202e6, netIncome: 300e6, operatingCashFlow: 80e6, capex: -120e6, totalAssets: 3e9 }), // +100% 2-for-1 split
            makeFiling({ symbol: 'SPLIT2X', fiscalYear: 2025, sharesOutstanding: 204e6, netIncome: 350e6, operatingCashFlow: 80e6, capex: -140e6, totalAssets: 3e9 }),
          ],
        ],
        [
          'BDC',
          [
            makeFiling({ symbol: 'BDC', fiscalYear: 2022, sharesOutstanding: 100e6 }),
            makeFiling({ symbol: 'BDC', fiscalYear: 2023, sharesOutstanding: 105e6 }),
            makeFiling({ symbol: 'BDC', fiscalYear: 2024, sharesOutstanding: 110e6, netIncome: 300e6, operatingCashFlow: -200e6, capex: -10e6, totalAssets: 3e9 }),
            makeFiling({ symbol: 'BDC', fiscalYear: 2025, sharesOutstanding: 115e6, netIncome: 350e6, operatingCashFlow: -250e6, capex: -10e6, totalAssets: 3e9 }),
          ],
        ],
      ]);

      const rows = evaluateForensicRedFlags(tickers, map);
      expect(rows.map((r) => r.symbol)).toEqual(['WARN']);
      expect(rows[0]!.cells.dilution3y).toBe('+12.0%');
    });
  });
});
