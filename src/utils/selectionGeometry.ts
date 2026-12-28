import type { AnnotationRecord, Vec2 } from '../types/models';
import { generateRevisionCloudPoints } from '../wasm/cadCoreBridge';
import {
  getAnnotationCenter,
  getTextApproxSize,
  rotatePointAround,
} from './selectionTransform';
import { getCheckMarkPolylinesForAnnotation } from './checkmarkGeometry';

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

  if (ann.kind === 'checkmark' && ann.points.length >= 1) {
    const strokes = getCheckMarkPolylinesForAnnotation(ann, 32);
    return strokes.some((stroke) => polylineIntersectsRect(stroke, rect));
  }

  if (ann.kind === 'text' && ann.points.length >= 1) {
    const p = ann.points[0];
    const { width: approxW, height: approxH } = getTextApproxSize(ann);
    const rot = ann.rotationRad ?? 0;
    if (Math.abs(rot) > 1e-6) {
      const center = getAnnotationCenter(ann);
      const corners = [
        rotatePointAround(p, center, rot),
        rotatePointAround({ x: p.x + approxW, y: p.y }, center, rot),
        rotatePointAround({ x: p.x + approxW, y: p.y + approxH }, center, rot),
        rotatePointAround({ x: p.x, y: p.y + approxH }, center, rot),
      ];
      return polylineIntersectsRect([...corners, corners[0]], rect);
    }
    return rectsOverlap(
      { minX: p.x, minY: p.y, maxX: p.x + approxW, maxY: p.y + approxH },
      rect
    );
  }

  if (ann.kind === 'rect' && ann.points.length >= 2) {
    const [p1, p2] = ann.points;
    const rot = ann.rotationRad ?? 0;
    const center = getAnnotationCenter(ann);
    const corners = [
      { x: p1.x, y: p1.y },
      { x: p2.x, y: p1.y },
      { x: p2.x, y: p2.y },
      { x: p1.x, y: p2.y },
      { x: p1.x, y: p1.y },
    ].map((pt) => rotatePointAround(pt, center, rot));
    return polylineIntersectsRect(corners, rect);
  }

  if (ann.kind === 'ellipse' && ann.points.length >= 2) {
    const [a, b] = ann.points;
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const rx = Math.abs(b.x - a.x) * 0.5;
    const ry = Math.abs(b.y - a.y) * 0.5;
    const rot = ann.rotationRad ?? 0;
    const segments = 32;
    const pts: Vec2[] = [];
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      pts.push(
        rotatePointAround(
          {
            x: cx + rx * Math.cos(theta),
            y: cy + ry * Math.sin(theta),
          },
          { x: cx, y: cy },
          rot
        )
      );
    }
    return polylineIntersectsRect(pts, rect);
  }

  if (ann.kind === 'cloud' && ann.points.length >= 2) {
    const cloudPts = generateRevisionCloudPoints(
      ann.points[0],
      ann.points[1],
      12 / safeZoom
    );
    const rot = ann.rotationRad ?? 0;
    const center = getAnnotationCenter(ann);
    const finalPts =
      Math.abs(rot) > 1e-6
        ? cloudPts.map((pt) => rotatePointAround(pt, center, rot))
        : cloudPts;
    return polylineIntersectsRect(finalPts, rect);
  }

  return polylineIntersectsRect(ann.points, rect);
}

export function annotationContainedInRect(
  ann: AnnotationRecord,
  rect: SelectionRect,
  zoom: number
): boolean {
  const safeZoom = Math.max(zoom, 0.25);

  if (ann.kind === 'count' && ann.points.length >= 1) {
    const p = ann.points[0];
    const r = 11 / safeZoom;
    return (
      p.x - r >= rect.minX &&
      p.x + r <= rect.maxX &&
      p.y - r >= rect.minY &&
      p.y + r <= rect.maxY
    );
  }

  if (ann.kind === 'checkmark' && ann.points.length >= 1) {
    const strokes = getCheckMarkPolylinesForAnnotation(ann, 32);
    return (
      strokes.length > 0 &&
      strokes.every((stroke) => stroke.every((pt) => pointInRect(pt, rect)))
    );
  }

  if (ann.kind === 'text' && ann.points.length >= 1) {
    const p = ann.points[0];
    const { width: approxW, height: approxH } = getTextApproxSize(ann);
    const rot = ann.rotationRad ?? 0;
    const center = getAnnotationCenter(ann);
    const corners = [
      p,
      { x: p.x + approxW, y: p.y },
      { x: p.x + approxW, y: p.y + approxH },
      { x: p.x, y: p.y + approxH },
    ].map((c) => rotatePointAround(c, center, rot));
    return corners.every((c) => pointInRect(c, rect));
  }

  if (ann.kind === 'rect' && ann.points.length >= 2) {
    const [p1, p2] = ann.points;
    const rot = ann.rotationRad ?? 0;
    const center = getAnnotationCenter(ann);
    const corners = [
      { x: p1.x, y: p1.y },
      { x: p2.x, y: p1.y },
      { x: p2.x, y: p2.y },
      { x: p1.x, y: p2.y },
    ].map((pt) => rotatePointAround(pt, center, rot));
    return corners.every((c) => pointInRect(c, rect));
  }

  if (ann.kind === 'ellipse' && ann.points.length >= 2) {
    const [a, b] = ann.points;
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const rx = Math.abs(b.x - a.x) * 0.5;
    const ry = Math.abs(b.y - a.y) * 0.5;
    const rot = ann.rotationRad ?? 0;
    const segments = 32;
    for (let i = 0; i < segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      const pt = rotatePointAround(
        { x: cx + rx * Math.cos(theta), y: cy + ry * Math.sin(theta) },
        { x: cx, y: cy },
        rot
      );
      if (!pointInRect(pt, rect)) return false;
    }
    return true;
  }

  if (ann.kind === 'cloud' && ann.points.length >= 2) {
    const cloudPts = generateRevisionCloudPoints(
      ann.points[0],
      ann.points[1],
      12 / safeZoom
    );
    if (cloudPts.length === 0) return false;
    const rot = ann.rotationRad ?? 0;
    const center = getAnnotationCenter(ann);
    return cloudPts.every((pt) =>
      pointInRect(
        Math.abs(rot) > 1e-6 ? rotatePointAround(pt, center, rot) : pt,
        rect
      )
    );
  }

  return ann.points.length > 0 && ann.points.every((p) => pointInRect(p, rect));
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

/**
 * AutoCAD-style marquee selection:
 * - Left-to-right (end.x >= start.x): Window selection (fully enclosed only)
 * - Right-to-left (end.x < start.x): Crossing selection (intersecting or enclosed)
 */
export function findAnnotationsInMarquee(
  annotations: AnnotationRecord[],
  start: Vec2,
  end: Vec2,
  zoom: number
): string[] {
  const rect = normalizeSelectionRect(start, end);
  const isCrossing = end.x < start.x;
  return annotations
    .filter((ann) =>
      isCrossing
        ? annotationIntersectsRect(ann, rect, zoom)
        : annotationContainedInRect(ann, rect, zoom)
    )
    .map((ann) => ann.id);
}
