import {
    extractCashAndMarketableSecurities,
    extractFinancialsFromReport,
} from '@/services/analysis/financialsExtraction';

describe('Cash & Current Marketable Securities XBRL extraction (Step 1 P0)', () => {
    describe('Golden-5 real filing structures', () => {
        it('NVDA Q3 FY27: sums Cash + Current Debt + Current Equity FvNi (~$97.73B) and excludes NonMarketableSecurities', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash and cash equivalents', value: 29_089_000_000 },
                    { concept: 'us-gaap_DebtSecuritiesCurrent', label: 'Marketable debt securities', value: 24_423_000_000 },
                    { concept: 'us-gaap_EquitySecuritiesFvNi', label: 'Marketable equity securities', value: 44_219_000_000 },
                    { concept: 'us-gaap_AccountsReceivableNetCurrent', label: 'Accounts receivable, net', value: 81_033_000_000 },
                    { concept: 'us-gaap_InventoryNet', label: 'Inventories', value: 39_724_000_000 },
                    { concept: 'us-gaap_PrepaidExpenseAndOtherAssetsCurrent', label: 'Prepaid expenses', value: 3_506_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 221_994_000_000 },
                    { concept: 'nvda_NonMarketableSecurities', label: 'Non-marketable securities', value: 65_528_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 372_188_000_000 },
                    { concept: 'us-gaap_LongTermDebtNoncurrent', label: 'Long-term debt', value: 32_371_000_000 },
                ],
                ic: [],
                cf: [],
            };

            const extracted = extractFinancialsFromReport(report, { symbol: 'NVDA' });
            expect(extracted.cashAndEquivalents).toBe(97_731_000_000);
            expect(extracted.cashAndEquivalents!).toBeLessThanOrEqual(extracted.currentAssets!);

            // Downstream EV & Net Cash parity checks
            const totalDebt = extracted.totalDebt!;
            const netDebt = totalDebt - extracted.cashAndEquivalents!;
            expect(netDebt).toBe(-65_360_000_000); // Massive net cash, NOT net debt
            expect(extracted.cashAndEquivalents! / totalDebt).toBeCloseTo(3.02, 2);

            const mcap = 3_330_000_000_000;
            const ttmRev = 361_800_000_000;
            const ps = mcap / ttmRev;
            const evSales = (mcap + netDebt) / ttmRev;
            expect(evSales).toBeLessThan(ps);
        });

        it('SBUX Q3 FY26: fixes Tier 2/3 bug — preserves $3.45B Cash + $0.161B ST Investments ($3.611B) and excludes Noncurrent', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', label: 'Cash and cash equivalents', value: 3_450_000_000 },
                    { concept: 'us-gaap_ShortTermInvestments', label: 'Short-term investments', value: 161_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 7_900_000_000 },
                    { concept: 'us-gaap_AvailableForSaleSecuritiesDebtSecuritiesNoncurrent', label: 'Long-term investments', value: 313_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 31_000_000_000 },
                ],
                ic: [],
                cf: [],
            };

            const extracted = extractFinancialsFromReport(report, { symbol: 'SBUX' });
            expect(extracted.cashAndEquivalents).toBe(3_611_000_000);
        });

        it('KLAC Q1 FY27: safely picks up company-extension marketable securities tag above AssetsCurrent (~$4.741B)', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash and cash equivalents', value: 1_532_000_000 },
                    { concept: 'klac_DebtSecuritiesAvailableForSaleAndEquitySecuritiesFairValue', label: 'Marketable securities', value: 3_209_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 10_200_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 16_500_000_000 },
                ],
                ic: [],
                cf: [],
            };

            const extracted = extractFinancialsFromReport(report, { symbol: 'KLAC' });
            expect(extracted.cashAndEquivalents).toBe(4_741_000_000);
        });

        it('ISRG Q3 FY26: preserves exact $4.042B (Cash + Current ST Inv) and strictly excludes $2.758B Noncurrent investments', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash and cash equivalents', value: 2_978_000_000 },
                    { concept: 'us-gaap_MarketableSecuritiesCurrent', label: 'Short-term investments', value: 1_064_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 6_800_000_000 },
                    { concept: 'us-gaap_MarketableSecuritiesNoncurrent', label: 'Long-term investments', value: 2_758_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 18_000_000_000 },
                ],
                ic: [],
                cf: [],
            };

            const extracted = extractFinancialsFromReport(report, { symbol: 'ISRG' });
            expect(extracted.cashAndEquivalents).toBe(4_042_000_000);
        });

        it('MSFT FY26: Tier 1 combined CashCashEquivalentsAndShortTermInvestments returns unchanged without double counting', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash and cash equivalents', value: 18_315_000_000 },
                    { concept: 'us-gaap_ShortTermInvestments', label: 'Short-term investments', value: 57_228_000_000 },
                    { concept: 'us-gaap_CashCashEquivalentsAndShortTermInvestments', label: 'Total cash, cash equivalents, and short-term investments', value: 75_543_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 159_734_000_000 },
                    { concept: 'us-gaap_EquityInvestments', label: 'Equity investments', value: 14_600_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 512_163_000_000 },
                ],
                ic: [],
                cf: [],
            };

            const extracted = extractFinancialsFromReport(report, { symbol: 'MSFT' });
            expect(extracted.cashAndEquivalents).toBe(75_543_000_000);
        });
    });

    describe('Anti-double-counting & Non-current safety guards', () => {
        it('does NOT double-count when both MarketableSecuritiesCurrent subtotal and Debt/Equity breakdown tags appear', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash', value: 10_000_000_000 },
                    { concept: 'us-gaap_MarketableSecuritiesCurrent', label: 'Marketable securities', value: 15_000_000_000 },
                    { concept: 'us-gaap_DebtSecuritiesCurrent', label: 'Debt securities', value: 10_000_000_000 },
                    { concept: 'us-gaap_EquitySecuritiesFvNi', label: 'Equity securities', value: 5_000_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 40_000_000_000 },
                ],
            };
            expect(extractCashAndMarketableSecurities(report, 40_000_000_000, 100_000_000_000)).toBe(25_000_000_000);
        });

        it('does NOT include us-gaap_EquitySecuritiesFvNi when positioned BELOW AssetsCurrent (non-current)', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash', value: 5_000_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 12_000_000_000 },
                    { concept: 'us-gaap_EquitySecuritiesFvNi', label: 'Strategic equity investments', value: 8_000_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 50_000_000_000 },
                ],
            };
            expect(extractCashAndMarketableSecurities(report, 12_000_000_000, 50_000_000_000)).toBe(5_000_000_000);
        });

        it('does NOT include us-gaap_EquitySecuritiesFvNi or extension tags on unclassified balance sheets (no AssetsCurrent)', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash', value: 50_000_000_000 },
                    { concept: 'us-gaap_EquitySecuritiesFvNi', label: 'Equity securities', value: 300_000_000_000 },
                    { concept: 'brk_MarketableSecurities', label: 'Marketable securities', value: 100_000_000_000 },
                    { concept: 'us-gaap_Assets', label: 'Total assets', value: 1_100_000_000_000 },
                ],
            };
            expect(extractCashAndMarketableSecurities(report, null, 1_100_000_000_000)).toBe(50_000_000_000);
        });

        it('does NOT double-count extension tag when a standard Tier 3a/3b tag already matched', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash', value: 2_000_000_000 },
                    { concept: 'us-gaap_DebtSecuritiesCurrent', label: 'Marketable debt', value: 3_000_000_000 },
                    { concept: 'acme_MarketableSecurities', label: 'Marketable securities', value: 3_000_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 10_000_000_000 },
                ],
            };
            expect(extractCashAndMarketableSecurities(report, 10_000_000_000, 20_000_000_000)).toBe(5_000_000_000);
        });

        it('enforces accounting invariant cash + ST investments <= AssetsCurrent', () => {
            const report = {
                bs: [
                    { concept: 'us-gaap_CashAndCashEquivalentsAtCarryingValue', label: 'Cash', value: 8_000_000_000 },
                    { concept: 'us-gaap_DebtSecuritiesCurrent', label: 'Debt securities', value: 7_000_000_000 },
                    { concept: 'us-gaap_AssetsCurrent', label: 'Total current assets', value: 10_000_000_000 },
                ],
            };
            // Sum ($15B) exceeds AssetsCurrent ($10B) -> falls back to cashOnly ($8B)
            expect(extractCashAndMarketableSecurities(report, 10_000_000_000, 30_000_000_000)).toBe(8_000_000_000);
        });
    });
});
