'use client';

import React from 'react';
import type { CompanyNode } from '@/lib/heatmap/types';
import type { MobileTileLabel } from '@/lib/heatmap/mobileLabels';
import { getMobileTileOpticalOffsetPx } from '@/lib/heatmap/mobileLabels';

interface MobileHeatmapTileProps {
  company: CompanyNode;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  label: MobileTileLabel;
  index: number;
  highlighted?: boolean | undefined;
  dimmed?: boolean | undefined;
  onClick: (company: CompanyNode) => void;
}

/**
 * Single tile — positioned with left/top at integer D3 coordinates.
 * Gap between tiles is handled by D3 paddingInner(2) in the global treemap.
 */
export const MobileHeatmapTile = React.memo<MobileHeatmapTileProps>(({
  company,
  x, y, width, height,
  color, label, highlighted, dimmed, onClick,
}) => {
  if (width < 1 || height < 1) return null;

  const labelH = (label.symbolFontPx || 0) + (label.showValue ? (label.valueFontPx || 0) : 0);
  const opticalOffset = height > 60 && labelH > 20 ? getMobileTileOpticalOffsetPx(label) : 0;
  const r = width > 40 && height > 40 ? 3 : width > 20 && height > 20 ? 2 : 1;

  const accessibleLabel = [
    company.symbol,
    company.name ? company.name : null,
    label.value ? label.value : null,
  ].filter(Boolean).join(' — ');

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={accessibleLabel}
      data-heatmap-tile="1"
      data-min-dim={Math.min(width, height)}
      onClick={(e) => { e.stopPropagation(); onClick(company); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onClick(company);
        }
      }}
      style={{
        position: 'absolute',
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
        // Tiles are D3-sized — the global 44px touch-target rule
        // ([role=button] @ ≤1024px) would inflate them and cause overlap.
        minHeight: 0,
        minWidth: 0,
        background: color,
        borderRadius: `${r}px`,
        boxShadow: highlighted
          ? '0 0 0 2px #facc15, 0 0 10px rgba(250,204,21,0.85)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.12), inset 0 1px 0 rgba(255,255,255,0.2)',
        opacity: dimmed ? 0.35 : 1,
        zIndex: highlighted ? 5 : undefined,
        boxSizing: 'border-box',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        cursor: 'pointer',
        touchAction: 'pan-y',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* Dot indicator for tiny tiles */}
      {!(label.showSymbol || label.showValue) && width >= 8 && height >= 8 && (
        <div style={{
          width: Math.min(4, width * 0.2),
          height: Math.min(4, height * 0.2),
          borderRadius: '50%',
          backgroundColor: 'rgba(255,255,255,0.3)',
          pointerEvents: 'none',
        }} />
      )}

      {/* Text labels */}
      {(label.showSymbol || label.showValue) && (
        <div
          style={{
            display: 'grid',
            placeItems: 'center',
            alignContent: 'center',
            height: '100%',
            width: '100%',
            pointerEvents: 'none',
            textAlign: 'center',
            lineHeight: 1,
            gap: label.showValue ? 2 : 0,
            transform: opticalOffset > 0 ? `translateY(-${opticalOffset}px)` : undefined,
          }}
        >
          {label.showSymbol && (
            <div style={{
              fontSize: `${label.symbolFontPx}px`,
              fontWeight: 800,
              color: '#fff',
              textShadow: '0 1px 2px rgba(0,0,0,0.6)',
              letterSpacing: '0.01em',
              whiteSpace: 'nowrap',
              lineHeight: 1,
            }}>
              {label.symbol}
            </div>
          )}
          {label.showValue && (
            <div style={{
              fontSize: `${label.valueFontPx}px`,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.92)',
              textShadow: '0 1px 2px rgba(0,0,0,0.5)',
              whiteSpace: 'nowrap',
              lineHeight: 1,
            }}>
              {label.value}
            </div>
          )}
        </div>
      )}
    </div>
  );
}, (prev, next) => (
  prev.company.symbol === next.company.symbol &&
  prev.x === next.x && prev.y === next.y &&
  prev.width === next.width && prev.height === next.height &&
  prev.color === next.color &&
  prev.onClick === next.onClick &&
  prev.label.showSymbol === next.label.showSymbol &&
  prev.label.showValue === next.label.showValue &&
  prev.label.symbolFontPx === next.label.symbolFontPx &&
  prev.label.value === next.label.value
));

MobileHeatmapTile.displayName = 'MobileHeatmapTile';
