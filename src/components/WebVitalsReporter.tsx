'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { useMemo } from 'react';
import { safeGetItem, safeSetItem } from '@/lib/utils/safeStorage';

type NextWebVitalMetric = {
  id: string;
  name: string;
  label: string;
  value: number;
  startTime?: number;
  delta?: number;
  rating?: 'good' | 'needs-improvement' | 'poor';
  navigationType?: string;
};

function getOrCreateSessionId(): string {
  try {
    const key = 'pmp_rum_session_id';
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const id = (globalThis.crypto && 'randomUUID' in globalThis.crypto)
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return 'unknown';
  }
}

function shouldSample(): boolean {
  const key = 'pmp_rum_sample_v1';
  const existing = safeGetItem(key);
  if (existing === '1') return true;
  if (existing === '0') return false;
  // Default: 10% sample (persisted); falls back to 2% if storage unavailable
  const sampled = Math.random() < 0.1;
  const saved = safeSetItem(key, sampled ? '1' : '0');
  return saved ? sampled : Math.random() < 0.02;
}

async function sendVitals(payload: unknown) {
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon('/api/performance', blob);
      return;
    }
    await fetch('/api/performance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // ignore
  }
}

const reportedMetricKeys = new Set<string>();

/**
 * WebVitalsReporter
 * Lightweight RUM for Core Web Vitals (INP/LCP/CLS/FCP/TTFB) via Next's `useReportWebVitals`.
 * Sends metrics to `/api/performance` using sendBeacon where possible.
 * Skips standalone `/embed/` widgets and deduplicates repeated reports per metric ID.
 */
export function WebVitalsReporter() {
  const sampled = useMemo(() => shouldSample(), []);

  useReportWebVitals((metric: NextWebVitalMetric) => {
    if (!sampled) return;
    const currentPath = typeof location !== 'undefined' ? location.pathname : '';
    if (currentPath.startsWith('/embed/')) return;

    const dedupeKey = `${currentPath}:${metric.name}:${metric.id}`;
    if (reportedMetricKeys.has(dedupeKey)) return;
    reportedMetricKeys.add(dedupeKey);

    const sessionId = getOrCreateSessionId();

    void sendVitals({
      sessionId,
      metrics: [
        {
          id: metric.id,
          name: metric.name,
          label: metric.label,
          value: metric.value,
          startTime: metric.startTime,
          delta: metric.delta,
          rating: metric.rating,
          // The server will populate UA + referer; include path for convenience too.
          path: currentPath || undefined,
        },
      ],
    });
  });

  return null;
}

