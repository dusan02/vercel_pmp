import { detectSession } from '@/lib/utils/timeUtils';
import { getDateET } from '@/lib/utils/dateET';
import { attachSessionVwap, etHhmm, type IntradayBar } from '@/lib/analysis/marketProfileMath';

export interface IntradayPoint {
  ts: string;
  price: number;
  vwap?: number | null;
}

export type MarketSession = 'pre' | 'live' | 'after' | 'closed';

export interface IntradaySeries {
  points: IntradayPoint[];
  date: string | null;
  session: MarketSession;
  sessionVwap?: number | null;
  dollarVolume?: number | null;
  totalTrades?: number | null;
}

export type PolygonIntradayBar = IntradayBar & { n?: number };

/**
 * Keep only bars belonging to `dateIso` in America/New_York within the active
 * trading window (04:00–16:00 ET for pre + regular, or through 20:00 ET during
 * after-hours). Polygon's UTC date range otherwise includes previous-evening
 * overnight bars starting at 21:00 ET the night before.
 */
export function filterSessionBars<T extends { t: number }>(
  bars: T[],
  dateIso: string,
  session: MarketSession,
): T[] {
  const maxHm = session === 'after' ? 2000 : 1600;
  const sameDay = bars.filter((b) => getDateET(new Date(b.t)) === dateIso);
  const inWindow = sameDay.filter((b) => {
    const hm = etHhmm(b.t);
    return hm >= 400 && hm < maxHm;
  });
  if (inWindow.length > 0) return inWindow;
  return sameDay.length > 0 ? sameDay : bars;
}

/**
 * Find the first regular-session bar (09:30–16:00 ET) for drawing the "open 9:30"
 * reference line. Uses numeric ET HHMM so overnight bars (e.g. 21:00 ET) can
 * never falsely satisfy a string comparison against "09:30".
 */
export function findRegularOpenIndex(points: Array<{ ts: string }>): number {
  return points.findIndex((p) => {
    const ms = Date.parse(p.ts);
    if (!Number.isFinite(ms)) return false;
    const hm = etHhmm(ms);
    return hm >= 930 && hm < 1600;
  });
}

async function fetchPolygonDayBars(
  symbol: string,
  dateIso: string,
  apiKey: string,
): Promise<PolygonIntradayBar[]> {
  // Polygon's `limit` caps underlying 1-minute base aggregates (not output 5-min bars),
  // so limit=500 truncated active tickers around 10:20 AM ET. 50000 covers a full day.
  let url: string | null =
    `https://api.polygon.io/v2/aggs/ticker/${symbol}/range/5/minute/${dateIso}/${dateIso}?adjusted=true&sort=asc&limit=50000&apiKey=${apiKey}`;
  const collected: PolygonIntradayBar[] = [];

  for (let page = 0; page < 3 && url; page++) {
    const res: Response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!res.ok) break;
    const json: { results?: PolygonIntradayBar[]; next_url?: string } = await res.json();
    if (Array.isArray(json?.results)) {
      for (const p of json.results) {
        if (typeof p.c === 'number' && p.c > 0 && typeof p.t === 'number') {
          collected.push(p);
        }
      }
    }
    const nextUrl: string | null = typeof json?.next_url === 'string' ? json.next_url : null;
    url = nextUrl
      ? `${nextUrl}${nextUrl.includes('?') ? '&' : '?'}apiKey=${apiKey}`
      : null;
  }

  return collected;
}

/**
 * Intraday price series for one ticker (5-minute Polygon aggregates).
 * - pre/after session: today's bars (pre-market window visible)
 * - live session: today's bars (pre + regular so far)
 * - closed/weekend: last trading day (full pre + regular session) — always something to show
 *
 * Shared by the /intraday API route and the tooltip sparkline endpoint.
 */
export async function getSessionIntraday(symbol: string, apiKey: string): Promise<IntradaySeries> {
    const now = new Date();
    const session = detectSession(now);
    const todayIso = getDateET(now);

    // During live/after sessions show today (pre + regular so far);
    // otherwise show the last trading day so the chart is never empty.
    const dates = session === 'live' || session === 'after'
        ? [todayIso]
        : [todayIso, getLastTradingDayIso(todayIso)];

    for (const dateIso of dates) {
        try {
            const fetched = await fetchPolygonDayBars(symbol, dateIso, apiKey);
            const rawBars = filterSessionBars(fetched, dateIso, session);
            if (rawBars.length > 0) {
                const vwaps = attachSessionVwap(rawBars);
                let dollarVol = 0;
                let trades = 0;
                let sessionVwap: number | null = null;
                const pts: IntradayPoint[] = rawBars.map((p, i) => {
                    const vw = vwaps[i] ?? null;
                    if (vw != null) sessionVwap = vw;
                    const barVol = Number(p.v) || 0;
                    const barPx = Number(p.vw) > 0 ? Number(p.vw) : p.c;
                    if (barVol > 0 && barPx > 0) dollarVol += barPx * barVol;
                    if (typeof p.n === 'number' && p.n > 0) trades += p.n;
                    return {
                        ts: new Date(p.t).toISOString(),
                        price: p.c,
                        vwap: vw,
                    };
                });
                return {
                    points: pts,
                    date: dateIso,
                    session,
                    sessionVwap,
                    dollarVolume: dollarVol > 0 ? Math.round(dollarVol) : null,
                    totalTrades: trades > 0 ? trades : null,
                };
            }
        } catch {
            // try next date
        }
    }

    return { points: [], date: null, session, sessionVwap: null, dollarVolume: null, totalTrades: null };
}

function getLastTradingDayIso(todayIso: string): string {
    const d = new Date(todayIso + 'T12:00:00Z');
    do {
        d.setUTCDate(d.getUTCDate() - 1);
    } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return d.toISOString().split('T')[0]!;
}
