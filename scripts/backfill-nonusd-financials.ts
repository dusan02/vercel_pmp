/**
 * Backfill FinancialStatement + AnalysisCache for heatmap stocks that
 * previously had 0 statements (non-USD foreign/ADR tickers skipped before
 * FX conversion was added to syncFromStockAnalysis).
 *
 * Usage:
 *   npx tsx scripts/backfill-nonusd-financials.ts
 *   npx tsx scripts/backfill-nonusd-financials.ts --symbols=ASML,TSM
 *
 * After running, recompute DailyValuationHistory for the printed symbols:
 *   npx tsx scripts/repair-valuation-split-artifacts.ts --symbols=<LIST>
 */
import { loadEnvFromFiles } from './_utils/loadEnv';

loadEnvFromFiles();

import { prisma } from '../src/lib/db/prisma';
import { syncFinancials } from '../src/services/analysis/financialsSync';
import { calculateScores } from '../src/services/analysis/scoreCalculator';
import { loadFxRateTable } from '../src/lib/utils/fxRates';

const symbolsArg = process.argv.find(a => a.startsWith('--symbols='));
const EXPLICIT = symbolsArg
    ? symbolsArg.split('=')[1]!.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
    : null;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
    // Warm FX rate table once so every ticker uses cached historical/spot rates.
    const fx = await loadFxRateTable();
    console.log(`[backfill] FX table loaded: ${fx.dates.length} historical dates, ${Object.keys(fx.latest).length} spot currencies`);

    let symbols: string[];
    if (EXPLICIT && EXPLICIT.length > 0) {
        symbols = EXPLICIT;
    } else {
        const rows = await prisma.$queryRaw<{ symbol: string }[]>`
            SELECT t.symbol
            FROM Ticker t
            WHERE t.inHeatmap = 1 AND t.assetType = 'STOCK'
              AND NOT EXISTS (SELECT 1 FROM FinancialStatement fs WHERE fs.symbol = t.symbol)
            ORDER BY COALESCE(t.lastMarketCap, 0) DESC
        `;
        symbols = rows.map(r => r.symbol);
    }

    console.log(`[backfill] Processing ${symbols.length} symbols...`);
    const populated: string[] = [];
    const failed: string[] = [];

    for (let i = 0; i < symbols.length; i++) {
        const sym = symbols[i]!;
        try {
            await syncFinancials(sym);
            const count = await prisma.financialStatement.count({ where: { symbol: sym } });
            if (count > 0) {
                await calculateScores(sym);
                populated.push(sym);
                console.log(`[backfill] (${i + 1}/${symbols.length}) ${sym}: OK (${count} statements)`);
            } else {
                console.log(`[backfill] (${i + 1}/${symbols.length}) ${sym}: 0 statements after sync`);
            }
        } catch (err) {
            failed.push(sym);
            console.error(`[backfill] (${i + 1}/${symbols.length}) ${sym}: ERROR`, err instanceof Error ? err.message : err);
        }
        if (i < symbols.length - 1) await sleep(400);
    }

    console.log(`\n=== Backfill Summary ===`);
    console.log(`Populated (${populated.length}): ${populated.join(',')}`);
    if (failed.length > 0) {
        console.log(`Failed (${failed.length}): ${failed.join(',')}`);
    }
}

main()
    .catch((e) => { console.error(e); process.exit(1); })
    .finally(async () => {
        await prisma.$disconnect();
        process.exit(0);
    });
