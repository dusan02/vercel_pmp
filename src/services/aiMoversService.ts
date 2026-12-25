import { prisma } from '@/lib/db/prisma';
import { redisClient } from '@/lib/redis';
import { FINNHUB_API_KEY } from '@/lib/clients/finnhubClient';
import {
    filterRelevantRecentNews,
    isEligibleMoveForCatalyst,
    MAX_NEWS_AGE_MS,
    type CatalystStatus,
    type VerifiedNewsItem,
} from '@/services/movers/catalystFilter';

export interface MoverInsight {
    symbol: string;
    reason: string;
    category: 'Earnings' | 'Guidance' | 'M&A' | 'Macro' | 'Legal' | 'Product' | 'Technical' | 'Sector' | 'Other';
    catalystStatus: CatalystStatus;
    socialCopy: string;
    isSbcAlert: boolean;
    aiConfidence: number;
    newsSource?: string | null;
    newsUrl?: string | null;
    newsTimestamp?: string | null;
}

// Minimum Z-score for a move to warrant AI analysis
const AI_ZSCORE_THRESHOLD = 2.5;
// Retryable HTTP statuses for external LLM / news APIs
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

interface LLMResponsePayload {
    catalystStatus?: CatalystStatus;
    reason?: string;
    category?: MoverInsight['category'];
    socialCopy?: string;
    isSbcAlert?: boolean;
    aiConfidence?: number;
    sourceIndex?: number;
}

export class AiMoversService {
    /**
     * Find top movers without an AI insight and generate them.
     * Enforces conservative rules:
     *  - |lastChangePct| >= 2.0%
     *  - At least 1 verified, topically relevant news item within the last 6 hours (UTC)
     *  - Never writes generic boilerplate when no relevant news exists
     */
    async processMoversInsights(): Promise<{ success: number; failed: number; skippedNoCatalyst: number }> {
        const { detectSession, mapToRedisSession, getSessionDateStr } = await import('@/lib/utils/timeUtils');

        const now = new Date();
        const rawSession = detectSession(now);
        const session = mapToRedisSession(rawSession);
        const sessionDate = getSessionDateStr(now);
        const zscoreKey = `rank:zscore:${sessionDate}:${session}`;

        let topSymbols: string[] = [];

        if (redisClient && redisClient.isOpen) {
            topSymbols = await redisClient.zRange(zscoreKey, 0, 19);
        }

        if (topSymbols.length === 0) {
            if (redisClient && redisClient.isOpen) {
                console.warn('⚠️ AiMoversService: rank index empty, falling back to DB');
            } else {
                console.warn('⚠️ AiMoversService: Redis not available, falling back to DB');
            }
            const tickers = await prisma.ticker.findMany({
                where: {
                    OR: [
                        { latestMoversZScore: { gte: AI_ZSCORE_THRESHOLD } },
                        { latestMoversZScore: { lte: -AI_ZSCORE_THRESHOLD } },
                    ],
                },
                orderBy: { latestMoversZScore: 'desc' },
                take: 20,
                select: { symbol: true },
            });
            topSymbols = tickers.map((t) => t.symbol);
        }

        // Always prioritize Mega-Cap movers ($50B+) with significant moves (|changePct| >= 3% or |marketCapDiff| >= $15B).
        const megaCaps = await prisma.ticker.findMany({
            where: {
                lastMarketCap: { gte: 50 },
                OR: [
                    { lastChangePct: { gte: 3.0 } },
                    { lastChangePct: { lte: -3.0 } },
                    { lastMarketCapDiff: { gte: 15 } },
                    { lastMarketCapDiff: { lte: -15 } },
                ],
            },
            select: { symbol: true },
            take: 10,
        });
        const megaSymbols = megaCaps.map((t) => t.symbol);
        topSymbols = [...new Set([...megaSymbols, ...topSymbols])];

        if (topSymbols.length === 0) {
            console.log('ℹ️ AiMoversService: No movers found');
            return { success: 0, failed: 0, skippedNoCatalyst: 0 };
        }

        const tickers = await prisma.ticker.findMany({
            where: {
                symbol: { in: topSymbols },
                OR: [
                    { latestMoversZScore: { gte: AI_ZSCORE_THRESHOLD } },
                    { latestMoversZScore: { lte: -AI_ZSCORE_THRESHOLD } },
                    { latestMoversRVOL: { gte: 2.0 } },
                    {
                        lastMarketCap: { gte: 50 },
                        OR: [
                            { lastChangePct: { gte: 3.0 } },
                            { lastChangePct: { lte: -3.0 } },
                        ],
                    },
                ],
            },
            select: {
                symbol: true,
                name: true,
                latestMoversZScore: true,
                latestMoversRVOL: true,
                lastChangePct: true,
                lastPrice: true,
                lastMarketCap: true,
                sector: true,
                moversReason: true,
            },
        });

        const pendingTickers = tickers.filter(
            (t) => !t.moversReason && isEligibleMoveForCatalyst(t.lastChangePct),
        );
        console.log(`🤖 AiMoversService: ${pendingTickers.length} eligible movers (>=2%, uncached) to evaluate`);

        let success = 0;
        let failed = 0;
        let skippedNoCatalyst = 0;

        for (const ticker of pendingTickers) {
            const insight = await this.generateInsightForTicker(ticker);
            if (!insight) {
                skippedNoCatalyst++;
                continue;
            }
            try {
                await prisma.ticker.update({
                    where: { symbol: ticker.symbol },
                    data: {
                        moversReason: insight.reason,
                        moversCategory: insight.category,
                        socialCopy: insight.socialCopy ?? null,
                        isSbcAlert: insight.isSbcAlert,
                        aiConfidence: insight.aiConfidence,
                    },
                });

                if (redisClient && redisClient.isOpen) {
                    await redisClient.hSet(`stock:${ticker.symbol}`, {
                        reason: insight.reason,
                        cat: insight.category,
                        copy: insight.socialCopy || '',
                        sbc: insight.isSbcAlert ? '1' : '0',
                        conf: (insight.aiConfidence || 0).toString(),
                        catalystStatus: insight.catalystStatus,
                        newsSource: insight.newsSource || '',
                        newsUrl: insight.newsUrl || '',
                        newsTs: insight.newsTimestamp || '',
                    });
                }

                success++;
            } catch (error) {
                console.error(`❌ AiMoversService: DB update failed for ${ticker.symbol}:`, error);
                failed++;
            }
        }

        return { success, failed, skippedNoCatalyst };
    }

    /**
     * Fetch recent news and generate an evidence-backed catalyst for a single ticker.
     * Returns null when:
     *  - |lastChangePct| < 2.0%
     *  - No valid, topically relevant news exists within the last 6 hours (UTC)
     *  - No LLM API key is configured or the LLM determines no causal link exists
     *
     * Never fabricates boilerplate reasons when no news catalyst exists.
     */
    async generateInsightForTicker(
        ticker: {
            symbol: string;
            name: string | null;
            latestMoversZScore: number | null;
            latestMoversRVOL: number | null;
            lastChangePct: number | null;
            lastPrice: number | null;
            lastMarketCap?: number | null;
            sector: string | null;
        },
        nowMs = Date.now(),
    ): Promise<MoverInsight | null> {
        const { symbol, name, latestMoversZScore, latestMoversRVOL, lastChangePct, lastMarketCap, sector } = ticker;

        // Rule 1: Require >= 2% price move
        if (!isEligibleMoveForCatalyst(lastChangePct)) {
            return null;
        }

        const direction = (lastChangePct ?? 0) >= 0 ? 'up' : 'down';
        const changePctStr = `${lastChangePct! > 0 ? '+' : ''}${lastChangePct!.toFixed(2)}%`;
        const zStr = latestMoversZScore != null ? latestMoversZScore.toFixed(2) : 'N/A';
        const rvolStr = latestMoversRVOL != null ? `${latestMoversRVOL.toFixed(1)}x` : 'N/A';

        try {
            // Rule 2: Fetch Finnhub company news over a 1-day UTC date window (handles midnight UTC),
            // then strictly enforce the 6-hour UTC timestamp + topical relevance filter.
            const verifiedNews = await this.fetchVerifiedRecentNews(symbol, name, nowMs);
            if (verifiedNews.length === 0) {
                return null;
            }

            const newsSummary = verifiedNews
                .map((n, idx) => `[${idx}] (${n.publishedAtIso}, ${n.source}) ${n.headline}${n.summary ? ` — ${n.summary}` : ''}`)
                .join('\n');

            const prompt = `
You are a disciplined financial news analyst. Evaluate ONLY the verified news items from the last 6 hours (UTC) for ${symbol} (${name || symbol}, sector: ${sector || 'Unknown'}).

PRICE ACTION:
- Today's move: ${changePctStr} (${direction})
- Z-score: ${zStr}
- Relative Volume (RVOL): ${rvolStr}
${lastMarketCap && lastMarketCap >= 50 ? `- Market Cap: $${lastMarketCap.toFixed(1)}B` : ''}

VERIFIED NEWS (strictly within last 6 hours UTC):
${newsSummary}

TASK: Determine whether one of the above news items explains today's ${direction}ward move.

Rules:
1. Never invent facts or conflate correlation with causation.
2. Distinguish clearly using "catalystStatus":
   - "confirmed_news": a direct company event (earnings, guidance, M&A, FDA, analyst action, filing) explicitly explains the move.
   - "possible_catalyst": relevant news may contribute to the move, but causation is not certain (state uncertainty clearly).
   - "none": none of the headlines plausibly explain today's move.
3. Keep "reason" concise (max 140 chars), citing the specific fact/number from the news.
4. Set "sourceIndex" to the integer index [0..${verifiedNews.length - 1}] of the primary supporting news item.
5. isSbcAlert = true ONLY for blowout earnings, FDA approval, major acquisition, or critical guidance raise.

Return strictly valid JSON:
{
  "catalystStatus": "confirmed_news|possible_catalyst|none",
  "sourceIndex": 0,
  "reason": "1-sentence concise factual explanation",
  "category": "Earnings|Guidance|M&A|Macro|Legal|Product|Technical|Sector|Other",
  "socialCopy": "Max 200-char post on 2-3 short lines separated by \\n. Line 1: 📈 (up) or 📉 (down) + $${symbol} cashtag + % move + short catalyst phrase. Line 2: ONE plain-language stat — 'Volume 4.2× normal' or '~3.1× its typical daily move'. NEVER write 'RVOL', 'Z-score' or 'σ'. End with #${symbol} plus 1 hashtag. No URLs, no price targets, no advice.",
  "isSbcAlert": false,
  "aiConfidence": 85
}`.trim();

            const raw = await this.callLLM(prompt);
            if (!raw || raw.catalystStatus === 'none' || !raw.reason?.trim()) {
                return null;
            }

            const idx =
                typeof raw.sourceIndex === 'number' &&
                Number.isInteger(raw.sourceIndex) &&
                raw.sourceIndex >= 0 &&
                raw.sourceIndex < verifiedNews.length
                    ? raw.sourceIndex
                    : 0;
            const primaryNews = verifiedNews[idx]!;
            const status: CatalystStatus =
                raw.catalystStatus === 'confirmed_news' || raw.catalystStatus === 'possible_catalyst'
                    ? raw.catalystStatus
                    : 'possible_catalyst';

            const confidence =
                typeof raw.aiConfidence === 'number' && Number.isFinite(raw.aiConfidence)
                    ? Math.max(10, Math.min(100, Math.round(raw.aiConfidence)))
                    : status === 'confirmed_news'
                        ? 80
                        : 60;

            return {
                symbol,
                reason: raw.reason.trim().slice(0, 180),
                category: raw.category || 'Other',
                catalystStatus: status,
                socialCopy: (raw.socialCopy || '').trim(),
                isSbcAlert: Boolean(raw.isSbcAlert),
                aiConfidence: confidence,
                newsSource: primaryNews.source,
                newsUrl: primaryNews.url,
                newsTimestamp: primaryNews.publishedAtIso,
            };
        } catch (error) {
            console.error(`❌ AiMoversService: Error for ${symbol}:`, error);
            return null;
        }
    }

    private async fetchVerifiedRecentNews(
        symbol: string,
        companyName: string | null,
        nowMs: number,
    ): Promise<VerifiedNewsItem[]> {
        if (!FINNHUB_API_KEY) return [];

        const toDate = new Date(nowMs).toISOString().split('T')[0]!;
        const fromDate = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString().split('T')[0]!;
        const finnhubUrl = `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(symbol)}&from=${fromDate}&to=${toDate}&token=${FINNHUB_API_KEY}`;

        const res = await this.fetchWithRetry(finnhubUrl, { method: 'GET' });
        if (!res || !res.ok) return [];

        const rawNews = await res.json();
        return filterRelevantRecentNews(rawNews, {
            symbol,
            companyName,
            nowMs,
            maxAgeMs: MAX_NEWS_AGE_MS,
            limit: 5,
        });
    }

    /**
     * Bounded single retry for transient rate-limit / 5xx errors (429, 502, 503, 504).
     */
    private async fetchWithRetry(url: string, init: RequestInit, retries = 1): Promise<Response | null> {
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const res = await fetch(url, init);
                if (res.ok || !RETRYABLE_STATUSES.has(res.status) || attempt === retries) {
                    return res;
                }
                await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            } catch (err) {
                if (attempt === retries) throw err;
                await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            }
        }
        return null;
    }

    /**
     * Call LLM (Gemini preferred, OpenAI fallback).
     */
    private async callLLM(prompt: string): Promise<LLMResponsePayload | null> {
        const geminiKey = process.env.GEMINI_API_KEY;
        const openaiKey = process.env.OPENAI_API_KEY;

        if (geminiKey) {
            const gem = await this.callGemini(prompt, geminiKey);
            if (gem) return gem;
            if (openaiKey) return this.callOpenAI(prompt, openaiKey);
            return null;
        }
        if (openaiKey) {
            return this.callOpenAI(prompt, openaiKey);
        }

        console.warn('⚠️ AiMoversService: No LLM API key configured');
        return null;
    }

    private async callGemini(prompt: string, apiKey: string): Promise<LLMResponsePayload | null> {
        try {
            const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const response = await this.fetchWithRetry(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.15, response_mime_type: 'application/json' },
                }),
            });

            if (!response || !response.ok) {
                const errBody = response ? await response.text() : 'no response';
                throw new Error(`Gemini API error: ${response?.status ?? 'ERR'} ${errBody}`);
            }
            const data = await response.json();
            const usage = data.usageMetadata;
            if (usage) {
                const cost =
                    (usage.promptTokenCount * 0.3 +
                        (usage.candidatesTokenCount + (usage.thoughtsTokenCount || 0)) * 2.5) /
                    1e6;
                console.log(
                    `💰 AiMoversService: Gemini usage in=${usage.promptTokenCount} out=${usage.candidatesTokenCount} think=${usage.thoughtsTokenCount || 0} est=$${cost.toFixed(5)}`,
                );
            }
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!text) return null;

            return JSON.parse(text) as LLMResponsePayload;
        } catch (error) {
            console.error('AiMoversService: Gemini error:', error);
            return null;
        }
    }

    private async callOpenAI(prompt: string, apiKey: string): Promise<LLMResponsePayload | null> {
        try {
            const response = await this.fetchWithRetry('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model: 'gpt-3.5-turbo',
                    messages: [
                        { role: 'system', content: 'You are a concise financial news analyst. Always respond with valid JSON.' },
                        { role: 'user', content: prompt },
                    ],
                    temperature: 0.15,
                    response_format: { type: 'json_object' },
                }),
            });

            if (!response || !response.ok) {
                const errBody = response ? await response.text() : 'no response';
                throw new Error(`OpenAI API error: ${response?.status ?? 'ERR'} ${errBody}`);
            }
            const data = await response.json();
            const text = data.choices?.[0]?.message?.content;
            if (!text) return null;

            return JSON.parse(text) as LLMResponsePayload;
        } catch (error) {
            console.error('AiMoversService: OpenAI error:', error);
            return null;
        }
    }
}

export const aiMoversService = new AiMoversService();
