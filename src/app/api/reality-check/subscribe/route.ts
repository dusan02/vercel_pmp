import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { redisRateLimit } from '@/lib/api/rateLimiter';
import { validateSubscribePayload } from '@/lib/realityCheck/subscribeValidation';

export const runtime = 'nodejs';

const RATE_LIMIT_CONFIG = { maxRequests: 6, windowMs: 15 * 60 * 1000 };
const DEFAULT_NOTIFY_RECIPIENT = 'info@verifa.sk';

function extractClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

async function appendSubscriberLog(entry: Record<string, unknown>): Promise<void> {
  const dir = path.join(process.cwd(), 'logs');
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(
    path.join(dir, 'reality-check-subscribers.jsonl'),
    `${JSON.stringify(entry)}\n`,
    'utf8',
  );
}

async function sendOptionalNotification(params: {
  id: string;
  email: string;
  currentTicker: string | null;
  requestedTicker: string | null;
  requestType: string;
  receivedAt: string;
}): Promise<'resend' | 'logged_only'> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) return 'logged_only';

  const toEmail = process.env.FEEDBACK_TO_EMAIL?.trim() || DEFAULT_NOTIFY_RECIPIENT;
  const fromEmail = process.env.FEEDBACK_FROM_EMAIL?.trim() || 'PreMarketPrice <noreply@premarketprice.com>';

  const subject = `[Reality Check] ${params.requestType === 'ticker_request' ? `Ticker request: ${params.requestedTicker}` : `Valuation alert (${params.currentTicker ?? 'general'})`}`;
  const text = [
    `Reality Check Signup #${params.id}`,
    `Email: ${params.email}`,
    `Request Type: ${params.requestType}`,
    `Current Ticker: ${params.currentTicker ?? 'n/a'}`,
    `Requested Ticker: ${params.requestedTicker ?? 'none'}`,
    `Received At: ${params.receivedAt}`,
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        text,
      }),
    });
    return res.ok ? 'resend' : 'logged_only';
  } catch {
    return 'logged_only';
  }
}

export async function POST(req: NextRequest) {
  const ip = extractClientIp(req);
  const allowed = await redisRateLimit(`reality_check_subscribe:${ip}`, RATE_LIMIT_CONFIG);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many requests recently. Please try again in a few minutes.' },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const validation = validateSubscribePayload(body);
  if (validation.kind === 'honeypot') {
    return NextResponse.json({ ok: true, id: 'accepted', requestType: 'alert' });
  }
  if (validation.kind === 'error') {
    return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
  }

  const id = crypto.randomBytes(4).toString('hex').toUpperCase();
  const receivedAt = new Date().toISOString();
  const { email, requestedTicker, currentTicker, requestType } = validation.data;

  const deliveryChannel = await sendOptionalNotification({
    id,
    email,
    currentTicker,
    requestedTicker,
    requestType,
    receivedAt,
  });

  try {
    await appendSubscriberLog({
      id,
      receivedAt,
      email,
      currentTicker,
      requestedTicker,
      requestType,
      deliveryChannel,
      ipHash: crypto.createHash('sha256').update(ip).digest('hex').slice(0, 12),
    });
  } catch (err) {
    console.warn('[RealityCheckSubscribe] Failed to append JSONL log:', err);
    return NextResponse.json(
      { ok: false, error: 'Could not save your request right now. Please try again.' },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    id,
    requestType,
  });
}
