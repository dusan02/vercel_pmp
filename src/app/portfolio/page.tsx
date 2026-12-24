import { Metadata } from 'next';
import { PortfolioStandalone } from '@/components/home/StandaloneTools';

export const metadata: Metadata = {
  title: 'Portfolio',
  description: 'Your stock portfolio — personal holdings saved in your browser.',
  robots: { index: false, follow: true },
};

export default function PortfolioPage() {
  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-screen-2xl px-3 sm:px-6 py-4 lg:py-6">
        <h1 className="sr-only">Stock Portfolio Tracker</h1>
        <PortfolioStandalone />
      </div>
    </main>
  );
}
