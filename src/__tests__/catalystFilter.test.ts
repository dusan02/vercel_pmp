/**
 * @jest-environment node
 */
import {
  filterRelevantRecentNews,
  isEligibleMoveForCatalyst,
  isNewsTopicallyRelevant,
  MAX_NEWS_AGE_MS,
} from '@/services/movers/catalystFilter';
import { aiMoversService } from '@/services/aiMoversService';

jest.mock('@/lib/clients/finnhubClient', () => ({ FINNHUB_API_KEY: 'test-finnhub-key' }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/redis', () => ({ redisClient: null }));

describe('AI Catalyst filtering (6h UTC window + topical relevance + >=2% move)', () => {
  const NOW = Date.UTC(2026, 11, 25, 13, 0, 0); // 2026-12-25T13:00:00Z
  const nowSec = Math.floor(NOW / 1000);

  describe('isEligibleMoveForCatalyst', () => {
    it('requires |changePct| >= 2.0%', () => {
      expect(isEligibleMoveForCatalyst(2.0)).toBe(true);
      expect(isEligibleMoveForCatalyst(-2.0)).toBe(true);
      expect(isEligibleMoveForCatalyst(5.4)).toBe(true);
      expect(isEligibleMoveForCatalyst(1.99)).toBe(false);
      expect(isEligibleMoveForCatalyst(-1.5)).toBe(false);
      expect(isEligibleMoveForCatalyst(0)).toBe(false);
      expect(isEligibleMoveForCatalyst(null)).toBe(false);
      expect(isEligibleMoveForCatalyst(undefined)).toBe(false);
      expect(isEligibleMoveForCatalyst(Number.NaN)).toBe(false);
    });
  });

  describe('isNewsTopicallyRelevant', () => {
    it('matches ticker symbol, cashtag, or distinctive company name', () => {
      expect(isNewsTopicallyRelevant('NVDA jumps on AI chip demand', '', 'NVDA', 'Nvidia Corp')).toBe(true);
      expect(isNewsTopicallyRelevant('$NVDA beats estimates', '', 'NVDA', 'Nvidia Corp')).toBe(true);
      expect(isNewsTopicallyRelevant('Nvidia announces new Blackwell rack', '', 'NVDA', 'Nvidia Corp')).toBe(true);
      expect(isNewsTopicallyRelevant('S&P 500 futures rise ahead of CPI data', 'Broader market rallies', 'NVDA', 'Nvidia Corp')).toBe(false);
    });
  });

  describe('filterRelevantRecentNews', () => {
    it('accepts relevant news within 6h UTC and rejects stale (>6h), invalid, missing, or future timestamps', () => {
      const items = [
        // Valid: 2 hours old
        { headline: 'Nvidia beats Q4 revenue expectations', summary: 'NVDA up premarket', source: 'Reuters', url: 'https://reuters.com/nvda', datetime: nowSec - 2 * 3600 },
        // Valid: 5h59m old
        { headline: 'NVDA price target raised at Morgan Stanley', summary: '', source: 'Bloomberg', url: 'https://bloomberg.com/nvda', datetime: nowSec - (6 * 3600 - 60) },
        // Stale: 6h01m old
        { headline: 'Nvidia older story from 6h1m ago', summary: '', source: 'CNBC', url: 'https://cnbc.com/old', datetime: nowSec - (6 * 3600 + 60) },
        // Stale: 2 days old
        { headline: 'NVDA 2-day old article', summary: '', source: 'Yahoo', url: 'https://yahoo.com/old', datetime: nowSec - 48 * 3600 },
        // Missing timestamp
        { headline: 'NVDA missing timestamp', summary: '', source: 'AP', url: 'https://ap.com/1' },
        // Invalid timestamp (string / NaN / <=0)
        { headline: 'NVDA string ts', summary: '', source: 'AP', datetime: '2026-12-25' },
        { headline: 'NVDA zero ts', summary: '', source: 'AP', datetime: 0 },
        { headline: 'NVDA negative ts', summary: '', source: 'AP', datetime: -100 },
        // Future timestamp (>5min skew)
        { headline: 'NVDA future ts', summary: '', source: 'AP', datetime: nowSec + 3600 },
        // Unrelated news within 6h
        { headline: 'Oil prices climb on OPEC headlines', summary: 'Crude rallies', source: 'Reuters', datetime: nowSec - 600 },
      ];

      const filtered = filterRelevantRecentNews(items, {
        symbol: 'NVDA',
        companyName: 'Nvidia Corp',
        nowMs: NOW,
        maxAgeMs: MAX_NEWS_AGE_MS,
      });

      expect(filtered).toHaveLength(2);
      expect(filtered[0]!.headline).toContain('beats Q4');
      expect(filtered[0]!.source).toBe('Reuters');
      expect(filtered[0]!.url).toBe('https://reuters.com/nvda');
      expect(filtered[1]!.headline).toContain('Morgan Stanley');
    });
  });

  describe('AiMoversService.generateInsightForTicker', () => {
    const fetchMock = jest.fn();
    const baseTicker = {
      symbol: 'NVDA',
      name: 'Nvidia Corp',
      latestMoversZScore: 3.2,
      latestMoversRVOL: 2.8,
      lastChangePct: 4.5,
      lastPrice: 140,
      lastMarketCap: 3400,
      sector: 'Technology',
    };

    beforeEach(() => {
      jest.clearAllMocks();
      global.fetch = fetchMock;
      process.env.GEMINI_API_KEY = 'test-key';
      delete process.env.OPENAI_API_KEY;
    });

    afterEach(() => {
      delete process.env.GEMINI_API_KEY;
    });

    it('returns null without calling Finnhub or LLM when move < 2%', async () => {
      const res = await aiMoversService.generateInsightForTicker({ ...baseTicker, lastChangePct: 1.4 }, NOW);
      expect(res).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns null without calling LLM when only stale (>6h) news exists', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { headline: 'Nvidia old news from yesterday', summary: 'NVDA', source: 'CNBC', datetime: nowSec - 24 * 3600 },
        ],
      });
      const res = await aiMoversService.generateInsightForTicker(baseTicker, NOW);
      expect(res).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1); // Only Finnhub, zero LLM calls
    });

    it('returns null when LLM reports catalystStatus = "none"', async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [
            { headline: 'Nvidia mentioned in AI roundup', summary: 'NVDA', source: 'Reuters', url: 'https://reuters.com/1', datetime: nowSec - 1800 },
          ],
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ catalystStatus: 'none', reason: '' }) }] } }],
          }),
        });
      const res = await aiMoversService.generateInsightForTicker(baseTicker, NOW);
      expect(res).toBeNull();
    });

    it('returns structured catalyst with source, URL, timestamp, and retries once on 429', async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [
            { headline: 'Nvidia raises Q1 data-center guidance by 12%', summary: 'NVDA', source: 'Reuters', url: 'https://reuters.com/nvda-q1', datetime: nowSec - 1200 },
          ],
        })
        // First Gemini call hits 429 rate limit
        .mockResolvedValueOnce({ ok: false, status: 429, text: async () => 'rate limited' })
        // Retry succeeds
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    catalystStatus: 'confirmed_news',
                    sourceIndex: 0,
                    reason: 'Nvidia raised Q1 data-center guidance by 12%.',
                    category: 'Guidance',
                    socialCopy: '📈 $NVDA +4.5% — Q1 guidance raised 12%\nVolume 2.8× normal\n#NVDA #Tech',
                    isSbcAlert: true,
                    aiConfidence: 92,
                  }),
                }],
              },
            }],
          }),
        });

      const res = await aiMoversService.generateInsightForTicker(baseTicker, NOW);
      expect(res).not.toBeNull();
      expect(res!.catalystStatus).toBe('confirmed_news');
      expect(res!.newsSource).toBe('Reuters');
      expect(res!.newsUrl).toBe('https://reuters.com/nvda-q1');
      expect(res!.newsTimestamp).toBe(new Date((nowSec - 1200) * 1000).toISOString());
      expect(res!.aiConfidence).toBe(92);
    });
  });
});
