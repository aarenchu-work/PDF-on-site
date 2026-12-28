import type { AnnotationRecord, CheckMarkStyle, Vec2 } from '../types/models';

export const CHECKMARK_CIRCLE_RATIO = 0.78;

/**
 * Returns the fixed PDF paper-space radius (in pt) for a check mark stamp,
 * scaled gently by stroke width and any user resize multiplier.
 */
export function getCheckMarkRadiusPt(
  strokeWidthPt: number,
  checkMarkScale = 1
): number {
  const safeScale = Math.max(0.25, Math.min(checkMarkScale, 20));
  const baseRadius = 11 + Math.max(0, strokeWidthPt - 1.5) * 0.45;
  return baseRadius * safeScale;
}

export function getCheckMarkCircleRadiusPt(radiusPt: number): number {
  return radiusPt * CHECKMARK_CIRCLE_RATIO;
}

function rotatePoint(pt: Vec2, center: Vec2, angleRad: number): Vec2 {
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

/**
 * Returns the Y-down polyline strokes (in PDF pt coordinates) for vector rendering,
 * hit-testing, and endpoint snapping. Circles return a sampled closed polygon.
 */
export function getCheckMarkPolylines(
  style: CheckMarkStyle,
  center: Vec2,
  radiusPt: number,
  rotationRad = 0,
  circleSegments = 32
): Vec2[][] {
  const r = radiusPt;
  let localStrokes: Vec2[][];

  if (style === 'check') {
    localStrokes = [
      [
        { x: -0.78 * r, y: 0.05 * r },
        { x: -0.18 * r, y: 0.68 * r },
        { x: 0.84 * r, y: -0.66 * r },
      ],
    ];
  } else if (style === 'cross') {
    localStrokes = [
      [
        { x: -0.68 * r, y: -0.68 * r },
        { x: 0.68 * r, y: 0.68 * r },
      ],
      [
        { x: 0.68 * r, y: -0.68 * r },
        { x: -0.68 * r, y: 0.68 * r },
      ],
    ];
  } else if (style === 'triangle') {
    const top = { x: 0, y: -0.82 * r };
    const bottomRight = { x: 0.78 * r, y: 0.56 * r };
    const bottomLeft = { x: -0.78 * r, y: 0.56 * r };
    localStrokes = [[top, bottomRight, bottomLeft, top]];
  } else {
    const cr = getCheckMarkCircleRadiusPt(r);
    const ring: Vec2[] = [];
    for (let i = 0; i <= circleSegments; i++) {
      const theta = (i / circleSegments) * Math.PI * 2;
      ring.push({ x: cr * Math.cos(theta), y: cr * Math.sin(theta) });
    }
    localStrokes = [ring];
  }

  return localStrokes.map((stroke) =>
    stroke.map((offset) => {
      const pt = { x: center.x + offset.x, y: center.y + offset.y };
      return rotatePoint(pt, center, rotationRad);
    })
  );
}

export function getCheckMarkPolylinesForAnnotation(
  ann: AnnotationRecord,
  circleSegments = 32
): Vec2[][] {
  if (ann.points.length === 0) return [];
  const style: CheckMarkStyle = ann.checkMarkStyle ?? 'check';
  const radius = getCheckMarkRadiusPt(ann.strokeWidthPt, ann.checkMarkScale ?? 1);
  return getCheckMarkPolylines(
    style,
    ann.points[0],
    radius,
    ann.rotationRad ?? 0,
    circleSegments
  );
}
