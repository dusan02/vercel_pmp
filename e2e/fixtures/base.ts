import { test as base, expect } from '@playwright/test';

export interface RuntimeErrorCollectors {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
}

/**
 * Shared E2E fixture for PreMarketPrice.
 * Automatically fails any browser test that triggers:
 *  - uncaught pageerror exceptions
 *  - console.error messages
 *  - 5xx HTTP responses on same-origin or /api/* requests
 */
export const test = base.extend<{ runtimeGuard: RuntimeErrorCollectors }>({
  runtimeGuard: [
    async ({ page, baseURL }, use) => {
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      const serverErrors: string[] = [];

      const origin = baseURL ? new URL(baseURL).origin : 'http://localhost:3000';

      page.on('pageerror', (err) => {
        pageErrors.push(`${err.name}: ${err.message}`);
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          // Ignore browser-emitted generic network-error duplicates already tracked via response >= 500
          if (!text.startsWith('Failed to load resource: the server responded with a status of 5')) {
            consoleErrors.push(text);
          }
        }
      });

      page.on('response', (res) => {
        const status = res.status();
        const url = res.url();
        if (status >= 500 && (url.startsWith(origin) || url.includes('/api/'))) {
          serverErrors.push(`${status} ${res.request().method()} ${url}`);
        }
      });

      await use({ pageErrors, consoleErrors, serverErrors });

      expect(pageErrors, `Unexpected uncaught pageerror(s):\n${pageErrors.join('\n')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx API/page response(s):\n${serverErrors.join('\n')}`).toEqual([]);
      expect(consoleErrors, `Unexpected console.error(s):\n${consoleErrors.join('\n')}`).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
