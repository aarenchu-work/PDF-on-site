import { useEffect, useRef } from 'react';
import type { Vec2, ViewportState } from '../types/models';

interface LoupeOverlayProps {
  active: boolean;
  screenPt: Vec2 | null;
  pdfPt: Vec2 | null;
  viewport: ViewportState;
  pdfCanvas: HTMLCanvasElement | null;
  markupCanvas: HTMLCanvasElement | null;
  committedViewport: ViewportState;
  containerSize: { width: number; height: number };
}

const LOUPE_SIZE = 132;
const MAGNIFICATION = 2.6;

export function LoupeOverlay({
  active,
  screenPt,
  pdfPt,
  viewport,
  pdfCanvas,
  markupCanvas,
  committedViewport,
  containerSize,
}: LoupeOverlayProps) {
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const out = loupeCanvasRef.current;
    if (!out || !active || !screenPt) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    out.width = LOUPE_SIZE * dpr;
    out.height = LOUPE_SIZE * dpr;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b1326';
    ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);

    const sampleRadiusCss = LOUPE_SIZE / (2 * MAGNIFICATION);

    if (pdfCanvas && pdfCanvas.width > 0 && pdfCanvas.height > 0) {
      const pdfDpr = pdfCanvas.width / Math.max(containerSize.width, 1);
      const relScale = committedViewport.zoom > 0 ? viewport.zoom / committedViewport.zoom : 1;
      const relX = viewport.offset_x - committedViewport.offset_x * relScale;
      const relY = viewport.offset_y - committedViewport.offset_y * relScale;

      const srcCenterX = ((screenPt.x - relX) / relScale) * pdfDpr;
      const srcCenterY = ((screenPt.y - relY) / relScale) * pdfDpr;
      const srcHalf = (sampleRadiusCss / relScale) * pdfDpr;

      ctx.drawImage(
        pdfCanvas,
        srcCenterX - srcHalf,
        srcCenterY - srcHalf,
        srcHalf * 2,
        srcHalf * 2,
        0,
        0,
        LOUPE_SIZE,
        LOUPE_SIZE
      );
    }

    if (markupCanvas && markupCanvas.width > 0 && markupCanvas.height > 0) {
      const mDpr = markupCanvas.width / Math.max(containerSize.width, 1);
      const srcHalf = sampleRadiusCss * mDpr;
      ctx.drawImage(
        markupCanvas,
        screenPt.x * mDpr - srcHalf,
        screenPt.y * mDpr - srcHalf,
        srcHalf * 2,
        srcHalf * 2,
        0,
        0,
        LOUPE_SIZE,
        LOUPE_SIZE
      );
    }

    // Crisp crosshair
    const mid = LOUPE_SIZE * 0.5;
    ctx.strokeStyle = '#2665fd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mid, 8);
    ctx.lineTo(mid, mid - 6);
    ctx.moveTo(mid, mid + 6);
    ctx.lineTo(mid, LOUPE_SIZE - 8);
    ctx.moveTo(8, mid);
    ctx.lineTo(mid - 6, mid);
    ctx.moveTo(mid + 6, mid);
    ctx.lineTo(LOUPE_SIZE - 8, mid);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(mid, mid, 4, 0, Math.PI * 2);
    ctx.stroke();
  }, [
    active,
    committedViewport,
    containerSize.height,
    containerSize.width,
    markupCanvas,
    pdfCanvas,
    screenPt,
    viewport,
  ]);

  useEffect(() => {
    const c = loupeCanvasRef.current;
    return () => {
      if (c) {
        c.width = 0;
        c.height = 0;
      }
    };
  }, []);

  if (!active || !screenPt || !pdfPt) return null;

  // Position above pointer by default; flip below if near top edge
  const left = Math.min(
    Math.max(screenPt.x - LOUPE_SIZE * 0.5, 12),
    containerSize.width - LOUPE_SIZE - 12
  );
  const placeBelow = screenPt.y < LOUPE_SIZE + 34;
  const top = placeBelow
    ? Math.min(screenPt.y + 34, containerSize.height - LOUPE_SIZE - 12)
    : screenPt.y - LOUPE_SIZE - 28;

  return (
    <div
      className="pointer-events-none absolute z-30 flex flex-col items-center gap-1.5"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${LOUPE_SIZE}px`,
      }}
    >
      <div
        className="overflow-hidden rounded-full border-2 border-[var(--glass-border)] bg-[var(--surface)] ring-2 ring-[var(--primary)]/60"
        style={{
          width: `${LOUPE_SIZE}px`,
          height: `${LOUPE_SIZE}px`,
          boxShadow: 'var(--glass-specular), var(--glass-shadow)',
        }}
      >
        <canvas ref={loupeCanvasRef} className="h-full w-full" />
      </div>
      <div className="liquid-glass-capsule tabular-nums rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[var(--on-surface)]">
        {pdfPt.x.toFixed(1)}, {pdfPt.y.toFixed(1)}
      </div>
    </div>
  );
}
