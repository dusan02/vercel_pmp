/**
 * Targeted re-sync script to repair historical double-counted `cashAndEquivalents`
 * values in `FinancialStatement` caused by the legacy Tier-2 `extractSum` bug
 * (which summed `us-gaap_` and bare concept synonyms twice).
 *
 * What it does per ticker:
 *   1. Fetches Finnhub `financials-reported` (annual + quarterly) with adaptive
 *      rate-limit pacing (reads `x-ratelimit-remaining` / `x-ratelimit-reset`,
 *      keeps headroom for live traffic, retries HTTP 429 / 5xx with backoff).
 *   2. Re-extracts `cashAndEquivalents` via the fixed `extractFinancialsFromReport`
 *      and applies `sanitizeCashAndEquivalents` against existing DB row bounds.
 *   3. Surgically updates ONLY `FinancialStatement.cashAndEquivalents` on rows
 *      whose value actually changed (never touches EBIT, revenue, shares, etc.,
 *      and never scrapes stockanalysis.com).
 *   4. For tickers with >= 1 updated row:
 *        - Recomputes `AnalysisCache` via `calculateScores(symbol, { skipNotify: true })`
 *        - Recomputes cash-dependent `DailyValuationHistory` columns
 *          (`evEbitda`, `evFcf`, `evRevenue`, `roic`) locally from stored prices
 *        - Purges Redis cache keys (`analysis:cache`, `analysis:history`, `candles`)
 *        - Revalidates ISR pages via POST /api/admin/cache/invalidate
 *   5. Records completed symbols in a checkpoint file for `--resume`.
 *
 * Usage:
 *   npx tsx scripts/repair-doubled-cash.ts [options]
 *
 * Options:
 *   --scope=all|over-ca|heatmap  Candidate set (default: all)
 *                                  over-ca: rows where cash > currentAssets (882 tickers)
 *                                  heatmap: over-ca + remaining inHeatmap=1 with cash
 *                                  all:     over-ca -> heatmap -> remaining with cash (all 1959)
 *   --symbols=AAPL,META,TSLA     Explicit comma-separated ticker list
 *   --limit=N                    Max tickers to process in this run
 *   --dry-run                    Fetch & diff only; write nothing to DB/Redis/ISR
 *   --resume                     Skip symbols already present in checkpoint file
 *   --checkpoint=PATH            Checkpoint file path (default: /tmp/repair-doubled-cash.checkpoint)
 *   --delay-ms=N                 Baseline ms between Finnhub calls (default: 900)
 *   --min-remaining=N            Pause until reset when Finnhub remaining <= N (default: 10)
 *   --skip-dvh                   Skip DailyValuationHistory EV/ROIC recomputation
 *   --app=URL                    Local Next.js origin for ISR invalidation (default: http://127.0.0.1:3001)
 */
import fs from 'fs';
import { loadEnvFromFiles } from './_utils/loadEnv';

loadEnvFromFiles();

import type { FinancialStatement } from '@prisma/client';
import { prisma } from '../src/lib/db/prisma';
import { dbWriteRetry } from '../src/lib/db/writeRetry';
import {
    extractFinancialsFromReport,
    sanitizeCashAndEquivalents,
} from '../src/services/analysis/financialsExtraction';
import { calculateScores } from '../src/services/analysis/scoreCalculator';
import { computeDayRatios } from '../src/services/analysis/fillValuationDay';
import { applySplitAdjustments, applyPostSplitAdjustment } from '../src/lib/utils/splitAdjustment';
import { del as redisDel } from '../src/lib/redis/operations';

type Scope = 'all' | 'over-ca' | 'heatmap';

interface FinnhubReportItem {
    year?: number;
    quarter?: number;
    endDate?: string;
    filedDate?: string;
    acceptedDate?: string;
    report?: Record<string, unknown>;
}

interface Candidate {
    symbol: string;
    priority: number;
    lastMarketCap: number | null;
    overCaRows: number;
}

const argVal = (name: string): string | undefined =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

const SCOPE = (argVal('scope') ?? 'all') as Scope;
const SYMBOLS_ARG = argVal('symbols');
const LIMIT = argVal('limit') ? parseInt(argVal('limit')!, 10) : 0;
const DRY_RUN = hasFlag('dry-run');
const RESUME = hasFlag('resume');
const SKIP_DVH = hasFlag('skip-dvh');
const CHECKPOINT_PATH = argVal('checkpoint') ?? '/tmp/repair-doubled-cash.checkpoint';
const DELAY_MS = argVal('delay-ms') ? parseInt(argVal('delay-ms')!, 10) : 900;
const MIN_REMAINING = argVal('min-remaining') ? parseInt(argVal('min-remaining')!, 10) : 10;
const APP_URL = (argVal('app') ?? 'http://127.0.0.1:3001').replace(/\/$/, '');

const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY ?? '';
const ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY ?? '';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fmtB(v: number | null | undefined): string {
    if (v == null || !Number.isFinite(v)) return 'null';
    if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    return `$${Math.round(v)}`;
}

function differsMaterially(a: number | null, b: number | null): boolean {
    if (a === null && b === null) return false;
    if (a === null || b === null) return true;
    const tol = Math.max(1, Math.abs(a) * 1e-4);
    return Math.abs(a - b) > tol;
}

function loadCheckpoint(filePath: string): Set<string> {
    if (!RESUME || !fs.existsSync(filePath)) return new Set();
    const lines = fs.readFileSync(filePath, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
    return new Set(lines);
}

function appendCheckpoint(filePath: string, symbol: string): void {
    if (DRY_RUN) return;
    fs.appendFileSync(filePath, `${symbol}\n`, 'utf8');
}

// Adaptive Finnhub rate limiter shared across calls
let lastCallAt = 0;

async function fetchFinnhubReported(
    symbol: string,
    timeframe: 'annual' | 'quarterly',
): Promise<FinnhubReportItem[] | null> {
    const url = `https://finnhub.io/api/v1/stock/financials-reported?symbol=${encodeURIComponent(symbol)}&freq=${timeframe}&token=${FINNHUB_API_KEY}`;
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const sinceLast = Date.now() - lastCallAt;
        if (sinceLast < DELAY_MS) {
            await sleep(DELAY_MS - sinceLast);
        }
        lastCallAt = Date.now();

        let res: Response;
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 30_000);
            res = await fetch(url, { signal: controller.signal });
            clearTimeout(timer);
        } catch (err) {
            const waitMs = 5_000 * attempt;
            console.warn(`  [finnhub] ${symbol}/${timeframe} network error (attempt ${attempt}/${maxAttempts}): ${err instanceof Error ? err.message : err}; sleeping ${waitMs}ms`);
            await sleep(waitMs);
            continue;
        }

        const remainingRaw = res.headers.get('x-ratelimit-remaining');
        const resetRaw = res.headers.get('x-ratelimit-reset');
        const remaining = remainingRaw != null ? parseInt(remainingRaw, 10) : null;
        const resetSec = resetRaw != null ? parseInt(resetRaw, 10) : null;

        if (res.status === 429) {
            const untilReset = resetSec && Number.isFinite(resetSec)
                ? Math.max(5_000, resetSec * 1000 - Date.now() + 2_000)
                : 20_000 * attempt;
            const waitMs = Math.min(untilReset, 75_000);
            console.warn(`  [finnhub] ${symbol}/${timeframe} HTTP 429 (attempt ${attempt}/${maxAttempts}) — pausing ${(waitMs / 1000).toFixed(1)}s`);
            await sleep(waitMs);
            continue;
        }

        if (res.status === 404) {
            return [];
        }

        if (res.status >= 500) {
            const waitMs = 5_000 * attempt;
            console.warn(`  [finnhub] ${symbol}/${timeframe} HTTP ${res.status} (attempt ${attempt}/${maxAttempts}) — pausing ${(waitMs / 1000).toFixed(1)}s`);
            await sleep(waitMs);
            continue;
        }

        if (!res.ok) {
            throw new Error(`Finnhub HTTP ${res.status} ${res.statusText} for ${symbol}/${timeframe}`);
        }

        const json = (await res.json()) as { data?: FinnhubReportItem[] };

        // Respect adaptive rate-limit headroom so live requests never hit 429
        if (remaining !== null && Number.isFinite(remaining) && remaining <= MIN_REMAINING) {
            const waitMs = resetSec && Number.isFinite(resetSec)
                ? Math.max(2_000, Math.min(resetSec * 1000 - Date.now() + 1_500, 65_000))
                : 15_000;
            console.log(`  [rate-limit] remaining=${remaining} <= ${MIN_REMAINING}, pausing ${(waitMs / 1000).toFixed(1)}s until window reset`);
            await sleep(waitMs);
        }

        return Array.isArray(json?.data) ? json.data : [];
    }

    return null; // exhausted retries
}

async function selectCandidates(): Promise<Candidate[]> {
    if (SYMBOLS_ARG) {
        const list = SYMBOLS_ARG.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
        return list.map((symbol) => ({ symbol, priority: 1, lastMarketCap: null, overCaRows: 0 }));
    }

    const rows = await prisma.$queryRaw<Array<{
        symbol: string;
        lastMarketCap: number | null;
        inHeatmap: number | null;
        overCaRows: number | bigint;
    }>>`
        SELECT
            fs.symbol AS symbol,
            t.lastMarketCap AS lastMarketCap,
            COALESCE(t.inHeatmap, 0) AS inHeatmap,
            SUM(CASE
                WHEN fs.cashAndEquivalents IS NOT NULL
                 AND fs.currentAssets IS NOT NULL
                 AND fs.currentAssets > 0
                 AND fs.cashAndEquivalents > fs.currentAssets
                THEN 1 ELSE 0
            END) AS overCaRows
        FROM FinancialStatement fs
        LEFT JOIN Ticker t ON t.symbol = fs.symbol
        WHERE fs.cashAndEquivalents IS NOT NULL
        GROUP BY fs.symbol
    `;

    const mapped: Candidate[] = [];
    for (const r of rows) {
        const overCaRows = Number(r.overCaRows ?? 0);
        const inHeatmap = Number(r.inHeatmap ?? 0) === 1;
        let priority = 3;
        if (overCaRows > 0) priority = 1;
        else if (inHeatmap) priority = 2;

        if (SCOPE === 'over-ca' && priority !== 1) continue;
        if (SCOPE === 'heatmap' && priority === 3) continue;

        mapped.push({
            symbol: r.symbol,
            priority,
            lastMarketCap: r.lastMarketCap ?? null,
            overCaRows,
        });
    }

    mapped.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return (b.lastMarketCap ?? 0) - (a.lastMarketCap ?? 0);
    });

    return mapped;
}

async function recomputeDvhCashMetrics(symbol: string): Promise<number> {
    const rows = await prisma.dailyValuationHistory.findMany({
        where: { symbol, closePrice: { not: null, gt: 0 } },
        orderBy: { date: 'asc' },
        select: {
            symbol: true,
            date: true,
            closePrice: true,
            evEbitda: true,
            evFcf: true,
            evRevenue: true,
            roic: true,
        },
    });
    if (rows.length === 0) return 0;

    const statements: FinancialStatement[] = await prisma.financialStatement.findMany({
        where: { symbol },
        orderBy: { endDate: 'desc' },
    });
    const ticker = await prisma.ticker.findUnique({
        where: { symbol },
        select: { sharesOutstanding: true },
    });

    const tenYearsAgo = new Date();
    tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);
    try {
        await applySplitAdjustments(statements, symbol, tenYearsAgo);
        applyPostSplitAdjustment(statements, ticker?.sharesOutstanding ?? null);
    } catch {
        // Optional split adjustment; computeDayRatios still has internal heuristic
    }

    const updates: Array<{
        symbol: string;
        date: Date;
        data: { evEbitda: number | null; evFcf: number | null; evRevenue: number | null; roic: number | null };
    }> = [];

    for (const r of rows) {
        const ratios = computeDayRatios(statements, r.closePrice!, r.date, ticker?.sharesOutstanding ?? null);
        const next = {
            evEbitda: ratios.evEbitda ?? null,
            evFcf: ratios.evFcf ?? null,
            evRevenue: ratios.evRevenue ?? null,
            roic: ratios.roic ?? null,
        };
        const changed =
            differsMaterially(r.evEbitda, next.evEbitda) ||
            differsMaterially(r.evFcf, next.evFcf) ||
            differsMaterially(r.evRevenue, next.evRevenue) ||
            differsMaterially(r.roic, next.roic);

        if (changed) {
            updates.push({ symbol: r.symbol, date: r.date, data: next });
        }
    }

    const CHUNK = 250;
    for (let i = 0; i < updates.length; i += CHUNK) {
        const slice = updates.slice(i, i + CHUNK);
        await dbWriteRetry(async () => {
            await prisma.$transaction(
                slice.map((u) =>
                    prisma.dailyValuationHistory.update({
                        where: { symbol_date: { symbol: u.symbol, date: u.date } },
                        data: u.data,
                    }),
                ),
            );
            return true;
        }, `repair-cash:${symbol}:dvh:${i}`);
    }

    return updates.length;
}

async function invalidateCaches(symbol: string): Promise<{ redis: boolean; isr: boolean }> {
    let redisOk = false;
    let isrOk = false;

    try {
        await redisDel([
            `analysis:cache:${symbol}`,
            `analysis:history:${symbol}`,
            `analysis:history:v2:${symbol}`,
            `candles:${symbol}`,
        ]);
        redisOk = true;
    } catch {
        // Non-fatal
    }

    try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (ADMIN_SECRET_KEY) headers['x-admin-key'] = ADMIN_SECRET_KEY;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        const res = await fetch(`${APP_URL}/api/admin/cache/invalidate`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ symbol }),
            signal: controller.signal,
        });
        clearTimeout(timer);
        isrOk = res.ok;
    } catch {
        // Non-fatal
    }

    return { redis: redisOk, isr: isrOk };
}

async function repairTicker(symbol: string): Promise<{
    status: 'updated' | 'unchanged' | 'no-finnhub' | 'failed';
    rowsUpdated: number;
    clampedFallback: number;
    dvhUpdated: number;
    sampleDelta: string;
}> {
    const annualItems = await fetchFinnhubReported(symbol, 'annual');
    const quarterlyData = await fetchFinnhubReported(symbol, 'quarterly');

    if (annualItems === null || quarterlyData === null) {
        return { status: 'failed', rowsUpdated: 0, clampedFallback: 0, dvhUpdated: 0, sampleDelta: 'finnhub retries exhausted' };
    }

    // Build latest-filed map of (fiscalYear|fiscalPeriod) -> extracted cashAndEquivalents
    const extractedByKey = new Map<string, { cash: number | null; filedDate: string }>();

    const ingest = (items: FinnhubReportItem[], isAnnual: boolean) => {
        for (const item of items) {
            const year = item.year;
            const quarter = item.quarter;
            if (!year || !item.endDate || !item.report) continue;
            if (!isAnnual && !quarter) continue;

            const fiscalPeriod = isAnnual ? 'FY' : `Q${quarter}`;
            const key = `${year}|${fiscalPeriod}`;
            const filedDate = item.filedDate ?? item.acceptedDate ?? item.endDate ?? '';

            const prev = extractedByKey.get(key);
            if (prev && prev.filedDate > filedDate) continue;

            const extracted = extractFinancialsFromReport(item.report);
            extractedByKey.set(key, { cash: extracted.cashAndEquivalents, filedDate });
        }
    };

    ingest(annualItems, true);
    ingest(quarterlyData, false);

    const dbRows = await prisma.financialStatement.findMany({
        where: { symbol },
        orderBy: [{ fiscalYear: 'desc' }, { fiscalPeriod: 'desc' }],
        select: {
            id: true,
            fiscalYear: true,
            fiscalPeriod: true,
            cashAndEquivalents: true,
            currentAssets: true,
            totalAssets: true,
        },
    });

    const patches: Array<{
        id: string;
        label: string;
        oldCash: number | null;
        newCash: number;
        source: 'finnhub' | 'clamp';
    }> = [];

    for (const row of dbRows) {
        // Only repair rows that already carry a stored cashAndEquivalents value.
        // Never inject cash into an income-only stub row (where totalAssets/totalDebt
        // are still null), because pillarInputs selects the latest row with any
        // non-null balance sheet field as `bsStmt`.
        if (row.cashAndEquivalents === null) continue;

        const key = `${row.fiscalYear}|${row.fiscalPeriod}`;
        const hit = extractedByKey.get(key);

        let targetCash: number | null = null;
        let source: 'finnhub' | 'clamp' = 'finnhub';

        if (hit && hit.cash !== null) {
            targetCash = sanitizeCashAndEquivalents(hit.cash, row.currentAssets, row.totalAssets);
        } else {
            // Finnhub had no filing/cash for this period (e.g. ADR or legacy period).
            // Never wipe valid data; only repair if it strictly violates currentAssets/totalAssets invariant.
            const clamped = sanitizeCashAndEquivalents(row.cashAndEquivalents, row.currentAssets, row.totalAssets);
            if (clamped !== null && differsMaterially(row.cashAndEquivalents, clamped)) {
                targetCash = clamped;
                source = 'clamp';
            }
        }

        if (targetCash !== null && differsMaterially(row.cashAndEquivalents, targetCash)) {
            patches.push({
                id: row.id,
                label: `${row.fiscalPeriod}${row.fiscalYear}`,
                oldCash: row.cashAndEquivalents,
                newCash: targetCash,
                source,
            });
        }
    }

    if (patches.length === 0) {
        return {
            status: extractedByKey.size === 0 ? 'no-finnhub' : 'unchanged',
            rowsUpdated: 0,
            clampedFallback: 0,
            dvhUpdated: 0,
            sampleDelta: extractedByKey.size === 0 ? 'no Finnhub filings' : 'all rows clean',
        };
    }

    const latestPatch = patches[0]!;
    const sampleDelta = `${latestPatch.label}: ${fmtB(latestPatch.oldCash)} -> ${fmtB(latestPatch.newCash)}`;
    const clampedFallback = patches.filter((p) => p.source === 'clamp').length;

    if (DRY_RUN) {
        return {
            status: 'updated',
            rowsUpdated: patches.length,
            clampedFallback,
            dvhUpdated: 0,
            sampleDelta: `${sampleDelta} (dry-run)`,
        };
    }

    // 1. Surgically update FinancialStatement.cashAndEquivalents
    const fsOk = await dbWriteRetry(async () => {
        await prisma.$transaction(
            patches.map((p) =>
                prisma.financialStatement.update({
                    where: { id: p.id },
                    data: { cashAndEquivalents: p.newCash },
                }),
            ),
        );
        return true;
    }, `repair-cash:${symbol}:fs`);

    if (!fsOk) {
        return {
            status: 'failed',
            rowsUpdated: 0,
            clampedFallback: 0,
            dvhUpdated: 0,
            sampleDelta: 'DB write failed after retries',
        };
    }

    // 2. Recompute AnalysisCache scores (no alerts/notifications)
    try {
        await dbWriteRetry(async () => {
            await calculateScores(symbol, { skipNotify: true });
            return true;
        }, `repair-cash:${symbol}:scores`);
    } catch (err) {
        console.warn(`  [scores] ${symbol} calculateScores failed: ${err instanceof Error ? err.message : err}`);
    }

    // 3. Recompute cash-dependent DailyValuationHistory columns locally
    let dvhUpdated = 0;
    if (!SKIP_DVH) {
        try {
            dvhUpdated = await recomputeDvhCashMetrics(symbol);
        } catch (err) {
            console.warn(`  [dvh] ${symbol} DVH recompute failed: ${err instanceof Error ? err.message : err}`);
        }
    }

    // 4. Invalidate Redis + ISR caches
    await invalidateCaches(symbol);

    return {
        status: 'updated',
        rowsUpdated: patches.length,
        clampedFallback,
        dvhUpdated,
        sampleDelta,
    };
}

async function main() {
    if (!FINNHUB_API_KEY) {
        throw new Error('Missing FINNHUB_API_KEY in environment');
    }

    const allCandidates = await selectCandidates();
    const doneSet = loadCheckpoint(CHECKPOINT_PATH);
    let queue = allCandidates.filter((c) => !doneSet.has(c.symbol));
    if (LIMIT > 0) queue = queue.slice(0, LIMIT);

    const p1 = queue.filter((c) => c.priority === 1).length;
    const p2 = queue.filter((c) => c.priority === 2).length;
    const p3 = queue.filter((c) => c.priority === 3).length;

    console.log(
        `[repair-cash] start | scope=${SCOPE} total=${allCandidates.length} skipped=${doneSet.size} queue=${queue.length}` +
        ` (P1 over-CA=${p1}, P2 heatmap=${p2}, P3 rest=${p3}) | dryRun=${DRY_RUN} dvh=${!SKIP_DVH} delay=${DELAY_MS}ms`,
    );

    const tStart = Date.now();
    let updatedTickers = 0;
    let unchangedTickers = 0;
    let noFinnhubTickers = 0;
    let failedTickers = 0;
    let totalRowsUpdated = 0;
    let totalClampedRows = 0;
    let totalDvhUpdated = 0;
    const failedSymbols: string[] = [];

    for (let i = 0; i < queue.length; i++) {
        const c = queue[i]!;
        const t0 = Date.now();
        try {
            const res = await repairTicker(c.symbol);
            const sec = ((Date.now() - t0) / 1000).toFixed(1);

            if (res.status === 'updated') {
                updatedTickers++;
                totalRowsUpdated += res.rowsUpdated;
                totalClampedRows += res.clampedFallback;
                totalDvhUpdated += res.dvhUpdated;
                appendCheckpoint(CHECKPOINT_PATH, c.symbol);
                console.log(
                    `[${i + 1}/${queue.length}] ${c.symbol.padEnd(6)} P${c.priority} UPDATED  rows=${String(res.rowsUpdated).padStart(2)}` +
                    `${res.clampedFallback ? ` (clamp=${res.clampedFallback})` : ''} dvh=${res.dvhUpdated} | ${res.sampleDelta} (${sec}s)`,
                );
            } else if (res.status === 'unchanged') {
                unchangedTickers++;
                appendCheckpoint(CHECKPOINT_PATH, c.symbol);
                console.log(`[${i + 1}/${queue.length}] ${c.symbol.padEnd(6)} P${c.priority} clean    (${sec}s)`);
            } else if (res.status === 'no-finnhub') {
                noFinnhubTickers++;
                appendCheckpoint(CHECKPOINT_PATH, c.symbol);
                console.log(`[${i + 1}/${queue.length}] ${c.symbol.padEnd(6)} P${c.priority} no-fh    (${sec}s)`);
            } else {
                failedTickers++;
                failedSymbols.push(c.symbol);
                console.error(`[${i + 1}/${queue.length}] ${c.symbol.padEnd(6)} P${c.priority} FAILED   ${res.sampleDelta} (${sec}s)`);
            }
        } catch (err) {
            failedTickers++;
            failedSymbols.push(c.symbol);
            console.error(`[${i + 1}/${queue.length}] ${c.symbol.padEnd(6)} P${c.priority} ERROR    ${err instanceof Error ? err.message : err}`);
        }

        if ((i + 1) % 25 === 0 || i + 1 === queue.length) {
            const elapsedMin = (Date.now() - tStart) / 60_000;
            const ratePerMin = (i + 1) / Math.max(elapsedMin, 0.01);
            const etaMin = (queue.length - (i + 1)) / Math.max(ratePerMin, 0.01);
            console.log(
                `--- progress ${i + 1}/${queue.length} (${((100 * (i + 1)) / queue.length).toFixed(1)}%) | ` +
                `updated=${updatedTickers} (${totalRowsUpdated} rows, ${totalDvhUpdated} dvh) clean=${unchangedTickers} no-fh=${noFinnhubTickers} fail=${failedTickers} | ` +
                `elapsed=${elapsedMin.toFixed(1)}m eta=${etaMin.toFixed(1)}m ---`,
            );
        }
    }

    const totalMin = ((Date.now() - tStart) / 60_000).toFixed(1);
    console.log('\n=== CASH RE-SYNC SUMMARY ===');
    console.log(`Processed:          ${queue.length} tickers in ${totalMin} min${DRY_RUN ? ' (DRY RUN)' : ''}`);
    console.log(`Updated tickers:    ${updatedTickers} (${totalRowsUpdated} FinancialStatement rows, ${totalClampedRows} clamped fallback, ${totalDvhUpdated} DVH rows)`);
    console.log(`Unchanged (clean):  ${unchangedTickers}`);
    console.log(`No Finnhub filings: ${noFinnhubTickers}`);
    console.log(`Failed:             ${failedTickers}${failedSymbols.length ? ` [${failedSymbols.join(', ')}]` : ''}`);
    if (failedTickers > 0) process.exitCode = 1;
}

main()
    .catch((err) => {
        console.error('Fatal error in repair-doubled-cash:', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => {});
        process.exit(process.exitCode ?? 0);
    });
