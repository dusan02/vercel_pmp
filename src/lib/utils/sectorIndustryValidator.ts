/**
 * Sector/Industry Validator
 * 
 * Validates sector/industry combinations to prevent incorrect data
 */

// Valid sectors (from HEATMAP_DATA_STRUCTURE.md)
export const VALID_SECTORS = [
  'Basic Materials',
  'Communication Services',
  'Consumer Cyclical',
  'Consumer Defensive',
  'Energy',
  'Financial Services',
  'Healthcare',
  'Industrials',
  'Other',
  'Real Estate',
  'Technology',
  'Utilities',
  'ETF'
] as const;

export type ValidSector = typeof VALID_SECTORS[number];

// Valid industries by sector
export const VALID_INDUSTRIES: Record<ValidSector, string[]> = {
  'Technology': [
    'Communication Equipment',
    'Consumer Electronics',
    'Internet Content & Information',
    'Semiconductor Equipment',
    'Semiconductors',
    'Software',
    'Software—Application',
    'Information Technology Services'
  ],
  'Financial Services': [
    'Asset Management',
    'Banks',
    'Capital Markets',
    'Credit Services',
    'Insurance',
    'Insurance—Diversified'
  ],
  'Consumer Cyclical': [
    'Apparel Retail',
    'Auto Manufacturers',
    'Discount Stores',
    'Footwear & Accessories',
    'Home Improvement Retail',
    'Internet Retail',
    'Lodging',
    'Restaurants',
    'Travel Services',
    'Residential Construction',
    'Auto & Truck Dealerships',
    'Specialty Retail',
    'Packaging & Containers',
    'Furnishings, Fixtures & Appliances',
    'Personal Services'
  ],
  'Healthcare': [
    'Biotechnology',
    'Diagnostics & Research',
    'Drug Manufacturers',
    'Drug Manufacturers - General',
    'Medical Devices',
    'Healthcare Plans',
    'Medical Care Facilities',
    'Medical Distribution'
  ],
  'Energy': [
    'Oil & Gas Integrated',
    'Oil & Gas E&P',
    'Oil & Gas Refining & Marketing',
    'Oil & Gas Equipment & Services',
    'Oil & Gas Midstream'
  ],
  'Basic Materials': [
    'Chemicals',
    'Specialty Chemicals',
    'Industrial Metals & Mining',
    'Other Industrial Metals & Mining',
    'Gold',
    'Silver',
    'Copper'
  ],
  'Industrials': [
    'Aerospace & Defense',
    'Farm & Heavy Construction Machinery',
    'Specialty Industrial Machinery',
    'Integrated Freight & Logistics',
    'Railroads',
    'Trucking',
    'Waste Management',
    'Electrical Equipment & Parts',
    'Rental & Leasing Services',
    'Consulting Services',
    'Security & Protection Services',
    'Building Products & Equipment'
  ],
  'Real Estate': [
    'REIT - Retail',
    'REIT - Industrial',
    'REIT - Specialty'
  ],
  'Utilities': [
    'Utilities - Regulated Electric',
    'Utilities - Renewable'
  ],
  'Communication Services': [
    'Telecom Services',
    'Entertainment',
    'Publishing',
    'Internet Content & Information'
  ],
  'Consumer Defensive': [
    'Packaged Foods',
    'Beverages - Non-Alcoholic',
    'Beverages - Alcoholic',
    'Household & Personal Products',
    'Tobacco',
    'Discount Stores',
    'Food Distribution',
    'Farm Products'
  ],
  'Other': [
    'Uncategorized'
  ],
  'ETF': [
    'Exchange Traded Fund'
  ]
};

/**
 * Validate sector/industry combination
 * @param sector - Sector name
 * @param industry - Industry name
 * @returns true if valid, false otherwise
 */
export function validateSectorIndustry(sector: string | null, industry: string | null): boolean {
  if (!sector || !industry) {
    return false;
  }

  // Check if sector is valid
  if (!VALID_SECTORS.includes(sector as ValidSector)) {
    return false;
  }

  // Check if industry is valid for this sector
  const validIndustries = VALID_INDUSTRIES[sector as ValidSector];
  if (!validIndustries) {
    return false;
  }

  // Check if industry matches any valid industry (fuzzy match)
  return validIndustries.some(validIndustry => 
    industry.toLowerCase().includes(validIndustry.toLowerCase()) ||
    validIndustry.toLowerCase().includes(industry.toLowerCase())
  );
}

/**
 * Normalize industry name to match valid industry
 * @param sector - Sector name
 * @param industry - Industry name to normalize
 * @returns Normalized industry name or null if no match
 */
export function normalizeIndustry(sector: string | null, industry: string | null): string | null {
  if (!sector || !industry) {
    return industry;
  }

  const validIndustries = VALID_INDUSTRIES[sector as ValidSector];
  if (!validIndustries) {
    return industry;
  }

  // Find best match (prefer longer/more specific matches)
  const lowerIndustry = industry.toLowerCase();
  let bestMatch: string | null = null;
  let bestMatchLength = 0;

  for (const validIndustry of validIndustries) {
    const lowerValid = validIndustry.toLowerCase();
    if (lowerIndustry.includes(lowerValid) || lowerValid.includes(lowerIndustry)) {
      // Prefer longer/more specific matches
      if (validIndustry.length > bestMatchLength) {
        bestMatch = validIndustry;
        bestMatchLength = validIndustry.length;
      }
    }
  }

  return bestMatch || industry; // Return best match or original if no match found
}

/**
 * Get all valid industries for a sector
 * @param sector - Sector name
 * @returns Array of valid industries or empty array
 */
export function getValidIndustries(sector: string | null): string[] {
  if (!sector || !VALID_SECTORS.includes(sector as ValidSector)) {
    return [];
  }

  return VALID_INDUSTRIES[sector as ValidSector] || [];
}

/**
 * Official 11 GICS sector names mapped to PMP's canonical sector names,
 * plus common Morningstar / Yahoo / Finnhub / Polygon synonyms.
 *
 * NOTE: PMP's 11 canonical sector names are preserved verbatim so existing
 * `/sectors/[sector]` routes and heatmap groupings remain 100% stable.
 */
const SECTOR_ALIASES: Record<string, ValidSector> = {
  // 1. Technology (GICS: Information Technology)
  'technology': 'Technology',
  'information technology': 'Technology',
  'info tech': 'Technology',
  'tech': 'Technology',
  'it': 'Technology',
  'software & services': 'Technology',
  'semiconductors': 'Technology',
  'technology services': 'Technology',

  // 2. Financial Services (GICS: Financials)
  'financial services': 'Financial Services',
  'financials': 'Financial Services',
  'financial': 'Financial Services',
  'finance': 'Financial Services',
  'banking': 'Financial Services',
  'banks': 'Financial Services',
  'regional banks': 'Financial Services',
  'insurance': 'Financial Services',
  'capital markets': 'Financial Services',

  // 3. Healthcare (GICS: Health Care)
  'healthcare': 'Healthcare',
  'health care': 'Healthcare',
  'health': 'Healthcare',
  'health technology': 'Healthcare',
  'health services': 'Healthcare',
  'pharmaceuticals': 'Healthcare',
  'biotechnology': 'Healthcare',

  // 4. Consumer Cyclical (GICS: Consumer Discretionary)
  'consumer cyclical': 'Consumer Cyclical',
  'consumer discretionary': 'Consumer Cyclical',
  'consumer durables': 'Consumer Cyclical',
  'consumer services': 'Consumer Cyclical',
  'cyclical': 'Consumer Cyclical',
  'discretionary': 'Consumer Cyclical',
  'retail trade': 'Consumer Cyclical',

  // 5. Consumer Defensive (GICS: Consumer Staples)
  'consumer defensive': 'Consumer Defensive',
  'consumer staples': 'Consumer Defensive',
  'consumer non-durables': 'Consumer Defensive',
  'consumer non-cyclical': 'Consumer Defensive',
  'staples': 'Consumer Defensive',
  'defensive': 'Consumer Defensive',

  // 6. Communication Services (GICS: Communication Services)
  'communication services': 'Communication Services',
  'telecommunication services': 'Communication Services',
  'telecommunications': 'Communication Services',
  'communications': 'Communication Services',
  'communication': 'Communication Services',
  'telecom': 'Communication Services',
  'media & entertainment': 'Communication Services',

  // 7. Industrials (GICS: Industrials)
  'industrials': 'Industrials',
  'industrial': 'Industrials',
  'industrial goods': 'Industrials',
  'industrial services': 'Industrials',
  'producer manufacturing': 'Industrials',
  'transportation': 'Industrials',

  // 8. Energy (GICS: Energy)
  'energy': 'Energy',
  'energy minerals': 'Energy',
  'oil & gas': 'Energy',
  'oil and gas': 'Energy',

  // 9. Basic Materials (GICS: Materials)
  'basic materials': 'Basic Materials',
  'materials': 'Basic Materials',
  'non-energy minerals': 'Basic Materials',
  'process industries': 'Basic Materials',
  'metals & mining': 'Basic Materials',

  // 10. Real Estate (GICS: Real Estate)
  'real estate': 'Real Estate',
  'realestate': 'Real Estate',
  'reit': 'Real Estate',
  'reits': 'Real Estate',

  // 11. Utilities (GICS: Utilities)
  'utilities': 'Utilities',
  'utility': 'Utilities',

  // ETFs
  'etf': 'ETF',
  'etfs': 'ETF',
  'exchange traded fund': 'ETF',
  'exchange-traded fund': 'ETF',
  'index fund': 'ETF',
};

const UNKNOWN_SECTOR_TOKENS = new Set([
  'unknown',
  'unrecognized',
  'uncategorized',
  'unclassified',
  'other',
  'miscellaneous',
  'misc',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  '-',
  '--',
]);

/**
 * Canonical 11 GICS sector labels mapped from PMP's canonical sector names.
 */
export const PMP_TO_GICS_SECTOR: Record<ValidSector, string> = {
  'Technology': 'Information Technology',
  'Financial Services': 'Financials',
  'Healthcare': 'Health Care',
  'Consumer Cyclical': 'Consumer Discretionary',
  'Consumer Defensive': 'Consumer Staples',
  'Communication Services': 'Communication Services',
  'Industrials': 'Industrials',
  'Energy': 'Energy',
  'Basic Materials': 'Materials',
  'Real Estate': 'Real Estate',
  'Utilities': 'Utilities',
  'ETF': 'ETF',
  'Other': 'Other',
};

/**
 * Convert any raw or PMP-canonical sector string to its official GICS sector label.
 */
export function toGicsSectorName(raw: string | null | undefined): string {
  const canonical = normalizeSector(raw);
  return PMP_TO_GICS_SECTOR[canonical as ValidSector] ?? 'Other';
}

/**
 * Normalize a raw sector string from DB / SEC / Finnhub / Yahoo / Polygon
 * into one of PMP's 11 canonical GICS-aligned sectors (+ 'ETF' / 'Other').
 *
 * Handles:
 * - Official GICS names ("Information Technology", "Health Care", "Financials",
 *   "Consumer Discretionary", "Consumer Staples", "Materials", etc.)
 * - CAPS LOCK / whitespace / underscore variants ("TECHNOLOGY", "HEALTH_CARE")
 * - Explicit rejection of placeholders ("Unknown", "N/A", "Unrecognized", "K")
 * - Deterministic lookup without unsafe arbitrary substring collisions.
 *
 * @param raw - Raw sector value from DB or external provider
 * @returns Valid canonical sector name or "Other" as fallback
 */
export function normalizeSector(raw: string | null | undefined): ValidSector {
  if (!raw) return 'Other';
  const trimmed = raw.trim();
  if (!trimmed) return 'Other';

  // Exact match (already canonical)
  if (VALID_SECTORS.includes(trimmed as ValidSector)) {
    return trimmed as ValidSector;
  }

  // Collapse underscores, slashes, and repeated spaces into canonical lowercase key
  const key = trimmed
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ');

  if (UNKNOWN_SECTOR_TOKENS.has(key)) {
    return 'Other';
  }

  // Exact alias lookup (covers all 11 official GICS names + Morningstar + ETFs + short valid tokens like "it")
  const aliased = SECTOR_ALIASES[key];
  if (aliased) return aliased;

  // Too short to be a real sector name after alias check (garbage like "K", "X", "AB")
  if (key.length < 3) return 'Other';

  // Case-insensitive exact match against VALID_SECTORS
  const exactCI = VALID_SECTORS.find(s => s.toLowerCase() === key);
  if (exactCI) return exactCI;

  // Unrecognized → "Other"
  return 'Other';
}

/**
 * Normalize a raw industry string. If the industry looks like a garbage value
 * (too short, all caps with no spaces, etc.) returns 'Unknown'.
 * Otherwise passes through the original value since industry names are not
 * in a closed set — we rely on overrides for mis-classified tickers.
 */
/**
 * Map raw Polygon SIC descriptions and redundant GICS sub-labels onto clean,
 * concise display industries so related companies group together on the heatmap
 * (e.g. Semiconductors + Semiconductors & Related Devices + Semiconductor
 * Equipment → Semiconductors; Services-Prepackaged Software → Software).
 */
const INDUSTRY_DISPLAY_ALIASES: Record<string, string> = {
  // Technology
  'semiconductors & related devices': 'Semiconductors',
  'semiconductor equipment': 'Semiconductors',
  'semiconductor equipment & materials': 'Semiconductors',
  'services-prepackaged software': 'Software',
  'software—application': 'Software',
  'software—infrastructure': 'Software',
  'software - application': 'Software',
  'software - infrastructure': 'Software',
  'services-computer programming, data processing, etc.': 'Software',
  'services-business services, nec': 'IT Services',
  'information technology services': 'IT Services',
  'computer communications equipment': 'Networking',
  'communication equipment': 'Networking',
  'computer peripheral equipment, nec': 'Cybersecurity & Hardware',
  'computer storage devices': 'Storage',
  'electronic & other electrical equipment (no computer equip)': 'Electrical Equipment',
  // Financials
  'state commercial banks': 'Banks',
  'national commercial banks': 'Banks',
  'banks - diversified': 'Banks',
  'banks - regional': 'Banks',
  'fire, marine & casualty insurance': 'Insurance',
  'insurance agents, brokers & service': 'Insurance',
  'insurance—diversified': 'Insurance',
  'life insurance': 'Insurance',
  'security brokers, dealers & flotation companies': 'Capital Markets',
  'security & commodity brokers, dealers, exchanges & services': 'Capital Markets',
  'investment advice': 'Capital Markets',
  'investment services': 'Capital Markets',
  // Healthcare
  'drug manufacturers - general': 'Pharma',
  'drug manufacturers': 'Pharma',
  'pharmaceutical preparations': 'Pharma',
  'biological products, (no diagnostic substances)': 'Biotech',
  'biotechnology': 'Biotech',
  'surgical & medical instruments & apparatus': 'Medical Devices',
  "wholesale-drugs, proprietaries & druggists' sundries": 'Medical Distribution',
  // Industrials
  'aircraft engines & engine parts': 'Aerospace & Defense',
  'railroads, line-haul operating': 'Railroads',
  'construction machinery & equip': 'Machinery',
  'farm & heavy construction machinery': 'Machinery',
  'specialty industrial machinery': 'Machinery',
  'special industry machinery, nec': 'Machinery',
  'electrical equipment & parts': 'Electrical Equipment',
  // Energy & Utilities & Real Estate & Materials & Consumer & Comm
  'crude petroleum & natural gas': 'Oil & Gas E&P',
  'electric services': 'Electric Utilities',
  'electric & other services combined': 'Electric Utilities',
  'utilities - regulated electric': 'Electric Utilities',
  'natural gas transmission': 'Gas Utilities',
  'real estate investment trusts': 'REITs',
  'other industrial metals & mining': 'Metals & Mining',
  'industrial metals & mining': 'Metals & Mining',
  'household & personal products': 'Household Products',
  'services-video tape rental': 'Entertainment',
};

export function canonicalizeIndustryDisplay(industry: string): string {
  const key = industry.trim().toLowerCase();
  if (INDUSTRY_DISPLAY_ALIASES[key]) return INDUSTRY_DISPLAY_ALIASES[key]!;
  if (key.startsWith('reit -') || key.startsWith('reit—')) return 'REITs';
  return industry;
}

export function normalizeRawIndustry(raw: string | null | undefined): string {
  if (!raw) return 'Unknown';
  const trimmed = raw.trim();
  if (!trimmed) return 'Unknown';

  // Too short to be a real industry name
  if (trimmed.length < 3) return 'Unknown';

  // All-uppercase with no spaces = likely a raw DB key/enum (e.g. "INTERNET_RETAIL")
  // Convert to Title Case as a best-effort display fix
  if (trimmed === trimmed.toUpperCase() && !/\s/.test(trimmed)) {
    // e.g. "INTERNET_RETAIL" → "Internet Retail"
    const titled = trimmed
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
    return canonicalizeIndustryDisplay(titled);
  }

  return canonicalizeIndustryDisplay(trimmed);
}

/**
 * Apply sector/industry normalization for a ticker that has no override entry.
 * Use this wherever raw DB values are mapped to UI output.
 */
export function normalizeSectorIndustryPair(
  rawSector: string | null | undefined,
  rawIndustry: string | null | undefined
): { sector: string; industry: string } {
  return {
    sector: normalizeSector(rawSector),
    industry: normalizeRawIndustry(rawIndustry),
  };
}
