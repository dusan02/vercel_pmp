import path from 'node:path';
import {
  assertCompatibleShareBasis,
  classifyXbrlShareTag,
  normalizeDualClassEps,
  normalizeDualClassShareCount,
} from '@/lib/analysis/shareClassNormalization';
import { extractFinancialsFromReport } from '@/services/analysis/financialsExtraction';
import { computeFiveYearTrend } from '@/components/company/analysis/FinancialStatementsTable';
import {
  STAGE1B_REPAIR_PLAN,
  buildBackupAndRollbackProcedure,
  resolveStatementRepairValue,
  runFixtureDryRun,
} from '../../scripts/stage1b-repair-financials';

describe('Stage 1B Prep — Share-Basis Separation & Dual-Class Normalization Guards', () => {
  describe('Period-end vs Weighted-Average share-basis protection', () => {
    it('classifies standard XBRL share concepts into exact accounting bases', () => {
      expect(
        classifyXbrlShareTag('us-gaap_WeightedAverageNumberOfDilutedSharesOutstanding'),
      ).toBe('weighted_avg_diluted');
      expect(
        classifyXbrlShareTag('us-gaap_WeightedAverageNumberOfSharesOutstandingBasic'),
      ).toBe('weighted_avg_basic');
      expect(classifyXbrlShareTag('us-gaap_CommonStockSharesOutstanding')).toBe('period_end');
      expect(classifyXbrlShareTag('dei_EntityCommonStockSharesOutstanding')).toBe('period_end');
      expect(classifyXbrlShareTag('us-gaap_Revenues')).toBeNull();
    });

    it('THROWS when period-end CommonStockSharesOutstanding is passed into a weighted_avg_diluted slot (GOOG FY2016–2017 guard)', () => {
      expect(() =>
        assertCompatibleShareBasis(
          {
            symbol: 'GOOG',
            basis: 'period_end',
            periodEnd: '2016-12-31',
            source: 'SEC 10-K us-gaap:CommonStockSharesOutstanding (691,293,000)',
          },
          'weighted_avg_diluted',
        ),
      ).toThrow(/ShareCountBasis mismatch.*period_end.*weighted_avg_diluted/);
    });

    it('THROWS when weighted_avg_basic shares are substituted for weighted_avg_diluted shares', () => {
      expect(() =>
        normalizeDualClassShareCount(
          {
            symbol: 'GOOG',
            value: 692_901_000,
            basis: 'weighted_avg_basic',
            shareClass: 'consolidated',
            periodEnd: '2017-12-31',
            source: 'SEC 10-K FY2018 Note 15 Basic',
          },
          'weighted_avg_diluted',
        ),
      ).toThrow(/ShareCountBasis mismatch/);
    });

    it('THROWS when BRK.B period-end Class A count (1,460,167) is passed into weighted_avg_diluted slot', () => {
      expect(() =>
        normalizeDualClassShareCount(
          {
            symbol: 'BRK.B',
            value: 1_460_167,
            basis: 'period_end',
            shareClass: 'class_a',
            periodEnd: '2022-12-31',
            source: 'dei:EntityCommonStockSharesOutstanding',
          },
          'weighted_avg_diluted',
        ),
      ).toThrow(/ShareCountBasis mismatch/);
    });
  });

  describe('BRK.B 1:1500 dual-class conversion preserving exact basis & idempotency', () => {
    it('converts Class A weighted_avg_diluted -> Class B weighted_avg_diluted (x1500) preserving basis', () => {
      const res = normalizeDualClassShareCount(
        {
          symbol: 'BRK.B',
          value: 1_468_876,
          basis: 'weighted_avg_diluted',
          shareClass: 'class_a',
          periodEnd: '2022-12-31',
          source: 'BRK FY2022 10-K R4.htm',
        },
        'weighted_avg_diluted',
      );
      expect(res.converted).toBe(true);
      expect(res.conversionFactor).toBe(1500);
      expect(res.basis).toBe('weighted_avg_diluted');
      expect(res.shareClass).toBe('class_b');
      expect(res.value).toBe(2_203_314_000);

      // Idempotency: running conversion again on Class B output is a no-op
      const secondPass = normalizeDualClassShareCount(
        {
          symbol: 'BRK.B',
          value: res.value,
          basis: res.basis,
          shareClass: res.shareClass,
          periodEnd: '2022-12-31',
          source: 'second-pass',
        },
        'weighted_avg_diluted',
      );
      expect(secondPass.converted).toBe(false);
      expect(secondPass.value).toBe(res.value);
    });

    it('converts Class A period_end -> Class B period_end (x1500) ONLY when period_end is requested', () => {
      const res = normalizeDualClassShareCount(
        {
          symbol: 'BRK.B',
          value: 1_460_167,
          basis: 'period_end',
          shareClass: 'class_a',
          periodEnd: '2022-12-31',
          source: 'BRK FY2022 10-K cover page',
        },
        'period_end',
      );
      expect(res.converted).toBe(true);
      expect(res.basis).toBe('period_end');
      expect(res.value).toBe(2_190_250_500);
    });

    it('normalizes BRK.B Class A quarterly EPS (/1500) idempotently and never touches MSFT/GOOG', () => {
      const act = normalizeDualClassEps('BRK.B', 8909.54)!;
      expect(act.converted).toBe(true);
      expect(act.value).toBeCloseTo(5.9397, 3);

      // Idempotent second pass
      const act2 = normalizeDualClassEps('BRK.B', act.value)!;
      expect(act2.converted).toBe(false);
      expect(act2.value).toBe(act.value);

      // Non-dual-class symbol untouched even for high nominal EPS
      const msft = normalizeDualClassEps('MSFT', 15.25)!;
      expect(msft.converted).toBe(false);
      expect(msft.value).toBe(15.25);
    });

    it('refuses ambiguous magnitude (neither Class A nor Class B scale) instead of guessing', () => {
      expect(() =>
        normalizeDualClassShareCount(
          {
            symbol: 'BRK.B',
            value: 50_000_000,
            basis: 'weighted_avg_diluted',
            shareClass: 'class_a',
            periodEnd: '2022-12-31',
            source: 'corrupt-source',
          },
          'weighted_avg_diluted',
        ),
      ).toThrow(/Ambiguous share-class magnitude/);
    });
  });

  describe('Phase 1.1 Parser Integration, META/MU ASC 842 PP&E & 5Y CAGR Honesty', () => {
    it('extractFinancialsFromReport extracts META FY25 ASC 842 netPPE ($176.4B)', () => {
      const mockMetaFy25 = {
        bs: [
          {
            concept:
              'us-gaap_PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization',
            value: 176_400_000_000,
          },
        ],
        ic: [],
        cf: [],
      };
      expect(extractFinancialsFromReport(mockMetaFy25).netPPE).toBe(176_400_000_000);
    });

    it('extractFinancialsFromReport prefers weighted_avg_diluted (IC) over period_end (BS) and converts BRK.B Class A -> Class B', () => {
      const brkReport = {
        bs: [{ concept: 'dei_EntityCommonStockSharesOutstanding', value: 1_460_167 }],
        ic: [
          { concept: 'us-gaap_WeightedAverageNumberOfDilutedSharesOutstanding', value: 1_468_876 },
        ],
        cf: [],
      };
      const extracted = extractFinancialsFromReport(brkReport, { symbol: 'BRK.B' });
      expect(extracted.shareCountBasis).toBe('weighted_avg_diluted');
      // Uses weighted_avg_diluted (1,468,876 * 1500 = 2,203,314,000), NOT period_end (1,460,167 * 1500)
      expect(extracted.sharesOutstanding).toBe(2_203_314_000);
    });

    it('computeFiveYearTrend computes true annualized 5Y CAGR for Shares Outstanding (-2.3%, NOT -10.9% cumulative)', () => {
      const cols = [2020, 2021, 2022, 2023, 2024, 2025].map((fy, i) => ({
        fiscalYear: fy,
        fiscalPeriod: 'FY',
        period: 'FY',
        endDate: `${fy}-12-31`,
        sharesOutstanding: i === 0 ? 2_888_000_000 : i === 5 ? 2_573_000_000 : 2_700_000_000,
      })) as any;

      const trend = computeFiveYearTrend(
        { unit: 'shares', lowerIsBetter: true, getValue: (s) => s.sharesOutstanding },
        cols,
      );
      expect(trend).not.toBeNull();
      // (2.573 / 2.888)^(1/5) - 1 = -2.28% -> "-2.3%" (NOT cumulative "-10.9%")
      expect(trend!.text).toBe('-2.3%');
      expect(trend!.tone).toBe('pos');
      expect(trend!.title).toContain('-10.9% cumulative');
    });
  });

  describe('Stage 1B Dry-Run Manifest Integrity (READ-ONLY against Golden-7 fixtures)', () => {
    it('every FinancialStatement repair item passes strict basis validation and positive-value guards', () => {
      const stmtItems = STAGE1B_REPAIR_PLAN.filter((i) => i.table === 'FinancialStatement');
      expect(stmtItems.length).toBe(28); // 2 GOOG + 4 BRK.B + 7 MU + 7 META + 4 NVDA + 4 MSFT
      for (const item of stmtItems) {
        const val = resolveStatementRepairValue(item);
        expect(val).toBeGreaterThan(0);
      }
    });

    it('dry-run detects all expected repairs and generates reversible SQLite backup/rollback commands', () => {
      const fixturesDir = path.resolve(__dirname, 'fixtures/golden7');
      const rows = runFixtureDryRun(fixturesDir);
      expect(rows.length).toBe(36); // 28 statement rows + 4*2 BRK.B earnings EPS fields
      expect(rows.filter((r) => r.wouldChange).length).toBe(36);

      const goog16 = rows.find((r) => r.symbol === 'GOOG' && r.period.startsWith('FY 2016'))!;
      const goog17 = rows.find((r) => r.symbol === 'GOOG' && r.period.startsWith('FY 2017'))!;
      expect(goog16.after).toBe(698_706_000);
      expect(goog17.after).toBe(703_584_000);
      expect(goog16.after).not.toBe(691_293_000);
      expect(goog17.after).not.toBe(694_783_000);

      const plan = buildBackupAndRollbackProcedure('/var/www/premarketprice/prisma/data/premarket.db', rows, '20261228');
      expect(plan.backupCommand).toContain('.backup');
      expect(plan.rollbackCommand).toContain('pm2 restart all');
      expect(plan.rollbackSql.length).toBe(28);
    });
  });
});
