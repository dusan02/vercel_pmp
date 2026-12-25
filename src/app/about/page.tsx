import { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { StandaloneHeader } from '@/components/StandaloneHeader';

export const metadata: Metadata = generatePageMetadata({
  title: 'About Us',
  description: 'Learn about PreMarketPrice, our mission to provide real-time stock data, and the technology behind our platform.',
  path: '/about',
});

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-16">
      <StandaloneHeader />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200/80 dark:border-gray-700/80 p-6 sm:p-10 md:p-12">
          <p className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-2">
            About &amp; Methodology
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white mb-4">
            About PreMarketPrice
          </h1>
          <p className="text-lg font-medium text-gray-800 dark:text-gray-200 mb-4">
            Find unusual stocks. Understand the business. Evaluate the price.
          </p>
          <p className="text-gray-600 dark:text-gray-300 leading-relaxed mb-8">
            PreMarketPrice is an independent US equity data and fundamental analysis platform covering 1,000+ NYSE and NASDAQ stocks. We combine pre-market, intraday, and after-hours price tracking with SEC EDGAR financial statements and historical valuation benchmarks so investors can move from spotting an unusual move to inspecting business quality and valuation in one place.
          </p>

          <div className="space-y-10 text-gray-600 dark:text-gray-300 leading-relaxed">
            {/* Data Sources & Refresh Cadence */}
            <section id="data-sources" className="scroll-mt-16">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                Data Sources &amp; Update Cadence
              </h2>
              <p className="mb-4">
                Every figure on PreMarketPrice is tied to an explicit source and reporting period. When a metric cannot be verified or is mathematically meaningless (such as P/E for a loss-making company or Debt/Equity with negative equity), we display <code className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-xs">N/A</code> or <code className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-xs">Neg. Equity</code> rather than a placeholder.
              </p>
              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
                <table className="w-full text-xs sm:text-sm text-left border-collapse">
                  <thead className="bg-gray-50 dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Data Domain</th>
                      <th className="px-3 py-2.5 font-semibold">Primary Source</th>
                      <th className="px-3 py-2.5 font-semibold">Typical Refresh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700/70">
                    <tr>
                      <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">Prices, Volume &amp; Market Cap</td>
                      <td className="px-3 py-2.5">Polygon.io US equity market API</td>
                      <td className="px-3 py-2.5">Live polling / WebSocket during pre-market (4:00–9:30 AM ET), regular, and after-hours sessions</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">Financial Statements (Income, Balance Sheet, Cash Flow)</td>
                      <td className="px-3 py-2.5">SEC EDGAR XBRL filings (audited 10-K annual &amp; unaudited 10-Q quarterly) via Finnhub</td>
                      <td className="px-3 py-2.5">Synced daily after new SEC filings are published; quarterly flows are de-cumulated to standalone 3-month quarters</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">Earnings Calendar, Forward Estimates, Consensus &amp; Form 4 Insiders</td>
                      <td className="px-3 py-2.5">Finnhub market data API &amp; SEC Form 4</td>
                      <td className="px-3 py-2.5">Updated daily (and intraday around scheduled earnings releases)</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">Short Interest &amp; Daily Short Volume</td>
                      <td className="px-3 py-2.5">FINRA published equity short reports</td>
                      <td className="px-3 py-2.5">Bi-monthly (short interest) and daily (off-exchange short volume)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                <strong>Fiscal vs. calendar periods:</strong> Companies report on their own fiscal calendars (for example, NVIDIA&apos;s FY2027 runs Feb 2026–Jan 2027, so Q3 FY27 ended Oct 2026). We label periods with both fiscal designation and calendar period-end date (e.g. <em>Q3 FY27 (ended Oct 2026)</em>). Trailing Twelve Months (TTM) uses the latest completed annual report when it is the newest filing, or <em>Latest FY + Current YTD &minus; Prior-Year YTD</em> after interim quarters.
              </p>
            </section>

            {/* Methodology */}
            <section id="methodology" className="scroll-mt-16 pt-6 border-t border-gray-200 dark:border-gray-700">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                PMP Score &amp; Analytical Methodology
              </h2>
              <p className="mb-4">
                Every stock with financial statements is evaluated across <strong>six independent 0–100 pillars</strong>, each built from four equal-weight 25-point legs using continuous piecewise-linear scoring (no arbitrary step cliffs). Because a strong business can trade at an expensive price — and a cheap stock can be a value trap — we separate the model into three distinct investor concepts:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-3.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white mb-1">1. Business Quality</h3>
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    Mean of <strong>Profitability</strong> (ROIC, ROE, Net &amp; Operating Margin), <strong>Growth</strong> (Revenue, Net Income &amp; EPS CAGR, implied forward growth), <strong>Quality</strong> (Piotroski F, Beneish M, FCF conversion, margin downside stability), and <strong>Moat</strong> (multi-year ROIC &gt;12% durability, median gross margin, FCF-positive years, worst-year net margin).
                  </p>
                </div>
                <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-3.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white mb-1">2. Financial Health</h3>
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    Measures balance-sheet resilience via <strong>Altman Z-Score</strong>, <strong>Current Ratio</strong>, <strong>Interest Coverage</strong> (EBIT / |Interest Expense|), and <strong>Net Cash / Net Debt-to-Assets</strong>.
                  </p>
                </div>
                <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-3.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white mb-1">3. Valuation</h3>
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    Evaluates price relative to fundamentals and the company&apos;s own history via <strong>P/E Historical Percentile</strong>, <strong>FCF Yield</strong>, <strong>PEG</strong> (or P/S for unprofitable companies), and <strong>EV/EBIT</strong>.
                  </p>
                </div>
              </div>
              <ul className="list-disc list-inside space-y-2 text-sm mb-4">
                <li><strong>Headline PMP Score (0–100):</strong> Equal-weight mean of the five core pillars (Valuation, Growth, Profitability, Financial Health, Quality) used for cross-market screening and peer sorting. Moat is tracked as the sixth axis on the profile radar to measure multi-year durability (requires &ge;3 completed fiscal years).</li>
                <li><strong>Per-Metric Grades (A–D) vs. Pillar Grades (A+–E):</strong> Individual metric rows are graded A–D against fixed thresholds; pillar header grades map that pillar&apos;s 0–100 score.</li>
                <li><strong>Movers Significance:</strong> Premarket and intraday movers combine percentage change with statistical z-score and relative volume (RVOL) to separate unusual price action from normal noise.</li>
              </ul>

              <h3 className="text-base font-bold text-gray-900 dark:text-white mt-5 mb-2">
                Known Limitations
              </h3>
              <ul className="list-disc list-inside space-y-1.5 text-sm">
                <li><strong>Banks &amp; Financial Institutions:</strong> Industrial solvency metrics (Altman Z-Score, Current Ratio, traditional working capital) do not apply to banks or insurers, which mechanically depresses the Financial Health axis for financial-sector tickers.</li>
                <li><strong>Rapidly Growing Companies:</strong> Beneish M-Score mechanically flags high-growth companies (&gt;40% YoY revenue growth) via its Sales Growth Index; in those cases our model treats Beneish as not meaningful (neutral) rather than an accounting red flag.</li>
                <li><strong>GAAP vs. Non-GAAP:</strong> SEC XBRL statements reflect GAAP figures (including stock-based compensation and one-time items), whereas analyst forward EPS estimates are typically Non-GAAP.</li>
                <li><strong>Foreign Issuers &amp; ADRs:</strong> Some foreign issuers file semi-annually or under IFRS/local currencies; where complete XBRL statements are unavailable, fundamental scores are marked <em>Insufficient Data</em> instead of guessing.</li>
              </ul>
            </section>

            {/* Independence & Non-Advisory Disclaimer */}
            <section className="pt-6 border-t border-gray-200 dark:border-gray-700">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                Independence &amp; Disclaimer
              </h2>
              <p className="text-sm mb-3">
                PreMarketPrice is an independent data and analytics platform. We do not execute trades, accept payment for rankings, or provide personalized financial advice. <strong>PMP Score, Verdict headlines, and Scenario Lab projections are deterministic analytical models based on historical and consensus data — never a prediction of future returns or a recommendation to buy or sell any security.</strong>
              </p>
              <p className="text-sm">
                For full legal terms, see our <Link href="/disclaimer" className="text-blue-600 dark:text-blue-400 hover:underline">Financial &amp; Data Disclaimer</Link>, <Link href="/terms" className="text-blue-600 dark:text-blue-400 hover:underline">Terms of Service</Link>, and <Link href="/privacy" className="text-blue-600 dark:text-blue-400 hover:underline">Privacy Policy</Link>.
              </p>
            </section>

            <div className="p-5 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-blue-900 dark:text-blue-200 font-semibold mb-1">Spotted a data discrepancy?</h3>
                <p className="text-xs sm:text-sm text-blue-700 dark:text-blue-300">
                  Report a ticker or filing mismatch and we will audit it directly against the SEC EDGAR filing.
                </p>
              </div>
              <Link
                href="/contact"
                className="inline-flex items-center justify-center px-4 py-2 border border-transparent text-sm font-medium rounded-lg text-white bg-blue-600 hover:bg-blue-700 transition-colors shrink-0"
              >
                Contact Support
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
