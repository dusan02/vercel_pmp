import { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { StandaloneHeader } from '@/components/StandaloneHeader';

export const metadata: Metadata = generatePageMetadata({
  title: 'Privacy Policy',
  description:
    'How PreMarketPrice collects, uses, and protects your data — cookies, analytics, local storage preferences, and GDPR rights.',
  path: '/privacy',
});

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-12">
      <StandaloneHeader />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-8 md:p-12">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white mb-2">
            Privacy Policy
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">
            Last updated: December 2026
          </p>

          <div className="prose prose-blue dark:prose-invert max-w-none space-y-6 text-gray-600 dark:text-gray-300 text-sm leading-relaxed">
            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                1. Overview
              </h2>
              <p>
                PreMarketPrice (<Link href="/" className="text-blue-600 dark:text-blue-400 hover:underline">premarketprice.com</Link>) provides US equity pre-market prices, heatmaps, fundamental analysis, and earnings calendars. We are committed to handling personal data transparently and in compliance with GDPR and applicable privacy regulations.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                2. Data Stored Locally on Your Device
              </h2>
              <p>
                Core preferences — including your color theme, selected heatmap metric, watchlist favorites, portfolio holdings, chart indicators, and cookie consent choice — are stored locally in your browser&apos;s <code>localStorage</code> and essential cookies so the app remembers your workspace without requiring an account.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                3. Optional Account &amp; Notifications Data
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li><strong>Sign-in (Google OAuth):</strong> If you choose to sign in, we store your email address, display name, and synced portfolio/chart drawings to persist them across devices.</li>
                <li><strong>Browser Push &amp; Email Alerts:</strong> If you opt into pre-market alerts, we store your Web Push subscription endpoint and optional email address solely to deliver the alerts you requested. Every alert email contains a one-click unsubscribe link.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                4. Cookies &amp; Analytics
              </h2>
              <p>
                We use Google Analytics 4 (with IP anonymization enabled) to measure aggregate page traffic and improve site performance. You can accept or decline non-essential analytics cookies at any time via the cookie banner. If you decline, analytics measurement is disabled on your browser while essential preference storage continues to work.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                5. Third-Party Services
              </h2>
              <p>
                Market data is fetched server-side from Polygon.io, Finnhub, and SEC EDGAR. We do not sell, rent, or trade your personal data to third-party advertisers or data brokers.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                6. Your Rights &amp; Contact
              </h2>
              <p>
                You may request access to, correction of, or deletion of any personal data associated with your account or alert subscriptions at any time by emailing{' '}
                <a href="mailto:support@premarketprice.com" className="text-blue-600 dark:text-blue-400 hover:underline">
                  support@premarketprice.com
                </a>
                . See also our{' '}
                <Link href="/terms" className="text-blue-600 dark:text-blue-400 hover:underline">Terms of Service</Link>
                {' '}and{' '}
                <Link href="/disclaimer" className="text-blue-600 dark:text-blue-400 hover:underline">Disclaimer</Link>.
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
