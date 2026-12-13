import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildInsiderSentiment,
  buildShortInterest,
  buildShortVolume,
} from '@/lib/analysis/marketPositioning';
import {
  computeInsiderRowMetrics,
  InsiderTransactionsSection,
  InsiderSentimentStrip,
} from '@/components/company/analysis/sections/InsiderTransactionsSection';
import { ShortInterestCard } from '@/components/company/analysis/sections/ShortInterestCard';

describe('computeInsiderRowMetrics (2a — Value, Price, % of Stake, Remaining)', () => {
  it('computes dollar value, stake reduction %, and remaining balance for open-market sale', () => {
    const m = computeInsiderRowMetrics({
      name: 'Olivan Javier',
      transactionDate: '2026-12-07',
      filingDate: '2026-12-09',
      transactionCode: 'S',
      change: -408,
      share: 72949,
      transactionPrice: 638.48,
    });
    expect(m.tradeValue).toBeCloseTo(260_499.84, 1);
    expect(m.stakeDeltaPct).toBeCloseTo((-408 / 73357) * 100, 3);
    expect(m.isNewPosition).toBe(false);
    expect(m.remainingShares).toBe(72949);
    expect(m.remainingValue).toBeCloseTo(72949 * 638.48, 0);
  });

  it('flags new position when insider buys from 0 prior shares', () => {
    const m = computeInsiderRowMetrics({
      transactionDate: '2026-12-01',
      filingDate: '2026-12-02',
      transactionCode: 'P',
      change: 5000,
      share: 5000,
      transactionPrice: 50,
    });
    expect(m.isNewPosition).toBe(true);
    expect(m.stakeDeltaPct).toBeNull();
    expect(m.tradeValue).toBe(250_000);
  });

  it('handles missing share and transactionPrice gracefully', () => {
    const m = computeInsiderRowMetrics({
      transactionDate: '2026-12-01',
      filingDate: '2026-12-02',
      transactionCode: 'S',
      change: -100,
    });
    expect(m.tradeValue).toBeNull();
    expect(m.stakeDeltaPct).toBeNull();
    expect(m.remainingShares).toBeNull();
    expect(m.remainingValue).toBeNull();
  });

  it('renders Value and Stake columns with formatted amounts', () => {
    const html = renderToStaticMarkup(
      React.createElement(InsiderTransactionsSection, {
        transactions: [
          {
            name: 'Olivan Javier',
            transactionDate: '2026-12-07',
            filingDate: '2026-12-09',
            transactionCode: 'S',
            change: -9258,
            share: 72949,
            transactionPrice: 638.48,
          },
        ],
      }),
    );
    expect(html).toContain('-9.3K');
    expect(html).toContain('$5.9M');
    expect(html).toContain('@ $638.48');
    expect(html).toContain('-11.3%');
    expect(html).toContain('$46.6M left');
  });
});

describe('buildInsiderSentiment & InsiderSentimentStrip (2b — Finnhub MSPR)', () => {
  it('sorts chronologically, trims to 12M, and classifies bearish/bullish signals', () => {
    const data = buildInsiderSentiment([
      { year: 2026, month: 12, change: -1466, mspr: -100 },
      { year: 2026, month: 10, change: -6690, mspr: -100 },
      { year: 2026, month: 11, change: -186369, mspr: -52.9 },
    ]);
    expect(data).not.toBeNull();
    expect(data!.months.map((m) => m.label)).toEqual(['Oct 26', 'Nov 26', 'Dec 26']);
    expect(data!.latestMspr).toBe(-100);
    expect(data!.netShares12m).toBe(-194525);
    expect(data!.signal).toBe('bearish');

    const html = renderToStaticMarkup(React.createElement(InsiderSentimentStrip, { sentiment: data! }));
    expect(html).toContain('Insider Sentiment (MSPR · 3M)');
    expect(html).toContain('Bearish MSPR');
    expect(html).toContain('Latest -100.0');
    expect(html).toContain('Net -194.5K sh');
  });

  it('returns null for empty or invalid input', () => {
    expect(buildInsiderSentiment([])).toBeNull();
    expect(buildInsiderSentiment(null)).toBeNull();
  });
});

describe('buildShortInterest, buildShortVolume & ShortInterestCard (2c — Polygon)', () => {
  it('computes short % of shares, bi-monthly change %, and squeeze level', () => {
    const si = buildShortInterest(
      [
        { settlement_date: '2026-11-30', short_interest: 59_306_095, avg_daily_volume: 15_409_697, days_to_cover: 3.85 },
        { settlement_date: '2026-11-13', short_interest: 59_889_736, avg_daily_volume: 18_038_443, days_to_cover: 3.32 },
      ],
      2_547_506_225,
    );
    expect(si).not.toBeNull();
    expect(si!.latest.settlementDate).toBe('2026-11-30');
    expect(si!.shortPctOfShares).toBeCloseTo(2.33, 2);
    expect(si!.changePct).toBeCloseTo(-0.97, 1);
    expect(si!.level).toBe('moderate'); // daysToCover 3.85 >= 3

    const sv = buildShortVolume([
      { date: '2026-12-11', short_volume: 4_082_533, total_volume: 7_559_473, short_volume_ratio: 54.01 },
      { date: '2026-12-10', short_volume: 2_478_401, total_volume: 5_412_866, short_volume_ratio: 45.79 },
    ]);
    expect(sv).not.toBeNull();
    expect(sv!.latest.date).toBe('2026-12-11');
    expect(sv!.avg10dRatio).toBeCloseTo(49.9, 1);

    const html = renderToStaticMarkup(
      React.createElement(ShortInterestCard, { shortInterest: si, shortVolume: sv }),
    );
    expect(html).toContain('Short Interest &amp; Short Volume');
    expect(html).toContain('59.31M sh');
    expect(html).toContain('2.33%');
    expect(html).toContain('3.85d');
    expect(html).toContain('54.0%');
    expect(html).toContain('10d 49.9%');
  });

  it('renders nothing when both shortInterest and shortVolume are null', () => {
    expect(
      renderToStaticMarkup(React.createElement(ShortInterestCard, { shortInterest: null, shortVolume: null })),
    ).toBe('');
  });
});
