import { z } from 'zod';
import type { RealityCheckRequestType } from './analytics';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TICKER_RE = /^[A-Z0-9.-]{1,10}$/;

const subscribeSchema = z.object({
  email: z.string().trim().min(5).max(180).refine((v) => EMAIL_RE.test(v), {
    message: 'Please enter a valid email address.',
  }),
  requestedTicker: z
    .string()
    .trim()
    .max(12)
    .optional()
    .transform((v) => (v ? v.toUpperCase().replace(/^\$/, '') : undefined)),
  currentTicker: z
    .string()
    .trim()
    .max(12)
    .optional()
    .transform((v) => (v ? v.toUpperCase().replace(/^\$/, '') : undefined)),
  website: z.string().optional(), // honeypot
});

export interface ValidatedSubscribePayload {
  email: string;
  requestedTicker: string | null;
  currentTicker: string | null;
  requestType: RealityCheckRequestType;
}

export type SubscribeValidationResult =
  | { kind: 'ok'; data: ValidatedSubscribePayload }
  | { kind: 'honeypot' }
  | { kind: 'error'; error: string };

export function validateSubscribePayload(body: unknown): SubscribeValidationResult {
  if (!body || typeof body !== 'object') {
    return { kind: 'error', error: 'Invalid request body.' };
  }

  const raw = body as Record<string, unknown>;
  if (typeof raw.website === 'string' && raw.website.trim().length > 0) {
    return { kind: 'honeypot' };
  }

  const parsed = subscribeSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? 'Please enter a valid email address.';
    return { kind: 'error', error: first };
  }

  const { email, requestedTicker, currentTicker } = parsed.data;
  if (requestedTicker && !TICKER_RE.test(requestedTicker)) {
    return {
      kind: 'error',
      error: 'Ticker symbol may only contain letters, digits, dots, or hyphens (up to 10 chars).',
    };
  }

  const requestType: RealityCheckRequestType =
    requestedTicker && currentTicker && requestedTicker !== currentTicker
      ? 'both'
      : requestedTicker
        ? 'ticker_request'
        : 'alert';

  return {
    kind: 'ok',
    data: {
      email: email.toLowerCase(),
      requestedTicker: requestedTicker ?? null,
      currentTicker: currentTicker && TICKER_RE.test(currentTicker) ? currentTicker : null,
      requestType,
    },
  };
}
