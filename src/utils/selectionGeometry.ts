import type { AnnotationRecord, Vec2 } from '../types/models';
import { generateRevisionCloudPoints } from '../wasm/cadCoreBridge';

export interface SelectionRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function normalizeSelectionRect(a: Vec2, b: Vec2): SelectionRect {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

function pointInRect(p: Vec2, rect: SelectionRect): boolean {
  return p.x >= rect.minX && p.x <= rect.maxX && p.y >= rect.minY && p.y <= rect.maxY;
}

function rectsOverlap(a: SelectionRect, b: SelectionRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/** Liang-Barsky segment vs axis-aligned rectangle intersection test. */
export function segmentIntersectsRect(a: Vec2, b: Vec2, rect: SelectionRect): boolean {
  if (pointInRect(a, rect) || pointInRect(b, rect)) return true;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  return (
    clip(-dx, a.x - rect.minX) &&
    clip(dx, rect.maxX - a.x) &&
    clip(-dy, a.y - rect.minY) &&
    clip(dy, rect.maxY - a.y) &&
    t0 <= t1
  );
}

function polylineIntersectsRect(pts: Vec2[], rect: SelectionRect): boolean {
  if (pts.length === 0) return false;
  if (pts.length === 1) return pointInRect(pts[0], rect);
  for (let i = 0; i < pts.length - 1; i++) {
    if (segmentIntersectsRect(pts[i], pts[i + 1], rect)) return true;
  }
  return false;
}

function circleIntersectsRect(center: Vec2, radius: number, rect: SelectionRect): boolean {
  const closestX = Math.max(rect.minX, Math.min(center.x, rect.maxX));
  const closestY = Math.max(rect.minY, Math.min(center.y, rect.maxY));
  const dx = center.x - closestX;
  const dy = center.y - closestY;
  return dx * dx + dy * dy <= radius * radius;
}

export function annotationIntersectsRect(
  ann: AnnotationRecord,
  rect: SelectionRect,
  zoom: number
): boolean {
  const safeZoom = Math.max(zoom, 0.25);

  if (ann.kind === 'count' && ann.points.length >= 1) {
    return circleIntersectsRect(ann.points[0], 11 / safeZoom, rect);
  }

  if (ann.kind === 'text' && ann.points.length >= 1) {
    const fs = ann.fontSizePt ?? 14;
    const approxW = Math.max((ann.text?.length ?? 4) * fs * 0.6, 40);
    const approxH = fs * 1.4;
    const p = ann.points[0];
    return rectsOverlap(
      { minX: p.x, minY: p.y, maxX: p.x + approxW, maxY: p.y + approxH },
      rect
    );
  }

  if (ann.kind === 'rect' && ann.points.length >= 2) {
    const [p1, p2] = ann.points;
    return polylineIntersectsRect(
      [
        { x: p1.x, y: p1.y },
        { x: p2.x, y: p1.y },
        { x: p2.x, y: p2.y },
        { x: p1.x, y: p2.y },
        { x: p1.x, y: p1.y },
      ],
      rect
    );
  }

  if (ann.kind === 'ellipse' && ann.points.length >= 2) {
    const [a, b] = ann.points;
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const rx = Math.abs(b.x - a.x) * 0.5;
    const ry = Math.abs(b.y - a.y) * 0.5;
    const segments = 32;
    const pts: Vec2[] = [];
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      pts.push({
        x: cx + rx * Math.cos(theta),
        y: cy + ry * Math.sin(theta),
      });
    }
    return polylineIntersectsRect(pts, rect);
  }

  if (ann.kind === 'cloud' && ann.points.length >= 2) {
    const cloudPts = generateRevisionCloudPoints(
      ann.points[0],
      ann.points[1],
      12 / safeZoom
    );
    return polylineIntersectsRect(cloudPts, rect);
  }

  return polylineIntersectsRect(ann.points, rect);
}

export function findAnnotationsInRect(
  annotations: AnnotationRecord[],
  rect: SelectionRect,
  zoom: number
): string[] {
  return annotations
    .filter((ann) => annotationIntersectsRect(ann, rect, zoom))
    .map((ann) => ann.id);
}
