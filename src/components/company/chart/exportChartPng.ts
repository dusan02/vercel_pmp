/**
 * Export the interactive price/valuation/fundamental Recharts SVG as a 2× Retina
 * PNG share card with title header and subtle premarketprice.com watermark.
 */
export function exportInteractiveChartPng(
  container: HTMLElement | null,
  title: string,
  subtitle: string,
  ticker: string,
): void {
  if (!container) return;
  const svgs = Array.from(container.querySelectorAll('svg.recharts-surface'));
  const svg = svgs[0] as SVGSVGElement | undefined;
  if (!svg) return;

  const rect = svg.getBoundingClientRect();
  const svgW = Math.max(320, Math.round(rect.width || svg.clientWidth || 960));
  const svgH = Math.max(180, Math.round(rect.height || svg.clientHeight || 380));

  const isDark = document.documentElement.classList.contains('dark');
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(svgW));
  clone.setAttribute('height', String(svgH));
  // Ensure axis text using currentColor renders with legible contrast in standalone SVG
  clone.style.color = isDark ? '#94a3b8' : '#64748b';
  clone.style.fontFamily = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const serialized = new XMLSerializer().serializeToString(clone);
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const padX = 28;
    const headerH = 54;
    const footerH = 30;
    const outW = svgW + padX * 2;
    const outH = headerH + svgH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = outW * scale;
    canvas.height = outH * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      URL.revokeObjectURL(url);
      return;
    }
    ctx.scale(scale, scale);

    ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    // Title + subtitle
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.font = '700 16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`${ticker} — ${title}`, padX, 26);

    if (subtitle) {
      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.font = '500 11.5px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(subtitle, padX, 44);
    }

    ctx.drawImage(img, padX, headerH, svgW, svgH);

    // Subtle footer watermark
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.font = '500 11px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const wm = `premarketprice.com/analysis/${ticker}`;
    const wmW = ctx.measureText(wm).width;
    ctx.fillText(wm, outW - padX - wmW, outH - 11);

    URL.revokeObjectURL(url);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${ticker.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}
