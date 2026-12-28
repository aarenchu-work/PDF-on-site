import type { AnnotationKind, AnnotationRecord, OrthoSnapDeg, Vec2 } from '../types/models';
import {
  generateRevisionCloudPoints,
  simplifyPolylineRdp,
  snapOrthoStep,
} from '../wasm/cadCoreBridge';
import { getAnnotationCenter, rotatePointAround } from './selectionTransform';
import { getCheckMarkPolylinesForAnnotation } from './checkmarkGeometry';

export interface RecognizedShape {
  kind: AnnotationKind;
  points: Vec2[];
  isStraightRulerLine: boolean;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return a;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  return dist(p, closestPointOnSegment(p, a, b));
}

/**
 * Snaps a point onto the nearest vertex/endpoint or edge/perimeter of any visible shape.
 * Vertices/endpoints are prioritized over edges within the snap radius.
 */
export function snapPointToAnnotations(
  pt: Vec2,
  annotations: AnnotationRecord[],
  zoom: number
): Vec2 | null {
  if (annotations.length === 0) return null;
  const safeZoom = Math.max(zoom, 0.25);
  const vertexSnapRadius = 28 / safeZoom;
  const edgeSnapRadius = 22 / safeZoom;

  let bestVertex: Vec2 | null = null;
  let bestVertexDist = vertexSnapRadius;
  let bestEdge: Vec2 | null = null;
  let bestEdgeDist = edgeSnapRadius;

  const considerVertex = (v: Vec2) => {
    const d = dist(pt, v);
    if (d <= bestVertexDist) {
      bestVertexDist = d;
      bestVertex = v;
    }
  };

  const considerSegment = (a: Vec2, b: Vec2) => {
    const cp = closestPointOnSegment(pt, a, b);
    const d = dist(pt, cp);
    if (d <= bestEdgeDist) {
      bestEdgeDist = d;
      bestEdge = cp;
    }
  };

  for (const ann of annotations) {
    if (ann.kind === 'count' && ann.points.length >= 1) {
      considerVertex(ann.points[0]);
      continue;
    }

    if (ann.kind === 'checkmark' && ann.points.length >= 1) {
      const strokes = getCheckMarkPolylinesForAnnotation(ann, 32);
      for (const stroke of strokes) {
        for (let i = 0; i < stroke.length; i++) {
          considerVertex(stroke[i]);
          if (i + 1 < stroke.length) {
            considerSegment(stroke[i], stroke[i + 1]);
          }
        }
      }
      continue;
    }

    if (ann.kind === 'text' && ann.points.length >= 1) {
      const fs = ann.fontSizePt ?? 14;
      const approxW = Math.max((ann.text?.length ?? 4) * fs * 0.6, 40);
      const approxH = fs * 1.4;
      const p = ann.points[0];
      const rot = ann.rotationRad ?? 0;
      const center = getAnnotationCenter(ann);
      const corners = [
        p,
        { x: p.x + approxW, y: p.y },
        { x: p.x + approxW, y: p.y + approxH },
        { x: p.x, y: p.y + approxH },
      ].map((c) => rotatePointAround(c, center, rot));
      for (let i = 0; i < 4; i++) {
        considerVertex(corners[i]);
        considerSegment(corners[i], corners[(i + 1) % 4]);
      }
      continue;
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
      ].map((c) => rotatePointAround(c, center, rot));
      for (let i = 0; i < 4; i++) {
        considerVertex(corners[i]);
        considerSegment(corners[i], corners[(i + 1) % 4]);
      }
      continue;
    }

    if (ann.kind === 'ellipse' && ann.points.length >= 2) {
      const [a, b] = ann.points;
      const cx = (a.x + b.x) * 0.5;
      const cy = (a.y + b.y) * 0.5;
      const rx = Math.abs(b.x - a.x) * 0.5;
      const ry = Math.abs(b.y - a.y) * 0.5;
      const rot = ann.rotationRad ?? 0;
      const center = { x: cx, y: cy };
      considerVertex(rotatePointAround({ x: cx, y: cy - ry }, center, rot));
      considerVertex(rotatePointAround({ x: cx + rx, y: cy }, center, rot));
      considerVertex(rotatePointAround({ x: cx, y: cy + ry }, center, rot));
      considerVertex(rotatePointAround({ x: cx - rx, y: cy }, center, rot));
      const segments = 64;
      let prevPt: Vec2 | null = null;
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const curPt = rotatePointAround(
          { x: cx + rx * Math.cos(theta), y: cy + ry * Math.sin(theta) },
          center,
          rot
        );
        if (prevPt) considerSegment(prevPt, curPt);
        prevPt = curPt;
      }
      continue;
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
      for (let i = 0; i < finalPts.length - 1; i++) {
        considerSegment(finalPts[i], finalPts[i + 1]);
      }
      continue;
    }

    const pts = ann.points;
    if (pts.length === 1) {
      considerVertex(pts[0]);
    } else if (pts.length >= 2) {
      if (pts.length <= 8) {
        for (const v of pts) considerVertex(v);
      } else {
        considerVertex(pts[0]);
        considerVertex(pts[pts.length - 1]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        considerSegment(pts[i], pts[i + 1]);
      }
    }
  }

  if (bestVertex) return bestVertex;
  return bestEdge;
}

function computePathLength(pts: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1], pts[i]);
  }
  return total;
}

function resampleClosedPolyline(pts: Vec2[], count: number): Vec2[] {
  const closed =
    dist(pts[0], pts[pts.length - 1]) > 1e-6 ? [...pts, pts[0]] : [...pts];
  const cum: number[] = [0];
  for (let i = 1; i < closed.length; i++) {
    cum.push(cum[i - 1] + dist(closed[i - 1], closed[i]));
  }
  const totalLen = cum[cum.length - 1];
  if (totalLen < 1e-6) return closed;

  const out: Vec2[] = [];
  let segIdx = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * totalLen;
    while (segIdx < cum.length - 2 && cum[segIdx + 1] < target) {
      segIdx++;
    }
    const segLen = cum[segIdx + 1] - cum[segIdx];
    const t = segLen > 1e-9 ? (target - cum[segIdx]) / segLen : 0;
    const a = closed[segIdx];
    const b = closed[segIdx + 1];
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return out;
}

function extractClosedPolygonVertices(pts: Vec2[], diag: number): Vec2[] {
  const closed =
    dist(pts[0], pts[pts.length - 1]) > 1e-6 ? [...pts, pts[0]] : [...pts];
  const simplified = simplifyPolylineRdp(closed, diag * 0.06);
  // Drop trailing closing point if present
  const verts =
    simplified.length > 1 && dist(simplified[0], simplified[simplified.length - 1]) < diag * 0.1
      ? simplified.slice(0, -1)
      : [...simplified];

  // Merge adjacent vertices that are very close, and prune nearly collinear corners
  let changed = true;
  let current = verts;
  for (let pass = 0; pass < 16 && changed && current.length > 2; pass++) {
    changed = false;
    const next: Vec2[] = [];
    for (let i = 0; i < current.length; i++) {
      const prev = current[(i - 1 + current.length) % current.length];
      const curr = current[i];
      const nxt = current[(i + 1) % current.length];

      if (dist(curr, nxt) < diag * 0.11) {
        const mid = { x: (curr.x + nxt.x) * 0.5, y: (curr.y + nxt.y) * 0.5 };
        if (i === current.length - 1 && next.length > 0) {
          next[0] = mid;
        } else {
          next.push(mid);
          i++; // skip nxt
        }
        changed = true;
        continue;
      }

      const v1x = prev.x - curr.x;
      const v1y = prev.y - curr.y;
      const v2x = nxt.x - curr.x;
      const v2y = nxt.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        const angleDeg = (Math.acos(cos) * 180) / Math.PI;
        if (angleDeg > 158) {
          changed = true;
          continue; // nearly collinear edge midpoint
        }
      }
      next.push(curr);
    }
    current = next;
  }

  return current;
}

function polygonEdgeErrors(
  samples: Vec2[],
  verts: Vec2[],
  diag: number
): { rmsNorm: number; maxNorm: number } {
  let sqSum = 0;
  let maxD = 0;
  for (const p of samples) {
    let minD = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      const d = pointToSegmentDist(p, a, b);
      if (d < minD) minD = d;
    }
    sqSum += minD * minD;
    if (minD > maxD) maxD = minD;
  }
  return {
    rmsNorm: Math.sqrt(sqSum / samples.length) / diag,
    maxNorm: maxD / diag,
  };
}

function snapNearCardinal(anchor: Vec2, target: Vec2, toleranceDeg: number): Vec2 {
  const dx = target.x - anchor.x;
  const dy = target.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return target;
  const angleRad = Math.atan2(dy, dx);
  const step = Math.PI / 2;
  const nearest = Math.round(angleRad / step) * step;
  const diffDeg = (Math.abs(angleRad - nearest) * 180) / Math.PI;
  if (diffDeg <= toleranceDeg) {
    return {
      x: anchor.x + len * Math.cos(nearest),
      y: anchor.y + len * Math.sin(nearest),
    };
  }
  return target;
}

function buildRotatedRect(samples: Vec2[], verts: Vec2[]): Vec2[] {
  // Average edge orientation modulo 90 degrees using 4*theta circular mean
  let sumSin = 0;
  let sumCos = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const theta = Math.atan2(dy, dx);
    sumCos += len * Math.cos(4 * theta);
    sumSin += len * Math.sin(4 * theta);
  }
  const baseAngle = Math.atan2(sumSin, sumCos) / 4;
  const ux = Math.cos(baseAngle);
  const uy = Math.sin(baseAngle);
  const vx = -uy;
  const vy = ux;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of samples) {
    const u = p.x * ux + p.y * uy;
    const v = p.x * vx + p.y * vy;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const fromUV = (u: number, v: number): Vec2 => ({
    x: u * ux + v * vx,
    y: u * uy + v * vy,
  });

  const c0 = fromUV(minU, minV);
  const c1 = fromUV(maxU, minV);
  const c2 = fromUV(maxU, maxV);
  const c3 = fromUV(minU, maxV);
  return [c0, c1, c2, c3, c0];
}

/**
 * Recognizes common CAD/markup geometric shapes from a freehand pen stroke:
 * straight line, circle, ellipse, rectangle (axis-aligned or rotated), or triangle.
 * Returns null when the stroke looks like handwriting or an unrecognized freehand curve.
 */
export function recognizePenShape(
  points: Vec2[],
  zoom: number,
  orthoSnapDeg: OrthoSnapDeg = 0,
  snapTargets: AnnotationRecord[] = []
): RecognizedShape | null {
  if (points.length < 3) return null;

  const safeZoom = Math.max(zoom, 0.25);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  const pathLen = computePathLength(points);

  // Ignore tiny handwriting strokes / taps
  if (diag * safeZoom < 28 || pathLen * safeZoom < 36) {
    return null;
  }

  const start = points[0];
  const end = points[points.length - 1];
  const directDist = dist(start, end);

  // 1. Straight line check
  if (directDist * safeZoom >= 32 && pathLen / directDist <= 1.12) {
    let maxPerp = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const d = pointToSegmentDist(points[i], start, end);
      if (d > maxPerp) maxPerp = d;
    }
    if (maxPerp / directDist <= 0.055 && maxPerp * safeZoom <= 14) {
      const snappedStart =
        snapPointToAnnotations(start, snapTargets, zoom) ?? start;
      const targetEndSnap = snapPointToAnnotations(end, snapTargets, zoom);
      const finalEnd =
        targetEndSnap ??
        (orthoSnapDeg > 0
          ? snapOrthoStep(snappedStart, end, orthoSnapDeg)
          : snapNearCardinal(snappedStart, end, 3));
      if (dist(snappedStart, finalEnd) >= 2 / safeZoom) {
        return {
          kind: 'stroke',
          points: [snappedStart, finalEnd],
          isStraightRulerLine: true,
        };
      }
    }
  }

  // 2. Closed shape checks (require sufficient closure and perimeter)
  const gap = dist(start, end);
  if (gap > Math.max(diag * 0.35, 26 / safeZoom) || pathLen < diag * 1.85) {
    return null;
  }

  const samples = resampleClosedPolyline(points, 64);

  // Evaluate Polygon (Triangle / Rectangle) fit first, and Circle / Ellipse fit
  const verts = extractClosedPolygonVertices(points, diag);
  let polyMatch: { shape: RecognizedShape; rmsNorm: number } | null = null;

  if (verts.length === 3) {
    const side0 = dist(verts[0], verts[1]);
    const side1 = dist(verts[1], verts[2]);
    const side2 = dist(verts[2], verts[0]);
    if (Math.min(side0, side1, side2) >= diag * 0.18) {
      const errs = polygonEdgeErrors(samples, verts, diag);
      if (errs.rmsNorm <= 0.055 && errs.maxNorm <= 0.12) {
        polyMatch = {
          shape: {
            kind: 'stroke',
            points: [verts[0], verts[1], verts[2], verts[0]],
            isStraightRulerLine: false,
          },
          rmsNorm: errs.rmsNorm,
        };
      }
    }
  } else if (verts.length === 4) {
    let minSide = Infinity;
    let rightAnglesOk = true;
    let axisAlignedOk = true;

    for (let i = 0; i < 4; i++) {
      const prev = verts[(i + 3) % 4];
      const curr = verts[i];
      const nxt = verts[(i + 1) % 4];
      const sLen = dist(curr, nxt);
      if (sLen < minSide) minSide = sLen;

      const v1x = prev.x - curr.x;
      const v1y = prev.y - curr.y;
      const v2x = nxt.x - curr.x;
      const v2y = nxt.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-6 || l2 < 1e-6) {
        rightAnglesOk = false;
        break;
      }
      const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const deg = (Math.acos(cos) * 180) / Math.PI;
      if (Math.abs(deg - 90) > 24) {
        rightAnglesOk = false;
        break;
      }

      const edgeAngleDeg = Math.abs((Math.atan2(nxt.y - curr.y, nxt.x - curr.x) * 180) / Math.PI);
      const mod90 = edgeAngleDeg % 90;
      if (Math.min(mod90, 90 - mod90) > 15) {
        axisAlignedOk = false;
      }
    }

    if (rightAnglesOk && minSide >= diag * 0.14) {
      const errs = polygonEdgeErrors(samples, verts, diag);
      if (errs.rmsNorm <= 0.055 && errs.maxNorm <= 0.12) {
        polyMatch = {
          shape: axisAlignedOk
            ? {
                kind: 'rect',
                points: [
                  { x: minX, y: minY },
                  { x: maxX, y: maxY },
                ],
                isStraightRulerLine: false,
              }
            : {
                kind: 'stroke',
                points: buildRotatedRect(samples, verts),
                isStraightRulerLine: false,
              },
          rmsNorm: errs.rmsNorm,
        };
      }
    }
  }

  // Evaluate Circle / Ellipse fit on resampled closed points
  let cx = 0;
  let cy = 0;
  for (const p of samples) {
    cx += p.x;
    cy += p.y;
  }
  cx /= samples.length;
  cy /= samples.length;

  const radii = samples.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const meanR = radii.reduce((a, b) => a + b, 0) / radii.length;
  let circleSqSum = 0;
  let circleMaxErr = 0;
  if (meanR > 1e-6) {
    for (const r of radii) {
      const err = Math.abs(r - meanR) / meanR;
      circleSqSum += err * err;
      if (err > circleMaxErr) circleMaxErr = err;
    }
  }
  const circleRms = Math.sqrt(circleSqSum / radii.length);

  const rx = w * 0.5;
  const ry = h * 0.5;
  const ecx = (minX + maxX) * 0.5;
  const ecy = (minY + maxY) * 0.5;
  let ellipseSqSum = 0;
  let ellipseMaxErr = 0;
  if (rx > 2 && ry > 2) {
    for (const p of samples) {
      const d = Math.hypot((p.x - ecx) / rx, (p.y - ecy) / ry);
      const err = Math.abs(d - 1);
      ellipseSqSum += err * err;
      if (err > ellipseMaxErr) ellipseMaxErr = err;
    }
  }
  const ellipseRms = Math.sqrt(ellipseSqSum / samples.length);

  let ellipseMatch: { shape: RecognizedShape; rmsNorm: number } | null = null;
  const aspectRatio = rx > 0 && ry > 0 ? Math.min(rx, ry) / Math.max(rx, ry) : 0;

  if (circleRms <= 0.11 && circleMaxErr <= 0.22 && aspectRatio >= 0.84) {
    ellipseMatch = {
      shape: {
        kind: 'ellipse',
        points: [
          { x: cx - meanR, y: cy - meanR },
          { x: cx + meanR, y: cy + meanR },
        ],
        isStraightRulerLine: false,
      },
      rmsNorm: circleRms * 0.5,
    };
  } else if (
    rx > 4 &&
    ry > 4 &&
    ellipseRms <= 0.11 &&
    ellipseMaxErr <= 0.24
  ) {
    ellipseMatch = {
      shape: {
        kind: 'ellipse',
        points: [
          { x: minX, y: minY },
          { x: maxX, y: maxY },
        ],
        isStraightRulerLine: false,
      },
      rmsNorm: ellipseRms * 0.5,
    };
  }

  if (polyMatch && ellipseMatch) {
    return polyMatch.rmsNorm <= ellipseMatch.rmsNorm
      ? polyMatch.shape
      : ellipseMatch.shape;
  }
  return polyMatch?.shape ?? ellipseMatch?.shape ?? null;
}
