/**
 * PMP Stock Fear & Greed Index (0–100) — pure, deterministic composite
 * computed exclusively from live signals already stored in PMP's database:
 *   1. RSI Momentum       (10Y Gaussian Daily RSI percentile, weight 25%)
 *   2. 52-Week Range      (Price position in 52W low–high,    weight 20%)
 *   3. 200D Trend Stretch (10Y Gaussian 200D SMA percentile,  weight 15%)
 *   4. Analyst Consensus  (Finnhub Strong Buy → Strong Sell,  weight 20%)
 *   5. 5Y Valuation Heat  (Historical 5Y P/E percentile,      weight 10%)
 *   6. Insider Sentiment  (MSPR / 90d Form 4 buy-sell ratio,  weight 10%)
 *
 * Weights dynamically normalize across available non-null factors.
 * Returns null if fewer than 2 real factors are available.
 */

export type SentimentZone =
  | 'extreme_fear'
  | 'fear'
  | 'neutral'
  | 'greed'
  | 'extreme_greed';

export interface SentimentFactor {
  key: 'rsi' | 'range52w' | 'sma200' | 'analysts' | 'valuation' | 'insiders';
  label: string;
  /** Normalized 0–100 sentiment reading (0 = extreme fear, 100 = extreme greed) */
  score: number;
  /** Short human-readable raw reading (e.g. "89th pctl", "84% of 52W", "60B / 7H / 1S") */
  detail: string;
  weight: number;
}

export interface StockFearGreedResult {
  score: number; // integer 0–100
  zone: SentimentZone;
  label: string;
  factors: SentimentFactor[];
}

export interface StockFearGreedInputs {
  dailyRsiPercentile?: number | null;
  dailySma200Percentile?: number | null;
  currentPrice?: number | null;
  week52Low?: number | null;
  week52High?: number | null;
  recommendation?: {
    strongBuy?: number | null;
    buy?: number | null;
    hold?: number | null;
    sell?: number | null;
    strongSell?: number | null;
  } | null;
  pePercentile?: number | null;
  /** Finnhub MSPR (-100..+100) */
  insiderMspr?: number | null;
  /** Optional 90d Form 4 open-market counts (fallback when MSPR is absent) */
  insiderBuys90d?: number | null;
  insiderSells90d?: number | null;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

export function classifySentimentZone(score: number): { zone: SentimentZone; label: string } {
  if (score <= 24) return { zone: 'extreme_fear', label: 'Extreme Fear' };
  if (score <= 44) return { zone: 'fear', label: 'Fear' };
  if (score <= 55) return { zone: 'neutral', label: 'Neutral' };
  if (score <= 75) return { zone: 'greed', label: 'Greed' };
  return { zone: 'extreme_greed', label: 'Extreme Greed' };
}

export function computeStockFearGreed(inputs: StockFearGreedInputs): StockFearGreedResult | null {
  const factors: SentimentFactor[] = [];

  if (inputs.dailyRsiPercentile != null && Number.isFinite(inputs.dailyRsiPercentile)) {
    const s = clamp100(inputs.dailyRsiPercentile);
    factors.push({
      key: 'rsi',
      label: 'RSI Momentum',
      score: Math.round(s),
      detail: `${Math.round(s)}th pctl`,
      weight: 25,
    });
  }

  if (
    inputs.currentPrice != null &&
    inputs.week52Low != null &&
    inputs.week52High != null &&
    inputs.week52High > inputs.week52Low
  ) {
    const pct = clamp100(
      ((inputs.currentPrice - inputs.week52Low) / (inputs.week52High - inputs.week52Low)) * 100,
    );
    factors.push({
      key: 'range52w',
      label: '52W Price Range',
      score: Math.round(pct),
      detail: `${Math.round(pct)}% of high`,
      weight: 20,
    });
  }

  if (inputs.dailySma200Percentile != null && Number.isFinite(inputs.dailySma200Percentile)) {
    const s = clamp100(inputs.dailySma200Percentile);
    factors.push({
      key: 'sma200',
      label: '200D Trend',
      score: Math.round(s),
      detail: `${Math.round(s)}th pctl`,
      weight: 15,
    });
  }

  const rec = inputs.recommendation;
  if (rec) {
    const sb = rec.strongBuy ?? 0;
    const b = rec.buy ?? 0;
    const h = rec.hold ?? 0;
    const s = rec.sell ?? 0;
    const ss = rec.strongSell ?? 0;
    const total = sb + b + h + s + ss;
    if (total > 0) {
      const weighted =
        (sb * 95 + b * 75 + h * 50 + s * 25 + ss * 5) /
        total;
      const buyCount = sb + b;
      factors.push({
        key: 'analysts',
        label: 'Wall St. Consensus',
        score: Math.round(clamp100(weighted)),
        detail: `${buyCount}/${total} Buy`,
        weight: 20,
      });
    }
  }

  if (inputs.pePercentile != null && Number.isFinite(inputs.pePercentile)) {
    const s = clamp100(inputs.pePercentile);
    factors.push({
      key: 'valuation',
      label: '5Y Valuation Heat',
      score: Math.round(s),
      detail: `${Math.round(s)}th P/E pctl`,
      weight: 10,
    });
  }

  if (inputs.insiderMspr != null && Number.isFinite(inputs.insiderMspr)) {
    // Map MSPR (-100..+100) into 0..100 cleanly
    const s = clamp100((inputs.insiderMspr + 100) / 2);
    factors.push({
      key: 'insiders',
      label: 'Insider MSPR',
      score: Math.round(s),
      detail: `${inputs.insiderMspr >= 0 ? '+' : ''}${inputs.insiderMspr.toFixed(0)}`,
      weight: 10,
    });
  } else if (
    inputs.insiderBuys90d != null &&
    inputs.insiderSells90d != null &&
    inputs.insiderBuys90d + inputs.insiderSells90d >= 2
  ) {
    const tot = inputs.insiderBuys90d + inputs.insiderSells90d;
    const s = clamp100((inputs.insiderBuys90d / tot) * 100);
    factors.push({
      key: 'insiders',
      label: 'Insider Activity (90d)',
      score: Math.round(s),
      detail: `${inputs.insiderBuys90d}B / ${inputs.insiderSells90d}S`,
      weight: 10,
    });
  }

  if (factors.length < 2) return null;

  const totalWeight = factors.reduce((sum, f) => sum + f.weight, 0);
  const rawScore = factors.reduce((sum, f) => sum + f.score * f.weight, 0) / totalWeight;
  const score = Math.round(clamp100(rawScore));
  const { zone, label } = classifySentimentZone(score);

  return { score, zone, label, factors };
}
