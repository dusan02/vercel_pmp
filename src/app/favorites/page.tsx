import { Metadata } from 'next';
import { FavoritesStandalone } from '@/components/home/StandaloneTools';

export const metadata: Metadata = {
  title: 'Favorites',
  description: 'Your favorite stocks — personal watchlist saved in your browser.',
  robots: { index: false, follow: true },
};

export default function FavoritesPage() {
  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-screen-2xl px-3 sm:px-6 py-4 lg:py-6">
        <h1 className="sr-only">Favorite Stocks Watchlist</h1>
        <FavoritesStandalone />
      </div>
    </main>
  );
}
