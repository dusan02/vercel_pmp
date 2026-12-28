export interface TopAnalysisTile {
  symbol: string;
  name: string;
}

/**
 * Curated 24 mega-cap & most-researched US equities for the /analysis landing
 * grid (divisible cleanly by 3, 4, and 6 across mobile, tablet, and desktop).
 */
export const TOP_ANALYSIS_TILES: ReadonlyArray<TopAnalysisTile> = [
  { symbol: 'NVDA', name: 'Nvidia' },
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'MSFT', name: 'Microsoft' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'AMZN', name: 'Amazon' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'AVGO', name: 'Broadcom' },
  { symbol: 'BRK.B', name: 'Berkshire' },
  { symbol: 'LLY', name: 'Eli Lilly' },
  { symbol: 'JPM', name: 'JPMorgan' },
  { symbol: 'WMT', name: 'Walmart' },
  { symbol: 'V', name: 'Visa' },
  { symbol: 'MA', name: 'Mastercard' },
  { symbol: 'ORCL', name: 'Oracle' },
  { symbol: 'NFLX', name: 'Netflix' },
  { symbol: 'COST', name: 'Costco' },
  { symbol: 'AMD', name: 'AMD' },
  { symbol: 'PLTR', name: 'Palantir' },
  { symbol: 'CRM', name: 'Salesforce' },
  { symbol: 'JNJ', name: 'J&J' },
  { symbol: 'XOM', name: 'ExxonMobil' },
  { symbol: 'UNH', name: 'UnitedHealth' },
  { symbol: 'MU', name: 'Micron' },
];
