'use client';

import React, { useRef, useEffect, useCallback } from 'react';
import type { TreemapLeaf, CompanyNode, HeatmapMetric } from '@/lib/heatmap/types';
import { getTileColor, formatMetricValue } from '@/lib/heatmap/metricValue';
import { TILE_SIZE_THRESHOLDS, FONT_SIZE_CONFIG } from '@/lib/utils/heatmapConfig';
import { getTileLabelConfig, calculateFontSizeFromArea, TileLabelConfig, clampNumber } from '@/lib/utils/heatmapLabelUtils';
import { useUserPreferences } from '@/hooks/useUserPreferences';

/**
 * Pure canvas hit-testing helper — finds the topmost leaf containing `(x, y)`
 * in canvas-local coordinates. Shared across hover, pointerdown, and click so
 * clicks never miss or read stale rAF hover state.
 */
export function findLeafAtCanvasPoint(
    x: number,
    y: number,
    leaves: TreemapLeaf[],
    scale: number,
    offset: { x: number; y: number },
): TreemapLeaf | null {
    for (let i = leaves.length - 1; i >= 0; i--) {
        const leaf = leaves[i];
        if (!leaf) continue;

        const tileX = leaf.x0 * scale + offset.x;
        const tileY = leaf.y0 * scale + offset.y;
        const tileW = (leaf.x1 - leaf.x0) * scale;
        const tileH = (leaf.y1 - leaf.y0) * scale;

        if (x >= tileX && x <= tileX + tileW && y >= tileY && y <= tileY + tileH) {
            return leaf;
        }
    }
    return null;
}

// --- CONSTANTS & HELPERS ---
// Moved to shared utilities (@/lib/utils/heatmap*) to avoid duplication with MarketHeatmap.tsx

// --- COMPONENT ---

interface CanvasHeatmapProps {
    leaves: TreemapLeaf[];
    width: number;
    height: number;
    scale: number;
    offset: { x: number; y: number };
    onTileClick?: (company: CompanyNode) => void;
    onHover?: (company: CompanyNode | null, x: number, y: number) => void;
    metric: HeatmapMetric;
    timeframe: 'day' | 'week' | 'month';
    /** Shared scale from the parent (adaptive for mcap) — keeps canvas colors identical to the DOM view + legend. */
    colorScale: (v: number) => string;
    /** Optional ticker symbol highlighted via "Locate on heatmap". */
    highlightedSymbol?: string | null | undefined;
}

export const CanvasHeatmap: React.FC<CanvasHeatmapProps> = ({
    leaves,
    width,
    height,
    scale,
    offset,
    onTileClick,
    onHover,
    metric,
    timeframe,
    colorScale,
    highlightedSymbol,
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { preferences } = useUserPreferences();
    const theme = preferences.theme;

    // Hover/tooltip throttling to avoid excessive state updates on continuous mouse events
    const leavesRef = useRef<TreemapLeaf[]>(leaves);
    const transformRef = useRef({ scale, offset });
    const onHoverRef = useRef<typeof onHover>(onHover);
    const lastHoverKeyRef = useRef<string | null>(null);
    const rafRef = useRef<number | null>(null);
    const pendingPointRef = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
    const pointerDownRef = useRef<{ company: CompanyNode; clientX: number; clientY: number } | null>(null);

    useEffect(() => {
        leavesRef.current = leaves;
    }, [leaves]);

    useEffect(() => {
        transformRef.current = { scale, offset };
    }, [scale, offset]);

    useEffect(() => {
        onHoverRef.current = onHover;
    }, [onHover]);

    useEffect(() => {
        return () => {
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
        };
    }, []);

    const fontFamily = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const MIN_TICKER_FONT_PX = 6; // below this, ticker isn't realistically readable
    const MIN_VALUE_FONT_PX = 6;

    const fitFontPxToBox = (
        ctx: CanvasRenderingContext2D,
        text: string,
        desiredFontPx: number,
        boxW: number,
        boxH: number,
        weight: string,
        minFontPx: number
    ): number | null => {
        const padding = 3; // keep small inset from borders
        const maxW = Math.max(0, boxW - padding * 2);
        const maxH = Math.max(0, boxH - padding * 2);
        if (maxW <= 0 || maxH <= 0) return null;

        // Font size can't exceed available height (roughly).
        let fontPx = Math.min(desiredFontPx, Math.floor(maxH));
        if (fontPx < minFontPx) return null;

        while (fontPx >= minFontPx) {
            ctx.font = `${weight} ${fontPx}px ${fontFamily}`;
            const w = ctx.measureText(text).width;
            if (w <= maxW) return fontPx;
            fontPx -= 1;
        }
        return null;
    };

    // Draw function
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext('2d', { alpha: false }); // Alpha false for performance
        if (!ctx) return;

        // Force dark theme colors for heatmap regardless of app theme
        const bgPrimary = '#111827'; // Dark gray/black
        const textPrimary = '#ffffff'; // Always white
        const borderColor = 'rgba(255, 255, 255, 0.6)'; // Thin white border between tiles

        // Handle High DPI
        const dpr = window.devicePixelRatio || 1;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.scale(dpr, dpr);

        // Clear with dark background
        ctx.fillStyle = bgPrimary;
        ctx.fillRect(0, 0, width, height);


        // colorScale comes from the parent — adaptive mcap domain, shared with DOM view + legend

        const TILE_RADIUS = 3;
        const drawRoundedTile = (x: number, y: number, w: number, h: number) => {
            const r = (w >= 8 && h >= 8) ? Math.min(TILE_RADIUS, w / 2, h / 2) : 0;
            ctx.beginPath();
            if (r === 0) {
                ctx.rect(x, y, w, h);
            } else {
                ctx.moveTo(x + r, y);
                ctx.lineTo(x + w - r, y);
                ctx.arcTo(x + w, y, x + w, y + r, r);
                ctx.lineTo(x + w, y + h - r);
                ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
                ctx.lineTo(x + r, y + h);
                ctx.arcTo(x, y + h, x, y + h - r, r);
                ctx.lineTo(x, y + r);
                ctx.arcTo(x, y, x + r, y, r);
            }
            ctx.closePath();
        };

        const highlightUpper = highlightedSymbol ? highlightedSymbol.toUpperCase() : null;
        let highlightedRect: { x: number; y: number; w: number; h: number } | null = null;

        // Draw leaves
        leaves.forEach(leaf => {
            const { x0, y0, x1, y1 } = leaf;
            const company = leaf.data.meta?.companyData;
            if (!company) return;

            const tileX = x0 * scale + offset.x;
            const tileY = y0 * scale + offset.y;
            const tileW = (x1 - x0) * scale;
            const tileH = (y1 - y0) * scale;

            // Skip if out of bounds
            if (tileX + tileW < 0 || tileX > width || tileY + tileH < 0 || tileY > height) return;

            const isHighlighted = highlightUpper != null && company.symbol.toUpperCase() === highlightUpper;
            if (isHighlighted) {
                highlightedRect = { x: tileX, y: tileY, w: tileW, h: tileH };
            }

            // Fill with rounded corners
            ctx.fillStyle = getTileColor(company, metric, colorScale);
            drawRoundedTile(tileX, tileY, tileW, tileH);
            ctx.fill();

            // Dim non-matching tiles while a ticker is located on the map
            if (highlightUpper != null && !isHighlighted) {
                ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
                drawRoundedTile(tileX, tileY, tileW, tileH);
                ctx.fill();
            }

            // Border - inset 0.5px so adjacent tile borders don't overlap each other
            ctx.strokeStyle = borderColor;
            ctx.lineWidth = 1;
            drawRoundedTile(tileX + 0.5, tileY + 0.5, tileW - 1, tileH - 1);
            ctx.stroke();

            // Text
            const labelConfig = getTileLabelConfig(tileW, tileH);
            if (labelConfig.showSymbol || labelConfig.showPercent) {
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                // Subtle drop shadow instead of thick black stroke — keeps small % labels crisp
                ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
                ctx.shadowBlur = 2;
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 1;

                const centerX = tileX + tileW / 2;
                const centerY = tileY + tileH / 2;
                const tileTextColor = '#ffffff';

                if (labelConfig.showSymbol && !labelConfig.showPercent) {
                    const fitted = fitFontPxToBox(
                        ctx,
                        company.symbol,
                        labelConfig.symbolFontPx,
                        tileW,
                        tileH,
                        '600',
                        MIN_TICKER_FONT_PX
                    );
                    if (fitted) {
                        ctx.font = `600 ${fitted}px ${fontFamily}`;
                        ctx.fillStyle = tileTextColor;
                        ctx.fillText(company.symbol, centerX, centerY);
                    }
                } else if (labelConfig.showSymbol && labelConfig.showPercent) {
                    const desiredSymbol = labelConfig.symbolFontPx;
                    const desiredValue = labelConfig.percentFontPx ?? FONT_SIZE_CONFIG.MIN_PERCENT_SIZE;

                    const fittedSymbol = fitFontPxToBox(
                        ctx,
                        company.symbol,
                        desiredSymbol,
                        tileW,
                        tileH * 0.55,
                        '700',
                        MIN_TICKER_FONT_PX
                    );
                    if (fittedSymbol) {
                        const text = company.displayValue || formatMetricValue(company, metric);
                        const fittedValue = fitFontPxToBox(
                            ctx,
                            text,
                            desiredValue,
                            tileW,
                            tileH * 0.45,
                            '600',
                            MIN_VALUE_FONT_PX
                        );

                        if (!fittedValue) {
                            ctx.font = `700 ${fittedSymbol}px ${fontFamily}`;
                            ctx.fillStyle = tileTextColor;
                            ctx.fillText(company.symbol, centerX, centerY);
                        } else {
                            const symbolY = centerY - (fittedValue / 2) - 2;
                            ctx.font = `700 ${fittedSymbol}px ${fontFamily}`;
                            ctx.fillStyle = tileTextColor;
                            ctx.fillText(company.symbol, centerX, symbolY);

                            const percentY = centerY + (fittedSymbol / 2) + 2;
                            ctx.font = `600 ${fittedValue}px ${fontFamily}`;
                            ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
                            ctx.fillText(text, centerX, percentY);
                        }
                    }
                }

                // Reset shadow before next tile's rect/border draw
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
                ctx.shadowOffsetY = 0;
            }
        });

        // Draw crisp spotlight ring on the located ticker above all neighbours
        if (highlightedRect) {
            const r = highlightedRect as { x: number; y: number; w: number; h: number };
            ctx.save();
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 3;
            ctx.shadowColor = 'rgba(250, 204, 21, 0.85)';
            ctx.shadowBlur = 10;
            drawRoundedTile(r.x + 1, r.y + 1, Math.max(2, r.w - 2), Math.max(2, r.h - 2));
            ctx.stroke();
            ctx.restore();
        }

    }, [leaves, width, height, scale, offset.x, offset.y, metric, timeframe, colorScale, theme, highlightedSymbol]);

    const hitTestClientPoint = useCallback((clientX: number, clientY: number): CompanyNode | null => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const { scale: currentScale, offset: currentOffset } = transformRef.current;
        const leaf = findLeafAtCanvasPoint(
            clientX - rect.left,
            clientY - rect.top,
            leavesRef.current,
            currentScale,
            currentOffset,
        );
        return leaf?.data?.meta?.companyData ?? null;
    }, []);

    // Interaction Handler (throttled via rAF; updates hover state only when tile changes)
    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        pendingPointRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            clientX: e.clientX,
            clientY: e.clientY,
        };

        if (rafRef.current !== null) return;

        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;

            const p = pendingPointRef.current;
            if (!p) return;

            const { scale: currentScale, offset: currentOffset } = transformRef.current;
            const found = findLeafAtCanvasPoint(p.x, p.y, leavesRef.current, currentScale, currentOffset);
            const company = found?.data?.meta?.companyData ?? null;
            const key = company?.symbol ?? null;

            if (key !== lastHoverKeyRef.current) {
                lastHoverKeyRef.current = key;
            }

            const cb = onHoverRef.current;
            if (cb) cb(company, p.clientX, p.clientY);
        });
    }, []);

    // Warm hover/prefetch on pointerdown (~80-120ms head start before click completes)
    // and capture the pressed tile so slight jitter never drops a click.
    const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
        const company = hitTestClientPoint(e.clientX, e.clientY);
        pointerDownRef.current = company ? { company, clientX: e.clientX, clientY: e.clientY } : null;
        const key = company?.symbol ?? null;
        if (company && key !== lastHoverKeyRef.current) {
            lastHoverKeyRef.current = key;
            onHoverRef.current?.(company, e.clientX, e.clientY);
        }
    }, [hitTestClientPoint]);

    // Hit-test directly from click coordinates so fast/instant clicks never miss waiting on rAF
    const handleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
        e.stopPropagation();
        if (!onTileClick) return;
        const down = pointerDownRef.current;
        pointerDownRef.current = null;
        const direct = hitTestClientPoint(e.clientX, e.clientY);
        if (direct) {
            onTileClick(direct);
            return;
        }
        // Fallback: if cursor slipped slightly onto a seam between pointerdown and click (<= 8px),
        // honor the tile under pointerdown rather than silently dropping the click.
        if (down && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) <= 8) {
            onTileClick(down.company);
        }
    }, [hitTestClientPoint, onTileClick]);

    const handleMouseLeave = useCallback(() => {
        pendingPointRef.current = null;
        pointerDownRef.current = null;
        lastHoverKeyRef.current = null;
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        const cb = onHoverRef.current;
        if (cb) cb(null, 0, 0);
    }, []);

    return (
        <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            onPointerDown={handlePointerDown}
            onClick={handleClick}
            onDoubleClick={(e) => {
                // Prevent bubbling to wrapper zoom-reset (click already handled navigation).
                e.stopPropagation();
            }}
            className="block cursor-pointer no-redirect"
            style={{ width, height }}
        />
    );
};
