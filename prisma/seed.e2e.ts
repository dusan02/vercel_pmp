import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface SeedTickerSpec {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  price: number;
  changePct: number;
  marketCapB: number; // in billions USD
  sharesM: number; // in millions
  volume: number;
  peRatio: number;
}

const E2E_TICKERS: SeedTickerSpec[] = [
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology', industry: 'Consumer Electronics', price: 232.45, changePct: 1.42, marketCapB: 3520, sharesM: 15143, volume: 48_200_000, peRatio: 32.1 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', sector: 'Technology', industry: 'Semiconductors', price: 141.8, changePct: 2.85, marketCapB: 3480, sharesM: 24541, volume: 215_000_000, peRatio: 44.5 },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology', industry: 'Software - Infrastructure', price: 428.6, changePct: 0.74, marketCapB: 3185, sharesM: 7431, volume: 19_400_000, peRatio: 34.2 },
  { symbol: 'AMZN', name: 'Amazon.com, Inc.', sector: 'Consumer Cyclical', industry: 'Internet Retail', price: 214.3, changePct: -0.68, marketCapB: 2255, sharesM: 10522, volume: 36_100_000, peRatio: 41.0 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', sector: 'Communication Services', industry: 'Internet Content & Information', price: 179.9, changePct: 1.15, marketCapB: 2210, sharesM: 12284, volume: 24_800_000, peRatio: 23.4 },
  { symbol: 'META', name: 'Meta Platforms, Inc.', sector: 'Communication Services', industry: 'Internet Content & Information', price: 598.2, changePct: -1.24, marketCapB: 1510, sharesM: 2524, volume: 12_900_000, peRatio: 27.8 },
  { symbol: 'TSLA', name: 'Tesla, Inc.', sector: 'Consumer Cyclical', industry: 'Auto Manufacturers', price: 342.1, changePct: 3.62, marketCapB: 1098, sharesM: 3209, volume: 78_500_000, peRatio: 88.0 },
  { symbol: 'AVGO', name: 'Broadcom Inc.', sector: 'Technology', industry: 'Semiconductors', price: 174.5, changePct: 1.93, marketCapB: 815, sharesM: 4670, volume: 21_300_000, peRatio: 39.2 },
  { symbol: 'LLY', name: 'Eli Lilly and Company', sector: 'Healthcare', industry: 'Drug Manufacturers - General', price: 812.4, changePct: -0.95, marketCapB: 771, sharesM: 949, volume: 3_400_000, peRatio: 64.0 },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financial Services', industry: 'Banks - Diversified', price: 244.7, changePct: 0.88, marketCapB: 690, sharesM: 2819, volume: 8_900_000, peRatio: 13.5 },
  { symbol: 'WMT', name: 'Walmart Inc.', sector: 'Consumer Defensive', industry: 'Discount Stores', price: 91.25, changePct: 0.52, marketCapB: 734, sharesM: 8043, volume: 14_700_000, peRatio: 36.1 },
  { symbol: 'V', name: 'Visa Inc.', sector: 'Financial Services', industry: 'Credit Services', price: 311.6, changePct: 0.41, marketCapB: 615, sharesM: 1973, volume: 5_800_000, peRatio: 30.8 },
  { symbol: 'UNH', name: 'UnitedHealth Group Incorporated', sector: 'Healthcare', industry: 'Healthcare Plans', price: 589.3, changePct: -1.72, marketCapB: 543, sharesM: 921, volume: 3_900_000, peRatio: 21.4 },
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', sector: 'Energy', industry: 'Oil & Gas Integrated', price: 118.4, changePct: -0.45, marketCapB: 521, sharesM: 4400, volume: 13_200_000, peRatio: 14.2 },
  { symbol: 'COST', name: 'Costco Wholesale Corporation', sector: 'Consumer Defensive', industry: 'Discount Stores', price: 964.8, changePct: 1.08, marketCapB: 428, sharesM: 443, volume: 1_900_000, peRatio: 55.3 },
  { symbol: 'PG', name: 'The Procter & Gamble Company', sector: 'Consumer Defensive', industry: 'Household & Personal Products', price: 171.2, changePct: 0.29, marketCapB: 403, sharesM: 2354, volume: 5_600_000, peRatio: 26.5 },
  { symbol: 'JNJ', name: 'Johnson & Johnson', sector: 'Healthcare', industry: 'Drug Manufacturers - General', price: 154.9, changePct: -0.34, marketCapB: 373, sharesM: 2408, volume: 6_700_000, peRatio: 16.8 },
  { symbol: 'CAT', name: 'Caterpillar Inc.', sector: 'Industrials', industry: 'Farm & Heavy Construction Machinery', price: 392.5, changePct: 1.64, marketCapB: 190, sharesM: 484, volume: 2_600_000, peRatio: 18.1 },
  { symbol: 'BRK.B', name: 'BERKSHIRE HATHAWAY Class B', sector: 'Financial Services', industry: 'Fire, Marine & Casualty Insurance', price: 587.65, changePct: 0.38, marketCapB: 1258, sharesM: 2141, volume: 4_100_000, peRatio: 16.2 },
];

/** Return UTC midnight for the most recent weekday (Mon–Fri) <= refDate. */
function latestWeekdayUtc(refDate: Date): Date {
  const d = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d;
}

/** Return the previous weekday UTC midnight before `day`. */
function prevWeekdayUtc(day: Date): Date {
  const d = new Date(day.getTime());
  d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d;
}

async function main() {
  const now = new Date();
  const tradingDay = latestWeekdayUtc(now);
  const prevDay = prevWeekdayUtc(tradingDay);

  for (const spec of E2E_TICKERS) {
    const prevClose = Number((spec.price / (1 + spec.changePct / 100)).toFixed(2));
    const mcapDiffB = Number((spec.marketCapB * (spec.changePct / 100)).toFixed(2));

    await prisma.ticker.upsert({
      where: { symbol: spec.symbol },
      create: {
        symbol: spec.symbol,
        name: spec.name,
        sector: spec.sector,
        industry: spec.industry,
        sharesOutstanding: spec.sharesM * 1_000_000,
        lastPrice: spec.price,
        latestPrevClose: prevClose,
        latestPrevCloseDate: prevDay,
        lastChangePct: spec.changePct,
        lastMarketCap: spec.marketCapB,
        lastMarketCapDiff: mcapDiffB,
        lastPriceUpdated: now,
        lastVolume: spec.volume,
        avgVolume20d: spec.volume,
        tier: 1,
        inHeatmap: true,
        assetType: 'STOCK',
        description: `${spec.name} (${spec.symbol}) — deterministic E2E seed record.`,
      },
      update: {
        name: spec.name,
        sector: spec.sector,
        industry: spec.industry,
        sharesOutstanding: spec.sharesM * 1_000_000,
        lastPrice: spec.price,
        latestPrevClose: prevClose,
        latestPrevCloseDate: prevDay,
        lastChangePct: spec.changePct,
        lastMarketCap: spec.marketCapB,
        lastMarketCapDiff: mcapDiffB,
        lastPriceUpdated: now,
        lastVolume: spec.volume,
        tier: 1,
        inHeatmap: true,
        assetType: 'STOCK',
      },
    });

    // Previous trading day DailyRef (D-1 regular close)
    await prisma.dailyRef.upsert({
      where: { symbol_date: { symbol: spec.symbol, date: prevDay } },
      create: {
        symbol: spec.symbol,
        date: prevDay,
        previousClose: Number((prevClose * 0.995).toFixed(2)),
        todayOpen: Number((prevClose * 0.998).toFixed(2)),
        regularClose: prevClose,
      },
      update: {
        regularClose: prevClose,
      },
    });

    // Current trading day DailyRef
    await prisma.dailyRef.upsert({
      where: { symbol_date: { symbol: spec.symbol, date: tradingDay } },
      create: {
        symbol: spec.symbol,
        date: tradingDay,
        previousClose: prevClose,
        todayOpen: Number(((prevClose + spec.price) / 2).toFixed(2)),
        regularClose: spec.price,
      },
      update: {
        previousClose: prevClose,
        regularClose: spec.price,
      },
    });

    // Current trading day SessionPrice
    await prisma.sessionPrice.upsert({
      where: {
        symbol_date_session: {
          symbol: spec.symbol,
          date: tradingDay,
          session: 'regular',
        },
      },
      create: {
        symbol: spec.symbol,
        date: tradingDay,
        session: 'regular',
        lastPrice: spec.price,
        lastTs: now,
        changePct: spec.changePct,
        source: 'e2e-seed',
        quality: 'snapshot',
      },
      update: {
        lastPrice: spec.price,
        lastTs: now,
        changePct: spec.changePct,
      },
    });
  }

  // Seed 30 days of valuation/price history + 2 annual statements for AAPL so /analysis/AAPL renders charts cleanly
  const aapl = E2E_TICKERS[0]!;
  for (let i = 29; i >= 0; i--) {
    const day = new Date(tradingDay.getTime() - i * 86_400_000);
    const wave = Math.sin(i / 4) * 4;
    const closePrice = Number((aapl.price - (29 - i) * 0.15 + wave).toFixed(2));
    const marketCap = Number((closePrice * aapl.sharesM * 1_000_000).toFixed(0));
    const peRatio = Number((aapl.peRatio * (closePrice / aapl.price)).toFixed(2));

    await prisma.dailyValuationHistory.upsert({
      where: { symbol_date: { symbol: 'AAPL', date: day } },
      create: {
        symbol: 'AAPL',
        date: day,
        closePrice,
        marketCap,
        peRatio,
        psRatio: 8.9,
      },
      update: {
        closePrice,
        marketCap,
        peRatio,
      },
    });
  }

  for (const fy of [
    { year: 2024, rev: 391_035_000_000, ni: 93_736_000_000, end: new Date('2024-09-28T00:00:00Z') },
    { year: 2025, rev: 416_161_000_000, ni: 109_500_000_000, end: new Date('2025-09-27T00:00:00Z') },
  ]) {
    await prisma.financialStatement.upsert({
      where: {
        symbol_fiscalYear_fiscalPeriod: {
          symbol: 'AAPL',
          fiscalYear: fy.year,
          fiscalPeriod: 'FY',
        },
      },
      create: {
        symbol: 'AAPL',
        period: 'annual',
        endDate: fy.end,
        fiscalYear: fy.year,
        fiscalPeriod: 'FY',
        revenue: fy.rev,
        netIncome: fy.ni,
        netIncomeCommon: fy.ni,
        grossProfit: Math.round(fy.rev * 0.46),
        operatingCashFlow: Math.round(fy.ni * 1.15),
        capex: -10_000_000_000,
        totalAssets: 364_980_000_000,
        totalLiabilities: 308_030_000_000,
        totalEquity: 56_950_000_000,
        cashAndEquivalents: 65_171_000_000,
        totalDebt: 106_629_000_000,
        sharesOutstanding: aapl.sharesM * 1_000_000,
      },
      update: {
        revenue: fy.rev,
        netIncome: fy.ni,
      },
    });
  }

  // Seed fresh AnalysisCache for AAPL so /analysis/AAPL has complete scores
  // and never triggers client auto-backfill POST /api/analysis/AAPL against dummy CI keys.
  await prisma.analysisCache.upsert({
    where: { symbol: 'AAPL' },
    create: {
      symbol: 'AAPL',
      healthScore: 82,
      profitabilityScore: 94,
      valuationScore: 48,
      growthScore: 68,
      qualityScore: 89,
      moatScore: 91,
      overallScore: 79,
      verdictText: 'High quality, fairly valued',
      piotroskiScore: 7,
      altmanZ: 8.4,
      revenueCagr: 6.4,
      netIncomeCagr: 9.2,
      fcfMargin: 26.1,
      fcfConversion: 108.5,
      pePercentile: 62,
      updatedAt: now,
    },
    update: {
      healthScore: 82,
      profitabilityScore: 94,
      valuationScore: 48,
      growthScore: 68,
      qualityScore: 89,
      moatScore: 91,
      overallScore: 79,
      updatedAt: now,
    },
  });

  // Seed upcoming earnings dates so /api/earnings/dates returns non-empty dates
  const nextWeek = new Date(tradingDay.getTime() + 7 * 86_400_000);
  const twoWeeks = new Date(tradingDay.getTime() + 14 * 86_400_000);
  for (const row of [
    { ticker: 'AAPL', companyName: 'Apple Inc.', date: nextWeek, time: 'AMC', epsEstimate: 2.35, marketCap: 3520 },
    { ticker: 'NVDA', companyName: 'NVIDIA Corporation', date: twoWeeks, time: 'AMC', epsEstimate: 0.89, marketCap: 3480 },
  ]) {
    await prisma.earningsCalendar.upsert({
      where: { ticker_date: { ticker: row.ticker, date: row.date } },
      create: row,
      update: { epsEstimate: row.epsEstimate, marketCap: row.marketCap },
    });
  }

  console.log(
    `[seed.e2e] Seeded ${E2E_TICKERS.length} tickers for tradingDay=${tradingDay.toISOString().slice(0, 10)} (prev=${prevDay.toISOString().slice(0, 10)})`,
  );
}

main()
  .catch((err) => {
    console.error('[seed.e2e] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
