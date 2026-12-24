import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = {
  ...generatePageMetadata({
    title: 'Market Heatmap — Performance by Sector',
    description:
      'Interactive US stock market heatmap for 1,000+ stocks. Color by day, week, YTD performance, P/E, PEG, ROE, dividend yield, and health scores by sector.',
    path: '/heatmap',
    keywords: [
      'market heatmap',
      'stock heatmap',
      'pre-market heatmap',
      'market movers',
      'sector heatmap',
      'market visualization',
      'treemap',
      'stock performance heatmap',
      'P/E ratio heatmap',
      'valuation heatmap',
      'dividend yield heatmap',
      'stock screener heatmap',
    ],
  }),
  title: {
    default: 'Market Heatmap — Performance by Sector | PreMarketPrice',
    template: '%s | PreMarketPrice',
  },
};

export default function HeatmapLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
