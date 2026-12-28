/**
 * Finnhub Service
 *
 * Provides cached access to Finnhub /stock/metric data with:
 * - Redis hot cache (TTL-based)
 * - Database persistent storage
 * - Automatic fallback chain: Redis → DB → API
 */

import { prisma } from '@/lib/db/prisma';
import { redisOps } from '@/lib/redis/enhancedOperations';
import { getFinnhubClient, FinnhubMetric } from '@/lib/clients/finnhubClient';
import { resolveForwardEarningsForSync } from '@/lib/clients/yahooConsensusClient';

// Cache TTL configuration (in seconds)
const CACHE_TTL = {
    METRICS: 3600,        // 1 hour - metrics don't change often
};

// Redis key patterns
const REDIS_KEYS = {
    metrics: (symbol: string) => `finnhub:metrics:${symbol}`,
};

/**
 * Check if cached data is stale (older than maxAge hours)
 */
function isStale(lastUpdate: Date | null, maxAgeHours: number): boolean {
    if (!lastUpdate) return true;
    const ageMs = Date.now() - lastUpdate.getTime();
    return ageMs > maxAgeHours * 60 * 60 * 1000;
}

/**
 * Get metrics from cache or database
 */
async function getCachedMetrics(symbol: string): Promise<FinnhubMetric | null> {
    // Try Redis first
    const redisKey = REDIS_KEYS.metrics(symbol);
    const cached = await redisOps.get(redisKey);
    if (cached) {
        try {
            return JSON.parse(cached) as FinnhubMetric;
        } catch {
            // Invalid cache, continue to DB
        }
    }

    // Try database
    const dbRecord = await prisma.finnhubMetrics.findUnique({
        where: { symbol },
    });

    if (dbRecord && !isStale(dbRecord.fetchedAt, 24)) { // DB cache valid for 24h
        const metrics: FinnhubMetric = {
            peRatio: dbRecord.peRatio,
            forwardPe: dbRecord.forwardPe,
            pbRatio: dbRecord.pbRatio,
            psRatio: dbRecord.psRatio,
            evEbitda: dbRecord.evEbitda,
            evSales: dbRecord.evSales,
            pegRatio: dbRecord.pegRatio,
            priceCashFlow: dbRecord.priceCashFlow,
            priceFreeCashFlow: dbRecord.priceFreeCashFlow,
            grossMargin: dbRecord.grossMargin,
            operatingMargin: dbRecord.operatingMargin,
            netMargin: dbRecord.netMargin,
            roe: dbRecord.roe,
            roa: dbRecord.roa,
            roic: dbRecord.roic,
            rote: dbRecord.rote,
            revenueGrowth: dbRecord.revenueGrowth,
            earningsGrowth: dbRecord.earningsGrowth,
            bookValueGrowth: dbRecord.bookValueGrowth,
            debtGrowth: dbRecord.debtGrowth,
            currentRatio: dbRecord.currentRatio,
            quickRatio: dbRecord.quickRatio,
            debtEquityRatio: dbRecord.debtEquityRatio,
            interestCoverage: dbRecord.interestCoverage,
            totalDebtToCapitalization: dbRecord.totalDebtToCapitalization,
            revenuePerShare: dbRecord.revenuePerShare,
            netIncomePerShare: dbRecord.netIncomePerShare,
            bookValuePerShare: dbRecord.bookValuePerShare,
            cashPerShare: dbRecord.cashPerShare,
            freeCashFlowPerShare: dbRecord.freeCashFlowPerShare,
            beta: dbRecord.beta,
            dividendYield: dbRecord.dividendYield,
            payoutRatio: dbRecord.payoutRatio,
            employees: dbRecord.employees,
            revenuePerEmployee: dbRecord.revenuePerEmployee,
            assetTurnover: dbRecord.assetTurnover,
            inventoryTurnover: dbRecord.inventoryTurnover,
            receivablesTurnover: dbRecord.receivablesTurnover,
            week52High: dbRecord.week52High,
            week52Low: dbRecord.week52Low,
        };

        // Populate Redis cache
        await redisOps.setEx(redisKey, CACHE_TTL.METRICS, JSON.stringify(metrics));
        return metrics;
    }

    return null;
}

/**
 * Save metrics to database and cache
 */
async function saveMetrics(symbol: string, metrics: FinnhubMetric): Promise<void> {
    // Position of the latest price inside the 52w range (0 = at low, 100 =
    // at high). Prefer our own USD DailyValuationHistory closes (authoritative
    // for foreign ADRs / Canadian dual-listed tickers where Finnhub reports
    // 52w low/high in CAD/CHF/GBP/JPY vs the USD price — TRP had -24.9%,
    // NVS +144.1%). Fall back to Finnhub's 52w range only when DVH is empty
    // and the position lands inside a tight [-5%, 105%] breakout band,
    // clamped to [0, 100].
    let week52Position: number | null = null;
    const t = await prisma.ticker.findUnique({ where: { symbol }, select: { lastPrice: true } });
    const price = t?.lastPrice;
    if (price != null && price > 0) {
        const cutoff = new Date(Date.now() - 366 * 24 * 60 * 60 * 1000);
        const dvhRange = await prisma.dailyValuationHistory.aggregate({
            where: { symbol, date: { gte: cutoff }, closePrice: { gt: 0 } },
            _min: { closePrice: true },
            _max: { closePrice: true },
        });
        const lo = dvhRange._min.closePrice;
        const hi = dvhRange._max.closePrice;
        if (lo != null && hi != null && hi > lo) {
            const pos = ((price - lo) / (hi - lo)) * 100;
            week52Position = Math.max(0, Math.min(100, pos));
        } else if (metrics.week52High != null && metrics.week52Low != null && metrics.week52High > metrics.week52Low) {
            const pos = ((price - metrics.week52Low) / (metrics.week52High - metrics.week52Low)) * 100;
            week52Position = pos >= -5 && pos <= 105 ? Math.max(0, Math.min(100, pos)) : null;
        }
    }
    // Phase C: Enrich forwardPe with time-weighted NTM consensus (handles non-calendar
    // fiscal years like NVDA/MSFT/CRM/DELL where Finnhub forwardPE stays pinned to FY0).
    let resolvedForwardPe = metrics.forwardPe;
    try {
        const fwd = await resolveForwardEarningsForSync(symbol, price ?? null, metrics.forwardPe);
        if (fwd.status === 'ok' && fwd.forwardPe !== null) {
            resolvedForwardPe = parseFloat(fwd.forwardPe.toFixed(4));
        } else if (fwd.status === 'negative_eps' || fwd.status === 'zero_eps') {
            // Loss-making / breakeven forward consensus: never store a bogus positive Forward P/E
            resolvedForwardPe = null;
        }
    } catch {
        // Non-fatal: retain Finnhub forwardPe if Yahoo consensus is temporarily unreachable
    }
    const data = {
        peRatio: metrics.peRatio,
        forwardPe: resolvedForwardPe,
        pbRatio: metrics.pbRatio,
        psRatio: metrics.psRatio,
        evEbitda: metrics.evEbitda,
        evSales: metrics.evSales,
        pegRatio: metrics.pegRatio,
        priceCashFlow: metrics.priceCashFlow,
        priceFreeCashFlow: metrics.priceFreeCashFlow,
        grossMargin: metrics.grossMargin,
        operatingMargin: metrics.operatingMargin,
        netMargin: metrics.netMargin,
        roe: metrics.roe,
        roa: metrics.roa,
        roic: metrics.roic,
        rote: metrics.rote,
        revenueGrowth: metrics.revenueGrowth,
        earningsGrowth: metrics.earningsGrowth,
        bookValueGrowth: metrics.bookValueGrowth,
        debtGrowth: metrics.debtGrowth,
        currentRatio: metrics.currentRatio,
        quickRatio: metrics.quickRatio,
        debtEquityRatio: metrics.debtEquityRatio,
        interestCoverage: metrics.interestCoverage,
        totalDebtToCapitalization: metrics.totalDebtToCapitalization,
        revenuePerShare: metrics.revenuePerShare,
        netIncomePerShare: metrics.netIncomePerShare,
        bookValuePerShare: metrics.bookValuePerShare,
        cashPerShare: metrics.cashPerShare,
        freeCashFlowPerShare: metrics.freeCashFlowPerShare,
        beta: metrics.beta,
        dividendYield: metrics.dividendYield,
        payoutRatio: metrics.payoutRatio,
        employees: metrics.employees ?? null,
        revenuePerEmployee: metrics.revenuePerEmployee,
        assetTurnover: metrics.assetTurnover,
        inventoryTurnover: metrics.inventoryTurnover,
        receivablesTurnover: metrics.receivablesTurnover,
        week52High: metrics.week52High,
        week52Low: metrics.week52Low,
        week52Position,
    };

    await prisma.finnhubMetrics.upsert({
        where: { symbol },
        update: {
            ...data,
            fetchedAt: new Date(),
        },
        create: {
            symbol,
            ...data,
        },
    });

    // Update Redis cache
    const redisKey = REDIS_KEYS.metrics(symbol);
    await redisOps.setEx(redisKey, CACHE_TTL.METRICS, JSON.stringify(metrics));
}

// ============================================================================
// Public Service Methods
// ============================================================================

export class FinnhubService {

    /**
     * Get stock metrics with full caching chain
     * Priority: Redis → Database → API
     */
    static async getMetrics(symbol: string, forceRefresh = false): Promise<FinnhubMetric | null> {
        symbol = symbol.toUpperCase().trim();

        if (!forceRefresh) {
            const cached = await getCachedMetrics(symbol);
            if (cached) {
                console.log(`✅ [FinnhubService] Metrics cache hit for ${symbol}`);
                return cached;
            }
        }

        console.log(`🌐 [FinnhubService] Fetching metrics from API for ${symbol}`);
        const client = getFinnhubClient();
        const metrics = await client.fetchMetrics(symbol);

        if (metrics) {
            await saveMetrics(symbol, metrics);
            console.log(`💾 [FinnhubService] Saved metrics for ${symbol}`);
        }

        return metrics;
    }
}
