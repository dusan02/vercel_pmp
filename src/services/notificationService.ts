import nodemailer from 'nodemailer';
import webpush from 'web-push';
import { prisma } from '@/lib/db/prisma';

// Configure Web Push
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(
        'mailto:support@premarketprice.com',
        VAPID_PUBLIC_KEY,
        VAPID_PRIVATE_KEY
    );
}

// Configure Mailer — only when SMTP_HOST is explicitly provided so we never
// attempt to connect to localhost:587 (ECONNREFUSED log spam) when SMTP is disabled.
const SMTP_HOST = process.env.SMTP_HOST?.trim() || '';
const transporter = SMTP_HOST
    ? nodemailer.createTransport({
        host: SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_PORT === '465',
        auth: process.env.SMTP_USER
            ? {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            }
            : undefined,
    })
    : null;
let smtpDisabledLogged = false;
function isSmtpReady(): boolean {
    if (transporter) return true;
    if (!smtpDisabledLogged) {
        smtpDisabledLogged = true;
        console.warn('[E-mail] SMTP_HOST not configured — skipping email delivery.');
    }
    return false;
}

export class NotificationService {
    /**
     * Notify subscribers about a new Quality Breakout
     */
    static async notifyQualityBreakout(ticker: string, stats: { health: number, altmanZ: number }) {
        console.log(`[NotificationService] Processing breakout for ${ticker}...`);

        try {
            // 1. Fetch all active subscriptions
            const subscriptions = await (prisma as any).subscription.findMany();

            if (subscriptions.length === 0) {
                console.log('[NotificationService] No subscribers found.');
                return;
            }

            const title = `🚀 Quality Breakout: ${ticker}`;
            const message = `${ticker} just entered the Safe Zone! Altman Z: ${stats.altmanZ.toFixed(2)}, Health Score: ${stats.health}.`;

            // 2. Multi-channel delivery
            for (const sub of subscriptions) {
                // Send Push
                if (sub.endpoint) {
                    try {
                        await webpush.sendNotification({
                            endpoint: sub.endpoint,
                            keys: {
                                p256dh: sub.p256dh,
                                auth: sub.auth
                            }
                        }, JSON.stringify({
                            title,
                            body: message,
                            ticker,
                            url: `/` // Or deep link to analysis
                        }));
                        console.log(`[Push] Sent to ${sub.id}`);
                    } catch (pushErr) {
                        console.error(`[Push] Failed for ${sub.id}:`, pushErr);
                        // Optional: remove stale subscription
                    }
                }

                // Send E-mail
                if (sub.email && isSmtpReady() && transporter) {
                    try {
                        const unsubscribeUrl = `${process.env.NEXTAUTH_URL}/api/notifications/unsubscribe?email=${encodeURIComponent(sub.email)}`;

                        await transporter.sendMail({
                            from: process.env.NOTIFICATIONS_FROM,
                            to: sub.email,
                            subject: title,
                            headers: {
                                'List-Unsubscribe': `<${unsubscribeUrl}>`,
                                'Precedence': 'bulk'
                            },
                            html: `
                                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px; margin: 0 auto;">
                                    <h2 style="color: #2563eb; margin-top: 0;">🚀 Quality Breakout: ${ticker}</h2>
                                    <p style="color: #374151; font-size: 16px; line-height: 1.5;">
                                        ${message}
                                    </p>
                                    <div style="margin: 30px 0;">
                                        <a href="${process.env.NEXTAUTH_URL}/analysis/${ticker}" 
                                           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 14px;">
                                           View Deep Dive Analysis
                                        </a>
                                    </div>
                                    <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                                    <p style="color: #9ca3af; font-size: 12px; text-align: center;">
                                        You are receiving Quality Breakout alerts from PreMarketPrice.<br>
                                        <a href="${unsubscribeUrl}" style="color: #9ca3af; text-decoration: underline;">Unsubscribe</a>
                                    </p>
                                </div>
                            `
                        });
                        console.log(`[E-mail] Sent to ${sub.email}`);
                    } catch (mailErr) {
                        console.error(`[E-mail] Failed for ${sub.email}:`, mailErr);
                    }
                }
            }
        } catch (error) {
            console.error('[NotificationService] Critical error in rollout:', error);
        }
    }

    /**
     * Per-ticker move alert — sent only to endpoints that subscribed to this
     * symbol via SymbolAlert (no broadcast). Stale push endpoints (404/410)
     * are removed so the alert list self-heals.
     *
     * Returns delivery stats so the caller can distinguish "no subscribers"
     * from "total transient failure" — the latter must NOT be treated as
     * delivered (dedup claim gets released for a retry on the next tick).
     */
    static async notifyTrackedMove(
        symbol: string,
        move: { changePct: number; zScore: number | null; sigmaLabel: string; reason?: string | null },
    ): Promise<{ subscribers: number; sent: number; failed: number }> {
        try {
            const alerts = await (prisma as any).symbolAlert.findMany({ where: { symbol } });
            if (alerts.length === 0) return { subscribers: 0, sent: 0, failed: 0 };

            const sign = move.changePct >= 0 ? '+' : '';
            const title = `${symbol} ${sign}${move.changePct.toFixed(1)}% — ${move.sigmaLabel} move`;
            const sigmaSuffix = move.zScore != null ? ` (σ ${move.zScore.toFixed(1)})` : '';
            const body = move.reason ? `${move.reason}${sigmaSuffix}` : `Unusual move detected${sigmaSuffix}`;

            let sent = 0;
            let failed = 0;
            for (const alert of alerts) {
                try {
                    await webpush.sendNotification(
                        { endpoint: alert.endpoint, keys: { p256dh: alert.p256dh, auth: alert.auth } },
                        JSON.stringify({ title, body, url: `/premarket/${symbol}?src=alert` }),
                    );
                    sent++;
                    console.log(`[Push] Tracked-move alert sent for ${symbol} to ${alert.id}`);
                } catch (pushErr: any) {
                    failed++;
                    if (pushErr?.statusCode === 404 || pushErr?.statusCode === 410) {
                        await (prisma as any).symbolAlert.delete({ where: { id: alert.id } }).catch(() => {});
                    } else {
                        console.error(`[Push] Tracked-move failed for ${alert.id}:`, pushErr?.statusCode ?? pushErr);
                    }
                }
            }
            return { subscribers: alerts.length, sent, failed };
        } catch (error) {
            console.error('[NotificationService] notifyTrackedMove failed:', error);
            return { subscribers: -1, sent: 0, failed: 0 };
        }
    }

    /**
     * Daily premarket movers digest — top gainers/losers pushed to all
     * subscribers (web push + email when SMTP is configured).
     */
    static async notifyMoversDigest(
        dateLabel: string,
        movers: { symbol: string; name?: string | null; changePct: number }[],
    ) {
        if (movers.length === 0) {
            console.log('[NotificationService] Digest skipped — no movers data.');
            return;
        }

        try {
            const subscriptions = await (prisma as any).subscription.findMany();
            if (subscriptions.length === 0) {
                console.log('[NotificationService] No subscribers found.');
                return;
            }

            const top = movers.slice(0, 5);
            const title = `📊 Premarket Movers — ${dateLabel}`;
            const body = top
                .map((m) => `$${m.symbol} ${m.changePct >= 0 ? '+' : ''}${m.changePct.toFixed(1)}%`)
                .join('  ·  ');
            const base = process.env.NEXTAUTH_URL || 'https://premarketprice.com';

            for (const sub of subscriptions) {
                if (sub.endpoint) {
                    try {
                        await webpush.sendNotification(
                            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                            JSON.stringify({ title, body, url: '/premarket-movers?src=digest' }),
                        );
                        console.log(`[Push] Digest sent to ${sub.id}`);
                    } catch (pushErr: any) {
                        console.error(`[Push] Failed for ${sub.id}:`, pushErr?.statusCode ?? pushErr);
                        // 404/410 = subscription expired — remove it
                        if (pushErr?.statusCode === 404 || pushErr?.statusCode === 410) {
                            await (prisma as any).subscription.delete({ where: { id: sub.id } }).catch(() => {});
                        }
                    }
                }

                if (sub.email && isSmtpReady() && transporter) {
                    try {
                        const rows = top
                            .map(
                                (m) => `<tr>
                                    <td style="padding:6px 12px;font-weight:bold;">${m.symbol}</td>
                                    <td style="padding:6px 12px;color:#6b7280;">${m.name ?? ''}</td>
                                    <td style="padding:6px 12px;font-weight:bold;color:${m.changePct >= 0 ? '#059669' : '#e11d48'};">${m.changePct >= 0 ? '+' : ''}${m.changePct.toFixed(2)}%</td>
                                </tr>`,
                            )
                            .join('');
                        const unsubscribeUrl = `${base}/api/notifications/unsubscribe?email=${encodeURIComponent(sub.email)}`;

                        await transporter.sendMail({
                            from: process.env.NOTIFICATIONS_FROM,
                            to: sub.email,
                            subject: title,
                            headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'Precedence': 'bulk' },
                            html: `
                                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px; margin: 0 auto;">
                                    <h2 style="color: #2563eb; margin-top: 0;">📊 Premarket Movers — ${dateLabel}</h2>
                                    <table style="border-collapse: collapse; width: 100%; font-size: 14px;">${rows}</table>
                                    <div style="margin: 24px 0;">
                                        <a href="${base}/premarket-movers"
                                           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 14px;">
                                           View all movers →
                                        </a>
                                    </div>
                                    <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                                    <p style="color: #9ca3af; font-size: 12px; text-align: center;">
                                        You are receiving the daily premarket digest from PreMarketPrice.<br>
                                        <a href="${unsubscribeUrl}" style="color: #9ca3af; text-decoration: underline;">Unsubscribe</a>
                                    </p>
                                </div>`,
                        });
                        console.log(`[E-mail] Digest sent to ${sub.email}`);
                    } catch (mailErr) {
                        console.error(`[E-mail] Failed for ${sub.email}:`, mailErr);
                    }
                }
            }
        } catch (error) {
            console.error('[NotificationService] Critical error in digest:', error);
        }
    }
}
