/**
 * @jest-environment node
 *
 * P0 cron repair coverage:
 *   - older flash models are retired (404) — both AI paths must call gemini-3.5-flash-lite
 *   - /api/cron/reset-movers clears moversReason/moversCategory/socialCopy so
 *     aiMoversService (!moversReason filter) can reprocess movers next day
 *   - movers-insights only processes tickers WITHOUT a reason; after reset the
 *     same ticker becomes eligible again
 */
import { aiMoversService } from '@/services/aiMoversService';
import { POST } from '@/app/api/cron/reset-movers/route';
import { prisma } from '@/lib/db/prisma';
import { redisClient } from '@/lib/redis';

jest.mock('@/lib/db/prisma', () => ({
    prisma: {
        ticker: {
            updateMany: jest.fn().mockResolvedValue({ count: 13 }),
            findMany: jest.fn().mockResolvedValue([]),
            update: jest.fn().mockResolvedValue({}),
        },
    },
}));

jest.mock('@/lib/redis', () => ({
    redisClient: {
        isOpen: true,
        zRange: jest.fn().mockResolvedValue([]),
        hSet: jest.fn().mockResolvedValue(0),
        scanIterator: jest.fn().mockReturnValue((async function* () { yield []; })()),
        multi: jest.fn().mockReturnValue({ hDel: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) }),
    },
}));

jest.mock('@/lib/utils/cronAuth', () => ({
    verifyCronAuth: jest.fn().mockReturnValue(null),
    verifyCronAuthOptional: jest.fn().mockReturnValue(null),
    withCronLock: jest.fn((_n: string, _t: number, fn: () => unknown) => fn()),
    withCronHandler: jest.fn((_n: string, fn: (r: unknown) => unknown) => fn),
}));

jest.mock('@/lib/clients/polygonClient', () => ({ getPolygonClient: jest.fn() }));
jest.mock('@/lib/clients/finnhubClient', () => ({ FINNHUB_API_KEY: 'test-finnhub-key' }));

jest.mock('@/lib/utils/dateET', () => ({ getDateET: jest.fn().mockReturnValue('2026-09-21') }));
jest.mock('@/lib/utils/timeUtils', () => ({
    detectSession: jest.fn().mockReturnValue('regular'),
    mapToRedisSession: jest.fn().mockReturnValue('regular'),
    // Session date — the mocked calendar date is a trading day.
    getSessionDateStr: jest.fn().mockReturnValue('2026-09-21'),
}));

const fetchMock = jest.fn();
const ticker = (prisma as any).ticker;
const redis = redisClient as any;

const geminiOk = (text: string) => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
});

describe('Gemini model — gemini-3.5-flash-lite (older flash models retired)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        global.fetch = fetchMock;
        process.env.GEMINI_API_KEY = 'test-gemini-key';
        delete process.env.OPENAI_API_KEY;
        delete process.env.GEMINI_MODEL;
    });
    afterEach(() => {
        delete process.env.GEMINI_API_KEY;
        delete process.env.GEMINI_MODEL;
    });

    it('aiMoversService calls generateContent on gemini-3.5-flash-lite', async () => {
        fetchMock.mockResolvedValueOnce(geminiOk(
            '{"reason":"r","category":"Technical","socialCopy":"s","isSbcAlert":false,"aiConfidence":80}'
        ));
        const insight = await (aiMoversService as any).callGemini('prompt', 'test-gemini-key');
        expect(insight?.reason).toBe('r');
        const url = String(fetchMock.mock.calls[0][0]);
        expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
        expect(url).not.toContain('gemini-1.5');
    });

    it('GEMINI_MODEL env overrides the default', async () => {
        process.env.GEMINI_MODEL = 'gemini-flash-latest';
        fetchMock.mockResolvedValue(geminiOk('{}'));
        await (aiMoversService as any).callGemini('p', 'k').catch(() => null);
        expect(String(fetchMock.mock.calls[0][0])).toContain('/models/gemini-flash-latest:generateContent');
    });
});

describe('POST /api/cron/reset-movers', () => {
    beforeEach(() => jest.clearAllMocks());

    it('clears movers AI fields on all rows that have any of them set', async () => {
        const res = await POST(new Request('http://localhost/api/cron/reset-movers', { method: 'POST' }) as any);
        expect(res.status).toBe(200);
        expect(ticker.updateMany).toHaveBeenCalledWith({
            where: {
                OR: [
                    { moversReason: { not: null } },
                    { moversCategory: { not: null } },
                    { socialCopy: { not: null } },
                ],
            },
            data: {
                moversReason: null,
                moversCategory: null,
                socialCopy: null,
                isSbcAlert: false,
                aiConfidence: null,
            },
        });
        const body = await res.json();
        expect(body.results.dbUpdated).toBe(13);
    });
});

describe('movers-insights reprocessing after reset', () => {
    const mover = (symbol: string, reason: string | null) => ({
        symbol,
        name: symbol + ' Inc',
        latestMoversZScore: 3.1,
        latestMoversRVOL: 2.5,
        lastChangePct: 6.2,
        lastPrice: 100,
        sector: 'Tech',
        moversReason: reason,
    });

    beforeEach(() => {
        jest.clearAllMocks();
        global.fetch = fetchMock;
        process.env.GEMINI_API_KEY = 'test-gemini-key';
        delete process.env.OPENAI_API_KEY;
    });

    afterEach(() => {
        delete process.env.GEMINI_API_KEY;
    });

    const mockRecentNewsAndGemini = (symbol: string) => {
        const nowSec = Math.floor(Date.now() / 1000) - 600;
        fetchMock
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ([
                    {
                        headline: `${symbol} surges after strong quarterly guidance raise`,
                        summary: `${symbol} Inc raised full-year outlook.`,
                        source: 'Reuters',
                        url: 'https://example.com/news',
                        datetime: nowSec,
                    },
                ]),
            })
            .mockResolvedValueOnce(
                geminiOk(
                    JSON.stringify({
                        catalystStatus: 'confirmed_news',
                        sourceIndex: 0,
                        reason: `${symbol} raised full-year revenue guidance.`,
                        category: 'Guidance',
                        socialCopy: `📈 $${symbol} +6.2% — guidance raise\nVolume 2.5× normal\n#${symbol} #Tech`,
                        isSbcAlert: false,
                        aiConfidence: 90,
                    }),
                ),
            );
    };

    it('skips tickers that already have moversReason; processes those without', async () => {
        redis.zRange.mockResolvedValueOnce(['NVDA', 'OLD']);
        ticker.findMany
            .mockResolvedValueOnce([]) // megaCaps query
            .mockResolvedValueOnce([mover('NVDA', null), mover('OLD', 'stale reason')]);
        mockRecentNewsAndGemini('NVDA');
        const { success } = await aiMoversService.processMoversInsights();
        expect(success).toBe(1);
        expect(ticker.update).toHaveBeenCalledTimes(1);
        expect(ticker.update.mock.calls[0][0].where.symbol).toBe('NVDA');
    });

    it('after reset (moversReason=null) the same ticker is processed again when recent news exists', async () => {
        redis.zRange.mockResolvedValueOnce(['OLD']);
        ticker.findMany
            .mockResolvedValueOnce([]) // megaCaps query
            .mockResolvedValueOnce([mover('OLD', null)]);
        mockRecentNewsAndGemini('OLD');
        const { success } = await aiMoversService.processMoversInsights();
        expect(success).toBe(1);
        expect(ticker.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { symbol: 'OLD' },
                data: expect.objectContaining({ moversReason: expect.any(String) }),
            })
        );
    });

    it('does not fabricate a catalyst when no recent news exists', async () => {
        redis.zRange.mockResolvedValueOnce(['NVDA']);
        ticker.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([mover('NVDA', null)]);
        fetchMock.mockResolvedValueOnce({ ok: true, json: async () => [] });
        const { success, skippedNoCatalyst } = await aiMoversService.processMoversInsights();
        expect(success).toBe(0);
        expect(skippedNoCatalyst).toBe(1);
        expect(ticker.update).not.toHaveBeenCalled();
    });
});
