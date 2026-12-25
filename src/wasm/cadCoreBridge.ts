import type {
  CalibrationSegment,
  LengthUnit,
  SimilarityTransform2D,
  Vec2,
  ViewportState,
} from '../types/models';

export interface SegmentResidual {
  index: number;
  pdfLengthPt: number;
  inputLengthMm: number;
  fittedLengthMm: number;
  individualMmPerPt: number;
  deviationPercent: number;
  isHorizontalDominant: boolean;
}

export interface MultiPointWasmResult {
  mmPerPdfPoint: number;
  equivalentRatio: number;
  maxDeviationPercent: number;
  rmsDeviationPercent: number;
  xyAnisotropyPercent?: number;
  quality: 'excellent' | 'acceptable' | 'warning';
  segments: SegmentResidual[];
}

export interface RulerSpecInput {
  center: Vec2;
  angleRad: number;
  lengthPt: number;
  halfWidthPt: number;
}

export interface RulerSnapResult {
  snapped: boolean;
  edgeSign: number;
  point: Vec2;
  alongPt: number;
}

export interface AngleSnapResult {
  angleRad: number;
  snapped: boolean;
  snappedDeg: number;
}

export interface StrokeHitCandidate {
  id: string;
  points: Vec2[];
  halfStrokePt: number;
}

export interface VersionDagNodeInput {
  id: string;
  parentId: string | null;
  timestamp: string;
}

export interface VersionDagValidation {
  valid: boolean;
  rootCount: number;
  nodeCount: number;
  error?: string;
}

interface CadCoreWasmExports {
  cad_core_version: () => string;
  wasm_compute_fit_viewport: (
    pageW: number,
    pageH: number,
    containerW: number,
    containerH: number,
    padding: number
  ) => ViewportState;
  wasm_pdf_to_screen: (vp: ViewportState, pt: Vec2) => Vec2;
  wasm_screen_to_pdf: (vp: ViewportState, pt: Vec2) => Vec2;
  wasm_snap_ortho_45: (anchor: Vec2, target: Vec2) => Vec2;
  wasm_measure_distance_mm: (a: Vec2, b: Vec2, mmPerPt: number) => number;
  wasm_solve_multi_point_calibration: (segments: CalibrationSegment[]) => MultiPointWasmResult;
  wasm_solve_two_point_calibration: (segment: CalibrationSegment) => MultiPointWasmResult;
  wasm_preset_mm_per_pt: (denominator: number) => number;
  wasm_ruler_contains_point: (ruler: RulerSpecInput, pt: Vec2, marginPt: number) => boolean;
  wasm_snap_to_ruler_edge: (
    ruler: RulerSpecInput,
    pt: Vec2,
    snapMarginPt: number
  ) => RulerSnapResult;
  wasm_project_onto_ruler_edge: (
    ruler: RulerSpecInput,
    edgeSign: number,
    pt: Vec2
  ) => Vec2;
  wasm_snap_ruler_angle: (angleRad: number, toleranceDeg: number) => AngleSnapResult;
  wasm_find_hit_stroke: (
    candidates: StrokeHitCandidate[],
    target: Vec2,
    extraTolerancePt: number
  ) => string | undefined;
  wasm_erase_polyline_path: (
    points: Vec2[],
    target: Vec2,
    radiusPt: number
  ) => Vec2[][];
  wasm_simplify_polyline_rdp: (points: Vec2[], epsilon: number) => Vec2[];
  wasm_generate_revision_cloud: (a: Vec2, b: Vec2, arcRadiusPt: number) => Vec2[];
  wasm_compute_one_point_alignment: (src: Vec2, dst: Vec2) => SimilarityTransform2D;
  wasm_compute_two_point_alignment: (
    srcA: Vec2,
    srcB: Vec2,
    dstA: Vec2,
    dstB: Vec2,
    allowRotation: boolean
  ) => SimilarityTransform2D;
  wasm_transform_points: (points: Vec2[], tf: SimilarityTransform2D) => Vec2[];
  wasm_validate_version_dag: (nodes: VersionDagNodeInput[]) => VersionDagValidation;
}

let wasmExports: CadCoreWasmExports | null = null;
let initPromise: Promise<boolean> | null = null;

export async function initCadCore(): Promise<boolean> {
  if (wasmExports) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const mod = await import('./cad-core/cad_core.js');
      await mod.default();
      wasmExports = mod as unknown as CadCoreWasmExports;
      return true;
    } catch (err) {
      console.warn('cad-core WASM unavailable, using TypeScript fallback:', err);
      return false;
    }
  })();

  return initPromise;
}

export function isCadCoreWasmReady(): boolean {
  return wasmExports !== null;
}

export function unitToMm(value: number, unit: LengthUnit): number {
  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * 10;
    case 'm':
      return value * 1000;
    case 'in':
      return value * 25.4;
    case 'ft':
      return value * 304.8;
  }
}

export function mmToUnit(mm: number, unit: LengthUnit): number {
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / 10;
    case 'm':
      return mm / 1000;
    case 'in':
      return mm / 25.4;
    case 'ft':
      return mm / 304.8;
  }
}

export function formatLengthFromMm(mm: number, unit: LengthUnit): string {
  const val = mmToUnit(mm, unit);
  if (unit === 'mm') return `${Math.round(val)} mm`;
  if (unit === 'cm') return `${val.toFixed(1)} cm`;
  if (unit === 'm') return `${val.toFixed(3)} m`;
  if (unit === 'in') return `${val.toFixed(2)} in`;
  return `${val.toFixed(2)} ft`;
}

export function computeFitViewport(
  pageWidthPt: number,
  pageHeightPt: number,
  containerWidth: number,
  containerHeight: number,
  paddingPx = 28
): ViewportState {
  if (wasmExports) {
    return wasmExports.wasm_compute_fit_viewport(
      pageWidthPt,
      pageHeightPt,
      containerWidth,
      containerHeight,
      paddingPx
    );
  }
  const availW = Math.max(containerWidth - paddingPx * 2, 64);
  const availH = Math.max(containerHeight - paddingPx * 2, 64);
  const zoom = Math.min(Math.max(Math.min(availW / pageWidthPt, availH / pageHeightPt), 0.05), 16);
  return {
    offset_x: (containerWidth - pageWidthPt * zoom) * 0.5,
    offset_y: (containerHeight - pageHeightPt * zoom) * 0.5,
    zoom,
  };
}

export function pdfToScreen(vp: ViewportState, pt: Vec2): Vec2 {
  if (wasmExports) return wasmExports.wasm_pdf_to_screen(vp, pt);
  return { x: pt.x * vp.zoom + vp.offset_x, y: pt.y * vp.zoom + vp.offset_y };
}

export function screenToPdf(vp: ViewportState, pt: Vec2): Vec2 {
  if (wasmExports) return wasmExports.wasm_screen_to_pdf(vp, pt);
  const safeZoom = Math.abs(vp.zoom) < 1e-6 ? 1 : vp.zoom;
  return { x: (pt.x - vp.offset_x) / safeZoom, y: (pt.y - vp.offset_y) / safeZoom };
}

/**
 * Snaps `target` relative to `anchor` onto the nearest `stepDeg`-degree increment.
 * Returns `target` unchanged when `stepDeg <= 0`.
 */
export function snapOrthoStep(anchor: Vec2, target: Vec2, stepDeg: number): Vec2 {
  if (stepDeg <= 0) return target;
  if (stepDeg === 45 && wasmExports) return wasmExports.wasm_snap_ortho_45(anchor, target);
  const dx = target.x - anchor.x;
  const dy = target.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return target;
  const step = (stepDeg * Math.PI) / 180;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / step) * step;
  return {
    x: anchor.x + len * Math.cos(snappedAngle),
    y: anchor.y + len * Math.sin(snappedAngle),
  };
}

export function snapOrtho45(anchor: Vec2, target: Vec2): Vec2 {
  return snapOrthoStep(anchor, target, 45);
}

export function measureDistanceMm(a: Vec2, b: Vec2, mmPerPt: number): number {
  if (wasmExports) return wasmExports.wasm_measure_distance_mm(a, b, mmPerPt);
  return Math.hypot(b.x - a.x, b.y - a.y) * mmPerPt;
}

export function rulerContainsPoint(
  ruler: RulerSpecInput,
  pt: Vec2,
  marginPt: number
): boolean {
  if (wasmExports) return wasmExports.wasm_ruler_contains_point(ruler, pt, marginPt);
  const c = Math.cos(ruler.angleRad);
  const s = Math.sin(ruler.angleRad);
  const dx = pt.x - ruler.center.x;
  const dy = pt.y - ruler.center.y;
  const along = dx * c + dy * s;
  const perp = -dx * s + dy * c;
  return (
    Math.abs(along) <= ruler.lengthPt * 0.5 + marginPt &&
    Math.abs(perp) <= ruler.halfWidthPt + marginPt
  );
}

export function snapToRulerEdge(
  ruler: RulerSpecInput,
  pt: Vec2,
  snapMarginPt: number
): RulerSnapResult {
  if (wasmExports) return wasmExports.wasm_snap_to_ruler_edge(ruler, pt, snapMarginPt);
  const c = Math.cos(ruler.angleRad);
  const s = Math.sin(ruler.angleRad);
  const dx = pt.x - ruler.center.x;
  const dy = pt.y - ruler.center.y;
  const along = dx * c + dy * s;
  const perp = -dx * s + dy * c;
  if (Math.abs(along) > ruler.lengthPt * 0.5 + snapMarginPt) {
    return { snapped: false, edgeSign: 0, point: pt, alongPt: along };
  }
  const dPos = Math.abs(perp - ruler.halfWidthPt);
  const dNeg = Math.abs(perp + ruler.halfWidthPt);
  if (dPos <= snapMarginPt && dPos <= dNeg) {
    return {
      snapped: true,
      edgeSign: 1,
      point: {
        x: ruler.center.x + along * c - ruler.halfWidthPt * s,
        y: ruler.center.y + along * s + ruler.halfWidthPt * c,
      },
      alongPt: along,
    };
  }
  if (dNeg <= snapMarginPt) {
    return {
      snapped: true,
      edgeSign: -1,
      point: {
        x: ruler.center.x + along * c + ruler.halfWidthPt * s,
        y: ruler.center.y + along * s - ruler.halfWidthPt * c,
      },
      alongPt: along,
    };
  }
  return { snapped: false, edgeSign: 0, point: pt, alongPt: along };
}

export function projectOntoRulerEdge(
  ruler: RulerSpecInput,
  edgeSign: number,
  pt: Vec2
): Vec2 {
  if (wasmExports) return wasmExports.wasm_project_onto_ruler_edge(ruler, edgeSign, pt);
  const c = Math.cos(ruler.angleRad);
  const s = Math.sin(ruler.angleRad);
  const along = (pt.x - ruler.center.x) * c + (pt.y - ruler.center.y) * s;
  const sign = edgeSign >= 0 ? 1 : -1;
  return {
    x: ruler.center.x + along * c - sign * ruler.halfWidthPt * s,
    y: ruler.center.y + along * s + sign * ruler.halfWidthPt * c,
  };
}

export function snapRulerAngle(angleRad: number, toleranceDeg = 2.5): AngleSnapResult {
  if (wasmExports) return wasmExports.wasm_snap_ruler_angle(angleRad, toleranceDeg);
  const deg = (angleRad * 180) / Math.PI;
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  const nearest45 = Math.round(wrapped / 45) * 45;
  if (Math.abs(wrapped - nearest45) <= toleranceDeg) {
    const normalizedDeg = Math.abs(nearest45 + 180) < 1e-6 ? 180 : nearest45;
    return {
      angleRad: (normalizedDeg * Math.PI) / 180,
      snapped: true,
      snappedDeg: normalizedDeg,
    };
  }
  return {
    angleRad: (wrapped * Math.PI) / 180,
    snapped: false,
    snappedDeg: wrapped,
  };
}

export function findHitStroke(
  candidates: StrokeHitCandidate[],
  target: Vec2,
  extraTolerancePt: number
): string | null {
  if (wasmExports) {
    return wasmExports.wasm_find_hit_stroke(candidates, target, extraTolerancePt) ?? null;
  }
  for (let i = candidates.length - 1; i >= 0; i--) {
    const c = candidates[i];
    const tol = Math.max(c.halfStrokePt, 0.5) + extraTolerancePt;
    if (c.points.length === 1) {
      const d = Math.hypot(target.x - c.points[0].x, target.y - c.points[0].y);
      if (d <= tol) return c.id;
    }
    for (let j = 0; j < c.points.length - 1; j++) {
      const a = c.points[j];
      const b = c.points[j + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      const t =
        lenSq < 1e-12
          ? 0
          : Math.min(Math.max(((target.x - a.x) * abx + (target.y - a.y) * aby) / lenSq, 0), 1);
      const dist = Math.hypot(target.x - (a.x + t * abx), target.y - (a.y + t * aby));
      if (dist <= tol) return c.id;
    }
  }
  return null;
}

export function simplifyPolylineRdp(points: Vec2[], epsilon: number): Vec2[] {
  if (wasmExports) return wasmExports.wasm_simplify_polyline_rdp(points, epsilon);
  return points;
}

export function erasePolylinePath(
  points: Vec2[],
  target: Vec2,
  radiusPt: number
): Vec2[][] {
  if (wasmExports) return wasmExports.wasm_erase_polyline_path(points, target, radiusPt);
  return [points];
}

export function solvePresetMmPerPt(denominator: number): number {
  if (wasmExports) return wasmExports.wasm_preset_mm_per_pt(denominator);
  return (25.4 / 72) * denominator;
}

export function solveTwoPointCalibration(segment: CalibrationSegment): MultiPointWasmResult {
  if (wasmExports) return wasmExports.wasm_solve_two_point_calibration(segment);
  return solveMultiPointCalibration([segment]);
}

export function solveMultiPointCalibration(segments: CalibrationSegment[]): MultiPointWasmResult {
  if (wasmExports) {
    return wasmExports.wasm_solve_multi_point_calibration(segments);
  }
  let sumLd = 0;
  let sumLl = 0;
  const raw = segments.map((seg) => {
    const pdfLen = Math.hypot(seg.end.x - seg.start.x, seg.end.y - seg.start.y);
    const realMm = unitToMm(seg.realLength, seg.unit);
    sumLd += pdfLen * realMm;
    sumLl += pdfLen * pdfLen;
    return {
      pdfLen,
      realMm,
      horiz: Math.abs(seg.end.x - seg.start.x) >= Math.abs(seg.end.y - seg.start.y),
    };
  });
  const mmPerPt = sumLd / sumLl;
  let maxDev = 0;
  let sumSq = 0;
  const segRes: SegmentResidual[] = raw.map((item, idx) => {
    const ind = item.realMm / item.pdfLen;
    const dev = (Math.abs(ind - mmPerPt) / mmPerPt) * 100;
    maxDev = Math.max(maxDev, dev);
    sumSq += dev * dev;
    return {
      index: idx,
      pdfLengthPt: item.pdfLen,
      inputLengthMm: item.realMm,
      fittedLengthMm: mmPerPt * item.pdfLen,
      individualMmPerPt: ind,
      deviationPercent: dev,
      isHorizontalDominant: item.horiz,
    };
  });
  return {
    mmPerPdfPoint: mmPerPt,
    equivalentRatio: mmPerPt / (25.4 / 72),
    maxDeviationPercent: maxDev,
    rmsDeviationPercent: Math.sqrt(sumSq / raw.length),
    quality: maxDev <= 1 ? 'excellent' : maxDev <= 2.5 ? 'acceptable' : 'warning',
    segments: segRes,
  };
}

export function generateRevisionCloudPoints(a: Vec2, b: Vec2, arcRadiusPt = 14): Vec2[] {
  if (wasmExports) return wasmExports.wasm_generate_revision_cloud(a, b, arcRadiusPt);
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
    { x: minX, y: minY },
  ];
}

export function computeOnePointAlignment(src: Vec2, dst: Vec2): SimilarityTransform2D {
  if (wasmExports) return wasmExports.wasm_compute_one_point_alignment(src, dst);
  return { scale: 1, rotationRad: 0, tx: dst.x - src.x, ty: dst.y - src.y };
}

export function computeTwoPointAlignment(
  srcA: Vec2,
  srcB: Vec2,
  dstA: Vec2,
  dstB: Vec2,
  allowRotation = false
): SimilarityTransform2D {
  if (wasmExports) {
    return wasmExports.wasm_compute_two_point_alignment(srcA, srcB, dstA, dstB, allowRotation);
  }
  const sLen = Math.hypot(srcB.x - srcA.x, srcB.y - srcA.y);
  const dLen = Math.hypot(dstB.x - dstA.x, dstB.y - dstA.y);
  const scale = sLen > 1e-6 ? dLen / sLen : 1;
  return {
    scale,
    rotationRad: 0,
    tx: dstA.x - scale * srcA.x,
    ty: dstA.y - scale * srcA.y,
  };
}

export function transformPoints(points: Vec2[], tf: SimilarityTransform2D): Vec2[] {
  if (wasmExports) return wasmExports.wasm_transform_points(points, tf);
  const c = Math.cos(tf.rotationRad) * tf.scale;
  const s = Math.sin(tf.rotationRad) * tf.scale;
  return points.map((p) => ({
    x: c * p.x - s * p.y + tf.tx,
    y: s * p.x + c * p.y + tf.ty,
  }));
}

export function validateVersionDag(nodes: VersionDagNodeInput[]): VersionDagValidation {
  if (wasmExports) return wasmExports.wasm_validate_version_dag(nodes);
  return { valid: nodes.length > 0, rootCount: 1, nodeCount: nodes.length };
}
