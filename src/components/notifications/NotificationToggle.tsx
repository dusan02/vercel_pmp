'use client';

import React, { useState, useEffect } from 'react';
import { Bell, BellOff, Mail, ShieldCheck } from 'lucide-react';
import { event } from '@/lib/ga';

export function NotificationToggle({
    symbol,
    title = 'Quality Alerts',
    subtitle = 'Never miss a Safe Zone breakout.',
    compact = false,
}: {
    /** When set, this toggle manages a per-ticker move alert (SymbolAlert)
     *  instead of the broadcast digest/breakout subscription. */
    symbol?: string;
    title?: string;
    subtitle?: string;
    /** Compact inline pill variant for page header rows. */
    compact?: boolean;
}) {
    const [isSubscribed, setIsSubscribed] = useState(false);
    const [loading, setLoading] = useState(false);
    const [email, setEmail] = useState('');
    const [showEmailInput, setShowEmailInput] = useState(false);

    useEffect(() => {
        // Check current subscription status — register the SW first so this
        // works on pages that never mount the PWA hook (e.g. /premarket-movers).
        const h = window.location.hostname;
        const isDevHost = h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
        if ('serviceWorker' in navigator && 'PushManager' in window && !isDevHost) {
            navigator.serviceWorker.register('/sw.js').then(registration => {
                registration.pushManager.getSubscription().then(async subscription => {
                    if (!subscription) {
                        setIsSubscribed(false);
                        return;
                    }
                    if (!symbol) {
                        setIsSubscribed(true);
                        return;
                    }
                    // Per-symbol state — ask the backend which symbols this
                    // endpoint watches (endpoint identity = push endpoint).
                    try {
                        const res = await fetch(
                            `/api/notifications/subscribe?endpoint=${encodeURIComponent(subscription.endpoint)}`
                        );
                        if (res.ok) {
                            const data = await res.json();
                            setIsSubscribed(
                                Array.isArray(data.symbols) && data.symbols.includes(symbol.toUpperCase())
                            );
                        }
                    } catch { }
                });
            }).catch(() => {});
        }
    }, [symbol]);

    const urlBase64ToUint8Array = (base64String: string) => {
        const padding = '='.repeat((4 - base64String.length % 4) % 4);
        const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    };

    const subscribe = async () => {
        setLoading(true);
        try {
            const registration = await navigator.serviceWorker.ready;

            // VAPID public key is public by design — supplied via NEXT_PUBLIC env var
            const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
            if (!VAPID_PUBLIC_KEY) {
                alert('Push notifications are not configured on the server.');
                return;
            }

            const subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
            });

            // Save to backend
            const res = await fetch('/api/notifications/subscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    subscription: subscription.toJSON(),
                    email: email || null,
                    symbol: symbol || null
                })
            });

            if (res.ok) {
                setIsSubscribed(true);
                setShowEmailInput(false);
                event('subscribe_alert', { symbol: symbol ? symbol.toUpperCase() : 'digest' });
            }
        } catch (error) {
            console.error('Failed to subscribe:', error);
            alert('Push notification permission denied or failed.');
        } finally {
            setLoading(false);
        }
    };

    const unsubscribe = async () => {
        setLoading(true);
        try {
            const registration = await navigator.serviceWorker.ready;
            const subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                setIsSubscribed(false);
                return;
            }

            if (symbol) {
                // Per-symbol unsubscribe — remove only this SymbolAlert row.
                // The browser push subscription stays alive for other symbols.
                await fetch(
                    `/api/notifications/subscribe?endpoint=${encodeURIComponent(subscription.endpoint)}&symbol=${encodeURIComponent(symbol)}`,
                    { method: 'DELETE' }
                );
                setIsSubscribed(false);
                event('unsubscribe_alert', { symbol: symbol.toUpperCase() });
            } else {
                // Full opt-out — broadcast + all symbol alerts + browser push.
                await fetch(`/api/notifications/subscribe?endpoint=${encodeURIComponent(subscription.endpoint)}`, {
                    method: 'DELETE'
                });
                await subscription.unsubscribe();
                setIsSubscribed(false);
                event('unsubscribe_alert', { symbol: 'digest' });
            }
        } catch (error) {
            console.error('Failed to unsubscribe:', error);
        } finally {
            setLoading(false);
        }
    };

    if (compact) {
        return (
            <button
                type="button"
                onClick={() => isSubscribed ? unsubscribe() : subscribe()}
                disabled={loading}
                title={isSubscribed ? `${title} active — click to unsubscribe` : subtitle}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    isSubscribed
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-300'
                }`}
            >
                {loading ? (
                    <span className="w-3.5 h-3.5 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                ) : isSubscribed ? (
                    <>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                        <span>Alerts On</span>
                        <Bell className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    </>
                ) : (
                    <>
                        <Bell className="w-3.5 h-3.5" />
                        <span>8:00 AM Alert</span>
                    </>
                )}
            </button>
        );
    }

    return (
        <div className="flex flex-col gap-2 p-4 bg-blue-50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-800/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" />
                    <div className="min-w-0">
                        <div className="text-sm font-bold text-blue-900 dark:text-blue-100">{title}</div>
                        <div className="text-[11px] text-blue-700/80 dark:text-blue-300/80">{subtitle}</div>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {!isSubscribed && !symbol && !showEmailInput && (
                        <button
                            type="button"
                            onClick={() => setShowEmailInput(true)}
                            className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline px-1.5 py-1 whitespace-nowrap shrink-0"
                        >
                            + Email
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => isSubscribed ? unsubscribe() : subscribe()}
                        disabled={loading}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${isSubscribed
                            ? 'bg-white text-blue-600 shadow-sm border border-blue-100'
                            : 'bg-blue-600 text-white hover:bg-blue-700 shadow-md'
                            }`}
                    >
                        {loading ? (
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        ) : isSubscribed ? (
                            <>
                                <BellOff className="w-3 h-3" />
                                Unsubscribe
                            </>
                        ) : (
                            <>
                                <Bell className="w-3 h-3" />
                                Get Alerts
                            </>
                        )}
                    </button>
                </div>
            </div>

            {showEmailInput && !isSubscribed && (
                <div className="mt-2 flex flex-col gap-2 animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400" />
                        <input
                            id={`notify-email-${symbol || 'digest'}`}
                            name="email"
                            type="email"
                            aria-label="Email address for alerts (optional)"
                            placeholder="Email (optional)"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full bg-white dark:bg-gray-900 border border-blue-100 dark:border-blue-800 rounded-lg pl-8 pr-3 py-2 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>
                    <button
                        onClick={subscribe}
                        className="w-full bg-blue-600 text-white py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-blue-700 transition-colors"
                    >
                        {symbol ? 'Activate Move Alerts' : 'Activate Multi-Channel Alerts'}
                    </button>
                </div>
            )}
        </div>
    );
}
