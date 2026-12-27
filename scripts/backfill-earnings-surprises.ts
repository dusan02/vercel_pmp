/**
 * Backfill historical quarterly EPS Estimates, Actuals & Surprises into EarningsCalendar
 * from Finnhub's free `/api/v1/stock/earnings` endpoint (last 4 quarters per stock),
 * paired with standalone quarterly revenueActual from our local SEC FinancialStatement table.
 *
 * Usage:
 *   npx tsx scripts/backfill-earnings-surprises.ts --tickers=META,NVDA,AAPL,MSFT,GOOGL,AMZN,JPM
 *   npx tsx scripts/backfill-earnings-surprises.ts --limit=300 --delay-ms=1150
 *   npx tsx scripts/backfill-earnings-surprises.ts --limit=50 --dry-run
 *
 * Respects existing EarningsCalendar rows:
 * - Never duplicates a row within ±45 days of an existing announcement.
 * - If an existing row is missing epsEstimate/epsSurprisePercent, fills only the missing fields.
 */

import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../src/lib/db/prisma';
import { normalizeDualClassEps } from '../src/lib/analysis/shareClassNormalization';
import { filterStatementsByViewMode } from '../src/lib/utils/chartUtils';
import type { FinancialStatement as UiFinancialStatement } from '../src/components/company/analysis/types';

// Lightweight zero-dep .env / .env.local loader (does not override already-set env vars)
for (const envFile of ['.env', '.env.local']) {
  const full = path.resolve(process.cwd(), envFile);
  if (!fs.existsSync(full)) continue;
  for (const rawLine of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}

interface FinnhubStockEarning {
  symbol?: string;
  period?: string; // fiscal quarter end date, e.g. '2026-06-30'
  actual?: number | null;
  estimate?: number | null;
  surprise?: number | null;
  surprisePercent?: number | null;
  quarter?: number | null;
  year?: number | null;
}

const MS_DAY = 86_400_000;

function parseArgs() {
  const args = process.argv.slice(2);
  let tickers: string[] | null = null;
  let limit = 200;
  let delayMs = 1150;
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith('--tickers=')) {
      tickers = arg
        .slice('--tickers='.length)
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    } else if (arg.startsWith('--limit=')) {
      limit = Math.max(1, parseInt(arg.slice('--limit='.length), 10) || 200);
    } else if (arg.startsWith('--delay-ms=')) {
      delayMs = Math.max(250, parseInt(arg.slice('--delay-ms='.length), 10) || 1150);
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }
  return { tickers, limit, delayMs, dryRun };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchFinnhubEarnings(symbol: string, apiKey: string): Promise<FinnhubStockEarning[]> {
  const url = `https://finnhub.io/api/v1/stock/earnings?symbol=${encodeURIComponent(symbol)}&token=${apiKey}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.status === 429) {
      const waitMs = 15_000 * (attempt + 1);
      console.warn(`  [429] Rate limited on ${symbol}, waiting ${waitMs / 1000}s...`);
      await sleep(waitMs);
      continue;
    }
    if (!res.ok) {
      console.warn(`  [HTTP ${res.status}] ${symbol}`);
      return [];
    }
    const json = await res.json();
    if (!Array.isArray(json)) return [];
    return json as FinnhubStockEarning[];
  }
  return [];
}

async function main() {
  const { tickers: explicitTickers, limit, delayMs, dryRun } = parseArgs();
  const apiKey = process.env.FINNHUB_API_KEY || process.env.FINNHUB_TOKEN || '';
  if (!apiKey) {
    console.error('❌ Missing FINNHUB_API_KEY (or FINNHUB_TOKEN) in environment.');
    process.exit(1);
  }

  let symbols: { symbol: string; name: string }[];
  if (explicitTickers && explicitTickers.length > 0) {
    const found = await prisma.ticker.findMany({
      where: { symbol: { in: explicitTickers } },
      select: { symbol: true, name: true },
    });
    const nameMap = new Map(found.map((t) => [t.symbol, t.name || t.symbol]));
    symbols = explicitTickers.map((s) => ({ symbol: s, name: nameMap.get(s) ?? s }));
  } else {
    const rows = await prisma.ticker.findMany({
      where: { lastMarketCap: { gt: 0 } },
      orderBy: { lastMarketCap: 'desc' },
      take: limit,
      select: { symbol: true, name: true },
    });
    symbols = rows.map((r) => ({ symbol: r.symbol, name: r.name || r.symbol }));
  }

  console.log(
    `🚀 Backfilling Finnhub quarterly earnings for ${symbols.length} ticker(s) ` +
      `(delay=${delayMs}ms${dryRun ? ', DRY-RUN' : ''})`,
  );

  let inserted = 0;
  let enriched = 0;
  let skipped = 0;

  for (let idx = 0; idx < symbols.length; idx++) {
    const { symbol, name } = symbols[idx]!;
    const rows = await fetchFinnhubEarnings(symbol, apiKey);

    if (rows.length > 0) {
      const [existingCal, rawStmts] = await Promise.all([
        prisma.earningsCalendar.findMany({
          where: { ticker: symbol },
          orderBy: { date: 'desc' },
        }),
        prisma.financialStatement.findMany({
          where: { symbol },
          orderBy: { endDate: 'desc' },
          take: 40,
        }),
      ]);

      const uiStmts: UiFinancialStatement[] = rawStmts.map((s) => ({
        id: s.id,
        symbol: s.symbol,
        period: s.period,
        endDate: s.endDate.toISOString(),
        fiscalYear: s.fiscalYear,
        fiscalPeriod: s.fiscalPeriod,
        revenue: s.revenue,
        netIncome: s.netIncome,
        netIncomeCommon: s.netIncomeCommon,
        ebit: s.ebit,
        grossProfit: s.grossProfit,
        operatingCashFlow: s.operatingCashFlow,
        capex: s.capex,
        sbc: s.sbc,
        totalDebt: s.totalDebt,
        cashAndEquivalents: s.cashAndEquivalents,
        sharesOutstanding: s.sharesOutstanding,
      }));
      const discreteQ = filterStatementsByViewMode(uiStmts, 'quarterly');

      for (const q of rows) {
        if (!q.period || (q.actual == null && q.estimate == null)) continue;
        const periodDate = new Date(`${q.period}T00:00:00.000Z`);
        if (Number.isNaN(periodDate.getTime())) continue;

        const surprisePct =
          typeof q.surprisePercent === 'number' && Number.isFinite(q.surprisePercent)
            ? q.surprisePercent
            : q.actual != null && q.estimate != null && q.estimate !== 0
              ? ((q.actual - q.estimate) / Math.abs(q.estimate)) * 100
              : null;

        // Match standalone quarterly revenue from SEC filings within ±35 days of period end
        const matchingQ = discreteQ.find(
          (s) => Math.abs(new Date(s.endDate).getTime() - periodDate.getTime()) <= 35 * MS_DAY,
        );
        const revenueActual = matchingQ?.revenue ?? null;

        // Check if EarningsCalendar already has a row within ±45 days (announcement date is ~15-45d after period end)
        const nearby = existingCal.find(
          (ec) => Math.abs(ec.date.getTime() - periodDate.getTime()) <= 45 * MS_DAY,
        );

        const normEst = normalizeDualClassEps(symbol, q.estimate ?? null)?.value ?? null;
        const normAct = normalizeDualClassEps(symbol, q.actual ?? null)?.value ?? null;

        if (nearby) {
          const needsEst = nearby.epsEstimate == null && normEst != null;
          const needsAct = nearby.epsActual == null && normAct != null;
          const needsSurp = nearby.epsSurprisePercent == null && surprisePct != null;
          const needsRev = nearby.revenueActual == null && revenueActual != null;
          if (needsEst || needsAct || needsSurp || needsRev) {
            if (!dryRun) {
              await prisma.earningsCalendar.update({
                where: { id: nearby.id },
                data: {
                  ...(needsEst ? { epsEstimate: normEst! } : {}),
                  ...(needsAct ? { epsActual: normAct! } : {}),
                  ...(needsSurp ? { epsSurprisePercent: surprisePct! } : {}),
                  ...(needsRev ? { revenueActual: revenueActual! } : {}),
                },
              });
            }
            enriched++;
          } else {
            skipped++;
          }
          continue;
        }

        if (!dryRun) {
          await prisma.earningsCalendar.upsert({
            where: { ticker_date: { ticker: symbol, date: periodDate } },
            create: {
              ticker: symbol,
              companyName: name,
              date: periodDate,
              time: 'finnhub',
              epsEstimate: normEst,
              epsActual: normAct,
              revenueEstimate: null,
              revenueActual,
              epsSurprisePercent: surprisePct,
              revenueSurprisePercent: null,
            },
            update: {
              epsEstimate: normEst,
              epsActual: normAct,
              epsSurprisePercent: surprisePct,
              ...(revenueActual != null ? { revenueActual } : {}),
            },
          });
        }
        inserted++;
      }
    }

    if ((idx + 1) % 25 === 0 || idx === symbols.length - 1) {
      console.log(
        `[${idx + 1}/${symbols.length}] ${symbol} — inserted=${inserted}, enriched=${enriched}, skipped=${skipped}`,
      );
    }

    if (idx < symbols.length - 1) {
      await sleep(delayMs);
    }
  }

  console.log(`✅ Done! inserted=${inserted}, enriched=${enriched}, skipped=${skipped}`);
}

main()
  .catch((err) => {
    console.error('❌ Backfill failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
