/**
 * GA4 Event Helpers for `/reality-check/[ticker]`.
 *
 * CRITICAL GUARD: NEVER send a parameter named `source` to GA4 — GA4 treats
 * `source` as a reserved session attribution parameter and overwrites traffic
 * attribution to `(not set)` / Unassigned. Always use `origin_feature` / `ui_section`.
 */

import { event as sendGaEvent } from '@/lib/ga';

export type RealityCheckPresetType = 'bear' | 'base' | 'bull' | 'custom';
export type RealityCheckExportAction = 'download_png' | 'copy_png';
export type RealityCheckRequestType = 'alert' | 'ticker_request' | 'both';

function emitSafeGaEvent(name: string, rawParams: Record<string, string | number | boolean>): void {
  // Defensive runtime strip so reserved GA4 session params can never be emitted.
  const sanitized: Record<string, string | number | boolean> = {};
  for (const [key, val] of Object.entries(rawParams)) {
    if (key === 'source' || key === 'medium' || key === 'campaign') continue;
    sanitized[key] = val;
  }
  sendGaEvent(name, sanitized);
}

export function trackRealityCheckScenarioChange(params: {
  ticker: string;
  presetType: RealityCheckPresetType;
}): void {
  emitSafeGaEvent('reality_check_scenario_change', {
    ticker: params.ticker.toUpperCase(),
    preset_type: params.presetType,
    origin_feature: 'reality_check',
    ui_section: 'sandbox',
  });
}

export function trackRealityCheckChartExport(params: {
  ticker: string;
  exportAction: RealityCheckExportAction;
}): void {
  emitSafeGaEvent('reality_check_chart_export', {
    ticker: params.ticker.toUpperCase(),
    export_action: params.exportAction,
    origin_feature: 'reality_check',
    ui_section: 'share_card',
  });
}

export function trackRealityCheckEmailSubmit(params: {
  ticker: string;
  requestType: RealityCheckRequestType;
}): void {
  emitSafeGaEvent('reality_check_email_submit', {
    ticker: params.ticker.toUpperCase(),
    request_type: params.requestType,
    origin_feature: 'reality_check',
    ui_section: 'email_capture',
  });
}
