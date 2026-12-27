import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { redisRateLimit } from '@/lib/api/rateLimiter';
import {
  formatFeedbackEmail,
  stripHeaderControls,
  validateFeedbackPayload,
} from '@/lib/feedback/feedbackValidation';

export const runtime = 'nodejs';

// Server-only destination mailbox — NEVER exposed to client bundles or API responses.
const DEFAULT_FEEDBACK_RECIPIENT = 'info@verifa.sk';
const RATE_LIMIT_CONFIG = { maxRequests: 5, windowMs: 15 * 60 * 1000 };

function extractClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

async function appendDurableLog(entry: Record<string, unknown>): Promise<void> {
  try {
    const dir = path.join(process.cwd(), 'logs');
    await fs.mkdir(dir, { recursive: true });
    await fs.appendFile(
      path.join(dir, 'feedback-reports.jsonl'),
      `${JSON.stringify(entry)}\n`,
      'utf8',
    );
  } catch (err) {
    console.warn('[Feedback] Could not append durable JSONL log:', err);
  }
}

async function deliverFeedbackEmail(params: {
  to: string;
  from: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
}): Promise<'resend' | 'smtp' | 'sendmail' | 'logged_only'> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
        ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend API HTTP ${res.status}: ${detail.slice(0, 200)}`);
    }
    return 'resend';
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpHost) {
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
    await transporter.sendMail({
      from: params.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    });
    return 'smtp';
  }

  if (process.env.FEEDBACK_USE_SENDMAIL === 'true') {
    const transporter = nodemailer.createTransport({
      sendmail: true,
      newline: 'unix',
      path: '/usr/sbin/sendmail',
    });
    await transporter.sendMail({
      from: params.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    });
    return 'sendmail';
  }

  console.warn(
    '[Feedback] Neither RESEND_API_KEY nor SMTP_HOST is configured — report persisted to logs/feedback-reports.jsonl only.',
  );
  return 'logged_only';
}

export async function POST(req: NextRequest) {
  const ip = extractClientIp(req);
  const allowed = await redisRateLimit(`feedback:${ip}`, RATE_LIMIT_CONFIG);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many reports sent recently. Please try again in a few minutes.' },
      { status: 429 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const validation = validateFeedbackPayload(rawBody as Record<string, unknown>);
  if (validation.kind === 'honeypot') {
    // Silent 200 prevents bots from probing or retrying
    return NextResponse.json({ ok: true, id: 'accepted' });
  }
  if (validation.kind === 'error') {
    return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
  }

  const reportId = crypto.randomBytes(4).toString('hex').toUpperCase();
  const receivedAt = new Date().toISOString();
  const userAgent = req.headers.get('user-agent')
    ? stripHeaderControls(req.headers.get('user-agent')!).slice(0, 240)
    : null;

  const { data } = validation;
  const emailContent = formatFeedbackEmail(data, {
    reportId,
    userAgent,
    ip,
    receivedAt,
  });

  const toEmail = process.env.FEEDBACK_TO_EMAIL?.trim() || DEFAULT_FEEDBACK_RECIPIENT;
  const fromEmail =
    process.env.FEEDBACK_FROM_EMAIL?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    'PreMarketPrice Reports <noreply@premarketprice.com>';

  let deliveryChannel: string = 'logged_only';
  let deliveryError: string | null = null;
  try {
    deliveryChannel = await deliverFeedbackEmail({
      to: toEmail,
      from: fromEmail,
      replyTo: data.replyEmail,
      subject: emailContent.subject,
      text: emailContent.text,
      html: emailContent.html,
    });
  } catch (err) {
    deliveryError = err instanceof Error ? err.message : String(err);
    console.error(`[Feedback] Email delivery failed for report ${reportId}:`, deliveryError);
  }

  await appendDurableLog({
    reportId,
    receivedAt,
    deliveryChannel,
    deliveryError,
    ip,
    userAgent,
    ...data,
  });

  // Never expose recipient mailbox or internal mail transport errors to the client.
  return NextResponse.json({ ok: true, id: reportId });
}
