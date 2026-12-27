import React from 'react';

/**
 * Uniform chart-card anatomy — every paired chart in the analysis grid uses
 * the same vertical slots so plot areas start and end at identical heights
 * regardless of how much chrome each card carries:
 *
 *   [ChartSection title]  — constant height (truncated subtitle)
 *   [ChartControls]       — fixed single-row band for toggles (never wraps)
 *   [ChartPlot]           — flex-1, absorbs leftover space
 *   [ChartFootnote]       — reserved annotation slot (verdicts, legends, notes)
 *
 * Without this, a card with a big header (verdict + badges + legend) pushes
 * its plot down while the paired card's plot starts higher and leaves dead
 * space at the bottom.
 */

export function ChartBody({ children }: { children: React.ReactNode }) {
    return <div className="w-full h-full flex flex-col">{children}</div>;
}

/** Controls band under the section title. Uses `min-h-7 flex-wrap` so
 *  single-row cards stay aligned on desktop while multi-group controls
 *  wrap cleanly on narrow viewports without clipping buttons. */
export function ChartControls({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return (
        <div className={`flex flex-wrap min-h-7 items-center gap-x-1.5 gap-y-1 mb-2 ${className}`}>
            {children}
        </div>
    );
}

/** Plot area — fills all remaining vertical space in the card so chart
 *  bottoms align. Render ResponsiveContainer at height="100%" inside. */
export function ChartPlot({ children, minHeight = 250, className = '' }: { children: React.ReactNode; minHeight?: number; className?: string }) {
    return (
        <div className={`relative w-full flex-1 min-h-0 ${className}`} style={{ minHeight }}>
            {children}
        </div>
    );
}

/** Annotation slot under the plot — conclusions, badges, legends, notes.
 *  Omitted when empty so compact 3-column chart cards don't waste bottom space. */
export function ChartFootnote({ children }: { children?: React.ReactNode }) {
    if (!children) return null;
    return (
        <div className="mt-1.5 flex flex-col justify-center gap-1">
            {children}
        </div>
    );
}
