import type {
  AnnotationRecord,
  CalibrationResult,
  CountGroupRecord,
  Vec2,
} from '../types/models';
import {
  formatLengthFromMm,
  generateRevisionCloudPoints,
  measureDistanceMm,
} from '../wasm/cadCoreBridge';
import { getAnnotationCenter } from './selectionTransform';
import {
  getCheckMarkCircleRadiusPt,
  getCheckMarkPolylines,
  getCheckMarkRadiusPt,
} from './checkmarkGeometry';

const MM_PER_PDF_PT = 25.4 / 72;

export function drawPolylinePath(ctx: CanvasRenderingContext2D, pts: Vec2[]) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) {
    ctx.lineTo(pts[0].x + 0.01, pts[0].y + 0.01);
  } else {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  }
  ctx.stroke();
}

export function drawArrowAnnotation(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  strokeWidthPt: number,
  zoom: number
) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();

  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const headLen = Math.max(strokeWidthPt * 4, 12 / Math.max(zoom, 0.25));
  const spread = 0.45;

  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(
    b.x - headLen * Math.cos(angle - spread),
    b.y - headLen * Math.sin(angle - spread)
  );
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(
    b.x - headLen * Math.cos(angle + spread),
    b.y - headLen * Math.sin(angle + spread)
  );
  ctx.stroke();
}

export function drawMeasurementAnnotation(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  color: string,
  strokeWidthPt: number,
  zoom: number,
  calibration: CalibrationResult | null,
  overrideUnit?: CalibrationResult['displayUnit']
) {
  const safeZoom = Math.max(zoom, 0.25);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(strokeWidthPt, 1.5 / safeZoom);
  ctx.lineCap = 'round';

  // Main dimension line
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();

  // Architectural perpendicular end ticks
  if (len > 0.5) {
    const nx = -dy / len;
    const ny = dx / len;
    const tickHalf = 7 / safeZoom;

    ctx.beginPath();
    ctx.moveTo(a.x - nx * tickHalf, a.y - ny * tickHalf);
    ctx.lineTo(a.x + nx * tickHalf, a.y + ny * tickHalf);
    ctx.moveTo(b.x - nx * tickHalf, b.y - ny * tickHalf);
    ctx.lineTo(b.x + nx * tickHalf, b.y + ny * tickHalf);
    ctx.stroke();
  }

  // Endpoint dots
  ctx.fillStyle = color;
  const dotR = 3.2 / safeZoom;
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Label badge at midpoint
  const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
  const unit = overrideUnit ?? (calibration ? calibration.displayUnit : 'mm');
  const distMm = measureDistanceMm(a, b, mmPerPt);
  const label = calibration
    ? formatLengthFromMm(distMm, unit)
    : `${formatLengthFromMm(distMm, 'mm')}*`;

  const midX = (a.x + b.x) * 0.5;
  const midY = (a.y + b.y) * 0.5;
  const fontSize = 12 / safeZoom;
  ctx.font = `600 ${fontSize}px Inter, sans-serif`;
  const metrics = ctx.measureText(label);
  const padX = 6 / safeZoom;
  const padY = 3 / safeZoom;
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize + padY * 2;

  ctx.fillStyle = '#0b1326';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2 / safeZoom;
  ctx.beginPath();
  ctx.roundRect(midX - boxW * 0.5, midY - boxH - 5 / safeZoom, boxW, boxH, 4 / safeZoom);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#dae2fd';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, midX, midY - boxH * 0.5 - 5 / safeZoom);
  ctx.restore();
}

export function drawCountAnnotation(
  ctx: CanvasRenderingContext2D,
  pt: Vec2,
  countNumber: number,
  group: CountGroupRecord | undefined,
  fallbackColor: string,
  zoom: number
) {
  const safeZoom = Math.max(zoom, 0.25);
  const r = 10 / safeZoom;
  const color = group?.color ?? fallbackColor;
  const shape = group?.markerShape ?? 'circle';

  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0b1326';
  ctx.lineWidth = 1.5 / safeZoom;

  ctx.beginPath();
  if (shape === 'square') {
    ctx.rect(pt.x - r, pt.y - r, r * 2, r * 2);
  } else if (shape === 'triangle') {
    ctx.moveTo(pt.x, pt.y - r * 1.15);
    ctx.lineTo(pt.x + r * 1.05, pt.y + r * 0.85);
    ctx.lineTo(pt.x - r * 1.05, pt.y + r * 0.85);
    ctx.closePath();
  } else {
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  if (shape === 'cross') {
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(pt.x - r * 0.6, pt.y);
    ctx.lineTo(pt.x + r * 0.6, pt.y);
    ctx.moveTo(pt.x, pt.y - r * 0.6);
    ctx.lineTo(pt.x, pt.y + r * 0.6);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${10 / safeZoom}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(countNumber), pt.x, pt.y + (shape === 'triangle' ? r * 0.25 : 0.5 / safeZoom));
  }
  ctx.restore();
}

export function drawAnnotationItem(
  ctx: CanvasRenderingContext2D,
  ann: AnnotationRecord,
  zoom: number,
  calibration: CalibrationResult | null,
  countGroupsMap: Map<string, CountGroupRecord>,
  isTimeHighlighted: boolean,
  isSelected: boolean
) {
  const safeZoom = Math.max(zoom, 0.25);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const hasRot =
    Boolean(ann.rotationRad && Math.abs(ann.rotationRad) > 1e-6) &&
    (ann.kind === 'rect' ||
      ann.kind === 'ellipse' ||
      ann.kind === 'cloud' ||
      ann.kind === 'text' ||
      ann.kind === 'checkmark');
  const rotCenter = hasRot ? getAnnotationCenter(ann) : null;

  const drawShapeBody = (overrideStrokeColor?: string, extraWidth = 0) => {
    const color = overrideStrokeColor ?? ann.color;
    const width = ann.strokeWidthPt + extraWidth;
    ctx.save();
    if (rotCenter && ann.rotationRad) {
      ctx.translate(rotCenter.x, rotCenter.y);
      ctx.rotate(ann.rotationRad);
      ctx.translate(-rotCenter.x, -rotCenter.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;

    if (ann.kind === 'stroke' || ann.kind === 'highlight') {
      drawPolylinePath(ctx, ann.points);
    } else if (ann.kind === 'arrow' && ann.points.length >= 2) {
      drawArrowAnnotation(ctx, ann.points[0], ann.points[1], width, safeZoom);
    } else if (ann.kind === 'rect' && ann.points.length >= 2) {
      const [a, b] = ann.points;
      ctx.strokeRect(
        Math.min(a.x, b.x),
        Math.min(a.y, b.y),
        Math.abs(b.x - a.x),
        Math.abs(b.y - a.y)
      );
    } else if (ann.kind === 'ellipse' && ann.points.length >= 2) {
      const [a, b] = ann.points;
      const cx = (a.x + b.x) * 0.5;
      const cy = (a.y + b.y) * 0.5;
      const rx = Math.abs(b.x - a.x) * 0.5;
      const ry = Math.abs(b.y - a.y) * 0.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ann.kind === 'cloud' && ann.points.length >= 2) {
      const cloudPts = generateRevisionCloudPoints(
        ann.points[0],
        ann.points[1],
        12 / safeZoom
      );
      drawPolylinePath(ctx, cloudPts);
    } else if (ann.kind === 'measurement' && ann.points.length >= 2) {
      drawMeasurementAnnotation(
        ctx,
        ann.points[0],
        ann.points[1],
        color,
        width,
        safeZoom,
        calibration,
        ann.measureUnitOverride
      );
    } else if (ann.kind === 'count' && ann.points.length >= 1) {
      const grp = ann.countGroupId ? countGroupsMap.get(ann.countGroupId) : undefined;
      drawCountAnnotation(
        ctx,
        ann.points[0],
        ann.countNumber ?? 1,
        grp,
        color,
        safeZoom
      );
    } else if (ann.kind === 'checkmark' && ann.points.length >= 1) {
      const pt = ann.points[0];
      const style = ann.checkMarkStyle ?? 'check';
      const radius = getCheckMarkRadiusPt(ann.strokeWidthPt, ann.checkMarkScale ?? 1);
      if (style === 'circle') {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, getCheckMarkCircleRadiusPt(radius), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const strokes = getCheckMarkPolylines(style, pt, radius, 0);
        for (const stroke of strokes) {
          drawPolylinePath(ctx, stroke);
        }
      }
    } else if (ann.kind === 'text' && ann.points.length >= 1) {
      const pt = ann.points[0];
      const fontSize = ann.fontSizePt ?? 14;
      const textVal = ann.text ?? '';
      const lines = textVal.split('\n');
      ctx.font = `600 ${fontSize}px Inter, sans-serif`;
      const maxW = Math.max(...lines.map((line) => ctx.measureText(line).width), 24);
      const lineH = fontSize * 1.25;
      const pad = 6;
      if (ann.textBgEnabled !== false) {
        ctx.fillStyle = 'rgba(11, 19, 38, 0.88)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1 / safeZoom;
        ctx.beginPath();
        ctx.roundRect(pt.x - pad, pt.y - pad, maxW + pad * 2, lines.length * lineH + pad * 2, 4);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((line, i) => {
        ctx.fillText(line, pt.x, pt.y + i * lineH);
      });
    }
    ctx.restore();
  };

  if (isTimeHighlighted) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    drawShapeBody('#2665fd', 4 / safeZoom);
    ctx.restore();
  }

  if (isSelected) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([4 / safeZoom, 4 / safeZoom]);
    drawShapeBody('#2665fd', 5 / safeZoom);
    ctx.restore();
  }

  drawShapeBody();
}
