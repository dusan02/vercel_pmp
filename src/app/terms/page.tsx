import { Metadata } from 'next';
import Link from 'next/link';
import { generatePageMetadata } from '@/lib/seo/metadata';
import { StandaloneHeader } from '@/components/StandaloneHeader';

export const metadata: Metadata = generatePageMetadata({
  title: 'Terms of Service',
  description:
    'Terms of Service governing access to PreMarketPrice market data, stock screeners, analysis scores, and embeddable widgets.',
  path: '/terms',
});

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-12">
      <StandaloneHeader />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-8 md:p-12">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white mb-2">
            Terms of Service
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">
            Last updated: December 2026
          </p>

          <div className="prose prose-blue dark:prose-invert max-w-none space-y-6 text-gray-600 dark:text-gray-300 text-sm leading-relaxed">
            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                1. Acceptance of Terms
              </h2>
              <p>
                By accessing or using PreMarketPrice (<Link href="/" className="text-blue-600 dark:text-blue-400 hover:underline">premarketprice.com</Link>) or embedding our widgets, you agree to these Terms of Service and our{' '}
                <Link href="/privacy" className="text-blue-600 dark:text-blue-400 hover:underline">Privacy Policy</Link>.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                2. Informational Purposes Only — Not Investment Advice
              </h2>
              <p>
                All quotes, pre-market prices, valuation models, pillar scores, Early Winners metrics, and earnings data displayed on PreMarketPrice are provided strictly for informational and educational purposes. Nothing on this site constitutes financial, investment, tax, or legal advice, nor a recommendation to buy or sell any security. See our full{' '}
                <Link href="/disclaimer" className="text-blue-600 dark:text-blue-400 hover:underline">Disclaimer</Link>.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                3. Data Accuracy &amp; Availability
              </h2>
              <p>
                Market data is sourced from third-party providers (including Polygon.io, Finnhub, and SEC EDGAR) and may be delayed, incomplete, or subject to exchange corrections. The service is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                4. Permitted Use &amp; Embeddable Widgets
              </h2>
              <p>
                You may use PreMarketPrice for personal research and embed our official widgets (<Link href="/embed" className="text-blue-600 dark:text-blue-400 hover:underline">/embed</Link>) on external websites provided the &ldquo;Powered by PreMarketPrice&rdquo; attribution link remains intact. Automated scraping that degrades service availability or circumvents rate limits is prohibited.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                5. Limitation of Liability
              </h2>
              <p>
                To the maximum extent permitted by law, PreMarketPrice and its operators shall not be liable for any trading losses, lost profits, or indirect, incidental, or consequential damages arising from your use of or reliance on data provided by the platform.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                6. Contact
              </h2>
              <p>
                Questions regarding these Terms may be sent to{' '}
                <a href="mailto:support@premarketprice.com" className="text-blue-600 dark:text-blue-400 hover:underline">
                  support@premarketprice.com
                </a>.
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
