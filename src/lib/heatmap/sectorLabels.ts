import type { CompanyNode, HeatmapMetric, TreemapNode } from '@/lib/heatmap/types';
import { formatMarketCapDiff, formatPercent } from '@/lib/utils/heatmapFormat';
import { formatSectorName } from '@/lib/utils/format';
import { getCompanyMetricValue, formatMetricNumber } from './metricValue';

/**
 * Calculate sector summary (weighted avg % change or total mcap delta).
 * Uses pre-calculated weighted average from sector meta when available.
 */
export function calculateSectorSummary(sectorNode: TreemapNode, metric: HeatmapMetric): string | null {
  const sectorMeta = sectorNode.data.meta;

  if (metric === 'percent') {
    if (sectorMeta?.weightedAvgPercent !== undefined && !isNaN(sectorMeta.weightedAvgPercent)) {
      return formatPercent(sectorMeta.weightedAvgPercent);
    }
    return null;
  }

  const sectorCompanies = sectorNode.leaves()
    .map((leaf: any) => leaf.data.meta?.companyData)
    .filter((c): c is CompanyNode => c !== undefined && c !== null);

  if (sectorCompanies.length === 0) return null;

  if (metric === 'mcap') {
    const totalDelta = sectorCompanies.reduce((sum, c) => sum + (c.marketCapDiff ?? 0), 0);
    if (Math.abs(totalDelta) < 0.01) return null;
    return formatMarketCapDiff(totalDelta);
  }

  // Other metrics: market-cap-weighted average of the selected metric value.
  let totalMcap = 0;
  let weighted = 0;
  for (const c of sectorCompanies) {
    const v = getCompanyMetricValue(c, metric);
    if (v === null || !isFinite(v)) continue;
    const w = c.marketCap || 0;
    weighted += v * w;
    totalMcap += w;
  }
  if (totalMcap <= 0) return null;
  return formatMetricNumber(weighted / totalMcap, metric);
}

const COMPACT_SECTOR_CODES: Record<string, string> = {
  'basic materials': 'MAT',
  'materials': 'MAT',
  'utilities': 'UTIL',
  'real estate': 'REIT',
  'communication services': 'COMM',
  'comm serv': 'COMM',
  'consumer defensive': 'CONS DEF',
  'cons defensive': 'CONS DEF',
  'consumer cyclical': 'CONS CYC',
  'cons cyclical': 'CONS CYC',
  'financial services': 'FIN',
  'healthcare': 'HEALTH',
  'industrials': 'IND',
  'technology': 'TECH',
  'energy': 'ENERGY',
};

/**
 * Truncate long sector names for display.
 * Uses compact abbreviations when space is tight (e.g. narrow right-column
 * sectors) so the sector % summary never gets clipped.
 */
export function truncateSectorName(name: string, maxLength: number = 20): string {
  const formatted = formatSectorName(name);
  if (formatted.length <= maxLength) return formatted;
  const compact = COMPACT_SECTOR_CODES[formatted.toLowerCase()] ?? COMPACT_SECTOR_CODES[name.toLowerCase()];
  if (compact && compact.length <= maxLength) return compact;
  if (maxLength <= 4) return (compact ?? formatted).substring(0, maxLength);
  const truncated = formatted.substring(0, maxLength - 1);
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > maxLength * 0.55) {
    return truncated.substring(0, lastSpace) + '…';
  }
  return truncated + '…';
}

/**
 * Calculate maximum characters that fit in available width (rough estimate).
 */
export function calculateMaxCharsForWidth(sectorWidth: number, fontSize: number, padding: number = 12): number {
  const availableWidth = sectorWidth - padding;
  const charWidth = fontSize * 0.6;
  const maxChars = Math.floor(availableWidth / charWidth);
  return Math.max(4, maxChars);
}

