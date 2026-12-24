import React from 'react';

/**
 * Crawlable methodology explainer for heatmap scores/metrics.
 * Pure presentational — renderable on server, works without JS via <details>.
 */
export function HeatmapMethodology({ className }: { className?: string | undefined }) {
  return (
    <details className={`heatmap-methodology text-xs text-gray-600 dark:text-gray-300 leading-relaxed ${className ?? ''}`}>
      <summary className="cursor-pointer select-none font-medium text-gray-700 dark:text-gray-200 hover:text-gray-900 dark:hover:text-white">
        How are the scores calculated?
      </summary>
      <div className="mt-2 space-y-2">
        <p>
          <strong className="text-gray-800 dark:text-white">Health Score (0–100)</strong> — balance-sheet
          strength, 25 points each: Altman Z-score (bankruptcy risk), current ratio (liquidity),
          interest coverage (ability to service debt) and net debt relative to total assets (leverage).
        </p>
        <p>
          <strong className="text-gray-800 dark:text-white">Profitability Score (0–100)</strong> — 25 points
          each: net margin, gross margin, return on equity (ROE) and year-over-year revenue growth.
        </p>
        <p>
          <strong className="text-gray-800 dark:text-white">Valuation Score (0–100)</strong> — how cheap the
          stock is, 25 points each: current P/E vs. its own historical percentile, free-cash-flow yield,
          price-to-sales and EV/EBIT. Higher score = cheaper.
        </p>
        <p>
          <strong className="text-gray-800 dark:text-white">Piotroski F-Score (0–9)</strong> — nine binary
          checks of profitability, leverage and efficiency trends; 8–9 is strong, 0–2 is weak.
        </p>
        <p>
          Scores are computed daily from SEC filings and Finnhub fundamentals. On the heatmap, green
          indicates favorable values and red unfavorable ones — for valuation multiples (P/E, PEG, EV/EBITDA),
          beta and the Beneish M-score, lower is better. Tiles with missing data are shown in neutral gray.
          Simplified heuristics — not investment advice.
        </p>
      </div>
    </details>
  );
}
