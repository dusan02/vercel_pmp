import { computeStockFearGreed, classifySentimentZone } from '@/lib/analysis/stockSentiment';

describe('computeStockFearGreed', () => {
  it('classifies all 5 zones cleanly on the 0-100 scale', () => {
    expect(classifySentimentZone(10)).toEqual({ zone: 'extreme_fear', label: 'Extreme Fear' });
    expect(classifySentimentZone(24)).toEqual({ zone: 'extreme_fear', label: 'Extreme Fear' });
    expect(classifySentimentZone(35)).toEqual({ zone: 'fear', label: 'Fear' });
    expect(classifySentimentZone(50)).toEqual({ zone: 'neutral', label: 'Neutral' });
    expect(classifySentimentZone(68)).toEqual({ zone: 'greed', label: 'Greed' });
    expect(classifySentimentZone(90)).toEqual({ zone: 'extreme_greed', label: 'Extreme Greed' });
  });

  it('computes a weighted composite across live per-stock signals', () => {
    const res = computeStockFearGreed({
      dailyRsiPercentile: 89,
      dailySma200Percentile: 72,
      currentPrice: 736,
      week52Low: 525,
      week52High: 777,
      recommendation: { strongBuy: 20, buy: 40, hold: 7, sell: 1, strongSell: 0 },
      pePercentile: 44,
      insiderMspr: -12,
    });
    expect(res).not.toBeNull();
    expect(res!.factors).toHaveLength(6);
    expect(res!.score).toBeGreaterThanOrEqual(65);
    expect(res!.score).toBeLessThanOrEqual(85);
    expect(['greed', 'extreme_greed']).toContain(res!.zone);
  });

  it('returns null when fewer than 2 real signals are available', () => {
    expect(computeStockFearGreed({ dailyRsiPercentile: 50 })).toBeNull();
    expect(computeStockFearGreed({})).toBeNull();
  });

  it('gracefully re-weights when some signals are missing (e.g. no insider MSPR)', () => {
    const res = computeStockFearGreed({
      dailyRsiPercentile: 12,
      currentPrice: 105,
      week52Low: 100,
      week52High: 200,
    });
    expect(res).not.toBeNull();
    expect(res!.factors).toHaveLength(2);
    expect(res!.zone).toBe('extreme_fear');
    expect(res!.score).toBeLessThan(20);
  });
});
