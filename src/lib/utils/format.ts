/**
 * Formátuje číslo na miliardy s "B" alebo bilióny s "T" suffixom
 * Vstup môže byť v akýchkoľvek jednotkách (raw hodnota z API/DB)
 * Automaticky detekuje či sú to miliardy alebo bilióny
 * Príklad: 3.5 → "3.50B", 1200 → "1.20T", 693105633.78 → "693.11B"
 */
export const formatMarketCap = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !isFinite(value) || value === 0) {
    return '0.00';
  }

  // Ak je hodnota > 100,000, pravdepodobne je to v miliardách (raw z API)
  if (value > 100_000) {
    const billions = value / 1_000_000_000; // Konvertuj na bilióny
    if (billions >= 1000) {
      return `${(billions / 1000).toFixed(2)}T`;
    }
    return `${billions.toFixed(2)}B`;
  }

  // Ak je hodnota >= 1000, pravdepodobne už sú to bilióny
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(2)}T`;
  }

  // Inak sú to miliardy
  return `${value.toFixed(2)}B`;
};

/**
 * Formats a market capitalization stored in billions for natural-language SEO prose
 * (e.g. 250 -> "$250.0 billion", 3100 -> "$3.10 trillion").
 */
export const formatMarketCapProse = (value: number | null | undefined): string => {
  if (value == null || !isFinite(value) || value <= 0) return '';
  const b = value > 100_000 ? value / 1_000_000_000 : value;
  if (b >= 1000) return `$${(b / 1000).toFixed(2)} trillion`;
  if (b >= 1) return `$${b.toFixed(1)} billion`;
  if (b >= 0.001) return `$${(b * 1000).toFixed(0)} million`;
  return `$${b.toFixed(0)}`;
};

/**
 * Formats a market capitalization stored in billions (or raw USD if >100k)
 * with a "$" prefix and compact B/T/M suffix for SEO hub/leaderboard tables
 * (e.g. 250 -> "$250.0B", 3100 -> "$3.10T", 0.5 -> "$500M").
 */
export const formatMarketCapUsd = (
  value: number | null | undefined,
  emptyFallback = '—',
): string => {
  if (value == null || !isFinite(value) || value <= 0) return emptyFallback;
  const b = value > 100_000 ? value / 1_000_000_000 : value;
  if (b >= 1000) return `$${(b / 1000).toFixed(2)}T`;
  if (b >= 1) return `$${b.toFixed(1)}B`;
  return `$${(b * 1000).toFixed(0)}M`;
};

/**
 * Legacy wrapper for formatMarketCap
 */
export const formatBillions = (num: number) => formatMarketCap(num);

/**
 * Formátuje cenu na formát s 2 desatinnými miestami
 * Príklad: 1234.5 → "1,234.50"
 */
export const formatPrice = (price: number | null | undefined): string => {
  if (price === null || price === undefined || !isFinite(Number(price))) {
    return '0.00';
  }
  return Number(price).toLocaleString('en-US', { 
    minimumFractionDigits: 2, 
    maximumFractionDigits: 2 
  });
};

/**
 * Formátuje percentuálnu zmenu s + alebo - prefixom
 * Príklad: 1.23 → "+1.23%", -2.45 → "-2.45%"
 */
export const formatPercent = (percent: number | null | undefined): string => {
  if (percent === null || percent === undefined || !isFinite(Number(percent))) {
    return '—';
  }
  const value = Number(percent);
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
};

/**
 * Formátuje market cap diff s + alebo - prefixom a "B" alebo "T" suffixom
 * Vstup je v miliardách.
 * Príklad: 1.23 → "+1.23 B", 1500 → "+1.50 T"
 */
export const formatMarketCapDiff = (diff: number | null | undefined): string => {
  if (diff === null || diff === undefined || diff === 0) {
    return '0.00';
  }
  const value = Number(diff);
  const absValue = Math.abs(value);
  const sign = value >= 0 ? '+' : '';
  
  if (absValue >= 1000) {
    return `${sign}${(value / 1000).toFixed(2)}T`;
  }
  return `${sign}${value.toFixed(2)}B`;
};

/**
 * Formátuje veľké peňažné sumy (doláre) na kompaktný formát
 * Príklady:
 * - 1,234 → "$1,234" alebo "+$1,234" (ak showPlusSign=true)
 * - 1,234,567 → "$1.23M" alebo "+$1.23M"
 * - 1,234,567,890 → "$1.23B" alebo "+$1.23B"
 * - 1,234,567,890,123 → "$1.23T" alebo "+$1.23T"
 */
export const formatCurrencyCompact = (value: number | null | undefined, showPlusSign: boolean = false): string => {
  if (value === null || value === undefined || !isFinite(value) || value === 0) {
    return '$0';
  }
  
  const absValue = Math.abs(value);
  const sign = value >= 0 ? (showPlusSign ? '+' : '') : '-';
  
  // Trillions
  if (absValue >= 1_000_000_000_000) {
    return `${sign}$${(absValue / 1_000_000_000_000).toFixed(2)}T`;
  }
  
  // Billions
  if (absValue >= 1_000_000_000) {
    return `${sign}$${(absValue / 1_000_000_000).toFixed(2)}B`;
  }
  
  // Millions
  if (absValue >= 1_000_000) {
    return `${sign}$${(absValue / 1_000_000).toFixed(2)}M`;
  }
  
  // Thousands and below - use standard formatting with commas
  return `${sign}$${Math.round(absValue).toLocaleString('en-US')}`;
};

/**
 * Formátuje názov sektora na skrátenú verziu pre zobrazenie v tabuľkách a heatmape
 * Príklady:
 * - "Communication Services" → "Comm Serv"
 * - "Consumer Cyclical" → "Cons Cyclical"
 * - "Consumer Defensive" → "Cons Defensive"
 * - Ostatné sektory zostávajú nezmenené
 */
export function formatSectorName(sector: string | null | undefined): string {
  if (!sector) return 'N/A';
  
  const sectorMap: Record<string, string> = {
    'Communication Services': 'Comm Serv',
    'Consumer Cyclical': 'Cons Cyclical',
    'Consumer Defensive': 'Cons Defensive',
    'Basic Materials': 'Materials',
  };
  
  return sectorMap[sector] || sector;
}

/**
 * Formats an integer (or rounded float) as an English ordinal string (1 -> "1st", 11 -> "11th", 72 -> "72nd").
 */
export function formatOrdinal(n: number): string {
  const v = Math.round(n);
  const s = ['th', 'st', 'nd', 'rd'];
  const mod100 = Math.abs(v) % 100;
  return `${v}${s[(mod100 - 20) % 10] ?? s[mod100] ?? s[0] ?? 'th'}`;
}

/**
 * Formats a SEC fiscal period clearly so non-calendar fiscal years (e.g. NVDA
 * Q3 FY2027 ended Oct 2026, MSFT Q1 FY2027 ended Sep 2026) are never mistaken
 * for future calendar dates.
 *
 * Examples:
 * - ('Q3', 2027, '2026-10-24') -> "Q3 FY27 (ended Oct 2026)"
 * - ('FY', 2026, '2026-09-25') -> "FY26 (ended Sep 2026)"
 * - compact ('Q3', 2027, '2026-10-24') -> "Q3 FY27"
 */
export function formatFiscalPeriodLabel(
  fiscalPeriod: string | null | undefined,
  fiscalYear: number | null | undefined,
  endDate?: Date | string | null,
  options: { compact?: boolean } = {},
): string {
  const period = (fiscalPeriod ?? '').trim().toUpperCase();
  const shortYr = fiscalYear != null ? String(fiscalYear).slice(-2) : '';
  const base =
    period === 'FY' || period === 'ANNUAL'
      ? (shortYr ? `FY${shortYr}` : 'FY')
      : period
        ? (shortYr ? `${period} FY${shortYr}` : period)
        : (shortYr ? `FY${shortYr}` : '');

  if (options.compact || !endDate) return base;

  const parsed = endDate instanceof Date ? endDate : new Date(endDate);
  if (Number.isNaN(parsed.getTime())) return base;
  const endMonthYear = parsed.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return base ? `${base} (ended ${endMonthYear})` : `ended ${endMonthYear}`;
}
