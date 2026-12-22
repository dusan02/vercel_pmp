'use client';

import React, { useEffect, useRef } from 'react';
import { event as gaEvent } from '@/lib/ga';

interface ChartSectionProps {
    iconBgClass: string;
    icon: React.ReactNode;
    title: string;
    subtitle: string;
    children: React.ReactNode;
    emptyMessage?: string;
    hasData?: boolean;
    /** Heading level — h3 inside the AnalysisTab grid, h2 for top-level sections */
    as?: 'h2' | 'h3';
    /** Edge-to-edge card on mobile — the plot claims the full viewport width
     *  instead of sitting inside px-4 page + p-4 card gutters (~25% width). */
    bleed?: boolean;
    /** Tighter padding & header spacing for above-the-fold primary charts. */
    compact?: boolean;
}

export function ChartSection({
    iconBgClass,
    icon,
    title,
    subtitle,
    children,
    emptyMessage,
    hasData = true,
    as: H = 'h3',
    bleed = false,
    compact = false,
}: ChartSectionProps) {
    const rootRef = useRef<HTMLDivElement>(null);

    // "Was this section actually seen" — fires once per mount when ≥40% of the
    // card stays in view for 700ms (a quick scroll-past doesn't count).
    useEffect(() => {
        const el = rootRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let fired = false;
        const io = new IntersectionObserver(([e]) => {
            if (fired || !e) return;
            if (e.isIntersecting && e.intersectionRatio >= 0.4) {
                timer = setTimeout(() => {
                    fired = true;
                    gaEvent('section_view', { section: title });
                    io.disconnect();
                }, 700);
            } else if (timer) {
                clearTimeout(timer);
                timer = null;
            }
        }, { threshold: [0.4] });
        io.observe(el);
        return () => { io.disconnect(); if (timer) clearTimeout(timer); };
    }, [title]);

    return (
        <div ref={rootRef} className={`bg-white dark:bg-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)] border border-gray-200/80 dark:border-gray-800 overflow-visible h-full flex flex-col min-w-0 ${
            bleed
                ? '-mx-4 rounded-none border-x-0 p-3 sm:mx-0 sm:rounded-xl sm:border-x sm:p-6'
                : compact
                    ? 'rounded-xl p-3.5 sm:p-4'
                    : 'rounded-xl p-4 sm:p-6'
        }`}>
            <div className={`flex items-center gap-2.5 sm:gap-3 ${compact ? 'mb-2.5 sm:mb-3' : 'mb-4 sm:mb-6'}`}>
                <div className={`p-1.5 sm:p-2 rounded-lg flex-shrink-0 ${iconBgClass}`}>
                    {icon}
                </div>
                <div className="min-w-0">
                    <H className={`${compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} font-bold text-gray-900 dark:text-white leading-snug`}>{title}</H>
                    <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 sm:truncate leading-snug" title={subtitle}>{subtitle}</p>
                </div>
            </div>
            {hasData ? <div className="flex-1 min-h-0 min-w-0">{children}</div> : (
                <div className="text-sm text-gray-500 dark:text-gray-500 italic py-8 text-center">
                    {emptyMessage ?? 'No data available. Click Refresh Analysis to fetch data.'}
                </div>
            )}
        </div>
    );
}
