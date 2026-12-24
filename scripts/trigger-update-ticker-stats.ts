/**
 * Trigger update-ticker-stats cron locally (VPS single source of truth)
 * Run: npx tsx scripts/trigger-update-ticker-stats.ts
 *
 * Uses Node http/https directly instead of undici fetch so long-running
 * multi-hundred-ticker stat recomputations never fail with UND_ERR_HEADERS_TIMEOUT (300s).
 */
import http from 'node:http';
import https from 'node:https';
import { loadEnvFromFiles } from './_utils/loadEnv';

loadEnvFromFiles();

const REQUEST_TIMEOUT_MS = 25 * 60 * 1000; // 25 minutes

function postLongRunning(urlStr: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const mod = parsed.protocol === 'https:' ? https : http;
    const req = mod.request(
      parsed,
      {
        method: 'POST',
        headers,
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${REQUEST_TIMEOUT_MS}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  const cronSecretKey = process.env.CRON_SECRET_KEY || process.env.CRON_SECRET;
  const baseUrl =
    process.env.BASE_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'http://127.0.0.1:3001';

  if (!cronSecretKey) {
    console.error('❌ CRON_SECRET_KEY/CRON_SECRET not configured');
    process.exit(1);
  }

  const url = `${baseUrl}/api/cron/update-ticker-stats`;
  console.log('🚀 Triggering update-ticker-stats...');
  console.log(`📍 URL: ${url}`);

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 15; attempt++) {
    try {
      const { status, body } = await postLongRunning(url, {
        'Authorization': `Bearer ${cronSecretKey}`,
        'Content-Type': 'application/json',
      });
      if (status < 200 || status >= 300) {
        console.error(`❌ Error: HTTP ${status}`);
        console.error(body);
        process.exit(1);
      }
      const json = JSON.parse(body);
      console.log('✅ update-ticker-stats completed');
      console.log(JSON.stringify(json, null, 2));
      return;
    } catch (e: any) {
      lastErr = e;
      if (e?.code === 'ECONNREFUSED' && attempt < 15) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

main().catch((e) => {
  console.error('❌ trigger-update-ticker-stats failed:', e);
  process.exit(1);
});
