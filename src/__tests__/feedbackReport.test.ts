import fs from 'node:fs';
import path from 'node:path';
import {
  formatFeedbackEmail,
  stripHeaderControls,
  validateFeedbackPayload,
} from '@/lib/feedback/feedbackValidation';

describe('Report Issue / Feedback — Validation, Privacy & Formatting', () => {
  it('validates a legitimate data-issue report with optional replyEmail and ticker', () => {
    const res = validateFeedbackPayload({
      category: 'data_issue',
      message: 'Book value per share on BRK.B looks outdated after Q2 filing.',
      replyEmail: 'investor@example.com',
      pageUrl: 'https://premarketprice.com/analysis/BRK.B',
      ticker: 'brk.b',
      viewport: '1440x900',
      website: '',
      elapsedMs: 4200,
    });
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.data.category).toBe('data_issue');
      expect(res.data.ticker).toBe('BRK.B');
      expect(res.data.replyEmail).toBe('investor@example.com');
      expect(res.data.pageUrl).toBe('https://premarketprice.com/analysis/BRK.B');
    }
  });

  it('rejects too-short messages and invalid reply emails', () => {
    expect(validateFeedbackPayload({ message: 'short', elapsedMs: 3000 })).toEqual({
      kind: 'error',
      error: expect.stringMatching(/at least 10 characters/),
    });

    expect(
      validateFeedbackPayload({
        message: 'Valid bug report description here.',
        replyEmail: 'not-an-email',
        elapsedMs: 3000,
      }),
    ).toEqual({
      kind: 'error',
      error: expect.stringMatching(/valid email/i),
    });
  });

  it('silently catches spam bots via honeypot field or sub-800ms submission dwell', () => {
    expect(
      validateFeedbackPayload({
        message: 'Spam payload with enough chars',
        website: 'https://spam.example',
        elapsedMs: 5000,
      }),
    ).toEqual({ kind: 'honeypot' });

    expect(
      validateFeedbackPayload({
        message: 'Instant bot submission payload',
        website: '',
        elapsedMs: 120,
      }),
    ).toEqual({ kind: 'honeypot' });
  });

  it('strips CR/LF header injection attempts and escapes HTML in email body', () => {
    expect(stripHeaderControls('test\r\nBcc: attacker@evil.com')).toBe(
      'test Bcc: attacker@evil.com',
    );
    const formatted = formatFeedbackEmail(
      {
        category: 'bug',
        message: 'Chart <script>alert(1)</script> broke on mobile.',
        replyEmail: 'user@example.com',
        pageUrl: 'https://premarketprice.com/analysis/META',
        ticker: 'META',
        viewport: '390x844',
      },
      {
        reportId: 'AB12CD34',
        userAgent: 'Mozilla/5.0',
        ip: '127.0.0.1',
        receivedAt: '2026-12-27T23:55:00.000Z',
      },
    );
    expect(formatted.subject).toBe('[PMP BUG] [META] User Report #AB12CD34');
    expect(formatted.html).not.toContain('<script>');
    expect(formatted.html).toContain('&lt;script&gt;');
    expect(formatted.text).toContain('META');
  });

  it('NEVER exposes the internal recipient email (info@verifa.sk) in client components', () => {
    const clientFiles = [
      'src/components/ReportIssueButton.tsx',
      'src/components/layout/Footer.tsx',
      'src/lib/feedback/feedbackValidation.ts',
    ];
    for (const rel of clientFiles) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(src.toLowerCase()).not.toContain('verifa.sk');
    }
    // Verify it IS configured server-side in the API route
    const apiSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/api/feedback/route.ts'),
      'utf8',
    );
    expect(apiSrc).toContain('info@verifa.sk');
  });
});
