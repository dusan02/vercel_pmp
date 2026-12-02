'use client';

import React, { useMemo } from 'react';
import { CanvasHeatmap } from '../CanvasHeatmap';
import { SectorLabel } from './SectorLabel';
import type { CompanyNode, HeatmapMetric, SectorLabelVariant, HierarchyData, TreemapLeaf, TreemapNode } from '@/lib/heatmap/types';

interface PanZoomState {
    zoom: number;
    panX: number;
    panY: number;
}

interface HeatmapCanvasViewProps {
    filteredNodes: any[];
    filteredLeaves: TreemapLeaf[];
    width: number;
    height: number;
    scale: number;
    offset: { x: number; y: number };
    panZoom: PanZoomState;
    treemapBoundsNotNull: boolean;
    sectorLabelVariant: SectorLabelVariant;
    isMobile: boolean;
    metric: HeatmapMetric;
    timeframe: 'day' | 'week' | 'month';
    /** Shared color scale from MarketHeatmap (adaptive for mcap) — must match DOM view + legend. */
    colorScale: (v: number) => string;
    hoveredSector?: string | null | undefined;
    zoomedSector?: string | null | undefined;
    highlightedSymbol?: string | null | undefined;
    onTileClick?: ((company: CompanyNode) => void) | undefined;
    onHover: (company: CompanyNode | null, x: number, y: number) => void;
    onSectorMouseEnter?: ((name: string) => void) | undefined;
    onSectorMouseLeave?: (() => void) | undefined;
    onSectorClick?: ((name: string) => void) | undefined;
}

export function HeatmapCanvasView({
    filteredNodes,
    filteredLeaves,
    width,
    height,
    scale,
    offset,
    panZoom,
    treemapBoundsNotNull,
    sectorLabelVariant,
    isMobile,
    metric,
    timeframe,
    colorScale,
    hoveredSector,
    zoomedSector,
    highlightedSymbol,
    onTileClick,
    onHover,
    onSectorMouseEnter,
    onSectorMouseLeave,
    onSectorClick,
}: HeatmapCanvasViewProps) {
    const effectiveScale = scale * panZoom.zoom;
    const effectiveOffset = useMemo(
        () => ({
            x: offset.x * panZoom.zoom + panZoom.panX,
            y: offset.y * panZoom.zoom + panZoom.panY,
        }),
        [offset.x, offset.y, panZoom.zoom, panZoom.panX, panZoom.panY],
    );

    return (
        <>
            {/* Sector borders */}
            {sectorLabelVariant !== 'none' && filteredNodes
                .filter((node) => node.depth === 1)
                .map((node) => {
                    const { x0, y0, x1, y1 } = node as TreemapNode;
                    if (x0 == null || y0 == null || x1 == null || y1 == null) return null;
                    const isHovered = hoveredSector === node.data.name;
                    return (
                        <div
                            key={`sector-border-${node.data.name}-${x0}-${y0}`}
                            className="absolute pointer-events-none"
                            style={{
                                left: x0 * effectiveScale + effectiveOffset.x,
                                top: y0 * effectiveScale + effectiveOffset.y,
                                width: (x1 - x0) * effectiveScale,
                                height: (y1 - y0) * effectiveScale,
                                borderTop: isHovered ? '2px solid rgba(255,255,255,0.85)' : '1.5px solid #000000',
                                borderLeft: isHovered ? '2px solid rgba(255,255,255,0.85)' : '1.5px solid #000000',
                                borderRight: isHovered ? '2px solid rgba(255,255,255,0.85)' : '1.5px solid #000000',
                                borderBottom: isHovered ? '2px solid rgba(255,255,255,0.85)' : '1px solid rgba(0,0,0,0.4)',
                                boxSizing: 'border-box',
                                zIndex: isHovered ? 20 : 10,
                            }}
                        />
                    );
                })}

            {/* Industry borders */}
            {sectorLabelVariant !== 'none' && filteredNodes
                .filter((node) => node.data.meta?.type === 'industry')
                .map((node) => {
                    const { x0, y0, x1, y1 } = node as TreemapNode;
                    if (x0 == null || y0 == null || x1 == null || y1 == null) return null;
                    const w = (x1 - x0) * effectiveScale;
                    const h = (y1 - y0) * effectiveScale;
                    if (w < 5 || h < 5) return null;
                    return (
                        <div
                            key={`industry-border-${node.data.name}-${x0}-${y0}`}
                            className="absolute pointer-events-none"
                            style={{
                                left: x0 * effectiveScale + effectiveOffset.x,
                                top: y0 * effectiveScale + effectiveOffset.y,
                                width: w,
                                height: h,
                                boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.6)',
                                zIndex: 8,
                            }}
                        />
                    );
                })}

            <CanvasHeatmap
                leaves={filteredLeaves}
                width={width}
                height={height}
                scale={effectiveScale}
                offset={effectiveOffset}
                onTileClick={(company: CompanyNode) => onTileClick?.(company)}
                onHover={onHover}
                metric={metric}
                timeframe={timeframe}
                colorScale={colorScale}
                highlightedSymbol={highlightedSymbol}
            />

            {/* Sector labels */}
            {sectorLabelVariant !== 'none' && filteredNodes
                .filter((node) => node.depth === 1 && (node as TreemapNode).x0 != null)
                .map((node) => (
                    <SectorLabel
                        key={`sector-label-${node.data.name}-${(node as TreemapNode).x0}-${(node as TreemapNode).y0}`}
                        node={node as TreemapNode}
                        scale={effectiveScale}
                        offset={effectiveOffset}
                        sectorLabelVariant={sectorLabelVariant}
                        isMobile={isMobile}
                        metric={metric}
                        treemapBoundsNotNull={treemapBoundsNotNull}
                        zoomedSectorClass={!!zoomedSector}
                        onMouseEnter={onSectorMouseEnter ? () => onSectorMouseEnter(node.data.name) : undefined}
                        onMouseLeave={onSectorMouseLeave}
                        onClick={onSectorClick ? () => onSectorClick(node.data.name) : undefined}
                    />
                ))}

            {/* Industry labels */}
            {sectorLabelVariant !== 'none' && filteredNodes
                .filter((node) => node.data.meta?.type === 'industry')
                .map((node) => {
                    const { x0, y0, x1, y1 } = node as TreemapNode;
                    if (x0 == null || y0 == null || x1 == null || y1 == null) return null;
                    const data = node.data as HierarchyData;
                    const scaledWidth = (x1 - x0) * effectiveScale;
                    const scaledHeight = (y1 - y0) * effectiveScale;
                    if (scaledWidth < 40 || scaledHeight < 20 || effectiveScale <= 0) return null;
                    const displayName = data.name.length > 15 && scaledWidth < 80
                        ? data.name.substring(0, 12) + '...'
                        : data.name;
                    const rawLeft = x0 * effectiveScale + effectiveOffset.x;
                    const clampedLeft = Math.max(2, rawLeft);
                    const adjustedWidth = Math.max(0, scaledWidth - (clampedLeft - rawLeft));
                    return (
                        <div
                            key={`industry-label-${data.name}-${x0}-${y0}`}
                            className="absolute pointer-events-none flex items-center overflow-hidden"
                            style={{
                                left: clampedLeft,
                                top: y0 * effectiveScale + effectiveOffset.y,
                                width: adjustedWidth,
                                height: 14,
                                paddingLeft: 4,
                                zIndex: 8,
                            }}
                        >
                            <span style={{
                                color: 'rgba(255,255,255,0.4)',
                                fontSize: '9px',
                                fontWeight: 600,
                                letterSpacing: '0.05em',
                                textTransform: 'uppercase',
                                whiteSpace: 'nowrap',
                            }}>
                                {displayName}
                            </span>
                        </div>
                    );
                })}
        </>
    );
}
