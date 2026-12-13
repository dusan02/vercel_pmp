import { NextResponse } from 'next/server';
import { getTickerData } from '@/lib/analysis/pageData';
import { getMarketPositioning } from '@/lib/analysis/marketPositioning';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ ticker: string }> },
) {
  const { ticker } = await params;
  const symbol = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.\-^]{1,12}$/.test(symbol)) {
    return NextResponse.json({ error: 'Invalid ticker' }, { status: 400 });
  }

  try {
    const tickerRow = await getTickerData(symbol);
    let sharesOutstanding = tickerRow?.sharesOutstanding ?? null;
    if (
      (sharesOutstanding == null || sharesOutstanding <= 0) &&
      tickerRow?.lastMarketCap &&
      tickerRow?.lastPrice &&
      tickerRow.lastPrice > 0
    ) {
      sharesOutstanding = (tickerRow.lastMarketCap * 1e9) / tickerRow.lastPrice;
    }

    const data = await getMarketPositioning(symbol, sharesOutstanding);
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=21600',
      },
    });
  } catch (error) {
    console.error(`[positioning] Failed for ${symbol}:`, error);
    return NextResponse.json(
      { insiderSentiment: null, shortInterest: null, shortVolume: null },
      { status: 200 },
    );
  }
}
