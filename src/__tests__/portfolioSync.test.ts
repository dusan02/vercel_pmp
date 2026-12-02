/**
 * @jest-environment node
 *
 * Portfolio sync — prevents "zombie stocks" (e.g. ALGN, AMD) from reappearing
 * after removal when syncing localStorage with the cloud DB.
 */
import { mergeServerPortfolio } from '@/hooks/usePortfolio';

describe('mergeServerPortfolio', () => {
  it('propagates remote removals instead of resurrecting stale localStorage tickers', () => {
    const local = { ALGN: 112, AMD: 50, AMZN: 90 };
    const baseline = { ALGN: 112, AMD: 50, AMZN: 90 };
    const server = { AMZN: 90 };

    expect(mergeServerPortfolio(local, baseline, server)).toEqual({ AMZN: 90 });
  });

  it('propagates empty server portfolio when all stocks were removed remotely', () => {
    const local = { ALGN: 112 };
    const baseline = { ALGN: 112 };
    const server = {};

    expect(mergeServerPortfolio(local, baseline, server)).toEqual({});
  });

  it('keeps a stock removed locally while the GET was in flight', () => {
    const baseline = { ALGN: 112, AMZN: 90 };
    const current = { AMZN: 90 }; // user clicked × on ALGN mid-flight
    const staleServer = { ALGN: 112, AMZN: 90 };

    expect(mergeServerPortfolio(current, baseline, staleServer)).toEqual({ AMZN: 90 });
  });

  it('keeps a stock added or edited locally while the GET was in flight', () => {
    const baseline = { AMZN: 90 };
    const current = { AMZN: 100, ASML: 15 };
    const staleServer = { AMZN: 90, GOOGL: 59 };

    expect(mergeServerPortfolio(current, baseline, staleServer)).toEqual({
      AMZN: 100,
      GOOGL: 59,
      ASML: 15,
    });
  });
});
