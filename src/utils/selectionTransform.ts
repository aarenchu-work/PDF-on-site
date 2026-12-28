import type { AnnotationRecord, Vec2 } from '../types/models';
import { generateRevisionCloudPoints } from '../wasm/cadCoreBridge';
import { getCheckMarkPolylines, getCheckMarkRadiusPt } from './checkmarkGeometry';

export interface BoundsBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface OrientedSelectionBox {
  center: Vec2;
  width: number;
  height: number;
  rotationRad: number;
}

export type TransformHandleKind =
  | 'rotate'
  | 'scale-nw'
  | 'scale-ne'
  | 'scale-se'
  | 'scale-sw';

export function rotatePointAround(pt: Vec2, center: Vec2, angleRad: number): Vec2 {
  if (Math.abs(angleRad) < 1e-9) return pt;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
  };
}

export function getTextApproxSize(ann: AnnotationRecord): { width: number; height: number } {
  const fs = ann.fontSizePt ?? 14;
  const lines = (ann.text ?? '').split('\n');
  const maxChars = Math.max(...lines.map((l) => l.length), 3);
  return {
    width: Math.max(maxChars * fs * 0.62, 40),
    height: Math.max(lines.length * fs * 1.25, fs * 1.4),
  };
}

export function getAnnotationCenter(ann: AnnotationRecord): Vec2 {
  if (
    (ann.kind === 'rect' || ann.kind === 'ellipse' || ann.kind === 'cloud') &&
    ann.points.length >= 2
  ) {
    const [a, b] = ann.points;
    return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
  }
  if (ann.kind === 'text' && ann.points.length >= 1) {
    const p = ann.points[0];
    const { width, height } = getTextApproxSize(ann);
    return { x: p.x + width * 0.5, y: p.y + height * 0.5 };
  }
  if (ann.points.length === 0) return { x: 0, y: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ann.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 };
}

export function getAnnotationLocalBounds(
  ann: AnnotationRecord,
  zoom: number
): BoundsBox {
  const safeZoom = Math.max(zoom, 0.25);

  if (ann.kind === 'count' && ann.points.length >= 1) {
    const p = ann.points[0];
    const r = 11 / safeZoom;
    return { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r };
  }

  if (ann.kind === 'checkmark' && ann.points.length >= 1) {
    const p = ann.points[0];
    const style = ann.checkMarkStyle ?? 'check';
    const radius = getCheckMarkRadiusPt(ann.strokeWidthPt, ann.checkMarkScale ?? 1);
    const strokes = getCheckMarkPolylines(style, p, radius, 0, 16);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const stroke of strokes) {
      for (const pt of stroke) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
    const pad = Math.max(ann.strokeWidthPt * 0.5, 1.5 / safeZoom);
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }

  if (ann.kind === 'text' && ann.points.length >= 1) {
    const p = ann.points[0];
    const { width, height } = getTextApproxSize(ann);
    return { minX: p.x, minY: p.y, maxX: p.x + width, maxY: p.y + height };
  }

  if (ann.kind === 'cloud' && ann.points.length >= 2) {
    const pts = generateRevisionCloudPoints(
      ann.points[0],
      ann.points[1],
      12 / safeZoom
    );
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (Number.isFinite(minX)) {
      return { minX, minY, maxX, maxY };
    }
  }

  if (ann.points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ann.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(ann.strokeWidthPt * 0.5, 2 / safeZoom);
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

export function getAnnotationBounds(ann: AnnotationRecord, zoom: number): BoundsBox {
  const local = getAnnotationLocalBounds(ann, zoom);
  const rot = ann.rotationRad ?? 0;
  if (
    Math.abs(rot) < 1e-6 ||
    !(
      ann.kind === 'rect' ||
      ann.kind === 'ellipse' ||
      ann.kind === 'cloud' ||
      ann.kind === 'text' ||
      ann.kind === 'checkmark'
    )
  ) {
    return local;
  }
  const center = getAnnotationCenter(ann);
  const corners = [
    rotatePointAround({ x: local.minX, y: local.minY }, center, rot),
    rotatePointAround({ x: local.maxX, y: local.minY }, center, rot),
    rotatePointAround({ x: local.maxX, y: local.maxY }, center, rot),
    rotatePointAround({ x: local.minX, y: local.maxY }, center, rot),
  ];
  return {
    minX: Math.min(...corners.map((c) => c.x)),
    minY: Math.min(...corners.map((c) => c.y)),
    maxX: Math.max(...corners.map((c) => c.x)),
    maxY: Math.max(...corners.map((c) => c.y)),
  };
}

export function getSelectionBounds(
  annotations: AnnotationRecord[],
  zoom: number
): BoundsBox | null {
  if (annotations.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ann of annotations) {
    const b = getAnnotationBounds(ann, zoom);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Computes the oriented selection box (plus padding) for rendering & handle placement.
 * Uses the annotation's own orientation when a single rotatable object is selected.
 */
export function getSelectionOrientedBox(
  annotations: AnnotationRecord[],
  zoom: number,
  extraRotationRad = 0
): OrientedSelectionBox | null {
  if (annotations.length === 0) return null;
  const safeZoom = Math.max(zoom, 0.25);
  const pad = 8 / safeZoom;

  if (
    annotations.length === 1 &&
    (annotations[0].kind === 'rect' ||
      annotations[0].kind === 'ellipse' ||
      annotations[0].kind === 'cloud' ||
      annotations[0].kind === 'text' ||
      annotations[0].kind === 'checkmark')
  ) {
    const ann = annotations[0];
    const local = getAnnotationLocalBounds(ann, zoom);
    const center = getAnnotationCenter(ann);
    return {
      center,
      width: Math.max(local.maxX - local.minX + pad * 2, 16 / safeZoom),
      height: Math.max(local.maxY - local.minY + pad * 2, 16 / safeZoom),
      rotationRad: (ann.rotationRad ?? 0) + extraRotationRad,
    };
  }

  const bounds = getSelectionBounds(annotations, zoom);
  if (!bounds) return null;
  return {
    center: {
      x: (bounds.minX + bounds.maxX) * 0.5,
      y: (bounds.minY + bounds.maxY) * 0.5,
    },
    width: Math.max(bounds.maxX - bounds.minX + pad * 2, 16 / safeZoom),
    height: Math.max(bounds.maxY - bounds.minY + pad * 2, 16 / safeZoom),
    rotationRad: extraRotationRad,
  };
}

export function getOrientedBoxHandlePositions(
  box: OrientedSelectionBox,
  zoom: number
): Record<TransformHandleKind, Vec2> {
  const safeZoom = Math.max(zoom, 0.25);
  const hw = box.width * 0.5;
  const hh = box.height * 0.5;
  const rotStem = 22 / safeZoom;
  return {
    'scale-nw': rotatePointAround(
      { x: box.center.x - hw, y: box.center.y - hh },
      box.center,
      box.rotationRad
    ),
    'scale-ne': rotatePointAround(
      { x: box.center.x + hw, y: box.center.y - hh },
      box.center,
      box.rotationRad
    ),
    'scale-se': rotatePointAround(
      { x: box.center.x + hw, y: box.center.y + hh },
      box.center,
      box.rotationRad
    ),
    'scale-sw': rotatePointAround(
      { x: box.center.x - hw, y: box.center.y + hh },
      box.center,
      box.rotationRad
    ),
    rotate: rotatePointAround(
      { x: box.center.x, y: box.center.y - hh - rotStem },
      box.center,
      box.rotationRad
    ),
  };
}

export function hitTestSelectionHandle(
  pt: Vec2,
  box: OrientedSelectionBox,
  zoom: number
): TransformHandleKind | null {
  const safeZoom = Math.max(zoom, 0.25);
  const handles = getOrientedBoxHandlePositions(box, zoom);
  const rotateHitRadius = 15 / safeZoom;
  const scaleHitRadius = 13 / safeZoom;

  if (
    Math.hypot(pt.x - handles.rotate.x, pt.y - handles.rotate.y) <= rotateHitRadius
  ) {
    return 'rotate';
  }

  for (const key of ['scale-nw', 'scale-ne', 'scale-se', 'scale-sw'] as const) {
    const hp = handles[key];
    if (Math.hypot(pt.x - hp.x, pt.y - hp.y) <= scaleHitRadius) {
      return key;
    }
  }
  return null;
}

export function scaleAnnotationFromPivot(
  ann: AnnotationRecord,
  pivot: Vec2,
  scale: number
): AnnotationRecord {
  const clamped = Math.max(0.1, Math.min(scale, 20));
  const scaledPoints = ann.points.map((p) => ({
    x: pivot.x + (p.x - pivot.x) * clamped,
    y: pivot.y + (p.y - pivot.y) * clamped,
  }));
  if (ann.kind === 'text') {
    return {
      ...ann,
      points: scaledPoints,
      fontSizePt: Math.max(
        6,
        Math.min(120, Math.round((ann.fontSizePt ?? 14) * clamped * 10) / 10)
      ),
    };
  }
  if (ann.kind === 'checkmark') {
    return {
      ...ann,
      points: scaledPoints,
      checkMarkScale: Math.max(
        0.25,
        Math.min(10, Math.round((ann.checkMarkScale ?? 1) * clamped * 100) / 100)
      ),
    };
  }
  return {
    ...ann,
    points: scaledPoints,
  };
}

export function rotateAnnotationAround(
  ann: AnnotationRecord,
  pivot: Vec2,
  deltaRad: number
): AnnotationRecord {
  if (
    ann.kind === 'rect' ||
    ann.kind === 'ellipse' ||
    ann.kind === 'cloud' ||
    ann.kind === 'text' ||
    ann.kind === 'checkmark'
  ) {
    const center = getAnnotationCenter(ann);
    const nextCenter = rotatePointAround(center, pivot, deltaRad);
    const dx = nextCenter.x - center.x;
    const dy = nextCenter.y - center.y;
    return {
      ...ann,
      points: ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      rotationRad: (ann.rotationRad ?? 0) + deltaRad,
    };
  }

  return {
    ...ann,
    points: ann.points.map((p) => rotatePointAround(p, pivot, deltaRad)),
  };
}
