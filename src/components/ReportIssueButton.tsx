'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bug, CheckCircle2, Loader2, X } from 'lucide-react';
import {
  FEEDBACK_CATEGORIES,
  type FeedbackCategory,
} from '@/lib/feedback/feedbackValidation';

export const OPEN_FEEDBACK_EVENT = 'pmp:open-feedback';

export function openFeedbackModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_FEEDBACK_EVENT));
  }
}

function detectContextFromPath(pathname: string | null): {
  ticker: string | null;
  defaultCategory: FeedbackCategory;
} {
  if (!pathname) return { ticker: null, defaultCategory: 'bug' };
  const analysisMatch = pathname.match(/^\/analysis\/([^/?#]+)/i);
  if (analysisMatch?.[1]) {
    return {
      ticker: decodeURIComponent(analysisMatch[1]).toUpperCase(),
      defaultCategory: 'data_issue',
    };
  }
  const compareMatch = pathname.match(/^\/compare\/([^/?#]+)/i);
  if (compareMatch?.[1]) {
    return {
      ticker: decodeURIComponent(compareMatch[1]).toUpperCase(),
      defaultCategory: 'data_issue',
    };
  }
  if (pathname.startsWith('/screener') || pathname.startsWith('/earnings')) {
    return { ticker: null, defaultCategory: 'data_issue' };
  }
  return { ticker: null, defaultCategory: 'bug' };
}

export default function ReportIssueButton() {
  const pathname = usePathname();
  const isEmbedPage = pathname?.startsWith('/embed/') ?? false;
  const { ticker, defaultCategory } = useMemo(
    () => detectContextFromPath(pathname),
    [pathname],
  );

  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<FeedbackCategory>(defaultCategory);
  const [message, setMessage] = useState('');
  const [replyEmail, setReplyEmail] = useState('');
  const [website, setWebsite] = useState(''); // hidden honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const openedAtRef = useRef<number>(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleOpen = useCallback(() => {
    setCategory(defaultCategory);
    setError(null);
    setSubmittedId(null);
    openedAtRef.current = Date.now();
    setOpen(true);
  }, [defaultCategory]);

  const handleClose = useCallback(() => {
    if (submitting) return;
    setOpen(false);
    setError(null);
  }, [submitting]);

  useEffect(() => {
    const onOpenEvent = () => handleOpen();
    window.addEventListener(OPEN_FEEDBACK_EVENT, onOpenEvent);
    return () => window.removeEventListener(OPEN_FEEDBACK_EVENT, onOpenEvent);
  }, [handleOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => textareaRef.current?.focus(), 40);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open, handleClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 10) {
      setError('Please describe the issue in at least 10 characters.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message: trimmed,
          replyEmail: replyEmail.trim() || undefined,
          pageUrl: typeof window !== 'undefined' ? window.location.href : pathname ?? undefined,
          ticker: ticker ?? undefined,
          viewport:
            typeof window !== 'undefined'
              ? `${window.innerWidth}x${window.innerHeight}`
              : undefined,
          website,
          elapsedMs: Date.now() - openedAtRef.current,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not send report. Please try again.');
        return;
      }
      setSubmittedId(json.id || 'SENT');
      setMessage('');
      setReplyEmail('');
    } catch {
      setError('Network error while sending report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isEmbedPage) return null;

  return (
    <>
      {/* Subtle desktop floating pill (bottom-left so it never collides with ScrollToTopButton or mobile bottom nav).
          Mobile users open the same modal from the Footer "Report a bug / data issue" button. */}
      <button
        type="button"
        onClick={handleOpen}
        aria-label="Report a bug or data issue"
        className="hidden md:inline-flex fixed bottom-4 left-5 z-40 items-center gap-1.5 rounded-full border border-gray-200/90 dark:border-gray-700/80 bg-white/90 dark:bg-gray-900/90 backdrop-blur-sm px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 shadow-sm hover:border-gray-300 dark:hover:border-gray-600 hover:text-gray-900 dark:hover:text-white hover:shadow transition-all cursor-pointer"
      >
        <Bug className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" aria-hidden="true" />
        <span>Report issue</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pmp-report-issue-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
              <div className="flex items-center gap-2">
                <Bug className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h2
                  id="pmp-report-issue-title"
                  className="text-sm font-semibold text-gray-900 dark:text-white"
                >
                  Report a bug or data issue
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close report dialog"
                className="rounded-lg p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submittedId ? (
              <div className="px-5 py-8 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                  Thanks — report received
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-5">
                  Our team has received your report (ref #{submittedId}) and will review it shortly.
                </p>
                <button
                  type="button"
                  onClick={handleClose}
                  className="inline-flex items-center justify-center rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">
                    Type
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FEEDBACK_CATEGORIES.map((cat) => {
                      const active = category === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategory(cat.id)}
                          className={[
                            'rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                            active
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800',
                          ].join(' ')}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="pmp-feedback-message"
                      className="text-xs font-medium text-gray-600 dark:text-gray-400"
                    >
                      What happened?
                    </label>
                    <span className="text-[11px] text-gray-400 tabular-nums">
                      {message.length}/2000
                    </span>
                  </div>
                  <textarea
                    ref={textareaRef}
                    id="pmp-feedback-message"
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={
                      category === 'data_issue'
                        ? 'Which metric or ticker looks wrong? E.g. "P/E or Book Value on BRK.B shows..."'
                        : 'Describe what went wrong or what we can improve...'
                    }
                    className="w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-y"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pmp-feedback-email"
                    className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5"
                  >
                    Your email <span className="font-normal text-gray-400">(optional — only if you want a reply)</span>
                  </label>
                  <input
                    id="pmp-feedback-email"
                    type="email"
                    value={replyEmail}
                    onChange={(e) => setReplyEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                {/* Hidden anti-spam honeypot */}
                <input
                  type="text"
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                />

                <p className="text-[11px] text-gray-400 dark:text-gray-500">
                  Current page URL{ticker ? ` (${ticker})` : ''} is included automatically to help us reproduce the issue faster.
                </p>

                {error && (
                  <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                    {error}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={submitting}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || message.trim().length < 10}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{submitting ? 'Sending...' : 'Send report'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
