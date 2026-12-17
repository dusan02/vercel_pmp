import { deriveEffectiveTotalLiabilities } from '@/services/analysis/financialsExtraction';
import { getScaleGrowthCaps, PE_DERATING_THRESHOLD, PE_DERATING_PREMIUM } from '@/components/company/analysis/scenarioLab/format';

describe('P0 Data Integrity — Balance Sheet & Scenario Lab', () => {
    it('derives totalLiabilities from Assets - Equity when standalone Liabilities tag is missing (AMZN Q3 2026)', () => {
        const assets = 1_243_390_000_000;
        const equity = 613_601_000_000;
        const derived = deriveEffectiveTotalLiabilities(null, assets, equity);
        expect(derived).toBe(629_789_000_000);

        // Verify AMZN Altman Z lands in Safe Zone (> 3.0), not distress (1.33)
        const currentAssets = 255_100_000_000;
        const currentLiabilities = 257_982_000_000;
        const retainedEarnings = 364_123_000_000;
        const annualEbit = 79_975_000_000;
        const annualRev = 716_924_000_000;
        const mcap = 2_739_720_000_000;

        const A = (currentAssets - currentLiabilities) / assets;
        const B = retainedEarnings / assets;
        const C = annualEbit / assets;
        const D = mcap / derived!;
        const E = annualRev / assets;
        const z = 1.2 * A + 1.4 * B + 3.3 * C + 0.6 * D + 1.0 * E;
        expect(z).toBeGreaterThan(3.5);
        expect(z).toBeLessThan(4.5);
    });

    it('prefers reported positive totalLiabilities when present', () => {
        expect(deriveEffectiveTotalLiabilities(500e9, 1000e9, 400e9)).toBe(500e9);
    });

    it('returns null when liabilities cannot be derived safely', () => {
        expect(deriveEffectiveTotalLiabilities(null, null, 100e9)).toBeNull();
        expect(deriveEffectiveTotalLiabilities(null, 100e9, null)).toBeNull();
        expect(deriveEffectiveTotalLiabilities(null, 100e9, 120e9)).toBeNull();
    });

    it('applies Law-of-Large-Numbers growth caps by market cap tier', () => {
        expect(getScaleGrowthCaps(2.7e12)).toEqual({ baseCap: 18, bullCap: 24, tierLabel: 'mega-cap' });
        expect(getScaleGrowthCaps(250e9)).toEqual({ baseCap: 20, bullCap: 28, tierLabel: 'large-cap' });
        expect(getScaleGrowthCaps(25e9)).toEqual({ baseCap: 25, bullCap: 35, tierLabel: null });
        expect(getScaleGrowthCaps(null)).toEqual({ baseCap: 25, bullCap: 35, tierLabel: null });
    });

    it('uses realistic P/E de-rating thresholds', () => {
        expect(PE_DERATING_THRESHOLD).toBeLessThanOrEqual(1.6);
        expect(PE_DERATING_PREMIUM).toBeLessThanOrEqual(1.3);
    });
});
