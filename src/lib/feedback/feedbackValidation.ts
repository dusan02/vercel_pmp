/**
 * Shared validation, sanitization, and formatting for the Report Issue /
 * Feedback endpoint. Pure module — safe to test without network or SMTP.
 */

export type FeedbackCategory = 'data_issue' | 'bug' | 'feature';

export const FEEDBACK_CATEGORIES: ReadonlyArray<{
  id: FeedbackCategory;
  label: string;
  emailTag: string;
}> = [
  { id: 'data_issue', label: 'Data / Metric issue', emailTag: 'DATA ISSUE' },
  { id: 'bug', label: 'UI / Bug', emailTag: 'BUG' },
  { id: 'feature', label: 'Feature idea', emailTag: 'FEATURE' },
];

export interface RawFeedbackPayload {
  category?: unknown;
  message?: unknown;
  replyEmail?: unknown;
  pageUrl?: unknown;
  ticker?: unknown;
  viewport?: unknown;
  /** Honeypot field — legitimate users never fill this. */
  website?: unknown;
  /** Client-side dwell time since modal opened (ms). */
  elapsedMs?: unknown;
}

export interface ValidatedFeedback {
  category: FeedbackCategory;
  message: string;
  replyEmail: string | null;
  pageUrl: string | null;
  ticker: string | null;
  viewport: string | null;
}

export type FeedbackValidationResult =
  | { kind: 'ok'; data: ValidatedFeedback }
  | { kind: 'honeypot' }
  | { kind: 'error'; error: string };

const VALID_CATEGORIES = new Set<FeedbackCategory>(['data_issue', 'bug', 'feature']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TICKER_RE = /^[A-Z0-9._-]{1,24}$/;

/** Strip CR/LF control characters to prevent email header injection. */
export function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function validateFeedbackPayload(raw: RawFeedbackPayload): FeedbackValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { kind: 'error', error: 'Invalid request body.' };
  }

  // Silent honeypot drop for bots
  if (typeof raw.website === 'string' && raw.website.trim().length > 0) {
    return { kind: 'honeypot' };
  }
  if (typeof raw.elapsedMs === 'number' && Number.isFinite(raw.elapsedMs) && raw.elapsedMs < 800) {
    return { kind: 'honeypot' };
  }

  const categoryRaw = typeof raw.category === 'string' ? raw.category.trim() : 'bug';
  const category: FeedbackCategory = VALID_CATEGORIES.has(categoryRaw as FeedbackCategory)
    ? (categoryRaw as FeedbackCategory)
    : 'bug';

  const message = typeof raw.message === 'string' ? raw.message.trim() : '';
  if (message.length < 10) {
    return { kind: 'error', error: 'Please describe the issue in at least 10 characters.' };
  }
  if (message.length > 2000) {
    return { kind: 'error', error: 'Description is too long (max 2,000 characters).' };
  }

  let replyEmail: string | null = null;
  if (typeof raw.replyEmail === 'string' && raw.replyEmail.trim().length > 0) {
    const cleaned = stripHeaderControls(raw.replyEmail);
    if (cleaned.length > 254 || !EMAIL_RE.test(cleaned)) {
      return { kind: 'error', error: 'Please enter a valid email address or leave it blank.' };
    }
    replyEmail = cleaned;
  }

  let pageUrl: string | null = null;
  if (typeof raw.pageUrl === 'string' && raw.pageUrl.trim().length > 0) {
    const cleaned = stripHeaderControls(raw.pageUrl).slice(0, 500);
    if (/^https?:\/\//i.test(cleaned) || cleaned.startsWith('/')) {
      pageUrl = cleaned;
    }
  }

  let ticker: string | null = null;
  if (typeof raw.ticker === 'string' && raw.ticker.trim().length > 0) {
    const upper = stripHeaderControls(raw.ticker).toUpperCase();
    if (TICKER_RE.test(upper)) {
      ticker = upper;
    }
  }

  const viewport =
    typeof raw.viewport === 'string' && raw.viewport.trim().length > 0
      ? stripHeaderControls(raw.viewport).slice(0, 64)
      : null;

  return {
    kind: 'ok',
    data: {
      category,
      message,
      replyEmail,
      pageUrl,
      ticker,
      viewport,
    },
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFeedbackEmail(
  data: ValidatedFeedback,
  meta: { reportId: string; userAgent: string | null; ip: string; receivedAt: string },
): { subject: string; text: string; html: string } {
  const catMeta =
    FEEDBACK_CATEGORIES.find((c) => c.id === data.category) ?? FEEDBACK_CATEGORIES[1]!;
  const tickerPart = data.ticker ? ` [${data.ticker}]` : '';
  const subject = stripHeaderControls(
    `[PMP ${catMeta.emailTag}]${tickerPart} User Report #${meta.reportId}`,
  );

  const textLines = [
    `PreMarketPrice User Report (${catMeta.label})`,
    `Report ID: ${meta.reportId}`,
    `Received:  ${meta.receivedAt}`,
    data.ticker ? `Ticker:    ${data.ticker}` : null,
    data.pageUrl ? `Page URL:  ${data.pageUrl}` : null,
    data.replyEmail ? `Reply-To:  ${data.replyEmail}` : 'Reply-To:  (anonymous)',
    data.viewport ? `Viewport:  ${data.viewport}` : null,
    meta.userAgent ? `Browser:   ${meta.userAgent}` : null,
    `IP:        ${meta.ip}`,
    '',
    '--- Message ---',
    data.message,
  ].filter((l): l is string => l !== null);

  const html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; max-width: 640px;">
  <h2 style="margin: 0 0 12px; font-size: 18px;">PreMarketPrice · ${escapeHtml(catMeta.label)}${data.ticker ? ` (${escapeHtml(data.ticker)})` : ''}</h2>
  <table style="border-collapse: collapse; font-size: 13px; margin-bottom: 16px; width: 100%;">
    <tr><td style="padding: 4px 8px 4px 0; color: #6b7280; width: 100px;">Report ID</td><td style="padding: 4px 0;"><code>${escapeHtml(meta.reportId)}</code></td></tr>
    <tr><td style="padding: 4px 8px 4px 0; color: #6b7280;">Received</td><td style="padding: 4px 0;">${escapeHtml(meta.receivedAt)}</td></tr>
    ${data.pageUrl ? `<tr><td style="padding: 4px 8px 4px 0; color: #6b7280;">Page URL</td><td style="padding: 4px 0;"><a href="${escapeHtml(data.pageUrl)}">${escapeHtml(data.pageUrl)}</a></td></tr>` : ''}
    <tr><td style="padding: 4px 8px 4px 0; color: #6b7280;">Reply-To</td><td style="padding: 4px 0;">${data.replyEmail ? escapeHtml(data.replyEmail) : '<em>Anonymous</em>'}</td></tr>
    ${data.viewport ? `<tr><td style="padding: 4px 8px 4px 0; color: #6b7280;">Viewport</td><td style="padding: 4px 0;">${escapeHtml(data.viewport)}</td></tr>` : ''}
    ${meta.userAgent ? `<tr><td style="padding: 4px 8px 4px 0; color: #6b7280;">Browser</td><td style="padding: 4px 0;">${escapeHtml(meta.userAgent)}</td></tr>` : ''}
  </table>
  <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px; white-space: pre-wrap; font-size: 14px; line-height: 1.5;">${escapeHtml(data.message)}</div>
</div>`.trim();

  return { subject, text: textLines.join('\n'), html };
}
