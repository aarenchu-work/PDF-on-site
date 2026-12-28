import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { useTranslation } from 'react-i18next';
import type {
  ActiveTool,
  AnnotationKind,
  AnnotationRecord,
  CalibrationResult,
  CheckMarkStyle,
  CountGroupRecord,
  EraserMode,
  LayerRecord,
  LengthUnit,
  MeasureMode,
  OrthoSnapDeg,
  TimeHighlightFilter,
  Vec2,
  ViewportState,
  VirtualRulerState,
} from '../types/models';
import { Check, X } from 'lucide-react';
import { buildOcgConfigWithOverrides } from '../services/pdfService';
import {
  erasePolylinePath,
  findHitStroke,
  formatLengthFromMm,
  generateRevisionCloudPoints,
  measureDistanceMm,
  projectOntoRulerEdge,
  rulerContainsPoint,
  screenToPdf,
  simplifyPolylineRdp,
  snapOrthoStep,
  snapRulerAngle,
  snapToRulerEdge,
  type RulerSpecInput,
  type StrokeHitCandidate,
} from '../wasm/cadCoreBridge';
import { evaluateAnnotationTimeVisual } from '../utils/timeUtils';
import { drawAnnotationItem, drawMeasurementAnnotation } from '../utils/canvasRenderers';
import {
  findAnnotationsInMarquee,
  normalizeSelectionRect,
} from '../utils/selectionGeometry';
import {
  getAnnotationCenter,
  getOrientedBoxHandlePositions,
  getSelectionOrientedBox,
  hitTestSelectionHandle,
  rotateAnnotationAround,
  rotatePointAround,
  scaleAnnotationFromPivot,
  type TransformHandleKind,
} from '../utils/selectionTransform';
import { getCheckMarkPolylinesForAnnotation } from '../utils/checkmarkGeometry';
import { recognizePenShape } from '../utils/shapeRecognition';
import { VirtualRulerOverlay } from './VirtualRulerOverlay';
import { LoupeOverlay } from './LoupeOverlay';
import type { CalibrationPickingSession } from './CalibrationModal';
import {
  TOUCH_TAP_MAX_MOVE_PX,
  TOUCH_TOOL_DISAMBIGUATION_MS,
  computeTwoFingerPanZoom,
  shouldDeferTouchToolUntilUp,
} from '../utils/touchGesture';

const MM_PER_PDF_PT = 25.4 / 72;
const RULER_HALF_WIDTH_PX = 34;
const PEN_AUTO_SHAPE_DWELL_MS = 300;
const PEN_DWELL_MOVE_TOLERANCE_PX = 6;

export interface AlignPickSession {
  mode: '1pt' | '2pt';
  points: Vec2[];
}

interface PdfCanvasViewportProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  viewport: ViewportState;
  ocgVisibility: Record<string, boolean>;
  baseOpacity: number;
  fingerDrawMode: boolean;
  orthoSnapDeg: OrthoSnapDeg;
  penAutoShapeEnabled: boolean;
  penHighlighterEnabled: boolean;
  activeTool: ActiveTool;
  checkMarkStyle: CheckMarkStyle;
  checkMarkScale: number;
  highlightedAnnotationId?: string | null;
  eraserMode: EraserMode;
  measureMode: MeasureMode;
  temporaryMeasurements: AnnotationRecord[];
  strokeColor: string;
  strokeWidthPt: number;
  layers: LayerRecord[];
  activeLayer: LayerRecord | undefined;
  annotations: AnnotationRecord[];
  countGroups: CountGroupRecord[];
  activeCountGroup: CountGroupRecord | undefined;
  timeFilter: TimeHighlightFilter;
  selectedAnnotationIds: string[];
  calibration: CalibrationResult | null;
  calibrationPick: CalibrationPickingSession | null;
  alignPick: AlignPickSession | null;
  ruler: VirtualRulerState;
  onRulerChange: (next: VirtualRulerState) => void;
  onViewportChange: (next: ViewportState) => void;
  onPageSizeKnown: (size: { widthPt: number; heightPt: number }) => void;
  onContainerResize: (size: { width: number; height: number }) => void;
  onCreateAnnotation: (params: {
    kind: AnnotationKind;
    points: Vec2[];
    isStraightRulerLine?: boolean;
    text?: string;
    fontSizePt?: number;
    countGroupId?: string;
    countNumber?: number;
    checkMarkStyle?: CheckMarkStyle;
    checkMarkScale?: number;
    overrideColor?: string;
    overrideOpacity?: number;
    overrideStrokeWidthPt?: number;
  }) => void;
  onMoveAnnotations: (annotationIds: string[], deltaPdf: Vec2) => void;
  onCommitMoveAnnotations: (annotationIds: string[]) => void;
  onPreviewTransformAnnotations: (updated: AnnotationRecord[]) => void;
  onCommitTransformAnnotations: (
    beforeItems: AnnotationRecord[],
    afterItems: AnnotationRecord[]
  ) => void;
  onEraseHit: (annotationId: string) => void;
  onErasePathSplit: (removedId: string, survivingPolylines: Vec2[][]) => void;
  onSelectAnnotations: (annotationIds: string[]) => void;
  onBlockedAction: (reason: 'locked' | 'hidden') => void;
  onCalibrationPointTap: (pdfPt: Vec2) => void;
  onCalibrationDynamicSubmit: (
    lineIndex: number,
    realLength: number,
    unit: LengthUnit
  ) => void;
  onCalibrationDynamicDiscard: (lineIndex: number) => void;
  onAlignPointTap: (pdfPt: Vec2) => void;
  onCanvasPointerDown?: () => void;
}

interface DraftShape {
  kind: AnnotationKind;
  points: Vec2[];
  isStraightRulerLine: boolean;
  snappedByHold?: boolean;
  isHighlightStyle?: boolean;
}

type TouchGestureMode = 'none' | 'pan_zoom' | 'ruler_single' | 'ruler_two';

interface PendingTouchTool {
  pointerId: number;
  startPt: Vec2;
  latestPt: Vec2;
  bufferedMoves: Array<{
    screenPt: Vec2;
    coalescedScreenPts: Vec2[];
  }>;
  timerId: number | null;
  deferUntilUp: boolean;
}

export function PdfCanvasViewport({
  pdfDoc,
  pageNumber,
  viewport,
  ocgVisibility,
  baseOpacity,
  fingerDrawMode,
  orthoSnapDeg,
  penAutoShapeEnabled,
  penHighlighterEnabled,
  activeTool,
  checkMarkStyle,
  checkMarkScale,
  highlightedAnnotationId,
  eraserMode,
  measureMode,
  temporaryMeasurements,
  strokeColor,
  strokeWidthPt,
  layers,
  activeLayer,
  annotations,
  countGroups,
  activeCountGroup,
  timeFilter,
  selectedAnnotationIds,
  calibration,
  calibrationPick,
  alignPick,
  ruler,
  onRulerChange,
  onViewportChange,
  onPageSizeKnown,
  onContainerResize,
  onCreateAnnotation,
  onMoveAnnotations,
  onCommitMoveAnnotations,
  onPreviewTransformAnnotations,
  onCommitTransformAnnotations,
  onEraseHit,
  onErasePathSplit,
  onSelectAnnotations,
  onBlockedAction,
  onCalibrationPointTap,
  onCalibrationDynamicSubmit,
  onCalibrationDynamicDiscard,
  onAlignPointTap,
  onCanvasPointerDown,
}: PdfCanvasViewportProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const markupCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [pageObj, setPageObj] = useState<PDFPageProxy | null>(null);
  const [pageSize, setPageSize] = useState<{ widthPt: number; heightPt: number }>({
    widthPt: 842,
    heightPt: 595,
  });
  const [committedViewport, setCommittedViewport] = useState<ViewportState>(viewport);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 1024,
    height: 768,
  });
  const [hoverInfo, setHoverInfo] = useState<{ pdf: Vec2; screen: Vec2 } | null>(null);
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ startPdf: Vec2; endPdf: Vec2 } | null>(null);
  const [transformBadge, setTransformBadge] = useState<{
    screen: Vec2;
    label: string;
  } | null>(null);
  const [activeSnapEdge, setActiveSnapEdge] = useState<number>(0);
  const [pendingMeasureStart, setPendingMeasureStart] = useState<Vec2 | null>(null);
  const [loupeActive, setLoupeActive] = useState<boolean>(false);
  const [pendingTextAnchor, setPendingTextAnchor] = useState<{
    pdf: Vec2;
    screen: Vec2;
    value: string;
  } | null>(null);
  const [dynamicCalibLength, setDynamicCalibLength] = useState<string>('');
  const [dynamicCalibUnit, setDynamicCalibUnit] = useState<LengthUnit>('mm');

  const renderTaskRef = useRef<RenderTask | null>(null);
  const vpRef = useRef(viewport);
  vpRef.current = viewport;
  const rulerRef = useRef(ruler);
  rulerRef.current = ruler;
  const rawRulerAngleRef = useRef<number>(ruler.angleRad);

  const touchesRef = useRef<Map<number, Vec2>>(new Map());
  const touchModeRef = useRef<TouchGestureMode>('none');
  const activeDrawPointerIdRef = useRef<number | null>(null);
  const draftShapeRef = useRef<DraftShape | null>(null);
  const marqueeBoxRef = useRef<{ startPdf: Vec2; endPdf: Vec2 } | null>(null);
  const dragStartScreenRef = useRef<Vec2 | null>(null);
  const dragMoveSelectedRef = useRef<{
    ids: string[];
    lastPdf: Vec2;
    tapSelectId: string | null;
    moved: boolean;
  } | null>(null);
  const activeTransformRef = useRef<{
    handle: TransformHandleKind;
    initialAnns: AnnotationRecord[];
    pivot: Vec2;
    startDist: number;
    startAngle: number;
    currentDeltaRad: number;
    latestAnns: AnnotationRecord[];
    changed: boolean;
  } | null>(null);
  const rulerEdgeLockRef = useRef<number | null>(null);
  const panDragRef = useRef<{ lastScreen: Vec2 } | null>(null);
  const erasedInDragRef = useRef<Set<string>>(new Set());
  const activePickPressRef = useRef<{
    pointerId: number;
    mode: 'calib' | 'align' | 'measure' | 'checkmark';
  } | null>(null);
  const pendingMeasureStartRef = useRef(pendingMeasureStart);
  pendingMeasureStartRef.current = pendingMeasureStart;
  const pendingTouchToolRef = useRef<PendingTouchTool | null>(null);
  const penDwellTimerRef = useRef<number | null>(null);
  const penDwellAnchorScreenRef = useRef<Vec2 | null>(null);
  const rawHoverPdfRef = useRef<Vec2 | null>(null);
  const rawDraftEndPdfRef = useRef<Vec2 | null>(null);
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const timeFilterRef = useRef(timeFilter);
  timeFilterRef.current = timeFilter;
  const pageNumberRef = useRef(pageNumber);
  pageNumberRef.current = pageNumber;
  const penAutoShapeRef = useRef(penAutoShapeEnabled);
  penAutoShapeRef.current = penAutoShapeEnabled;

  const clearPenDwellTimer = useCallback(() => {
    if (penDwellTimerRef.current !== null) {
      window.clearTimeout(penDwellTimerRef.current);
      penDwellTimerRef.current = null;
    }
    penDwellAnchorScreenRef.current = null;
  }, []);

  const schedulePenDwellCheck = useCallback((screenPt: Vec2) => {
    if (penDwellTimerRef.current !== null) {
      window.clearTimeout(penDwellTimerRef.current);
    }
    penDwellAnchorScreenRef.current = screenPt;
    penDwellTimerRef.current = window.setTimeout(() => {
      penDwellTimerRef.current = null;
      const current = draftShapeRef.current;
      if (
        !current ||
        current.snappedByHold ||
        current.isStraightRulerLine ||
        (current.kind !== 'stroke' && current.kind !== 'highlight') ||
        !penAutoShapeRef.current
      ) {
        return;
      }

      const visibleLayerIds = new Set(
        layersRef.current
          .filter(
            (l) =>
              (l.scope === 'document' || l.scope === pageNumberRef.current) &&
              l.visible
          )
          .map((l) => l.id)
      );
      const snapTargets = annotationsRef.current.filter(
        (a) =>
          visibleLayerIds.has(a.layerId) &&
          evaluateAnnotationTimeVisual(a, timeFilterRef.current) !== 'hidden'
      );

      const recognized = recognizePenShape(
        current.points,
        vpRef.current.zoom,
        orthoSnapRef.current,
        snapTargets
      );
      if (!recognized) return;

      const isHighlight = current.kind === 'highlight';
      const nextKind =
        isHighlight && recognized.kind === 'stroke'
          ? 'highlight'
          : recognized.kind;
      const snapped: DraftShape = {
        kind: nextKind,
        points: recognized.points,
        isStraightRulerLine: recognized.isStraightRulerLine,
        snappedByHold: true,
        isHighlightStyle: isHighlight && nextKind !== 'highlight',
      };
      draftShapeRef.current = snapped;
      setDraftShape(snapped);
    }, PEN_AUTO_SHAPE_DWELL_MS);
  }, []);

  const applyViewport = useCallback(
    (next: ViewportState) => {
      vpRef.current = next;
      onViewportChange(next);
    },
    [onViewportChange]
  );

  const cancelPendingTouchTool = useCallback(() => {
    const pending = pendingTouchToolRef.current;
    if (!pending) return;
    if (pending.timerId !== null) {
      window.clearTimeout(pending.timerId);
    }
    pendingTouchToolRef.current = null;
  }, []);

  const countGroupsMap = useMemo(
    () => new Map(countGroups.map((g) => [g.id, g])),
    [countGroups]
  );

  const rulerLengthPx = useMemo(
    () => Math.min(Math.max(containerSize.width * 0.58, 380), 680),
    [containerSize.width]
  );

  const getRulerSpec = useCallback(
    (vp: ViewportState, r: VirtualRulerState): RulerSpecInput => {
      const safeZoom = Math.max(vp.zoom, 0.05);
      return {
        center: r.center,
        angleRad: r.angleRad,
        lengthPt: rulerLengthPx / safeZoom,
        halfWidthPt: RULER_HALF_WIDTH_PX / safeZoom,
      };
    },
    [rulerLengthPx]
  );

  useEffect(() => {
    setPendingMeasureStart(null);
    setPendingTextAnchor(null);
  }, [activeTool, pageNumber]);

  useEffect(() => {
    if (calibrationPick?.pendingEndForInput) {
      const seg = calibrationPick.segments[calibrationPick.targetLineIndex];
      setDynamicCalibLength(
        seg?.realLength && seg.realLength > 0 ? String(seg.realLength) : ''
      );
      setDynamicCalibUnit(seg?.unit ?? calibrationPick.defaultUnit ?? 'mm');
    }
  }, [
    calibrationPick?.pendingEndForInput,
    calibrationPick?.targetLineIndex,
    calibrationPick?.segments,
    calibrationPick?.defaultUnit,
  ]);

  // Observe container dimensions
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const size = {
        width: Math.max(Math.round(rect.width), 1),
        height: Math.max(Math.round(rect.height), 1),
      };
      setContainerSize(size);
      onContainerResize(size);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onContainerResize]);

  // Load PDF page proxy
  useEffect(() => {
    let cancelled = false;
    setPageObj(null);

    void pdfDoc.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const vp1 = page.getViewport({ scale: 1 });
      const size = { widthPt: vp1.width, heightPt: vp1.height };
      setPageSize(size);
      onPageSizeKnown(size);
      setPageObj(page);
    });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber, onPageSizeKnown]);

  // Memory-safe PDF base canvas render
  useEffect(() => {
    if (!pageObj) return;

    const timer = window.setTimeout(async () => {
      const canvas = pdfCanvasRef.current;
      if (!canvas) return;

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.min(Math.round(containerSize.width * dpr), 4096);
      const targetH = Math.min(Math.round(containerSize.height * dpr), 4096);

      const offscreen = document.createElement('canvas');
      offscreen.width = Math.max(targetW, 1);
      offscreen.height = Math.max(targetH, 1);

      const ctx = offscreen.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, offscreen.width, offscreen.height);
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(
        viewport.offset_x * dpr,
        viewport.offset_y * dpr,
        pageSize.widthPt * viewport.zoom * dpr,
        pageSize.heightPt * viewport.zoom * dpr
      );
      ctx.restore();

      const pdfViewport = pageObj.getViewport({ scale: viewport.zoom });
      const ocgConfig = await buildOcgConfigWithOverrides(pdfDoc, ocgVisibility);

      const task = pageObj.render({
        canvasContext: ctx,
        viewport: pdfViewport,
        transform: [dpr, 0, 0, dpr, viewport.offset_x * dpr, viewport.offset_y * dpr],
        optionalContentConfigPromise: ocgConfig ? Promise.resolve(ocgConfig) : undefined,
        background: 'rgba(0,0,0,0)',
      });
      renderTaskRef.current = task;

      try {
        await task.promise;
        const dstCtx = canvas.getContext('2d');
        if (dstCtx) {
          canvas.width = offscreen.width;
          canvas.height = offscreen.height;
          dstCtx.clearRect(0, 0, canvas.width, canvas.height);
          dstCtx.drawImage(offscreen, 0, 0);
          setCommittedViewport(viewport);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.error('PDF render error:', err);
        }
      } finally {
        offscreen.width = 0;
        offscreen.height = 0;
      }
    }, 90);

    return () => {
      window.clearTimeout(timer);
    };
  }, [pageObj, pdfDoc, viewport, containerSize, pageSize, ocgVisibility]);

  // Paint committed vector annotations (sampled by LoupeOverlay without live preview lines)
  useEffect(() => {
    const canvas = markupCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(Math.round(containerSize.width * dpr), 1);
    const targetH = Math.max(Math.round(containerSize.height * dpr), 1);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, containerSize.width, containerSize.height);

    ctx.save();
    ctx.translate(viewport.offset_x, viewport.offset_y);
    ctx.scale(viewport.zoom, viewport.zoom);

    const selectedSet = new Set(selectedAnnotationIds);
    const orderedLayers = layers
      .filter((l) => l.scope === 'document' || l.scope === pageNumber)
      .sort((a, b) => a.order - b.order);

    for (const layer of orderedLayers) {
      if (!layer.visible) continue;
      const layerAnns = annotations.filter((a) => a.layerId === layer.id);
      for (const ann of layerAnns) {
        const timeVis = evaluateAnnotationTimeVisual(ann, timeFilter);
        if (timeVis === 'hidden') continue;

        const baseAlpha =
          (ann.kind === 'highlight' ? 0.36 : ann.opacity) * layer.opacity;
        const finalAlpha = timeVis === 'dimmed' ? baseAlpha * 0.15 : baseAlpha;

        ctx.save();
        ctx.globalAlpha = finalAlpha;
        drawAnnotationItem(
          ctx,
          ann,
          viewport.zoom,
          calibration,
          countGroupsMap,
          timeVis === 'highlighted' || ann.id === highlightedAnnotationId,
          selectedSet.has(ann.id)
        );
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    annotations,
    calibration,
    containerSize,
    countGroupsMap,
    highlightedAnnotationId,
    layers,
    pageNumber,
    selectedAnnotationIds,
    timeFilter,
    viewport,
  ]);

  // Paint live drafts, temporary measurements, selection handles, and picking previews
  // (kept off markupCanvasRef so LoupeOverlay crosshairs are never occluded by active measurement lines)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(Math.round(containerSize.width * dpr), 1);
    const targetH = Math.max(Math.round(containerSize.height * dpr), 1);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, containerSize.width, containerSize.height);

    ctx.save();
    ctx.translate(viewport.offset_x, viewport.offset_y);
    ctx.scale(viewport.zoom, viewport.zoom);

    const selectedSet = new Set(selectedAnnotationIds);
    const layerMap = new Map(layers.map((l) => [l.id, l]));

    if (activeTool === 'measure' && temporaryMeasurements.length > 0) {
      for (const tempAnn of temporaryMeasurements) {
        ctx.save();
        drawAnnotationItem(
          ctx,
          tempAnn,
          viewport.zoom,
          calibration,
          countGroupsMap,
          false,
          false
        );
        ctx.restore();
      }
    }

    if (draftShape && draftShape.points.length > 0) {
      const layerAlpha = layerMap.get(activeLayer?.id ?? '')?.opacity ?? 1;
      const synthetic: AnnotationRecord = {
        id: '__draft__',
        projectId: '',
        pageNumber,
        layerId: activeLayer?.id ?? '',
        kind: draftShape.kind,
        points: draftShape.points,
        color: strokeColor,
        strokeWidthPt:
          draftShape.kind === 'highlight' || draftShape.isHighlightStyle
            ? strokeWidthPt * 3
            : strokeWidthPt,
        opacity: 1,
        createdAt: '',
        dateKey: '',
        period: 'AM',
        periodManuallySet: false,
      };
      ctx.save();
      ctx.globalAlpha =
        (draftShape.kind === 'highlight' || draftShape.isHighlightStyle ? 0.36 : 1) *
        layerAlpha;
      drawAnnotationItem(
        ctx,
        synthetic,
        viewport.zoom,
        calibration,
        countGroupsMap,
        false,
        false
      );
      ctx.restore();
    }

    // Selection transform bounding box & scale/rotate handles
    if (activeTool === 'select' && selectedAnnotationIds.length > 0 && !marqueeBox) {
      const selectedAnns = annotations.filter((a) => selectedSet.has(a.id));
      const tr = activeTransformRef.current;
      const box = getSelectionOrientedBox(
        tr && tr.handle === 'rotate' ? tr.initialAnns : selectedAnns,
        viewport.zoom,
        tr && tr.handle === 'rotate' ? tr.currentDeltaRad : 0
      );
      if (box) {
        const safeZoom = Math.max(viewport.zoom, 0.25);
        const handles = getOrientedBoxHandlePositions(box, viewport.zoom);
        const topCenter = rotatePointAround(
          { x: box.center.x, y: box.center.y - box.height * 0.5 },
          box.center,
          box.rotationRad
        );

        ctx.save();
        ctx.strokeStyle = '#2665fd';
        ctx.lineWidth = 1.4 / safeZoom;
        ctx.setLineDash([4 / safeZoom, 3 / safeZoom]);

        ctx.save();
        ctx.translate(box.center.x, box.center.y);
        ctx.rotate(box.rotationRad);
        ctx.strokeRect(
          -box.width * 0.5,
          -box.height * 0.5,
          box.width,
          box.height
        );
        ctx.restore();

        // Rotation stem line
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(topCenter.x, topCenter.y);
        ctx.lineTo(handles.rotate.x, handles.rotate.y);
        ctx.stroke();

        // Corner scale handles
        const cornerSize = 7 / safeZoom;
        for (const key of ['scale-nw', 'scale-ne', 'scale-se', 'scale-sw'] as const) {
          const hp = handles[key];
          ctx.save();
          ctx.translate(hp.x, hp.y);
          ctx.rotate(box.rotationRad);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#2665fd';
          ctx.lineWidth = 1.6 / safeZoom;
          ctx.fillRect(-cornerSize * 0.5, -cornerSize * 0.5, cornerSize, cornerSize);
          ctx.strokeRect(-cornerSize * 0.5, -cornerSize * 0.5, cornerSize, cornerSize);
          ctx.restore();
        }

        // Top rotation handle
        const rotR = 5.5 / safeZoom;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2665fd';
        ctx.lineWidth = 1.6 / safeZoom;
        ctx.beginPath();
        ctx.arc(handles.rotate.x, handles.rotate.y, rotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#2665fd';
        ctx.beginPath();
        ctx.arc(handles.rotate.x, handles.rotate.y, 1.8 / safeZoom, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    }

    // AutoCAD-style Marquee selection box overlay
    // Left-to-right (Window): Blue solid outline — fully enclosed only
    // Right-to-left (Crossing): Green dashed outline — touching or enclosed
    if (marqueeBox) {
      const safeZoom = Math.max(viewport.zoom, 0.25);
      const isCrossing = marqueeBox.endPdf.x < marqueeBox.startPdf.x;
      const rect = normalizeSelectionRect(marqueeBox.startPdf, marqueeBox.endPdf);
      const w = rect.maxX - rect.minX;
      const h = rect.maxY - rect.minY;
      ctx.save();
      if (isCrossing) {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
        ctx.strokeStyle = '#22c55e';
        ctx.setLineDash([5 / safeZoom, 4 / safeZoom]);
      } else {
        ctx.fillStyle = 'rgba(38, 101, 253, 0.14)';
        ctx.strokeStyle = '#2665fd';
        ctx.setLineDash([]);
      }
      ctx.lineWidth = 1.5 / safeZoom;
      ctx.fillRect(rect.minX, rect.minY, w, h);
      ctx.strokeRect(rect.minX, rect.minY, w, h);
      ctx.restore();
    }

    // Pending measurement first tap indicator & live ortho-snapped preview
    if (pendingMeasureStart) {
      if (hoverInfo && !draftShape) {
        ctx.save();
        ctx.globalAlpha = 0.85;
        drawMeasurementAnnotation(
          ctx,
          pendingMeasureStart,
          hoverInfo.pdf,
          strokeColor,
          strokeWidthPt,
          viewport.zoom,
          calibration
        );
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = '#2665fd';
        ctx.beginPath();
        ctx.arc(
          pendingMeasureStart.x,
          pendingMeasureStart.y,
          4 / Math.max(viewport.zoom, 0.25),
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();
      }
    }

    // Calibration picking overlay
    if (calibrationPick) {
      const safeZoom = Math.max(viewport.zoom, 0.25);
      calibrationPick.segments.forEach((seg, idx) => {
        if (!seg) return;
        ctx.save();
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2.5 / safeZoom;
        ctx.setLineDash([6 / safeZoom, 4 / safeZoom]);
        ctx.beginPath();
        ctx.moveTo(seg.start.x, seg.start.y);
        ctx.lineTo(seg.end.x, seg.end.y);
        ctx.stroke();

        ctx.fillStyle = '#22c55e';
        for (const p of [seg.start, seg.end]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 / safeZoom, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `700 ${11 / safeZoom}px Inter, sans-serif`;
        const tag =
          seg.realLength && seg.realLength > 0
            ? `L${idx + 1}: ${seg.realLength} ${seg.unit}`
            : `L${idx + 1}`;
        ctx.fillText(
          tag,
          (seg.start.x + seg.end.x) * 0.5,
          (seg.start.y + seg.end.y) * 0.5 - 6 / safeZoom
        );
        ctx.restore();
      });

      if (calibrationPick.pendingStart) {
        ctx.save();
        ctx.fillStyle = '#2665fd';
        ctx.beginPath();
        ctx.arc(calibrationPick.pendingStart.x, calibrationPick.pendingStart.y, 4.5 / safeZoom, 0, Math.PI * 2);
        ctx.fill();
        if (hoverInfo) {
          ctx.strokeStyle = '#2665fd';
          ctx.lineWidth = 2 / safeZoom;
          ctx.setLineDash([5 / safeZoom, 4 / safeZoom]);
          ctx.beginPath();
          ctx.moveTo(calibrationPick.pendingStart.x, calibrationPick.pendingStart.y);
          ctx.lineTo(hoverInfo.pdf.x, hoverInfo.pdf.y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Alignment picking overlay
    if (alignPick) {
      const safeZoom = Math.max(viewport.zoom, 0.25);
      alignPick.points.forEach((p, idx) => {
        ctx.save();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 / safeZoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `700 ${11 / safeZoom}px Inter, sans-serif`;
        ctx.fillText(`R${idx + 1}`, p.x + 7 / safeZoom, p.y - 7 / safeZoom);
        ctx.restore();
      });
    }

    ctx.restore();
  }, [
    activeLayer?.id,
    activeTool,
    alignPick,
    annotations,
    calibration,
    calibrationPick,
    containerSize,
    countGroupsMap,
    draftShape,
    hoverInfo,
    layers,
    marqueeBox,
    pageNumber,
    pendingMeasureStart,
    selectedAnnotationIds,
    strokeColor,
    strokeWidthPt,
    temporaryMeasurements,
    timeFilter,
    viewport,
  ]);

  useEffect(() => {
    const pdfCanvas = pdfCanvasRef.current;
    const markupCanvas = markupCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    return () => {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
      if (pdfCanvas) {
        pdfCanvas.width = 0;
        pdfCanvas.height = 0;
      }
      if (markupCanvas) {
        markupCanvas.width = 0;
        markupCanvas.height = 0;
      }
      if (overlayCanvas) {
        overlayCanvas.width = 0;
        overlayCanvas.height = 0;
      }
    };
  }, []);

  const getLocalPoint = useCallback((clientX: number, clientY: number): Vec2 => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const buildHitCandidates = useCallback((): StrokeHitCandidate[] => {
    const editableLayerIds = new Set(
      layers
        .filter(
          (l) =>
            (l.scope === 'document' || l.scope === pageNumber) &&
            l.visible &&
            !l.locked
        )
        .map((l) => l.id)
    );
    const safeZoom = Math.max(viewport.zoom, 0.25);

    return annotations
      .filter((a) => {
        if (!editableLayerIds.has(a.layerId)) return false;
        return evaluateAnnotationTimeVisual(a, timeFilter) !== 'hidden';
      })
      .flatMap((a): StrokeHitCandidate[] => {
        if (a.kind === 'checkmark' && a.points.length >= 1) {
          const strokes = getCheckMarkPolylinesForAnnotation(a, 24);
          return strokes.map((strokePts) => ({
            id: a.id,
            points: strokePts,
            halfStrokePt: Math.max(a.strokeWidthPt * 0.5, 4 / safeZoom),
          }));
        }
        let pts = a.points;
        let halfStrokePt = a.strokeWidthPt * 0.5;
        if (a.kind === 'highlight') {
          halfStrokePt = a.strokeWidthPt * 1.5;
        } else if (a.kind === 'count' && a.points.length >= 1) {
          halfStrokePt = 11 / safeZoom;
        } else if ((a.kind === 'rect' || a.kind === 'ellipse') && a.points.length >= 2) {
          const [p1, p2] = a.points;
          const rot = a.rotationRad ?? 0;
          const center = getAnnotationCenter(a);
          pts = [
            { x: p1.x, y: p1.y },
            { x: p2.x, y: p1.y },
            { x: p2.x, y: p2.y },
            { x: p1.x, y: p2.y },
            { x: p1.x, y: p1.y },
          ].map((pt) => rotatePointAround(pt, center, rot));
        } else if (a.kind === 'cloud' && a.points.length >= 2) {
          const rawCloud = generateRevisionCloudPoints(
            a.points[0],
            a.points[1],
            12 / safeZoom
          );
          const rot = a.rotationRad ?? 0;
          const center = getAnnotationCenter(a);
          pts =
            Math.abs(rot) > 1e-6
              ? rawCloud.map((pt) => rotatePointAround(pt, center, rot))
              : rawCloud;
        } else if (a.kind === 'text' && a.points.length >= 1) {
          const fs = a.fontSizePt ?? 14;
          const approxW = Math.max((a.text?.length ?? 4) * fs * 0.6, 40);
          const approxH = fs * 1.4;
          const p = a.points[0];
          const rot = a.rotationRad ?? 0;
          const center = getAnnotationCenter(a);
          pts = [
            p,
            { x: p.x + approxW, y: p.y },
            { x: p.x + approxW, y: p.y + approxH },
            { x: p.x, y: p.y + approxH },
            p,
          ].map((pt) => rotatePointAround(pt, center, rot));
          halfStrokePt = 6 / safeZoom;
        }
        return [
          {
            id: a.id,
            points: pts,
            halfStrokePt,
          },
        ];
      });
  }, [annotations, layers, pageNumber, timeFilter, viewport.zoom]);

  const tryEraseAt = useCallback(
    (pdfPt: Vec2) => {
      const radiusPt = 10 / Math.max(vpRef.current.zoom, 0.25);

      if (eraserMode === 'path') {
        const editableLayerIds = new Set(
          layers
            .filter(
              (l) =>
                (l.scope === 'document' || l.scope === pageNumber) &&
                l.visible &&
                !l.locked
            )
            .map((l) => l.id)
        );

        const editablePaths = annotations.filter(
          (a) =>
            editableLayerIds.has(a.layerId) &&
            (a.kind === 'stroke' || a.kind === 'highlight') &&
            evaluateAnnotationTimeVisual(a, timeFilter) !== 'hidden'
        );

        for (const ann of editablePaths) {
          if (erasedInDragRef.current.has(ann.id)) continue;
          const hit = findHitStroke(
            [
              {
                id: ann.id,
                points: ann.points,
                halfStrokePt:
                  (ann.kind === 'highlight' ? ann.strokeWidthPt * 3 : ann.strokeWidthPt) * 0.5,
              },
            ],
            pdfPt,
            radiusPt
          );
          if (hit) {
            erasedInDragRef.current.add(ann.id);
            const parts = erasePolylinePath(ann.points, pdfPt, radiusPt);
            onErasePathSplit(ann.id, parts);
          }
        }
        return;
      }

      const candidates = buildHitCandidates().filter(
        (c) => !erasedInDragRef.current.has(c.id)
      );
      const hitId = findHitStroke(candidates, pdfPt, radiusPt);
      if (hitId) {
        erasedInDragRef.current.add(hitId);
        onEraseHit(hitId);
      }
    },
    [annotations, buildHitCandidates, eraserMode, layers, onEraseHit, onErasePathSplit, pageNumber, timeFilter]
  );

  const checkEditableLayer = useCallback((): boolean => {
    if (!activeLayer || !activeLayer.visible) {
      onBlockedAction('hidden');
      return false;
    }
    if (activeLayer.locked) {
      onBlockedAction('locked');
      return false;
    }
    return true;
  }, [activeLayer, onBlockedAction]);

  const beginToolAction = useCallback(
    (pointerId: number, screenPt: Vec2) => {
      const vp = vpRef.current;
      let pdfPt = screenToPdf(vp, screenPt);

      if (calibrationPick) {
        if (calibrationPick.pendingEndForInput) {
          return;
        }
        if (orthoSnapDeg > 0 && calibrationPick.pendingStart) {
          pdfPt = snapOrthoStep(calibrationPick.pendingStart, pdfPt, orthoSnapDeg);
        }
        // Press down shows Loupe detail; release confirms point
        activePickPressRef.current = { pointerId, mode: 'calib' };
        setHoverInfo({ pdf: pdfPt, screen: screenPt });
        setLoupeActive(true);
        return;
      }

      if (alignPick) {
        activePickPressRef.current = { pointerId, mode: 'align' };
        setHoverInfo({ pdf: pdfPt, screen: screenPt });
        setLoupeActive(true);
        return;
      }

      if (activeTool === 'pan') {
        activeDrawPointerIdRef.current = pointerId;
        panDragRef.current = { lastScreen: screenPt };
        return;
      }

      if (activeTool === 'select') {
        if (selectedAnnotationIds.length > 0) {
          const selectedSet = new Set(selectedAnnotationIds);
          const selectedAnns = annotations.filter((a) => selectedSet.has(a.id));
          const box = getSelectionOrientedBox(selectedAnns, vp.zoom);
          if (box) {
            const handle = hitTestSelectionHandle(pdfPt, box, vp.zoom);
            if (handle) {
              activeDrawPointerIdRef.current = pointerId;
              dragStartScreenRef.current = screenPt;
              if (handle === 'rotate') {
                const pivot = box.center;
                const startAngle = Math.atan2(pdfPt.y - pivot.y, pdfPt.x - pivot.x);
                activeTransformRef.current = {
                  handle,
                  initialAnns: selectedAnns,
                  pivot,
                  startDist: 1,
                  startAngle,
                  currentDeltaRad: 0,
                  latestAnns: selectedAnns,
                  changed: false,
                };
              } else {
                const handles = getOrientedBoxHandlePositions(box, vp.zoom);
                const oppMap = {
                  'scale-nw': 'scale-se',
                  'scale-ne': 'scale-sw',
                  'scale-se': 'scale-nw',
                  'scale-sw': 'scale-ne',
                } as const;
                const pivot = handles[oppMap[handle]];
                const startDist = Math.max(
                  Math.hypot(pdfPt.x - pivot.x, pdfPt.y - pivot.y),
                  4 / Math.max(vp.zoom, 0.25)
                );
                activeTransformRef.current = {
                  handle,
                  initialAnns: selectedAnns,
                  pivot,
                  startDist,
                  startAngle: 0,
                  currentDeltaRad: 0,
                  latestAnns: selectedAnns,
                  changed: false,
                };
              }
              return;
            }
          }
        }

        const candidates = buildHitCandidates();
        const hitId = findHitStroke(
          candidates,
          pdfPt,
          10 / Math.max(vp.zoom, 0.25)
        );
        activeDrawPointerIdRef.current = pointerId;
        dragStartScreenRef.current = screenPt;
        if (hitId) {
          const alreadySelected = selectedAnnotationIds.includes(hitId);
          if (!alreadySelected) {
            onSelectAnnotations([hitId]);
          }
          dragMoveSelectedRef.current = {
            ids: alreadySelected ? selectedAnnotationIds : [hitId],
            lastPdf: pdfPt,
            tapSelectId: hitId,
            moved: false,
          };
        } else {
          const initialBox = { startPdf: pdfPt, endPdf: pdfPt };
          marqueeBoxRef.current = initialBox;
          setMarqueeBox(initialBox);
        }
        return;
      }

      if (activeTool === 'eraser') {
        if (!checkEditableLayer()) return;
        activeDrawPointerIdRef.current = pointerId;
        erasedInDragRef.current.clear();
        tryEraseAt(pdfPt);
        return;
      }

      if (activeTool === 'count') {
        if (!checkEditableLayer()) return;
        if (!activeCountGroup) return;
        onCreateAnnotation({
          kind: 'count',
          points: [pdfPt],
          countGroupId: activeCountGroup.id,
          countNumber: activeCountGroup.nextNumber,
          overrideColor: activeCountGroup.color,
        });
        return;
      }

      if (activeTool === 'checkmark') {
        if (!checkEditableLayer()) return;
        const isFingerPick = fingerDrawMode || touchesRef.current.has(pointerId);
        if (isFingerPick) {
          rawHoverPdfRef.current = pdfPt;
          activePickPressRef.current = { pointerId, mode: 'checkmark' };
          setHoverInfo({ pdf: pdfPt, screen: screenPt });
          setLoupeActive(true);
          return;
        }
        onCreateAnnotation({
          kind: 'checkmark',
          points: [pdfPt],
          checkMarkStyle,
          checkMarkScale,
        });
        return;
      }

      if (activeTool === 'text') {
        if (!checkEditableLayer()) return;
        setPendingTextAnchor({ pdf: pdfPt, screen: screenPt, value: '' });
        return;
      }

      if (activeTool === 'measure') {
        if (measureMode === 'permanent' && !checkEditableLayer()) return;
        const isFingerPick = fingerDrawMode || touchesRef.current.has(pointerId);
        if (isFingerPick) {
          const rawPdfPt = pdfPt;
          rawHoverPdfRef.current = rawPdfPt;
          let snappedPdf = rawPdfPt;
          let hoverScreen = screenPt;
          if (pendingMeasureStart && orthoSnapDeg > 0) {
            snappedPdf = snapOrthoStep(pendingMeasureStart, rawPdfPt, orthoSnapDeg);
            hoverScreen = {
              x: snappedPdf.x * vp.zoom + vp.offset_x,
              y: snappedPdf.y * vp.zoom + vp.offset_y,
            };
          }
          activePickPressRef.current = { pointerId, mode: 'measure' };
          setHoverInfo({ pdf: snappedPdf, screen: hoverScreen });
          setLoupeActive(true);
          return;
        }
        if (pendingMeasureStart) {
          const endPt =
            orthoSnapDeg > 0
              ? snapOrthoStep(pendingMeasureStart, pdfPt, orthoSnapDeg)
              : pdfPt;
          if (Math.hypot(endPt.x - pendingMeasureStart.x, endPt.y - pendingMeasureStart.y) >= 1) {
            onCreateAnnotation({
              kind: 'measurement',
              points: [pendingMeasureStart, endPt],
            });
          }
          setPendingMeasureStart(null);
          return;
        }
        activeDrawPointerIdRef.current = pointerId;
        dragStartScreenRef.current = screenPt;
        rawDraftEndPdfRef.current = pdfPt;
        setLoupeActive(true);
        const initial: DraftShape = {
          kind: 'measurement',
          points: [pdfPt, pdfPt],
          isStraightRulerLine: false,
        };
        draftShapeRef.current = initial;
        setDraftShape(initial);
        return;
      }

      if (
        activeTool === 'arrow' ||
        activeTool === 'rect' ||
        activeTool === 'ellipse' ||
        activeTool === 'cloud'
      ) {
        if (!checkEditableLayer()) return;
        activeDrawPointerIdRef.current = pointerId;
        rawDraftEndPdfRef.current = activeTool === 'arrow' ? pdfPt : null;
        const initial: DraftShape = {
          kind: activeTool,
          points: [pdfPt, pdfPt],
          isStraightRulerLine: false,
        };
        draftShapeRef.current = initial;
        setDraftShape(initial);
        return;
      }

      if (activeTool === 'pen') {
        if (!checkEditableLayer()) return;
        const kind = penHighlighterEnabled ? 'highlight' : 'stroke';
        let startPt = pdfPt;
        let straight = false;
        rulerEdgeLockRef.current = null;

        if (rulerRef.current.visible) {
          const spec = getRulerSpec(vp, rulerRef.current);
          const snap = snapToRulerEdge(spec, pdfPt, 24 / Math.max(vp.zoom, 0.25));
          if (snap.snapped) {
            rulerEdgeLockRef.current = snap.edgeSign;
            setActiveSnapEdge(snap.edgeSign);
            startPt = snap.point;
            straight = true;
          }
        }

        activeDrawPointerIdRef.current = pointerId;
        const initial: DraftShape = {
          kind,
          points: straight ? [startPt, startPt] : [startPt],
          isStraightRulerLine: straight,
        };
        draftShapeRef.current = initial;
        setDraftShape(initial);
        if (activeTool === 'pen' && !straight && penAutoShapeEnabled) {
          schedulePenDwellCheck(screenPt);
        }
      }
    },
    [
      activeCountGroup,
      activeTool,
      alignPick,
      annotations,
      buildHitCandidates,
      calibrationPick,
      checkEditableLayer,
      checkMarkScale,
      checkMarkStyle,
      fingerDrawMode,
      getRulerSpec,
      measureMode,
      onAlignPointTap,
      onCalibrationPointTap,
      onCreateAnnotation,
      onSelectAnnotations,
      orthoSnapDeg,
      pendingMeasureStart,
      penAutoShapeEnabled,
      penHighlighterEnabled,
      schedulePenDwellCheck,
      selectedAnnotationIds,
      tryEraseAt,
    ]
  );

  const extendToolAction = useCallback(
    (screenPt: Vec2, coalescedScreenPts?: Vec2[]) => {
      const vp = vpRef.current;

      if (panDragRef.current) {
        const dx = screenPt.x - panDragRef.current.lastScreen.x;
        const dy = screenPt.y - panDragRef.current.lastScreen.y;
        panDragRef.current.lastScreen = screenPt;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          applyViewport({
            ...vp,
            offset_x: vp.offset_x + dx,
            offset_y: vp.offset_y + dy,
          });
        }
        return;
      }

      const pdfPt = screenToPdf(vp, screenPt);

      if (activeTransformRef.current) {
        const tr = activeTransformRef.current;
        if (tr.handle === 'rotate') {
          let deltaRad =
            Math.atan2(pdfPt.y - tr.pivot.y, pdfPt.x - tr.pivot.x) - tr.startAngle;
          while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
          while (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
          if (orthoSnapDeg > 0) {
            const stepRad = (orthoSnapDeg * Math.PI) / 180;
            deltaRad = Math.round(deltaRad / stepRad) * stepRad;
          }
          const nextAnns = tr.initialAnns.map((a) =>
            rotateAnnotationAround(a, tr.pivot, deltaRad)
          );
          tr.currentDeltaRad = deltaRad;
          tr.latestAnns = nextAnns;
          tr.changed = Math.abs(deltaRad) > 1e-4;
          onPreviewTransformAnnotations(nextAnns);
          const deg = Math.round((deltaRad * 180) / Math.PI);
          setTransformBadge({ screen: screenPt, label: `${deg}°` });
        } else {
          const curDist = Math.hypot(pdfPt.x - tr.pivot.x, pdfPt.y - tr.pivot.y);
          const scale = Math.max(0.1, Math.min(curDist / tr.startDist, 20));
          const nextAnns = tr.initialAnns.map((a) =>
            scaleAnnotationFromPivot(a, tr.pivot, scale)
          );
          tr.latestAnns = nextAnns;
          tr.changed = Math.abs(scale - 1) > 1e-3;
          onPreviewTransformAnnotations(nextAnns);
          setTransformBadge({ screen: screenPt, label: `${Math.round(scale * 100)}%` });
        }
        return;
      }

      if (dragMoveSelectedRef.current) {
        const dx = pdfPt.x - dragMoveSelectedRef.current.lastPdf.x;
        const dy = pdfPt.y - dragMoveSelectedRef.current.lastPdf.y;
        if (Math.hypot(dx, dy) > 0.05) {
          onMoveAnnotations(dragMoveSelectedRef.current.ids, { x: dx, y: dy });
          dragMoveSelectedRef.current.lastPdf = pdfPt;
          dragMoveSelectedRef.current.moved = true;
        }
        return;
      }

      if (marqueeBoxRef.current) {
        const nextBox = { ...marqueeBoxRef.current, endPdf: pdfPt };
        marqueeBoxRef.current = nextBox;
        setMarqueeBox(nextBox);
        return;
      }

      if (activeTool === 'eraser') {
        tryEraseAt(pdfPt);
        return;
      }

      const current = draftShapeRef.current;
      if (!current) return;
      if (current.snappedByHold) return;

      if (
        current.kind === 'measurement' ||
        current.kind === 'arrow' ||
        current.kind === 'rect' ||
        current.kind === 'ellipse' ||
        current.kind === 'cloud'
      ) {
        const anchor = current.points[0];
        if (current.kind === 'measurement' || current.kind === 'arrow') {
          rawDraftEndPdfRef.current = pdfPt;
        }
        const nextEnd =
          orthoSnapDeg > 0 && (current.kind === 'measurement' || current.kind === 'arrow')
            ? snapOrthoStep(anchor, pdfPt, orthoSnapDeg)
            : pdfPt;
        const next: DraftShape = { ...current, points: [anchor, nextEnd] };
        draftShapeRef.current = next;
        setDraftShape(next);
        return;
      }

      if (rulerEdgeLockRef.current !== null && rulerRef.current.visible) {
        const spec = getRulerSpec(vp, rulerRef.current);
        const projected = projectOntoRulerEdge(
          spec,
          rulerEdgeLockRef.current,
          pdfPt
        );
        const next: DraftShape = {
          ...current,
          points: [current.points[0], projected],
        };
        draftShapeRef.current = next;
        setDraftShape(next);
        return;
      }

      const localPoints =
        coalescedScreenPts && coalescedScreenPts.length > 0
          ? coalescedScreenPts
          : [screenPt];
      const appended: Vec2[] = [];
      for (const local of localPoints) {
        const p = screenToPdf(vp, local);
        const prev =
          appended.length > 0
            ? appended[appended.length - 1]
            : current.points[current.points.length - 1];
        if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.3 / Math.max(vp.zoom, 0.25)) {
          appended.push(p);
        }
      }

      if (appended.length > 0) {
        const next: DraftShape = {
          ...current,
          points: [...current.points, ...appended],
        };
        draftShapeRef.current = next;
        setDraftShape(next);
      }

      if (
        activeTool === 'pen' &&
        !current.isStraightRulerLine &&
        penAutoShapeEnabled
      ) {
        const anchor = penDwellAnchorScreenRef.current;
        if (
          !anchor ||
          Math.hypot(screenPt.x - anchor.x, screenPt.y - anchor.y) >=
            PEN_DWELL_MOVE_TOLERANCE_PX
        ) {
          schedulePenDwellCheck(screenPt);
        }
      }
    },
    [
      activeTool,
      applyViewport,
      getRulerSpec,
      onMoveAnnotations,
      onPreviewTransformAnnotations,
      orthoSnapDeg,
      penAutoShapeEnabled,
      schedulePenDwellCheck,
      tryEraseAt,
    ]
  );

  const beginToolActionRef = useRef(beginToolAction);
  beginToolActionRef.current = beginToolAction;
  const extendToolActionRef = useRef(extendToolAction);
  extendToolActionRef.current = extendToolAction;
  const calibrationPickRef = useRef(calibrationPick);
  calibrationPickRef.current = calibrationPick;
  const orthoSnapRef = useRef(orthoSnapDeg);
  orthoSnapRef.current = orthoSnapDeg;

  // Re-snap active measurement/arrow draft or pending 2nd-tap preview immediately when orthoSnapDeg changes
  useEffect(() => {
    const current = draftShapeRef.current;
    if (
      current &&
      (current.kind === 'measurement' || current.kind === 'arrow') &&
      current.points.length >= 2 &&
      rawDraftEndPdfRef.current
    ) {
      const anchor = current.points[0];
      const nextEnd =
        orthoSnapDeg > 0
          ? snapOrthoStep(anchor, rawDraftEndPdfRef.current, orthoSnapDeg)
          : rawDraftEndPdfRef.current;
      const next: DraftShape = { ...current, points: [anchor, nextEnd] };
      draftShapeRef.current = next;
      setDraftShape(next);
    }

    const snapAnchor =
      calibrationPick?.pendingStart ??
      (activeTool === 'measure' ? pendingMeasureStart : null);
    if (snapAnchor && rawHoverPdfRef.current) {
      const vp = vpRef.current;
      const nextPdf =
        orthoSnapDeg > 0
          ? snapOrthoStep(snapAnchor, rawHoverPdfRef.current, orthoSnapDeg)
          : rawHoverPdfRef.current;
      setHoverInfo({
        pdf: nextPdf,
        screen: {
          x: nextPdf.x * vp.zoom + vp.offset_x,
          y: nextPdf.y * vp.zoom + vp.offset_y,
        },
      });
    }
  }, [activeTool, calibrationPick?.pendingStart, orthoSnapDeg, pendingMeasureStart]);

  const cancelActiveTouchTool = useCallback(() => {
    cancelPendingTouchTool();
    clearPenDwellTimer();
    if (activeTransformRef.current) {
      const tr = activeTransformRef.current;
      activeTransformRef.current = null;
      if (tr.changed) {
        onPreviewTransformAnnotations(tr.initialAnns);
      }
      setTransformBadge(null);
    }
    if (activeDrawPointerIdRef.current !== null) {
      activeDrawPointerIdRef.current = null;
      draftShapeRef.current = null;
      marqueeBoxRef.current = null;
      dragMoveSelectedRef.current = null;
      dragStartScreenRef.current = null;
      rawDraftEndPdfRef.current = null;
      rulerEdgeLockRef.current = null;
      panDragRef.current = null;
      erasedInDragRef.current.clear();
      setDraftShape(null);
      setMarqueeBox(null);
      setActiveSnapEdge(0);
      setLoupeActive(false);
    }
    if (activePickPressRef.current !== null) {
      activePickPressRef.current = null;
      rawHoverPdfRef.current = null;
      setHoverInfo(null);
      setLoupeActive(false);
    }
  }, [cancelPendingTouchTool, clearPenDwellTimer, onPreviewTransformAnnotations]);

  const flushPendingTouchTool = useCallback((pointerId: number, isPointerUp: boolean) => {
    const pending = pendingTouchToolRef.current;
    if (!pending || pending.pointerId !== pointerId) return;
    if (pending.timerId !== null) {
      window.clearTimeout(pending.timerId);
    }
    pendingTouchToolRef.current = null;

    if (pending.deferUntilUp) {
      if (!isPointerUp) return;
      const moveDist = Math.hypot(
        pending.latestPt.x - pending.startPt.x,
        pending.latestPt.y - pending.startPt.y
      );
      if (moveDist <= TOUCH_TAP_MAX_MOVE_PX) {
        beginToolActionRef.current(pointerId, pending.latestPt);
      }
      return;
    }

    beginToolActionRef.current(pointerId, pending.startPt);
    if (
      activeDrawPointerIdRef.current === pointerId ||
      activePickPressRef.current?.pointerId === pointerId
    ) {
      for (const move of pending.bufferedMoves) {
        if (activePickPressRef.current?.pointerId === pointerId) {
          const vp = vpRef.current;
          const rawPdfPt = screenToPdf(vp, move.screenPt);
          rawHoverPdfRef.current = rawPdfPt;
          let pdfPt = rawPdfPt;
          const calib = calibrationPickRef.current;
          const pickMode = activePickPressRef.current.mode;
          const anchor =
            pickMode === 'calib'
              ? calib?.pendingStart
              : pickMode === 'measure'
                ? pendingMeasureStartRef.current
                : null;
          if (anchor && orthoSnapRef.current > 0) {
            pdfPt = snapOrthoStep(anchor, rawPdfPt, orthoSnapRef.current);
          }
          setHoverInfo({
            pdf: pdfPt,
            screen: {
              x: pdfPt.x * vp.zoom + vp.offset_x,
              y: pdfPt.y * vp.zoom + vp.offset_y,
            },
          });
        } else if (activeDrawPointerIdRef.current === pointerId) {
          extendToolActionRef.current(move.screenPt, move.coalescedScreenPts);
        }
      }
    }
  }, []);

  useEffect(() => {
    cancelPendingTouchTool();
  }, [activeTool, cancelPendingTouchTool, fingerDrawMode]);

  useEffect(() => {
    const handleWindowBlur = () => {
      cancelPendingTouchTool();
      clearPenDwellTimer();
      touchesRef.current.clear();
      touchModeRef.current = 'none';
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      cancelPendingTouchTool();
      clearPenDwellTimer();
    };
  }, [cancelPendingTouchTool, clearPenDwellTimer, onPreviewTransformAnnotations]);

  const finishToolAction = useCallback(
    (endScreenPt: Vec2) => {
      clearPenDwellTimer();
      const current = draftShapeRef.current;
      const startScreen = dragStartScreenRef.current;
      const dragMove = dragMoveSelectedRef.current;
      const activeMarquee = marqueeBoxRef.current;
      const activeTransform = activeTransformRef.current;
      activeDrawPointerIdRef.current = null;
      dragMoveSelectedRef.current = null;
      marqueeBoxRef.current = null;
      activeTransformRef.current = null;
      dragStartScreenRef.current = null;
      rawDraftEndPdfRef.current = null;
      rulerEdgeLockRef.current = null;
      panDragRef.current = null;
      erasedInDragRef.current.clear();
      setMarqueeBox(null);
      setTransformBadge(null);
      setActiveSnapEdge(0);
      setLoupeActive(false);

      if (activeTransform) {
        if (activeTransform.changed) {
          onCommitTransformAnnotations(
            activeTransform.initialAnns,
            activeTransform.latestAnns
          );
        }
        return;
      }

      if (dragMove) {
        const dragScreenDist = startScreen
          ? Math.hypot(endScreenPt.x - startScreen.x, endScreenPt.y - startScreen.y)
          : 999;
        if (dragScreenDist < 6 && dragMove.tapSelectId) {
          onSelectAnnotations([dragMove.tapSelectId]);
        } else if (dragMove.moved) {
          onCommitMoveAnnotations(dragMove.ids);
        }
        return;
      }

      if (activeMarquee) {
        const dragScreenDist = startScreen
          ? Math.hypot(endScreenPt.x - startScreen.x, endScreenPt.y - startScreen.y)
          : 999;
        if (dragScreenDist < 6) {
          onSelectAnnotations([]);
        } else {
          const editableLayerIds = new Set(
            layers
              .filter(
                (l) =>
                  (l.scope === 'document' || l.scope === pageNumber) &&
                  l.visible &&
                  !l.locked
              )
              .map((l) => l.id)
          );
          const eligible = annotations.filter(
            (a) =>
              editableLayerIds.has(a.layerId) &&
              evaluateAnnotationTimeVisual(a, timeFilter) !== 'hidden'
          );
          const matchedIds = findAnnotationsInMarquee(
            eligible,
            activeMarquee.startPdf,
            activeMarquee.endPdf,
            vpRef.current.zoom
          );
          onSelectAnnotations(matchedIds);
        }
        return;
      }

      if (!current) return;
      draftShapeRef.current = null;
      setDraftShape(null);

      if (current.kind === 'measurement') {
        const dragScreenDist = startScreen
          ? Math.hypot(endScreenPt.x - startScreen.x, endScreenPt.y - startScreen.y)
          : 999;
        if (dragScreenDist < 6) {
          // Tap-tap measurement: keep first endpoint and wait for 2nd tap
          setPendingMeasureStart(current.points[0]);
          return;
        }
        const [a, b] = current.points;
        if (Math.hypot(b.x - a.x, b.y - a.y) >= 1) {
          onCreateAnnotation({ kind: 'measurement', points: [a, b] });
        }
        return;
      }

      if (current.snappedByHold) {
        if (current.points.length >= 2) {
          onCreateAnnotation({
            kind: current.kind,
            points: current.points,
            isStraightRulerLine: current.isStraightRulerLine,
            ...(current.isHighlightStyle
              ? {
                  overrideOpacity: 0.36,
                  overrideStrokeWidthPt: strokeWidthPt * 3,
                }
              : {}),
          });
        }
        return;
      }

      if (
        current.kind === 'arrow' ||
        current.kind === 'rect' ||
        current.kind === 'ellipse' ||
        current.kind === 'cloud'
      ) {
        const [a, b] = current.points;
        if (Math.hypot(b.x - a.x, b.y - a.y) >= 2) {
          onCreateAnnotation({ kind: current.kind, points: [a, b] });
        }
        return;
      }

      if (current.isStraightRulerLine) {
        const [a, b] = current.points;
        if (a && b && Math.hypot(b.x - a.x, b.y - a.y) >= 0.4) {
          onCreateAnnotation({
            kind: current.kind,
            points: [a, b],
            isStraightRulerLine: true,
          });
        }
        return;
      }

      const simplified = simplifyPolylineRdp(
        current.points,
        0.35 / Math.max(vpRef.current.zoom, 0.25)
      );
      if (simplified.length >= 1) {
        onCreateAnnotation({
          kind: current.kind,
          points: simplified,
          isStraightRulerLine: false,
        });
      }
    },
    [
      annotations,
      clearPenDwellTimer,
      layers,
      onCommitMoveAnnotations,
      onCommitTransformAnnotations,
      onCreateAnnotation,
      onSelectAnnotations,
      pageNumber,
      strokeWidthPt,
      timeFilter,
    ]
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      onCanvasPointerDown?.();
      const pt = getLocalPoint(e.clientX, e.clientY);
      const vp = vpRef.current;
      const pdfPt = screenToPdf(vp, pt);

      if (e.pointerType === 'pen') {
        setHoverInfo({ pdf: pdfPt, screen: pt });
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        beginToolAction(e.pointerId, pt);
        return;
      }

      if (e.pointerType === 'mouse') {
        if (!calibrationPick && !alignPick && rulerRef.current.visible) {
          const spec = getRulerSpec(vp, rulerRef.current);
          const snap = snapToRulerEdge(spec, pdfPt, 20 / Math.max(vp.zoom, 0.25));
          const insideRuler = rulerContainsPoint(spec, pdfPt, 0);
          if (insideRuler && !snap.snapped) {
            touchesRef.current.set(e.pointerId, pt);
            touchModeRef.current = 'ruler_single';
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            return;
          }
        }

        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        beginToolAction(e.pointerId, pt);
        return;
      }

      if (e.pointerType === 'touch') {
        touchesRef.current.set(e.pointerId, pt);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }

        const r = rulerRef.current;
        const spec = r.visible ? getRulerSpec(vp, r) : null;

        if (touchesRef.current.size === 1) {
          if (!calibrationPick && !alignPick && spec && rulerContainsPoint(spec, pdfPt, 10 / Math.max(vp.zoom, 0.25))) {
            touchModeRef.current = 'ruler_single';
            return;
          }

          if (
            (calibrationPick || alignPick || (fingerDrawMode && activeTool !== 'pan')) &&
            activeDrawPointerIdRef.current === null &&
            activePickPressRef.current === null
          ) {
            const deferUntilUp = shouldDeferTouchToolUntilUp({
              activeTool,
              calibrationPickActive: Boolean(calibrationPick),
              alignPickActive: Boolean(alignPick),
              hasPendingMeasureStart: pendingMeasureStart !== null,
            });
            cancelPendingTouchTool();
            const timerId = deferUntilUp
              ? null
              : window.setTimeout(() => {
                  flushPendingTouchTool(e.pointerId, false);
                }, TOUCH_TOOL_DISAMBIGUATION_MS);
            pendingTouchToolRef.current = {
              pointerId: e.pointerId,
              startPt: pt,
              latestPt: pt,
              bufferedMoves: [],
              timerId,
              deferUntilUp,
            };
            return;
          }

          touchModeRef.current = 'pan_zoom';
          return;
        }

        if (touchesRef.current.size >= 2) {
          cancelActiveTouchTool();

          const entries = Array.from(touchesRef.current.values());
          const p1Pdf = screenToPdf(vp, entries[0]);
          const p2Pdf = screenToPdf(vp, entries[1]);
          const margin = 28 / Math.max(vp.zoom, 0.25);

          if (
            !calibrationPick &&
            !alignPick &&
            spec &&
            (touchModeRef.current === 'ruler_single' ||
              rulerContainsPoint(spec, p1Pdf, margin) ||
              rulerContainsPoint(spec, p2Pdf, margin))
          ) {
            touchModeRef.current = 'ruler_two';
            rawRulerAngleRef.current = r.angleRad;
          } else {
            touchModeRef.current = 'pan_zoom';
          }
        }
      }
    },
    [
      activeTool,
      alignPick,
      beginToolAction,
      calibrationPick,
      cancelActiveTouchTool,
      cancelPendingTouchTool,
      fingerDrawMode,
      flushPendingTouchTool,
      getLocalPoint,
      getRulerSpec,
      onCanvasPointerDown,
      pendingMeasureStart,
    ]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const pt = getLocalPoint(e.clientX, e.clientY);
      const vp = vpRef.current;
      const rawPdfPt = screenToPdf(vp, pt);
      rawHoverPdfRef.current = rawPdfPt;

      let pdfPt = rawPdfPt;
      let hoverScreen = pt;
      const snapAnchor =
        calibrationPick?.pendingStart ??
        (activeTool === 'measure' ? pendingMeasureStart : null);
      if (snapAnchor && orthoSnapDeg > 0) {
        pdfPt = snapOrthoStep(snapAnchor, rawPdfPt, orthoSnapDeg);
        hoverScreen = {
          x: pdfPt.x * vp.zoom + vp.offset_x,
          y: pdfPt.y * vp.zoom + vp.offset_y,
        };
      }

      if (e.pointerType === 'pen' || calibrationPick || alignPick || activeTool === 'measure') {
        setHoverInfo({ pdf: pdfPt, screen: hoverScreen });

        if (
          e.pointerType === 'pen' &&
          activeDrawPointerIdRef.current === null &&
          rulerRef.current.visible &&
          activeTool === 'pen'
        ) {
          const spec = getRulerSpec(vp, rulerRef.current);
          const snap = snapToRulerEdge(spec, pdfPt, 24 / Math.max(vp.zoom, 0.25));
          setActiveSnapEdge(snap.snapped ? snap.edgeSign : 0);
          if (snap.snapped) {
            setHoverInfo({
              pdf: snap.point,
              screen: {
                x: snap.point.x * vp.zoom + vp.offset_x,
                y: snap.point.y * vp.zoom + vp.offset_y,
              },
            });
          }
        }
      }

      if (pendingTouchToolRef.current?.pointerId === e.pointerId) {
        if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
          touchesRef.current.set(e.pointerId, pt);
        }
        const nativeEv = e.nativeEvent;
        const coalesced =
          typeof nativeEv.getCoalescedEvents === 'function'
            ? nativeEv.getCoalescedEvents()
            : [nativeEv];
        const coalescedScreenPts = coalesced.map((sub) =>
          getLocalPoint(sub.clientX, sub.clientY)
        );
        pendingTouchToolRef.current.latestPt = pt;
        pendingTouchToolRef.current.bufferedMoves.push({
          screenPt: pt,
          coalescedScreenPts,
        });
        return;
      }

      if (activePickPressRef.current?.pointerId === e.pointerId) {
        if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
          touchesRef.current.set(e.pointerId, pt);
        }
        setHoverInfo({ pdf: pdfPt, screen: hoverScreen });
        return;
      }

      if (activeDrawPointerIdRef.current === e.pointerId) {
        if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
          touchesRef.current.set(e.pointerId, pt);
        }
        const nativeEv = e.nativeEvent;
        const coalesced =
          typeof nativeEv.getCoalescedEvents === 'function'
            ? nativeEv.getCoalescedEvents()
            : [nativeEv];
        extendToolAction(
          pt,
          coalesced.map((sub) => getLocalPoint(sub.clientX, sub.clientY))
        );
        return;
      }

      const prevTouches = touchesRef.current;
      if (!prevTouches.has(e.pointerId)) return;

      if (touchModeRef.current === 'ruler_single') {
        const prev = prevTouches.get(e.pointerId)!;
        const dxPdf = (pt.x - prev.x) / Math.max(vp.zoom, 0.05);
        const dyPdf = (pt.y - prev.y) / Math.max(vp.zoom, 0.05);
        prevTouches.set(e.pointerId, pt);
        onRulerChange({
          ...rulerRef.current,
          center: {
            x: rulerRef.current.center.x + dxPdf,
            y: rulerRef.current.center.y + dyPdf,
          },
        });
        return;
      }

      if (touchModeRef.current === 'ruler_two' && prevTouches.size >= 2) {
        const entries = Array.from(prevTouches.entries());
        const [id1, p1] = entries[0];
        const [id2, p2] = entries[1];

        const oldMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
        const oldAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

        prevTouches.set(e.pointerId, pt);

        const np1 = id1 === e.pointerId ? pt : p1;
        const np2 = id2 === e.pointerId ? pt : p2;
        const newMid = { x: (np1.x + np2.x) * 0.5, y: (np1.y + np2.y) * 0.5 };
        const newAngle = Math.atan2(np2.y - np1.y, np2.x - np1.x);

        let deltaAngle = newAngle - oldAngle;
        while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
        while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;

        const dxPdf = (newMid.x - oldMid.x) / Math.max(vp.zoom, 0.05);
        const dyPdf = (newMid.y - oldMid.y) / Math.max(vp.zoom, 0.05);

        rawRulerAngleRef.current += deltaAngle;
        if (rulerRef.current.angleSnapEnabled) {
          const snapped = snapRulerAngle(rawRulerAngleRef.current, 2.5);
          onRulerChange({
            ...rulerRef.current,
            center: {
              x: rulerRef.current.center.x + dxPdf,
              y: rulerRef.current.center.y + dyPdf,
            },
            angleRad: snapped.angleRad,
            snappedDeg: snapped.snapped ? snapped.snappedDeg : null,
          });
        } else {
          onRulerChange({
            ...rulerRef.current,
            center: {
              x: rulerRef.current.center.x + dxPdf,
              y: rulerRef.current.center.y + dyPdf,
            },
            angleRad: rawRulerAngleRef.current,
            snappedDeg: null,
          });
        }
        return;
      }

      if (touchModeRef.current === 'pan_zoom') {
        if (prevTouches.size === 1) {
          const prev = prevTouches.get(e.pointerId)!;
          prevTouches.set(e.pointerId, pt);
          applyViewport({
            ...vp,
            offset_x: vp.offset_x + (pt.x - prev.x),
            offset_y: vp.offset_y + (pt.y - prev.y),
          });
          return;
        }

        if (prevTouches.size >= 2) {
          const entries = Array.from(prevTouches.entries());
          const [id1, p1] = entries[0];
          const [id2, p2] = entries[1];

          prevTouches.set(e.pointerId, pt);

          const np1 = id1 === e.pointerId ? pt : p1;
          const np2 = id2 === e.pointerId ? pt : p2;

          applyViewport(computeTwoFingerPanZoom(vp, p1, p2, np1, np2));
        }
      }
    },
    [
      activeTool,
      alignPick,
      applyViewport,
      calibrationPick,
      extendToolAction,
      getLocalPoint,
      getRulerSpec,
      onRulerChange,
      orthoSnapDeg,
      pendingMeasureStart,
    ]
  );

  const handlePointerUpOrCancel = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const pt = getLocalPoint(e.clientX, e.clientY);

      if (pendingTouchToolRef.current?.pointerId === e.pointerId) {
        if (e.type === 'pointercancel') {
          cancelPendingTouchTool();
        } else {
          pendingTouchToolRef.current.latestPt = pt;
          flushPendingTouchTool(e.pointerId, true);
        }
      }

      if (activePickPressRef.current?.pointerId === e.pointerId) {
        const mode = activePickPressRef.current.mode;
        activePickPressRef.current = null;
        setLoupeActive(false);

        if (e.type !== 'pointercancel') {
          const vp = vpRef.current;
          let finalPdf = screenToPdf(vp, pt);
          if (
            mode === 'calib' &&
            calibrationPick &&
            orthoSnapDeg > 0 &&
            calibrationPick.pendingStart
          ) {
            finalPdf = snapOrthoStep(calibrationPick.pendingStart, finalPdf, orthoSnapDeg);
          }
          if (mode === 'calib') {
            onCalibrationPointTap(finalPdf);
          } else if (mode === 'measure') {
            if (pendingMeasureStart) {
              if (orthoSnapDeg > 0) {
                finalPdf = snapOrthoStep(pendingMeasureStart, finalPdf, orthoSnapDeg);
              }
              if (
                Math.hypot(
                  finalPdf.x - pendingMeasureStart.x,
                  finalPdf.y - pendingMeasureStart.y
                ) >= 1
              ) {
                onCreateAnnotation({
                  kind: 'measurement',
                  points: [pendingMeasureStart, finalPdf],
                });
              }
              setPendingMeasureStart(null);
            } else {
              setPendingMeasureStart(finalPdf);
            }
            rawHoverPdfRef.current = null;
            setHoverInfo(null);
          } else if (mode === 'checkmark') {
            onCreateAnnotation({
              kind: 'checkmark',
              points: [finalPdf],
              checkMarkStyle,
              checkMarkScale,
            });
            rawHoverPdfRef.current = null;
            setHoverInfo(null);
          } else {
            onAlignPointTap(finalPdf);
          }
        }
      }

      if (activeDrawPointerIdRef.current === e.pointerId) {
        finishToolAction(pt);
      }
      if (e.type === 'pointerleave' || e.type === 'pointercancel') {
        rawHoverPdfRef.current = null;
        setHoverInfo(null);
        setActiveSnapEdge(0);
      }

      touchesRef.current.delete(e.pointerId);
      if (touchesRef.current.size === 0) {
        touchModeRef.current = 'none';
      } else if (touchesRef.current.size === 1 && touchModeRef.current === 'ruler_two') {
        touchModeRef.current = 'ruler_single';
      }
    },
    [
      calibrationPick,
      cancelPendingTouchTool,
      checkMarkScale,
      checkMarkStyle,
      finishToolAction,
      flushPendingTouchTool,
      getLocalPoint,
      onAlignPointTap,
      onCalibrationPointTap,
      onCreateAnnotation,
      orthoSnapDeg,
      pendingMeasureStart,
    ]
  );

  const handleWheel = useCallback(
    (e: ReactWheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const pt = getLocalPoint(e.clientX, e.clientY);
      const vp = vpRef.current;
      const factor = Math.exp(-e.deltaY * 0.0018);
      const nextZoom = Math.min(Math.max(vp.zoom * factor, 0.08), 20);
      const applied = nextZoom / vp.zoom;

      applyViewport({
        zoom: nextZoom,
        offset_x: pt.x - (pt.x - vp.offset_x) * applied,
        offset_y: pt.y - (pt.y - vp.offset_y) * applied,
      });
    },
    [applyViewport, getLocalPoint]
  );

  const relScale = committedViewport.zoom > 0 ? viewport.zoom / committedViewport.zoom : 1;
  const relX = viewport.offset_x - committedViewport.offset_x * relScale;
  const relY = viewport.offset_y - committedViewport.offset_y * relScale;

  let liveLengthBadge: { screen: Vec2; label: string } | null = null;
  if (draftShape?.isStraightRulerLine && draftShape.points.length >= 2) {
    const [a, b] = draftShape.points;
    const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
    const mm = measureDistanceMm(a, b, mmPerPt);
    const unit = calibration ? calibration.displayUnit : 'mm';
    liveLengthBadge = {
      screen: {
        x: b.x * viewport.zoom + viewport.offset_x,
        y: b.y * viewport.zoom + viewport.offset_y,
      },
      label: calibration
        ? formatLengthFromMm(mm, unit)
        : `${formatLengthFromMm(mm, 'mm')} · ${t('editor.uncalibratedRef')}`,
    };
  }

  const showLoupe = Boolean(
    hoverInfo &&
      (loupeActive ||
        (!fingerDrawMode && activeTool === 'measure' && pendingMeasureStart !== null))
  );

  const dynamicInputSeg = calibrationPick?.pendingEndForInput
    ? calibrationPick.segments[calibrationPick.targetLineIndex]
    : null;
  const dynamicInputScreen = calibrationPick?.pendingEndForInput
    ? {
        x: calibrationPick.pendingEndForInput.x * viewport.zoom + viewport.offset_x,
        y: calibrationPick.pendingEndForInput.y * viewport.zoom + viewport.offset_y,
      }
    : null;

  return (
    <div
      ref={containerRef}
      className={`blueprint-canvas-surface relative h-full w-full overflow-hidden bg-[var(--surface-canvas)] ${
        activeTool === 'pan' && !calibrationPick && !alignPick
          ? 'cursor-grab active:cursor-grabbing'
          : ''
      }`}
      style={{
        backgroundImage: 'radial-gradient(var(--glass-grid-line) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onPointerLeave={handlePointerUpOrCancel}
      onWheel={handleWheel}
    >
      <canvas
        ref={pdfCanvasRef}
        className="pointer-events-none absolute left-0 top-0 h-full w-full"
        style={{
          opacity: baseOpacity,
          transformOrigin: '0 0',
          transform: `translate3d(${relX}px, ${relY}px, 0) scale(${relScale})`,
        }}
      />

      <canvas
        ref={markupCanvasRef}
        className="pointer-events-none absolute left-0 top-0 h-full w-full"
      />

      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute left-0 top-0 h-full w-full"
      />

      {/* Paper Border with subtle ambient sheet shadow */}
      <div
        className="pointer-events-none absolute left-0 top-0 border"
        style={{
          borderColor: 'var(--glass-paper-border)',
          boxShadow: 'var(--glass-paper-shadow)',
          transformOrigin: '0 0',
          transform: `translate3d(${viewport.offset_x}px, ${viewport.offset_y}px, 0)`,
          width: `${pageSize.widthPt * viewport.zoom}px`,
          height: `${pageSize.heightPt * viewport.zoom}px`,
        }}
      />

      {/* Virtual Transparent Ruler */}
      <VirtualRulerOverlay
        ruler={ruler}
        viewport={viewport}
        lengthPx={rulerLengthPx}
        halfWidthPx={RULER_HALF_WIDTH_PX}
        calibration={calibration}
        activeSnapEdge={activeSnapEdge}
        onRotateDeltaDeg={(deltaDeg) => {
          const nextRad = ruler.angleRad + (deltaDeg * Math.PI) / 180;
          const wrappedDeg = ((((nextRad * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
          const wrappedRad = (wrappedDeg * Math.PI) / 180;
          rawRulerAngleRef.current = wrappedRad;
          onRulerChange({
            ...ruler,
            angleRad: wrappedRad,
            snappedDeg: null,
          });
        }}
        onSetExactDeg={(deg) => {
          const wrappedDeg = ((((deg + 180) % 360) + 360) % 360) - 180;
          const rad = (wrappedDeg * Math.PI) / 180;
          rawRulerAngleRef.current = rad;
          onRulerChange({
            ...ruler,
            angleRad: rad,
            snappedDeg: null,
          });
        }}
        onDragRotateAngle={(nextAngleRad) => {
          rawRulerAngleRef.current = nextAngleRad;
          if (ruler.angleSnapEnabled) {
            const snapped = snapRulerAngle(nextAngleRad, 2.5);
            onRulerChange({
              ...ruler,
              angleRad: snapped.angleRad,
              snappedDeg: snapped.snapped ? snapped.snappedDeg : null,
            });
          } else {
            const wrappedDeg =
              ((((nextAngleRad * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
            onRulerChange({
              ...ruler,
              angleRad: (wrappedDeg * Math.PI) / 180,
              snappedDeg: null,
            });
          }
        }}
        onToggleAngleSnap={() =>
          onRulerChange({
            ...ruler,
            angleSnapEnabled: !ruler.angleSnapEnabled,
            snappedDeg: null,
          })
        }
      />

      {/* Loupe Magnifier */}
      <LoupeOverlay
        active={showLoupe}
        screenPt={hoverInfo?.screen ?? null}
        pdfPt={hoverInfo?.pdf ?? null}
        viewport={viewport}
        pdfCanvas={pdfCanvasRef.current}
        markupCanvas={markupCanvasRef.current}
        committedViewport={committedViewport}
        containerSize={containerSize}
      />

      {/* Live Straight-line Length Badge */}
      {liveLengthBadge && (
        <div
          className="liquid-glass-capsule tabular-nums pointer-events-none absolute left-0 top-0 z-20 rounded-full px-3 py-1 text-xs font-semibold text-[var(--on-surface)]"
          style={{
            transform: `translate(${liveLengthBadge.screen.x + 14}px, ${Math.max(
              liveLengthBadge.screen.y - 34,
              10
            )}px)`,
          }}
        >
          {liveLengthBadge.label}
        </div>
      )}

      {/* Live Scale / Rotation Badge */}
      {transformBadge && (
        <div
          className="liquid-glass-capsule tabular-nums pointer-events-none absolute left-0 top-0 z-30 rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--on-surface)]"
          style={{
            transform: `translate(${transformBadge.screen.x + 14}px, ${Math.max(
              transformBadge.screen.y - 34,
              10
            )}px)`,
          }}
        >
          {transformBadge.label}
        </div>
      )}

      {/* AutoCAD-style Compact Floating Dynamic Input for 2-pt / 6-pt Calibration */}
      {calibrationPick?.pendingEndForInput && dynamicInputScreen && dynamicInputSeg && (
        <div
          className="liquid-glass-sheet absolute z-40 w-[236px] rounded-2xl p-2.5"
          style={{
            left: `${Math.min(
              Math.max(dynamicInputScreen.x + 12, 12),
              Math.max(containerSize.width - 248, 12)
            )}px`,
            top: `${Math.min(
              Math.max(dynamicInputScreen.y - 26, 12),
              Math.max(containerSize.height - 96, 12)
            )}px`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium text-[var(--on-surface-muted)]">
            <span className="text-[var(--on-surface)]">
              {t('editor.dynamicInputTitle', {
                line: calibrationPick.targetLineIndex + 1,
                total: calibrationPick.mode === 'six-point' ? 3 : 1,
              })}
            </span>
            <span className="tabular-nums">
              {Math.hypot(
                dynamicInputSeg.end.x - dynamicInputSeg.start.x,
                dynamicInputSeg.end.y - dynamicInputSeg.start.y
              ).toFixed(1)}{' '}
              pt
            </span>
          </div>
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const val = Number(dynamicCalibLength);
              if (!Number.isFinite(val) || val <= 0) return;
              onCalibrationDynamicSubmit(
                calibrationPick.targetLineIndex,
                val,
                dynamicCalibUnit
              );
            }}
          >
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min={0.001}
              autoFocus
              value={dynamicCalibLength}
              onChange={(e) => setDynamicCalibLength(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  onCalibrationDynamicDiscard(calibrationPick.targetLineIndex);
                }
              }}
              placeholder="3000"
              className="liquid-glass-input tabular-nums h-8 min-w-0 flex-1 rounded-xl px-2 text-xs font-semibold"
            />
            <select
              value={dynamicCalibUnit}
              onChange={(e) => setDynamicCalibUnit(e.target.value as LengthUnit)}
              className="liquid-glass-input h-8 rounded-xl px-1.5 text-[11px]"
            >
              {(['mm', 'cm', 'm', 'in', 'ft'] as const).map((u) => (
                <option key={u} value={u} style={{ backgroundColor: 'var(--glass-option-bg)' }}>
                  {u}
                </option>
              ))}
            </select>
            <button
              type="submit"
              data-tooltip={t('common.confirm')}
              aria-label={t('common.confirm')}
              disabled={!Number.isFinite(Number(dynamicCalibLength)) || Number(dynamicCalibLength) <= 0}
              className="liquid-glass-cta flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-tooltip={t('common.cancel')}
              aria-label={t('common.cancel')}
              onClick={() => onCalibrationDynamicDiscard(calibrationPick.targetLineIndex)}
              className="liquid-glass-btn flex h-8 w-7 shrink-0 items-center justify-center rounded-full text-[var(--on-surface-muted)] hover:text-[var(--error)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Text Box Input (Scribble / Keyboard compatible) */}
      {pendingTextAnchor && (
        <div
          className="liquid-glass-sheet absolute z-40 w-64 rounded-2xl p-3"
          style={{
            left: `${Math.min(Math.max(pendingTextAnchor.screen.x, 12), containerSize.width - 270)}px`,
            top: `${Math.min(Math.max(pendingTextAnchor.screen.y, 12), containerSize.height - 140)}px`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <textarea
            autoFocus
            rows={2}
            value={pendingTextAnchor.value}
            onChange={(e) =>
              setPendingTextAnchor((prev) =>
                prev ? { ...prev, value: e.target.value } : null
              )
            }
            placeholder={t('editor.textPlaceholder')}
            className="liquid-glass-input w-full rounded-xl p-2 text-xs placeholder-[var(--on-surface-muted)]"
          />
          <div className="mt-2 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPendingTextAnchor(null)}
              className="liquid-glass-btn h-7 rounded-full px-3 text-xs"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                const txt = pendingTextAnchor.value.trim();
                if (txt) {
                  onCreateAnnotation({
                    kind: 'text',
                    points: [pendingTextAnchor.pdf],
                    text: txt,
                    fontSizePt: 14,
                  });
                }
                setPendingTextAnchor(null);
              }}
              className="liquid-glass-cta h-7 rounded-full px-3.5 text-xs font-medium"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      )}

      {/* Compact Pencil Hover Cursor */}
      {hoverInfo && !liveLengthBadge && !showLoupe && (
        <>
          <div
            className="pointer-events-none absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full border"
            style={{
              width: activeTool === 'eraser' ? '20px' : '12px',
              height: activeTool === 'eraser' ? '20px' : '12px',
              borderColor:
                activeTool === 'eraser'
                  ? 'var(--error)'
                  : activeSnapEdge !== 0
                    ? 'var(--primary)'
                    : 'var(--on-surface)',
              transform: `translate(${hoverInfo.screen.x}px, ${hoverInfo.screen.y}px)`,
            }}
          />
          {activeSnapEdge !== 0 && (
            <div
              className="liquid-glass-capsule pointer-events-none absolute left-0 top-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--on-surface)]"
              style={{
                transform: `translate(${hoverInfo.screen.x + 14}px, ${Math.max(
                  hoverInfo.screen.y - 26,
                  8
                )}px)`,
              }}
            >
              {t('editor.rulerSnapHint')}
            </div>
          )}
        </>
      )}
    </div>
  );
}
