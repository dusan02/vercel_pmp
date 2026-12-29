/**
 * Native 2× Retina Canvas PNG renderer (1600×900, 16:9 social card) for
 * `/reality-check/[ticker]`.
 *
 * Zero external dependencies, zero foreignObject/CORS tainting issues,
 * deterministic crisp output for X and Reddit sharing.
 */

export interface ShareCardRenderData {
  symbol: string;
  companyName: string;
  fiscalYear: number;
  periodEnd: string;
  currentPrice: number;
  marketCap: number;
  enterpriseValue: number;
  netDebt: number;
  fcff: number;
  ebit: number;
  taxRate: number;
  da: number;
  capEx: number;
  deltaNwc: number;
  reverseDcfGrowth: number | null;
  reverseDcfWacc: number;
  reverseDcfTerminalGrowth: number;
  reverseDcfYears: number;
  capExToDaRatio: number | null;
  capExWarningTriggered: boolean;
  scenarios: {
    bear: { price: number | null; upside: number | null; irr: number | null; growth: number; wacc: number };
    base: { price: number | null; upside: number | null; irr: number | null; growth: number; wacc: number };
    bull: { price: number | null; upside: number | null; irr: number | null; growth: number; wacc: number };
  };
}

function fmtUsdCompact(v: number): string {
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(0)}M`;
  return `${sign}$${abs.toFixed(0)}`;
}

function fmtPrice(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  return `$${v.toFixed(2)}`;
}

function fmtPct(v: number | null, signed = false): string {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  const num = (v * 100).toFixed(1);
  return signed && v > 0 ? `+${num}%` : `${num}%`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function drawShareCardToCanvas(
  canvas: HTMLCanvasElement,
  data: ShareCardRenderData,
): void {
  const W = 1600;
  const H = 900;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const FONT_SANS = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const FONT_MONO = '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

  // Outer light slate backdrop
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, W, H);

  // Main white institutional card
  const pad = 40;
  roundRectPath(ctx, pad, pad, W - pad * 2, H - pad * 2, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  const innerX = pad + 56;
  const innerRight = W - pad - 56;
  const innerW = innerRight - innerX;

  // Top eyebrow row
  ctx.fillStyle = '#2563eb';
  ctx.font = `700 18px ${FONT_SANS}`;
  ctx.fillText('QUALITY GROWTH VALUATION · REALITY CHECK', innerX, pad + 58);

  const badgeText = `FY${data.fiscalYear} SEC XBRL (${data.periodEnd})`;
  ctx.font = `600 16px ${FONT_MONO}`;
  const badgeW = ctx.measureText(badgeText).width + 28;
  roundRectPath(ctx, innerRight - badgeW, pad + 34, badgeW, 34, 17);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.fillText(badgeText, innerRight - badgeW + 14, pad + 57);

  // Company Header + Price
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillText(data.symbol, innerX, pad + 132);
  const symW = ctx.measureText(data.symbol).width;

  ctx.fillStyle = '#64748b';
  ctx.font = `500 28px ${FONT_SANS}`;
  ctx.fillText(data.companyName, innerX + symW + 20, pad + 128);

  // CapEx Warning Pill (when triggered)
  if (data.capExWarningTriggered && data.capExToDaRatio !== null) {
    const warnText = `CAPEX CYCLE: ${data.capExToDaRatio.toFixed(1)}× D&A`;
    ctx.font = `700 16px ${FONT_SANS}`;
    const warnW = ctx.measureText(warnText).width + 28;
    const warnX = innerX;
    const warnY = pad + 148;
    roundRectPath(ctx, warnX, warnY, warnW, 32, 16);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.fillText(warnText, warnX + 14, warnY + 22);
  }

  // Right-aligned current price & EV
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 48px ${FONT_MONO}`;
  ctx.fillText(fmtPrice(data.currentPrice), innerRight, pad + 126);

  ctx.fillStyle = '#475569';
  ctx.font = `600 18px ${FONT_MONO}`;
  const mktLine = `MCap ${fmtUsdCompact(data.marketCap)}  ·  EV ${fmtUsdCompact(data.enterpriseValue)}`;
  ctx.fillText(mktLine, innerRight, pad + 160);
  ctx.textAlign = 'left';

  // Reverse DCF Verdict Banner
  const verdictY = pad + 204;
  const verdictH = 98;
  roundRectPath(ctx, innerX, verdictY, innerW, verdictH, 18);
  ctx.fillStyle = '#eff6ff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#bfdbfe';
  ctx.stroke();

  ctx.fillStyle = '#1e40af';
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.fillText('MARKET-IMPLIED REVERSE DCF VERDICT', innerX + 26, verdictY + 32);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 25px ${FONT_SANS}`;
  const verdictCopy =
    data.reverseDcfGrowth !== null
      ? `At ${fmtPrice(data.currentPrice)}, the market prices in ${fmtPct(data.reverseDcfGrowth)} annual FCFF growth for ${data.reverseDcfYears} years`
      : `At ${fmtPrice(data.currentPrice)}, Reverse DCF growth lies outside standard [-50%, +150%] bounds`;
  ctx.fillText(verdictCopy, innerX + 26, verdictY + 66);

  ctx.fillStyle = '#475569';
  ctx.font = `500 16px ${FONT_SANS}`;
  ctx.fillText(
    `Discounted at ${(data.reverseDcfWacc * 100).toFixed(1)}% WACC · ${(data.reverseDcfTerminalGrowth * 100).toFixed(1)}% terminal growth · Pure EV / FCFF model`,
    innerX + 26,
    verdictY + 89,
  );

  // 3 Bear / Base / Bull Scenario Cards
  const cardsY = verdictY + verdictH + 28;
  const cardsH = 198;
  const gap = 24;
  const cardW = (innerW - gap * 2) / 3;

  const cards = [
    {
      label: 'BEAR CASE',
      accent: '#e11d48',
      bg: '#fff1f2',
      border: '#fecdd3',
      ...data.scenarios.bear,
    },
    {
      label: 'BASE CASE',
      accent: '#2563eb',
      bg: '#f8fafc',
      border: '#93c5fd',
      ...data.scenarios.base,
    },
    {
      label: 'BULL CASE',
      accent: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      ...data.scenarios.bull,
    },
  ];

  cards.forEach((c, idx) => {
    const cx = innerX + idx * (cardW + gap);
    roundRectPath(ctx, cx, cardsY, cardW, cardsH, 18);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.lineWidth = idx === 1 ? 2.5 : 1.5;
    ctx.strokeStyle = c.border;
    ctx.stroke();

    ctx.fillStyle = c.accent;
    ctx.font = `800 15px ${FONT_SANS}`;
    ctx.fillText(c.label, cx + 24, cardsY + 34);

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 42px ${FONT_MONO}`;
    ctx.fillText(fmtPrice(c.price), cx + 24, cardsY + 88);

    const upsideColor =
      c.upside === null ? '#64748b' : c.upside >= 0 ? '#059669' : '#e11d48';
    ctx.fillStyle = upsideColor;
    ctx.font = `700 22px ${FONT_MONO}`;
    ctx.fillText(`${fmtPct(c.upside, true)} vs price`, cx + 24, cardsY + 124);

    ctx.fillStyle = '#334155';
    ctx.font = `600 17px ${FONT_MONO}`;
    ctx.fillText(`Enterprise IRR: ${fmtPct(c.irr)}`, cx + 24, cardsY + 156);

    ctx.fillStyle = '#64748b';
    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillText(
      `${(c.growth * 100).toFixed(0)}% FCFF g · ${(c.wacc * 100).toFixed(1)}% WACC`,
      cx + 24,
      cardsY + 181,
    );
  });

  // Visual Price Range Scale Bar (Bear = 0% -> Bull = 100%; clamps to edge with explicit label when outside range)
  const scaleY = cardsY + cardsH + 34;
  const bearP = data.scenarios.bear.price;
  const baseP = data.scenarios.base.price;
  const bullP = data.scenarios.bull.price;
  const hasRange = bearP !== null && bullP !== null && bullP > bearP;

  // Full Bear -> Bull gradient bar
  roundRectPath(ctx, innerX, scaleY + 20, innerW, 12, 6);
  const grad = ctx.createLinearGradient(innerX, 0, innerRight, 0);
  grad.addColorStop(0, '#fb7185');
  grad.addColorStop(0.5, '#3b82f6');
  grad.addColorStop(1, '#10b981');
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle Base case tick
  if (hasRange && baseP !== null) {
    const baseT = Math.max(0, Math.min(1, (baseP - bearP) / (bullP - bearP)));
    const baseX = innerX + baseT * innerW;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(baseX - 1.5, scaleY + 20, 3, 12);
  }

  let pinX = innerX + innerW / 2;
  let pinLabel = `Current ${fmtPrice(data.currentPrice)}`;
  let pinAlign: CanvasTextAlign = 'center';

  if (hasRange) {
    if (data.currentPrice > bullP) {
      pinX = innerRight - 9;
      pinLabel = `Current ${fmtPrice(data.currentPrice)} · Above Bull →`;
      pinAlign = 'right';
    } else if (data.currentPrice < bearP) {
      pinX = innerX + 9;
      pinLabel = `← Below Bear · Current ${fmtPrice(data.currentPrice)}`;
      pinAlign = 'left';
    } else {
      const t = (data.currentPrice - bearP) / (bullP - bearP);
      pinX = innerX + t * innerW;
      pinAlign = pinX > innerRight - 140 ? 'right' : pinX < innerX + 140 ? 'left' : 'center';
    }
  }

  // Bear / Bull endpoint labels (avoid collision with pinned edge label)
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.fillStyle = '#64748b';
  if (pinAlign !== 'left') {
    ctx.textAlign = 'left';
    ctx.fillText(`Bear ${fmtPrice(bearP)}`, innerX, scaleY + 10);
  }
  if (pinAlign !== 'right') {
    ctx.textAlign = 'right';
    ctx.fillText(`Bull ${fmtPrice(bullP)}`, innerRight, scaleY + 10);
  }

  // Current price marker pin
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(pinX, scaleY + 26, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${FONT_MONO}`;
  ctx.textAlign = pinAlign;
  ctx.fillText(pinLabel, pinAlign === 'right' ? innerRight : pinAlign === 'left' ? innerX : pinX, scaleY + 10);
  ctx.textAlign = 'left';

  // Key FCFF Inputs Footer Strip
  const footY = scaleY + 70;
  roundRectPath(ctx, innerX, footY, innerW, 74, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  const metrics = [
    { k: 'FCFF', v: fmtUsdCompact(data.fcff) },
    { k: 'EBIT', v: fmtUsdCompact(data.ebit) },
    { k: 'TAX RATE', v: fmtPct(data.taxRate) },
    { k: 'D&A', v: fmtUsdCompact(data.da) },
    { k: 'CAPEX', v: fmtUsdCompact(data.capEx) },
    { k: 'ΔNWC', v: fmtUsdCompact(data.deltaNwc) },
    { k: data.netDebt < 0 ? 'NET CASH' : 'NET DEBT', v: fmtUsdCompact(Math.abs(data.netDebt)) },
  ];

  const colW = innerW / metrics.length;
  metrics.forEach((m, i) => {
    const mx = innerX + i * colW + 18;
    ctx.fillStyle = '#64748b';
    ctx.font = `700 12px ${FONT_SANS}`;
    ctx.fillText(m.k, mx, footY + 28);
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 20px ${FONT_MONO}`;
    ctx.fillText(m.v, mx, footY + 56);
  });

  // Subtle Watermark & Disclaimer
  const wmY = H - pad - 24;
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillText(
    'Informational model only · Not investment advice · Enterprise IRR is EV-level, not equity CAGR',
    innerX,
    wmY,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.font = `700 16px ${FONT_SANS}`;
  ctx.fillText('premarketprice.com', innerRight, wmY);
  ctx.textAlign = 'left';
}

export function renderShareCardToBlob(data: ShareCardRenderData): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    drawShareCardToCanvas(canvas, data);
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode PNG blob from canvas'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export async function downloadShareCardPng(data: ShareCardRenderData): Promise<void> {
  const blob = await renderShareCardToBlob(data);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.symbol.toLowerCase()}-reality-check-fy${data.fiscalYear}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyShareCardPng(data: ShareCardRenderData): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  const blob = await renderShareCardToBlob(data);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}
