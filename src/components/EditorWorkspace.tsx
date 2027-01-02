import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Lock,
  Maximize2,
  Minus,
  PenTool,
  Plus,
  Pointer,
  Highlighter,
  Eraser,
  SquareDashed,
  Hand,
  Ruler,
  Crosshair,
  Hash,
  Type,
  ArrowUpRight,
  Square,
  Circle,
  Cloud,
  Undo2,
  Redo2,
  AlertTriangle,
  Compass,
  Save,
  ClipboardPaste,
  Shapes,
  Sun,
  Moon,
  Triangle,
  Unlock,
  X,
} from 'lucide-react';
import type { GlassTheme } from '../App';
import type {
  ActiveTool,
  AnnotationKind,
  AnnotationRecord,
  CalibrationResult,
  CalibrationSegment,
  CheckMarkStyle,
  CountGroupRecord,
  CountMarkerShape,
  EraserMode,
  Language,
  LayerRecord,
  LengthUnit,
  MeasureMode,
  OcgLayerInfo,
  OrthoSnapDeg,
  PageConfigRecord,
  ProjectRecord,
  SimilarityTransform2D,
  TimeHighlightFilter,
  TimePeriod,
  Vec2,
  VersionNodeRecord,
  ViewportState,
  VirtualRulerState,
} from '../types/models';
import {
  applyCalibrationToPages,
  checkoutVersionNode,
  copyLayersBetweenPagesOrProjects,
  createVersionCheckpoint,
  deleteAnnotation,
  deleteCountGroup,
  deleteLayerAndAnnotations,
  duplicateProject,
  getPageConfig,
  getPdfBinary,
  listAllProjectAnnotations,
  listCountGroups,
  listPageAnnotations,
  listProjectLayers,
  listProjectPageConfigs,
  listProjectVersionNodes,
  saveAnnotation,
  saveAnnotationsBulk,
  saveCountGroup,
  saveLayer,
  saveLayersBulk,
  savePageConfig,
  updateProject,
} from '../storage/db';
import { extractOcgLayers, loadPdfDocument } from '../services/pdfService';
import { buildProjectPackageBlob, shareOrDownloadBlob } from '../services/packageService';
import { exportAnnotatedPdfBlob } from '../services/pdfExportService';
import {
  computeFitViewport,
  solveMultiPointCalibration,
  solveTwoPointCalibration,
} from '../wasm/cadCoreBridge';
import { createTimestampMeta } from '../utils/timeUtils';
import {
  applyHistoryRedo,
  applyHistoryUndo,
  applyPathEraseSplit,
  applyWholeObjectErase,
  type HistoryCommand,
} from '../state/history';
import {
  getNextSequentialLayerName,
  resolveOrPlanCheckmarkLayer,
  resolveOrPlanToolLayer,
} from '../state/layerSelection';
import { getAnnotationCenter } from '../utils/selectionTransform';
import {
  buildAnnotationPropertyUpdatePairs,
  resolvePropertyBarState,
} from '../utils/propertyBarState';
import { getAnnotationClipboard, setAnnotationClipboard } from '../state/clipboard';
import { PdfCanvasViewport, type AlignPickSession } from './PdfCanvasViewport';
import { SideDrawer, type DrawerTab } from './SideDrawer';
import { CalibrationModal, type CalibrationPickingSession } from './CalibrationModal';
import { SaveAsModal } from './SaveAsModal';
import { CopyLayerModal } from './CopyLayerModal';
import { AutoCadMeasureIcon } from './AutoCadMeasureIcon';

const PRESET_COLORS = ['#2665fd', '#ef4444', '#facc15', '#22c55e', '#f8fafc', '#0f172a'];
const PRESET_COLOR_KEYS: Record<string, string> = {
  '#2665fd': 'editor.colorBlue',
  '#ef4444': 'editor.colorRed',
  '#facc15': 'editor.colorYellow',
  '#22c55e': 'editor.colorGreen',
  '#f8fafc': 'editor.colorWhite',
  '#0f172a': 'editor.colorBlack',
};
const PRESET_WIDTHS = [1.5, 3, 5, 8];
type ShapeToolKind = 'rect' | 'ellipse' | 'cloud';
const LAST_SHAPE_STORAGE_KEY = 'archpdf-last-shape';
const LAST_CHECKMARK_STORAGE_KEY = 'archpdf-last-checkmark';
const LAST_CHECKMARK_SCALE_STORAGE_KEY = 'archpdf-last-checkmark-scale';
const CHECKMARK_SCALE_MIN = 0.4;
const CHECKMARK_SCALE_MAX = 4.0;
const CHECKMARK_SCALE_STEP = 0.1;

function readLastShapeTool(): ShapeToolKind {
  try {
    const saved = window.localStorage.getItem(LAST_SHAPE_STORAGE_KEY);
    if (saved === 'rect' || saved === 'ellipse' || saved === 'cloud') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'rect';
}

function readLastCheckMarkStyle(): CheckMarkStyle {
  try {
    const saved = window.localStorage.getItem(LAST_CHECKMARK_STORAGE_KEY);
    if (
      saved === 'check' ||
      saved === 'cross' ||
      saved === 'circle' ||
      saved === 'triangle'
    ) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'check';
}

function readLastCheckMarkScale(): number {
  try {
    const raw = window.localStorage.getItem(LAST_CHECKMARK_SCALE_STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed >= CHECKMARK_SCALE_MIN && parsed <= CHECKMARK_SCALE_MAX) {
      return Math.round(parsed * 10) / 10;
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

interface EditorWorkspaceProps {
  project: ProjectRecord;
  projects: ProjectRecord[];
  glassTheme: GlassTheme;
  onToggleGlassTheme: () => void;
  onBack: () => void;
  onSelectProject: (nextProject: ProjectRecord) => void;
  onRefreshProjects: () => Promise<void>;
  onProjectUpdated: (updated: ProjectRecord) => void;
}

export function EditorWorkspace({
  project,
  projects,
  glassTheme,
  onToggleGlassTheme,
  onBack,
  onSelectProject,
  onRefreshProjects,
  onProjectUpdated,
}: EditorWorkspaceProps) {
  const { t, i18n } = useTranslation();
  const currentLang: Language = i18n.language === 'en' ? 'en' : 'zh-TW';

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(project.lastOpenedPage || 1);
  const [ocgLayers, setOcgLayers] = useState<OcgLayerInfo[]>([]);
  const [pageConfig, setPageConfig] = useState<PageConfigRecord>({
    id: `${project.id}:${project.lastOpenedPage || 1}`,
    projectId: project.id,
    pageNumber: project.lastOpenedPage || 1,
    calibration: null,
    ocgVisibility: {},
    baseOpacity: 1,
  });

  const [customLayers, setCustomLayers] = useState<LayerRecord[]>([]);
  const customLayersRef = useRef<LayerRecord[]>(customLayers);
  customLayersRef.current = customLayers;
  const [activeLayerId, setActiveLayerId] = useState<string>('');
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const annotationsRef = useRef<AnnotationRecord[]>(annotations);
  annotationsRef.current = annotations;
  const [allProjectAnnotations, setAllProjectAnnotations] = useState<AnnotationRecord[]>([]);
  const allProjectAnnotationsRef = useRef<AnnotationRecord[]>(allProjectAnnotations);
  allProjectAnnotationsRef.current = allProjectAnnotations;
  const [countGroups, setCountGroups] = useState<CountGroupRecord[]>([]);
  const [activeCountGroupId, setActiveCountGroupId] = useState<string>('');

  const [undoStack, setUndoStack] = useState<HistoryCommand[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryCommand[]>([]);
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<string[]>([]);
  const [hasClipboard, setHasClipboard] = useState<boolean>(
    () => getAnnotationClipboard().length > 0
  );

  const [versionNodes, setVersionNodes] = useState<VersionNodeRecord[]>([]);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('layers');
  const [projectMenuOpen, setProjectMenuOpen] = useState<boolean>(false);
  const projectMenuRef = useRef<HTMLDivElement | null>(null);
  const [fingerDrawMode, setFingerDrawMode] = useState<boolean>(false);
  const [orthoSnapDeg, setOrthoSnapDeg] = useState<OrthoSnapDeg>(0);
  const [penAutoShapeEnabled, setPenAutoShapeEnabled] = useState<boolean>(true);
  const [penHighlighterEnabled, setPenHighlighterEnabled] = useState<boolean>(false);

  const [activeTool, setActiveTool] = useState<ActiveTool>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<ShapeToolKind>(() =>
    readLastShapeTool()
  );
  const [checkMarkStyle, setCheckMarkStyle] = useState<CheckMarkStyle>(() =>
    readLastCheckMarkStyle()
  );
  const [checkMarkScale, setCheckMarkScale] = useState<number>(() =>
    readLastCheckMarkScale()
  );
  const [highlightedAnnotationId, setHighlightedAnnotationId] = useState<string | null>(
    null
  );
  const highlightTimerRef = useRef<number | null>(null);
  const pendingJumpAnnotationRef = useRef<AnnotationRecord | null>(null);
  const [eraserMode, setEraserMode] = useState<EraserMode>('object');
  const [measureMode, setMeasureMode] = useState<MeasureMode>('temporary');
  const [tempMeasurements, setTempMeasurements] = useState<AnnotationRecord[]>([]);
  const [strokeColor, setStrokeColor] = useState<string>('#2665fd');
  const [strokeWidthPt, setStrokeWidthPt] = useState<number>(3);

  const [timeFilter, setTimeFilter] = useState<TimeHighlightFilter>({
    selectedDateKey: null,
    selectedPeriod: null,
    useAmPmPrecision: false,
    mode: 'highlight',
    newAnnotationPeriodOverride: 'auto',
  });

  const [ruler, setRuler] = useState<VirtualRulerState>({
    visible: false,
    center: { x: 420, y: 300 },
    angleRad: 0,
    snappedDeg: 0,
    angleSnapEnabled: true,
  });

  // Modals & Picking Sessions
  const [calibModalOpen, setCalibModalOpen] = useState<boolean>(false);
  const [calibPick, setCalibPick] = useState<CalibrationPickingSession | null>(null);
  const [saveAsModalOpen, setSaveAsModalOpen] = useState<boolean>(false);
  const [exportBusy, setExportBusy] = useState<boolean>(false);
  const [copyLayerOpen, setCopyLayerOpen] = useState<boolean>(false);
  const [alignPick, setAlignPick] = useState<AlignPickSession | null>(null);
  const alignCallbackRef = useRef<((pts: Vec2[]) => void) | null>(null);

  const [statusToast, setStatusToast] = useState<{
    kind: 'error' | 'info';
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const [viewport, setViewport] = useState<ViewportState>({
    offset_x: 40,
    offset_y: 40,
    zoom: 1,
  });
  const [pageSize, setPageSize] = useState<{ widthPt: number; heightPt: number }>({
    widthPt: 842,
    heightPt: 595,
  });
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 1024,
    height: 768,
  });
  const [hasFittedPage, setHasFittedPage] = useState<number | null>(null);

  const refreshProjectMeta = useCallback(async () => {
    const [layers, versions, groups, allAnns] = await Promise.all([
      listProjectLayers(project.id),
      listProjectVersionNodes(project.id),
      listCountGroups(project.id),
      listAllProjectAnnotations(project.id),
    ]);
    setCustomLayers(layers);
    setVersionNodes(versions);
    setCountGroups(groups);
    setAllProjectAnnotations(allAnns);
    if (layers.length > 0) {
      setActiveLayerId((prev) =>
        layers.some((l) => l.id === prev) ? prev : layers[layers.length - 1].id
      );
    }
    if (groups.length > 0) {
      setActiveCountGroupId((prev) =>
        groups.some((g) => g.id === prev) ? prev : groups[0].id
      );
    }
  }, [project.id]);

  // Load PDF binary + project metadata
  useEffect(() => {
    let active = true;
    let loadedDoc: PDFDocumentProxy | null = null;

    void (async () => {
      const buffer = await getPdfBinary(project.id);
      if (!active || !buffer) return;

      const doc = await loadPdfDocument(buffer);
      if (!active) {
        await doc.destroy();
        return;
      }
      loadedDoc = doc;
      const ocgs = await extractOcgLayers(doc);
      if (!active) return;

      setOcgLayers(ocgs);
      await refreshProjectMeta();
      if (active) setPdfDoc(doc);
    })();

    return () => {
      active = false;
      if (loadedDoc) void loadedDoc.destroy();
    };
  }, [project.id, refreshProjectMeta]);

  // Temporary measurements are visible only while Measure tool stays active on the current page
  useEffect(() => {
    if (activeTool !== 'measure') {
      setTempMeasurements([]);
    }
  }, [activeTool]);

  useEffect(() => {
    setTempMeasurements([]);
  }, [project.id, currentPage]);

  // Load page config & page annotations on page switch
  useEffect(() => {
    let cancelled = false;
    setUndoStack([]);
    setRedoStack([]);
    setSelectedAnnotationIds([]);

    void Promise.all([
      getPageConfig(project.id, currentPage),
      listPageAnnotations(project.id, currentPage),
    ]).then(([cfg, anns]) => {
      if (cancelled) return;
      setPageConfig(cfg);
      setAnnotations(anns);
    });

    return () => {
      cancelled = true;
    };
  }, [project.id, currentPage]);

  // Auto-select or auto-create a dedicated layer for Count and Permanent Measurement tools
  const ensureDedicatedToolLayer = useCallback(
    (toolKind: 'measurement' | 'count') => {
      const layers = customLayersRef.current;
      const resolution = resolveOrPlanToolLayer({
        toolKind,
        layers,
        pageAnnotations: annotationsRef.current,
        allProjectAnnotations: allProjectAnnotationsRef.current,
        currentPage,
        projectId: project.id,
        lang: currentLang,
      });
      if (!resolution) return;

      if (resolution.kind === 'existing') {
        setActiveLayerId(resolution.layerId);
        return;
      }

      const newLayer = resolution.layer;
      customLayersRef.current = [...layers, newLayer];
      setCustomLayers((prev) =>
        prev.some((l) => l.name === newLayer.name && l.scope === newLayer.scope)
          ? prev
          : [...prev, newLayer]
      );
      setActiveLayerId(newLayer.id);
      void saveLayer(newLayer);
    },
    [currentLang, currentPage, project.id]
  );

  // Auto-select or auto-create a dedicated layer keyed by (markStyle, color)
  const ensureDedicatedCheckmarkLayer = useCallback(
    (style: CheckMarkStyle, color: string): LayerRecord | null => {
      const layers = customLayersRef.current;
      if (layers.length === 0) return null;
      const resolution = resolveOrPlanCheckmarkLayer({
        style,
        color,
        layers,
        allProjectAnnotations: allProjectAnnotationsRef.current,
        projectId: project.id,
        lang: currentLang,
      });

      if (resolution.kind === 'existing') {
        setActiveLayerId(resolution.layerId);
        return layers.find((l) => l.id === resolution.layerId) ?? null;
      }

      const newLayer = resolution.layer;
      customLayersRef.current = [...layers, newLayer];
      setCustomLayers((prev) =>
        prev.some((l) => l.name === newLayer.name && l.scope === newLayer.scope)
          ? prev
          : [...prev, newLayer]
      );
      setActiveLayerId(newLayer.id);
      void saveLayer(newLayer);
      return newLayer;
    },
    [currentLang, project.id]
  );

  // Ensure dedicated layer whenever Count, Permanent Measurement, or Check Mark (or its style/color) is active
  useEffect(() => {
    if (customLayers.length === 0) return;
    if (activeTool === 'count') {
      ensureDedicatedToolLayer('count');
    } else if (activeTool === 'measure' && measureMode === 'permanent') {
      ensureDedicatedToolLayer('measurement');
    } else if (activeTool === 'checkmark') {
      ensureDedicatedCheckmarkLayer(checkMarkStyle, strokeColor);
    }
  }, [
    activeTool,
    checkMarkStyle,
    customLayers.length,
    ensureDedicatedCheckmarkLayer,
    ensureDedicatedToolLayer,
    measureMode,
    strokeColor,
  ]);

  // Ensure default Count Group exists when selecting count tool
  useEffect(() => {
    if (activeTool === 'count' && countGroups.length === 0) {
      const grp: CountGroupRecord = {
        id: crypto.randomUUID(),
        projectId: project.id,
        name: currentLang === 'en' ? 'Item #1' : '點數分類 1',
        color: '#2665fd',
        markerShape: 'circle',
        nextNumber: 1,
        createdAt: new Date().toISOString(),
      };
      setCountGroups([grp]);
      setActiveCountGroupId(grp.id);
      void saveCountGroup(grp);
    }
  }, [activeTool, countGroups.length, currentLang, project.id]);

  // Auto-ensure active layer belongs to current page scope
  useEffect(() => {
    const valid = customLayers.filter(
      (l) => l.scope === 'document' || l.scope === currentPage
    );
    if (valid.length > 0 && !valid.some((l) => l.id === activeLayerId)) {
      setActiveLayerId(valid[valid.length - 1].id);
    }
  }, [activeLayerId, currentPage, customLayers]);

  // Keyboard shortcuts: Escape cancels picking, 'o' cycles 0 -> 15 -> 45 -> 0 ortho snap
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (projectMenuOpen) {
          setProjectMenuOpen(false);
          return;
        }
        if (calibPick) {
          setCalibPick(null);
          setCalibModalOpen(true);
        }
        if (alignPick) {
          setAlignPick(null);
          setCopyLayerOpen(true);
        }
        return;
      }

      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === 'o' || e.key === 'O')
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        setOrthoSnapDeg((prev) => (prev === 0 ? 15 : prev === 15 ? 45 : 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alignPick, calibPick, projectMenuOpen]);

  // Close project switcher dropdown on outside pointerdown
  useEffect(() => {
    if (!projectMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        projectMenuRef.current &&
        e.target instanceof Node &&
        !projectMenuRef.current.contains(e.target)
      ) {
        setProjectMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside, true);
    return () => window.removeEventListener('pointerdown', handleOutside, true);
  }, [projectMenuOpen]);

  // Auto-clear toast
  useEffect(() => {
    if (!statusToast) return;
    const timer = window.setTimeout(() => setStatusToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusToast]);

  const activeLayer = useMemo(
    () => customLayers.find((l) => l.id === activeLayerId),
    [activeLayerId, customLayers]
  );

  const activeCountGroup = useMemo(
    () => countGroups.find((g) => g.id === activeCountGroupId),
    [activeCountGroupId, countGroups]
  );

  const visiblePageLayers = useMemo(
    () =>
      customLayers.filter(
        (l) => l.scope === 'document' || l.scope === currentPage
      ),
    [currentPage, customLayers]
  );

  const selectedAnnotations = useMemo(() => {
    if (selectedAnnotationIds.length === 0) return [];
    const selectedSet = new Set(selectedAnnotationIds);
    return annotations.filter((a) => selectedSet.has(a.id));
  }, [annotations, selectedAnnotationIds]);

  const propertyBarState = useMemo(
    () =>
      resolvePropertyBarState({
        selectedAnnotations,
        activeLayerId,
        strokeColor:
          activeTool === 'count' && activeCountGroup
            ? activeCountGroup.color
            : strokeColor,
        strokeWidthPt,
      }),
    [
      activeCountGroup,
      activeLayerId,
      activeTool,
      selectedAnnotations,
      strokeColor,
      strokeWidthPt,
    ]
  );

  const hasHiddenOcg = useMemo(
    () => ocgLayers.some((o) => (pageConfig.ocgVisibility[o.id] ?? o.visible) === false),
    [ocgLayers, pageConfig.ocgVisibility]
  );

  const fitToScreen = useCallback(
    (wPt = pageSize.widthPt, hPt = pageSize.heightPt) => {
      const next = computeFitViewport(wPt, hPt, containerSize.width, containerSize.height, 84);
      setViewport(next);
    },
    [containerSize.width, containerSize.height, pageSize.widthPt, pageSize.heightPt]
  );

  const focusViewportOnAnnotation = useCallback(
    (ann: AnnotationRecord) => {
      if (containerSize.width <= 10 || containerSize.height <= 10) return;
      const center = getAnnotationCenter(ann);
      const targetZoom = Math.max(viewport.zoom, 1);
      const visibleCenterX =
        drawerOpen && containerSize.width > 520
          ? (containerSize.width - 376) * 0.5
          : containerSize.width * 0.5;
      const visibleCenterY = containerSize.height * 0.5;

      setViewport({
        zoom: targetZoom,
        offset_x: visibleCenterX - center.x * targetZoom,
        offset_y: visibleCenterY - center.y * targetZoom,
      });

      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      setHighlightedAnnotationId(ann.id);
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightedAnnotationId((prev) => (prev === ann.id ? null : prev));
      }, 1800);
    },
    [containerSize.height, containerSize.width, drawerOpen, viewport.zoom]
  );

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handlePageSizeKnown = useCallback(
    (size: { widthPt: number; heightPt: number }) => {
      setPageSize(size);
      const pendingJump = pendingJumpAnnotationRef.current;
      if (
        pendingJump &&
        pendingJump.pageNumber === currentPage &&
        containerSize.width > 10
      ) {
        pendingJumpAnnotationRef.current = null;
        focusViewportOnAnnotation(pendingJump);
        setHasFittedPage(currentPage);
        setRuler((prev) => ({
          ...prev,
          center: { x: size.widthPt * 0.5, y: size.heightPt * 0.5 },
        }));
        return;
      }
      if (hasFittedPage !== currentPage && containerSize.width > 10) {
        const next = computeFitViewport(
          size.widthPt,
          size.heightPt,
          containerSize.width,
          containerSize.height,
          84
        );
        setViewport(next);
        setHasFittedPage(currentPage);
        setRuler((prev) => ({
          ...prev,
          center: { x: size.widthPt * 0.5, y: size.heightPt * 0.5 },
        }));
      }
    },
    [
      containerSize.height,
      containerSize.width,
      currentPage,
      focusViewportOnAnnotation,
      hasFittedPage,
    ]
  );

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(nextPage, 1), project.pageCount);
      if (clamped === currentPage) return;
      setCurrentPage(clamped);
      setHasFittedPage(null);
      const updated = {
        ...project,
        lastOpenedPage: clamped,
        updatedAt: new Date().toISOString(),
      };
      void updateProject(updated);
      onProjectUpdated(updated);
    },
    [currentPage, onProjectUpdated, project]
  );

  const handleJumpToAnnotation = useCallback(
    (ann: AnnotationRecord) => {
      if (ann.pageNumber === currentPage) {
        focusViewportOnAnnotation(ann);
        return;
      }
      pendingJumpAnnotationRef.current = ann;
      goToPage(ann.pageNumber);
    },
    [currentPage, focusViewportOnAnnotation, goToPage]
  );

  // Native OCG handlers
  const handleToggleOcgLayer = useCallback(
    (id: string) => {
      const ocg = ocgLayers.find((item) => item.id === id);
      const currentVisible = pageConfig.ocgVisibility[id] ?? ocg?.visible ?? true;
      const nextCfg: PageConfigRecord = {
        ...pageConfig,
        ocgVisibility: {
          ...pageConfig.ocgVisibility,
          [id]: !currentVisible,
        },
      };
      setPageConfig(nextCfg);
      void savePageConfig(nextCfg);
    },
    [ocgLayers, pageConfig]
  );

  const handleResetOcgLayers = useCallback(() => {
    const allVisible: Record<string, boolean> = {};
    for (const ocg of ocgLayers) allVisible[ocg.id] = true;
    const nextCfg: PageConfigRecord = { ...pageConfig, ocgVisibility: allVisible };
    setPageConfig(nextCfg);
    void savePageConfig(nextCfg);
  }, [ocgLayers, pageConfig]);

  const handleBaseOpacityChange = useCallback(
    (value: number) => {
      const nextCfg: PageConfigRecord = { ...pageConfig, baseOpacity: value };
      setPageConfig(nextCfg);
      void savePageConfig(nextCfg);
    },
    [pageConfig]
  );

  // Calibration handlers
  const handleStartCalibrationPicking = useCallback(
    (mode: 'six-point' | 'two-point', lineIndex: number, defaultUnit: LengthUnit) => {
      setCalibModalOpen(false);
      setCalibPick((prev) => {
        const baseSegs =
          prev && prev.mode === mode ? [...prev.segments] : [null, null, null];
        baseSegs[lineIndex] = null;
        return {
          mode,
          targetLineIndex: lineIndex,
          segments: baseSegs,
          pendingStart: null,
          pendingEndForInput: null,
          defaultUnit,
        };
      });
    },
    []
  );

  const handleCalibrationPointTap = useCallback((pdfPt: Vec2) => {
    setCalibPick((prev) => {
      if (!prev || prev.pendingEndForInput) return prev;
      if (!prev.pendingStart) {
        return { ...prev, pendingStart: pdfPt };
      }
      const nextSegs = [...prev.segments];
      const existing = nextSegs[prev.targetLineIndex];
      nextSegs[prev.targetLineIndex] = {
        start: prev.pendingStart,
        end: pdfPt,
        realLength: existing?.realLength ?? null,
        unit: existing?.unit ?? prev.defaultUnit,
      };
      return {
        ...prev,
        segments: nextSegs,
        pendingStart: null,
        pendingEndForInput: pdfPt,
      };
    });
  }, []);

  const handleUpdateCalibrationSegmentMeta = useCallback(
    (index: number, realLength: number | null, unit: LengthUnit) => {
      setCalibPick((prev) => {
        if (!prev) return null;
        const seg = prev.segments[index];
        if (!seg) return prev;
        const nextSegs = [...prev.segments];
        nextSegs[index] = { ...seg, realLength, unit };
        return { ...prev, segments: nextSegs };
      });
    },
    []
  );

  const handleApplyCalibration = useCallback(
    async (result: CalibrationResult, targetPages: number[]) => {
      if (targetPages.length > 0) {
        await applyCalibrationToPages(project.id, targetPages, result);
      }
      if (targetPages.includes(currentPage)) {
        const nextCfg: PageConfigRecord = { ...pageConfig, calibration: result };
        setPageConfig(nextCfg);
      }
      setCalibPick(null);
    },
    [currentPage, pageConfig, project.id]
  );

  const handleCalibrationDynamicSubmit = useCallback(
    async (lineIndex: number, realLength: number, unit: LengthUnit) => {
      if (!calibPick) return;
      const nextSegs = [...calibPick.segments];
      const currentSeg = nextSegs[lineIndex];
      if (!currentSeg) return;

      nextSegs[lineIndex] = { ...currentSeg, realLength, unit };
      const requiredCount = calibPick.mode === 'six-point' ? 3 : 1;

      const nextIncomplete = nextSegs.findIndex(
        (s, i) => i < requiredCount && (!s || !s.realLength || s.realLength <= 0)
      );

      if (nextIncomplete !== -1) {
        setCalibPick({
          ...calibPick,
          segments: nextSegs,
          targetLineIndex: nextIncomplete,
          pendingStart: null,
          pendingEndForInput: null,
          defaultUnit: unit,
        });
        return;
      }

      // All required lines have coordinates + real lengths -> solve immediately!
      const segInputs: CalibrationSegment[] = nextSegs
        .slice(0, requiredCount)
        .map((s) => ({
          start: s!.start,
          end: s!.end,
          realLength: s!.realLength!,
          unit: s!.unit,
        }));

      const solved =
        calibPick.mode === 'six-point'
          ? solveMultiPointCalibration(segInputs)
          : solveTwoPointCalibration(segInputs[0]);

      const result: CalibrationResult = {
        mode: calibPick.mode,
        mmPerPdfPoint: solved.mmPerPdfPoint,
        equivalentRatio: solved.equivalentRatio,
        displayUnit: unit,
        maxDeviationPercent: solved.maxDeviationPercent,
        rmsDeviationPercent: solved.rmsDeviationPercent,
        xyAnisotropyPercent: solved.xyAnisotropyPercent,
        quality: solved.quality,
        segments: segInputs,
        updatedAt: new Date().toISOString(),
      };

      const allPages = Array.from({ length: project.pageCount }, (_, i) => i + 1);
      await applyCalibrationToPages(project.id, allPages, result);
      const nextCfg: PageConfigRecord = { ...pageConfig, calibration: result };
      setPageConfig(nextCfg);

      if (solved.quality === 'warning') {
        setCalibPick({
          ...calibPick,
          segments: nextSegs,
          pendingStart: null,
          pendingEndForInput: null,
          defaultUnit: unit,
        });
        setCalibModalOpen(true);
        return;
      }

      setCalibPick(null);
      setStatusToast({
        kind: 'info',
        text:
          calibPick.mode === 'six-point'
            ? t('editor.calibAppliedToast', {
                ratio: result.equivalentRatio.toFixed(1),
                dev: (result.maxDeviationPercent ?? 0).toFixed(2),
              })
            : t('editor.calibAppliedToastSimple', {
                ratio: result.equivalentRatio.toFixed(1),
              }),
        actionLabel: t('editor.viewDetailsAction'),
        onAction: () => setCalibModalOpen(true),
      });
    },
    [calibPick, pageConfig, project.id, project.pageCount, t]
  );

  const handleCalibrationDynamicDiscard = useCallback((lineIndex: number) => {
    setCalibPick((prev) => {
      if (!prev) return null;
      const nextSegs = [...prev.segments];
      nextSegs[lineIndex] = null;
      return {
        ...prev,
        segments: nextSegs,
        targetLineIndex: lineIndex,
        pendingStart: null,
        pendingEndForInput: null,
      };
    });
  }, []);

  // Custom Layer CRUD
  const handleCreateLayer = useCallback(
    (name: string, scope: 'document' | number): LayerRecord => {
      const maxOrder = customLayers.reduce((m, l) => Math.max(m, l.order), -1);
      const nextLayer: LayerRecord = {
        id: crypto.randomUUID(),
        projectId: project.id,
        name,
        scope,
        visible: true,
        locked: false,
        opacity: 1,
        order: maxOrder + 1,
        createdAt: new Date().toISOString(),
      };
      setCustomLayers((prev) => [...prev, nextLayer]);
      setActiveLayerId(nextLayer.id);
      void saveLayer(nextLayer);
      return nextLayer;
    },
    [customLayers, project.id]
  );

  const handleToggleLayerVisible = useCallback((layerId: string) => {
    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        const updated = { ...l, visible: !l.visible };
        void saveLayer(updated);
        return updated;
      })
    );
  }, []);

  const handleToggleLayerLocked = useCallback((layerId: string) => {
    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        const updated = { ...l, locked: !l.locked };
        void saveLayer(updated);
        return updated;
      })
    );
  }, []);

  const handleRenameLayer = useCallback((layerId: string, name: string) => {
    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        const updated = { ...l, name };
        void saveLayer(updated);
        return updated;
      })
    );
  }, []);

  const handleChangeLayerOpacity = useCallback((layerId: string, opacity: number) => {
    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        const updated = { ...l, opacity };
        void saveLayer(updated);
        return updated;
      })
    );
  }, []);

  const handleMoveLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      const visibleScoped = customLayers
        .filter((l) => l.scope === 'document' || l.scope === currentPage)
        .sort((a, b) => a.order - b.order);
      const idx = visibleScoped.findIndex((l) => l.id === layerId);
      if (idx === -1) return;
      const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (swapIdx < 0 || swapIdx >= visibleScoped.length) return;

      const a = visibleScoped[idx];
      const b = visibleScoped[swapIdx];
      const updatedA = { ...a, order: b.order };
      const updatedB = { ...b, order: a.order };

      setCustomLayers((prev) =>
        prev
          .map((l) => (l.id === a.id ? updatedA : l.id === b.id ? updatedB : l))
          .sort((x, y) => x.order - y.order)
      );
      void saveLayersBulk([updatedA, updatedB]);
    },
    [currentPage, customLayers]
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      if (customLayers.length <= 1) return;
      const remaining = customLayers.filter((l) => l.id !== layerId);
      setCustomLayers(remaining);
      setAnnotations((prev) => prev.filter((a) => a.layerId !== layerId));
      setAllProjectAnnotations((prev) => prev.filter((a) => a.layerId !== layerId));
      if (activeLayerId === layerId && remaining.length > 0) {
        setActiveLayerId(remaining[remaining.length - 1].id);
      }
      void deleteLayerAndAnnotations(project.id, layerId);
    },
    [activeLayerId, customLayers, project.id]
  );

  // Count Groups CRUD
  const handleCreateCountGroup = useCallback(
    (name: string, color: string, shape: CountMarkerShape) => {
      const grp: CountGroupRecord = {
        id: crypto.randomUUID(),
        projectId: project.id,
        name,
        color,
        markerShape: shape,
        nextNumber: 1,
        createdAt: new Date().toISOString(),
      };
      setCountGroups((prev) => [...prev, grp]);
      setActiveCountGroupId(grp.id);
      void saveCountGroup(grp);
    },
    [project.id]
  );

  const handleDeleteCountGroup = useCallback(
    (groupId: string) => {
      setCountGroups((prev) => {
        const next = prev.filter((g) => g.id !== groupId);
        if (activeCountGroupId === groupId && next.length > 0) {
          setActiveCountGroupId(next[0].id);
        }
        return next;
      });
      void deleteCountGroup(groupId);
    },
    [activeCountGroupId]
  );

  const handleUpdateCountGroupMeta = useCallback(
    (
      groupId: string,
      patch: Partial<Pick<CountGroupRecord, 'markerShape' | 'color'>>
    ) => {
      setCountGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const updated = { ...g, ...patch };
          void saveCountGroup(updated);
          return updated;
        })
      );
    },
    []
  );

  const handleQuickCreateCountGroup = useCallback(() => {
    const nextIdx = countGroups.length + 1;
    const prefix = currentLang === 'en' ? 'Item #' : '點數分類 ';
    const existingNames = new Set(countGroups.map((g) => g.name));
    let n = nextIdx;
    while (existingNames.has(`${prefix}${n}`)) {
      n += 1;
    }
    const nextColor = PRESET_COLORS[(nextIdx - 1) % PRESET_COLORS.length];
    const shape = activeCountGroup?.markerShape ?? 'circle';
    handleCreateCountGroup(`${prefix}${n}`, nextColor, shape);
  }, [activeCountGroup?.markerShape, countGroups, currentLang, handleCreateCountGroup]);

  // Annotations Mutation + Undo/Redo
  const handleCreateAnnotation = useCallback(
    (params: {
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
    }) => {
      const ts = createTimestampMeta(timeFilter.newAnnotationPeriodOverride);

      if (params.kind === 'measurement' && measureMode === 'temporary') {
        const tempItem: AnnotationRecord = {
          id: crypto.randomUUID(),
          projectId: project.id,
          pageNumber: currentPage,
          layerId: activeLayer?.id ?? '__temporary__',
          kind: 'measurement',
          points: params.points,
          color: params.overrideColor ?? strokeColor,
          strokeWidthPt: Math.max(strokeWidthPt, 1.8),
          opacity: 1,
          isStraightRulerLine: params.isStraightRulerLine,
          ...ts,
        };
        setTempMeasurements((prev) => [...prev, tempItem]);
        return;
      }

      const resolvedColor = params.overrideColor ?? strokeColor;
      const resolvedCheckMarkStyle =
        params.kind === 'checkmark'
          ? (params.checkMarkStyle ?? checkMarkStyle)
          : undefined;

      let targetLayer = activeLayer;
      if (params.kind === 'checkmark' && resolvedCheckMarkStyle) {
        targetLayer =
          ensureDedicatedCheckmarkLayer(resolvedCheckMarkStyle, resolvedColor) ??
          activeLayer;
      }

      if (!targetLayer || !targetLayer.visible || targetLayer.locked) return;

      const item: AnnotationRecord = {
        id: crypto.randomUUID(),
        projectId: project.id,
        pageNumber: currentPage,
        layerId: targetLayer.id,
        kind: params.kind,
        points: params.points,
        color: resolvedColor,
        strokeWidthPt:
          params.overrideStrokeWidthPt ??
          (params.kind === 'highlight'
            ? strokeWidthPt * 3
            : params.kind === 'measurement'
              ? Math.max(strokeWidthPt, 1.8)
              : strokeWidthPt),
        opacity: params.overrideOpacity ?? 1,
        isStraightRulerLine: params.isStraightRulerLine,
        text: params.text,
        fontSizePt: params.fontSizePt,
        textBgEnabled: true,
        countGroupId: params.countGroupId,
        countNumber: params.countNumber,
        checkMarkStyle: resolvedCheckMarkStyle,
        checkMarkScale:
          params.kind === 'checkmark'
            ? (params.checkMarkScale ?? checkMarkScale)
            : undefined,
        ...ts,
      };

      setAnnotations((prev) => [...prev, item]);
      setAllProjectAnnotations((prev) => [...prev, item]);
      setUndoStack((prev) => [...prev, { type: 'add', annotation: item }]);
      setRedoStack([]);
      void saveAnnotation(item);

      if (params.kind === 'count' && params.countGroupId) {
        setCountGroups((prev) =>
          prev.map((g) => {
            if (g.id !== params.countGroupId) return g;
            const updated = { ...g, nextNumber: g.nextNumber + 1 };
            void saveCountGroup(updated);
            return updated;
          })
        );
      }
    },
    [
      activeLayer,
      checkMarkScale,
      checkMarkStyle,
      currentPage,
      ensureDedicatedCheckmarkLayer,
      measureMode,
      project.id,
      strokeColor,
      strokeWidthPt,
      timeFilter.newAnnotationPeriodOverride,
    ]
  );

  const handleMoveAnnotations = useCallback((annotationIds: string[], deltaPdf: Vec2) => {
    if (annotationIds.length === 0) return;
    const idSet = new Set(annotationIds);
    setAnnotations((prev) =>
      prev.map((a) => {
        if (!idSet.has(a.id)) return a;
        return {
          ...a,
          points: a.points.map((p) => ({ x: p.x + deltaPdf.x, y: p.y + deltaPdf.y })),
        };
      })
    );
  }, []);

  const handleCommitMoveAnnotations = useCallback((annotationIds: string[]) => {
    if (annotationIds.length === 0) return;
    const idSet = new Set(annotationIds);
    const moved = annotationsRef.current.filter((a) => idSet.has(a.id));
    if (moved.length > 0) {
      setAllProjectAnnotations((prev) => {
        const movedMap = new Map(moved.map((m) => [m.id, m]));
        return prev.map((a) => movedMap.get(a.id) ?? a);
      });
      void saveAnnotationsBulk(moved);
    }
  }, []);

  const handlePreviewTransformAnnotations = useCallback(
    (updatedItems: AnnotationRecord[]) => {
      if (updatedItems.length === 0) return;
      const updatedMap = new Map(updatedItems.map((u) => [u.id, u]));
      setAnnotations((prev) => prev.map((a) => updatedMap.get(a.id) ?? a));
    },
    []
  );

  const handleCommitTransformAnnotations = useCallback(
    (beforeItems: AnnotationRecord[], afterItems: AnnotationRecord[]) => {
      if (afterItems.length === 0) return;
      const afterMap = new Map(afterItems.map((a) => [a.id, a]));
      const beforeMap = new Map(beforeItems.map((b) => [b.id, b]));
      const pairs: Array<{ before: AnnotationRecord; after: AnnotationRecord }> = [];
      for (const after of afterItems) {
        const before = beforeMap.get(after.id);
        if (before) pairs.push({ before, after });
      }
      setAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      setAllProjectAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      if (pairs.length > 0) {
        setUndoStack((prev) => [
          ...prev,
          pairs.length === 1
            ? { type: 'update', before: pairs[0].before, after: pairs[0].after }
            : { type: 'batch_update', pairs },
        ]);
        setRedoStack([]);
      }
      void saveAnnotationsBulk(afterItems);
    },
    []
  );

  const handleEraseHit = useCallback((annotationId: string) => {
    const res = applyWholeObjectErase(annotationsRef.current, annotationId);
    if (!res) return;
    annotationsRef.current = res.next;
    setAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
    setAllProjectAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
    setUndoStack((prev) => [...prev, { type: 'delete', annotation: res.removed }]);
    setRedoStack([]);
    setSelectedAnnotationIds((prev) => prev.filter((id) => id !== annotationId));
    void deleteAnnotation(annotationId);
  }, []);

  const handleDeleteAnnotationsByIds = useCallback((annotationIds: string[]) => {
    if (annotationIds.length === 0) return;
    const idSet = new Set(annotationIds);
    const removed = annotationsRef.current.filter((a) => idSet.has(a.id));
    if (removed.length === 0) return;

    const next = annotationsRef.current.filter((a) => !idSet.has(a.id));
    annotationsRef.current = next;
    setAnnotations(next);
    setAllProjectAnnotations((prev) => prev.filter((a) => !idSet.has(a.id)));
    setUndoStack((prev) => [
      ...prev,
      removed.length === 1
        ? { type: 'delete', annotation: removed[0] }
        : { type: 'batch_delete', annotations: removed },
    ]);
    setRedoStack([]);
    setSelectedAnnotationIds((prev) => prev.filter((id) => !idSet.has(id)));
    for (const item of removed) {
      void deleteAnnotation(item.id);
    }
  }, []);

  const handleErasePathSplit = useCallback(
    (removedId: string, survivingPolylines: Vec2[][]) => {
      const res = applyPathEraseSplit(
        annotationsRef.current,
        removedId,
        survivingPolylines
      );
      if (!res) return;
      const { removed, added, next } = res;
      annotationsRef.current = next;

      setAnnotations((prev) => [...prev.filter((a) => a.id !== removedId), ...added]);
      setAllProjectAnnotations((prev) => [
        ...prev.filter((a) => a.id !== removedId),
        ...added,
      ]);
      setUndoStack((prev) => [...prev, { type: 'replace', removed, added }]);
      setRedoStack([]);
      setSelectedAnnotationIds((prev) => prev.filter((id) => id !== removedId));

      void deleteAnnotation(removedId);
      if (added.length > 0) void saveAnnotationsBulk(added);
    },
    []
  );

  const handleUpdateAnnotationsPeriod = useCallback(
    (annotationIds: string[], period: TimePeriod) => {
      const idSet = new Set(annotationIds);
      const pairs: Array<{ before: AnnotationRecord; after: AnnotationRecord }> = [];
      for (const a of annotations) {
        if (idSet.has(a.id) && a.period !== period) {
          pairs.push({ before: a, after: { ...a, period, periodManuallySet: true } });
        }
      }
      if (pairs.length === 0) return;

      const afterMap = new Map(pairs.map((p) => [p.after.id, p.after]));
      setAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      setAllProjectAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      setUndoStack((prev) => [
        ...prev,
        pairs.length === 1
          ? { type: 'update', before: pairs[0].before, after: pairs[0].after }
          : { type: 'batch_update', pairs },
      ]);
      setRedoStack([]);
      void saveAnnotationsBulk(pairs.map((p) => p.after));
    },
    [annotations]
  );

  const handleUpdateSelectedProperties = useCallback(
    (
      annotationIds: string[],
      patch: Partial<Pick<AnnotationRecord, 'layerId' | 'color' | 'strokeWidthPt'>>
    ) => {
      const pairs = buildAnnotationPropertyUpdatePairs(
        annotations,
        annotationIds,
        patch
      );
      if (pairs.length === 0) return;

      const afterMap = new Map(pairs.map((p) => [p.after.id, p.after]));
      setAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      setAllProjectAnnotations((prev) => prev.map((a) => afterMap.get(a.id) ?? a));
      setUndoStack((prev) => [
        ...prev,
        pairs.length === 1
          ? { type: 'update', before: pairs[0].before, after: pairs[0].after }
          : { type: 'batch_update', pairs },
      ]);
      setRedoStack([]);
      void saveAnnotationsBulk(pairs.map((p) => p.after));
    },
    [annotations]
  );

  const handleTransferAnnotationsLayer = useCallback(
    (annotationIds: string[], targetLayerId: string) => {
      handleUpdateSelectedProperties(annotationIds, { layerId: targetLayerId });
    },
    [handleUpdateSelectedProperties]
  );

  const handleQuickAddSequentialLayer = useCallback(() => {
    const nextName = getNextSequentialLayerName(customLayers);
    const created = handleCreateLayer(nextName, 'document');
    if (selectedAnnotationIds.length > 0) {
      handleUpdateSelectedProperties(selectedAnnotationIds, { layerId: created.id });
    }
  }, [
    customLayers,
    handleCreateLayer,
    handleUpdateSelectedProperties,
    selectedAnnotationIds,
  ]);

  const handleCopySelectedAnnotations = useCallback((items: AnnotationRecord[]) => {
    if (items.length === 0) return;
    setAnnotationClipboard(items);
    setHasClipboard(true);
  }, []);

  const handlePasteInPlace = useCallback(() => {
    const clips = getAnnotationClipboard();
    if (clips.length === 0 || !activeLayer || !activeLayer.visible || activeLayer.locked) return;
    const ts = createTimestampMeta(timeFilter.newAnnotationPeriodOverride);
    const pastedItems: AnnotationRecord[] = clips.map((clip) => ({
      ...clip,
      id: crypto.randomUUID(),
      projectId: project.id,
      pageNumber: currentPage,
      layerId: activeLayer.id,
      points: clip.points.map((p) => ({ ...p })),
      ...ts,
    }));
    setAnnotations((prev) => [...prev, ...pastedItems]);
    setAllProjectAnnotations((prev) => [...prev, ...pastedItems]);
    setUndoStack((prev) => [
      ...prev,
      pastedItems.length === 1
        ? { type: 'add', annotation: pastedItems[0] }
        : { type: 'batch_add', annotations: pastedItems },
    ]);
    setRedoStack([]);
    setSelectedAnnotationIds(pastedItems.map((p) => p.id));
    void saveAnnotationsBulk(pastedItems);
  }, [activeLayer, currentPage, project.id, timeFilter.newAnnotationPeriodOverride]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const cmd = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, cmd]);
    setAnnotations((prev) => applyHistoryUndo(prev, cmd));

    if (cmd.type === 'add') void deleteAnnotation(cmd.annotation.id);
    else if (cmd.type === 'batch_add') {
      for (const a of cmd.annotations) void deleteAnnotation(a.id);
    } else if (cmd.type === 'delete') void saveAnnotation(cmd.annotation);
    else if (cmd.type === 'batch_delete') void saveAnnotationsBulk(cmd.annotations);
    else if (cmd.type === 'update') void saveAnnotation(cmd.before);
    else if (cmd.type === 'batch_update') {
      void saveAnnotationsBulk(cmd.pairs.map((p) => p.before));
    } else {
      for (const a of cmd.added) void deleteAnnotation(a.id);
      void saveAnnotation(cmd.removed);
    }
  }, [undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const cmd = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, cmd]);
    setAnnotations((prev) => applyHistoryRedo(prev, cmd));

    if (cmd.type === 'add') void saveAnnotation(cmd.annotation);
    else if (cmd.type === 'batch_add') void saveAnnotationsBulk(cmd.annotations);
    else if (cmd.type === 'delete') void deleteAnnotation(cmd.annotation.id);
    else if (cmd.type === 'batch_delete') {
      for (const a of cmd.annotations) void deleteAnnotation(a.id);
    } else if (cmd.type === 'update') void saveAnnotation(cmd.after);
    else if (cmd.type === 'batch_update') {
      void saveAnnotationsBulk(cmd.pairs.map((p) => p.after));
    } else {
      void deleteAnnotation(cmd.removed.id);
      if (cmd.added.length > 0) void saveAnnotationsBulk(cmd.added);
    }
  }, [redoStack]);

  const handleToggleRuler = useCallback(() => {
    setRuler((prev) => {
      if (prev.visible) return { ...prev, visible: false };
      const centerPdf = {
        x: (containerSize.width * 0.5 - viewport.offset_x) / Math.max(viewport.zoom, 0.05),
        y: (containerSize.height * 0.5 - viewport.offset_y) / Math.max(viewport.zoom, 0.05),
      };
      return { ...prev, visible: true, center: centerPdf };
    });
  }, [containerSize.height, containerSize.width, viewport.offset_x, viewport.offset_y, viewport.zoom]);

  // Version Tree handlers
  const handleCreateCheckpoint = useCallback(
    async (label: string) => {
      const node = await createVersionCheckpoint({
        projectId: project.id,
        parentId: project.activeVersionNodeId,
        label,
        note: `P.${currentPage}`,
        kind: 'milestone',
      });
      setVersionNodes((prev) => [...prev, node]);
      onProjectUpdated({ ...project, activeVersionNodeId: node.id });
    },
    [currentPage, onProjectUpdated, project]
  );

  const handleCheckoutVersion = useCallback(
    async (nodeId: string) => {
      const payload = await checkoutVersionNode(project.id, nodeId);
      if (!payload) return;
      onProjectUpdated({ ...project, activeVersionNodeId: nodeId });
      await refreshProjectMeta();
      const [cfg, pageAnns] = await Promise.all([
        getPageConfig(project.id, currentPage),
        listPageAnnotations(project.id, currentPage),
      ]);
      setPageConfig(cfg);
      setAnnotations(pageAnns);
      setUndoStack([]);
      setRedoStack([]);
    },
    [currentPage, onProjectUpdated, project, refreshProjectMeta]
  );

  const handleSaveBranchAsProject = useCallback(
    async (nodeId: string) => {
      await handleCheckoutVersion(nodeId);
      const node = versionNodes.find((n) => n.id === nodeId);
      const newName = `${project.name} (${node?.label ?? t('versions.copiedBranchSuffix')})`;
      await duplicateProject(project.id, newName, false);
      setStatusToast({ kind: 'info', text: `${t('saveAs.createCopyBtn')}: ${newName}` });
    },
    [handleCheckoutVersion, project.name, project.id, t, versionNodes]
  );

  // Save As Modal handlers
  const handleSaveAsWorkspace = useCallback(
    async (newName: string, keepHistory: boolean) => {
      setExportBusy(true);
      try {
        await duplicateProject(project.id, newName, keepHistory);
        setSaveAsModalOpen(false);
        setStatusToast({ kind: 'info', text: `${t('saveAs.createCopyBtn')}: ${newName}` });
      } finally {
        setExportBusy(false);
      }
    },
    [project.id, t]
  );

  const handleExportPdf = useCallback(
    async (opts: {
      fileName: string;
      pageScope: 'all' | 'current';
      visibleLayersOnly: boolean;
      bakeOcgVisibility: boolean;
    }) => {
      setExportBusy(true);
      try {
        const [buffer, pageConfigs] = await Promise.all([
          getPdfBinary(project.id),
          listProjectPageConfigs(project.id),
        ]);
        if (!buffer) return;
        const blob = await exportAnnotatedPdfBlob({
          pdfBuffer: buffer,
          pageScope: opts.pageScope,
          currentPage,
          visibleLayersOnly: opts.visibleLayersOnly,
          bakeOcgVisibility: opts.bakeOcgVisibility,
          layers: customLayers,
          pageConfigs,
          annotations: allProjectAnnotations,
          countGroups,
        });
        await shareOrDownloadBlob(blob, opts.fileName);
        setSaveAsModalOpen(false);
      } finally {
        setExportBusy(false);
      }
    },
    [allProjectAnnotations, countGroups, currentPage, customLayers, project.id]
  );

  const handleExportPackage = useCallback(
    async (fileName: string) => {
      setExportBusy(true);
      try {
        const blob = await buildProjectPackageBlob(project.id);
        await shareOrDownloadBlob(blob, fileName);
        setSaveAsModalOpen(false);
      } finally {
        setExportBusy(false);
      }
    },
    [project.id]
  );

  // Cross-page / Cross-PDF Copy Layer handlers
  const handleStartAlignPick = useCallback(
    (mode: '1pt' | '2pt', onPicked: (pts: Vec2[]) => void) => {
      alignCallbackRef.current = onPicked;
      setCopyLayerOpen(false);
      setAlignPick({ mode, points: [] });
    },
    []
  );

  const handleAlignPointTap = useCallback((pdfPt: Vec2) => {
    setAlignPick((prev) => {
      if (!prev) return null;
      const nextPts = [...prev.points, pdfPt];
      const required = prev.mode === '1pt' ? 1 : 2;
      if (nextPts.length >= required) {
        alignCallbackRef.current?.(nextPts);
        window.setTimeout(() => setCopyLayerOpen(true), 40);
        return null;
      }
      return { ...prev, points: nextPts };
    });
  }, []);

  const handleExecuteCopyLayers = useCallback(
    async (params: {
      sourceProjectId: string;
      sourcePageNumber: number;
      sourceLayerIds: string[];
      targetProjectId: string;
      targetPageNumbers: number[];
      copyCalibrationIfMissing: boolean;
      preserveTimestamps: boolean;
      newLayerPrefix?: string;
      alignment: SimilarityTransform2D | null;
    }) => {
      const res = await copyLayersBetweenPagesOrProjects(params);
      await refreshProjectMeta();
      const [cfg, pageAnns] = await Promise.all([
        getPageConfig(project.id, currentPage),
        listPageAnnotations(project.id, currentPage),
      ]);
      setPageConfig(cfg);
      setAnnotations(pageAnns);
      setStatusToast({
        kind: 'info',
        text: t('editor.copyLayerSuccess', {
          layers: res.copiedLayerCount,
          anns: res.copiedAnnotationCount,
        }),
      });
    },
    [currentPage, project.id, refreshProjectMeta, t]
  );

  const selectShapeTool = useCallback((shape: ShapeToolKind) => {
    setLastShapeTool(shape);
    setActiveTool(shape);
    setSelectedAnnotationIds([]);
    try {
      window.localStorage.setItem(LAST_SHAPE_STORAGE_KEY, shape);
    } catch {
      // ignore storage errors
    }
  }, []);

  const selectCheckMarkStyle = useCallback((style: CheckMarkStyle) => {
    setCheckMarkStyle(style);
    setActiveTool('checkmark');
    setSelectedAnnotationIds([]);
    try {
      window.localStorage.setItem(LAST_CHECKMARK_STORAGE_KEY, style);
    } catch {
      // ignore storage errors
    }
  }, []);

  const stepCheckMarkScale = useCallback((delta: number) => {
    setCheckMarkScale((prev) => {
      const next = Math.max(
        CHECKMARK_SCALE_MIN,
        Math.min(CHECKMARK_SCALE_MAX, Math.round((prev + delta) * 10) / 10)
      );
      try {
        window.localStorage.setItem(LAST_CHECKMARK_SCALE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const resetCheckMarkScale = useCallback(() => {
    setCheckMarkScale(1);
    try {
      window.localStorage.setItem(LAST_CHECKMARK_SCALE_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const checkMarkToolIcon =
    checkMarkStyle === 'cross'
      ? X
      : checkMarkStyle === 'circle'
        ? Circle
        : checkMarkStyle === 'triangle'
          ? Triangle
          : Check;

  const shapeToolIcon =
    lastShapeTool === 'ellipse'
      ? Circle
      : lastShapeTool === 'cloud'
        ? Cloud
        : Square;

  const toolButtons: {
    id: ActiveTool;
    icon: ComponentType<{ className?: string }>;
    title: string;
  }[] = [
    { id: 'select', icon: SquareDashed, title: t('editor.toolSelect') },
    { id: 'pan', icon: Hand, title: t('editor.toolPan') },
    {
      id: 'pen',
      icon: penHighlighterEnabled ? Highlighter : PenTool,
      title: t('editor.toolPen'),
    },
    { id: 'eraser', icon: Eraser, title: t('editor.toolEraser') },
    { id: 'measure', icon: AutoCadMeasureIcon, title: t('editor.toolMeasure') },
    { id: 'count', icon: Hash, title: t('editor.toolCount') },
    { id: 'checkmark', icon: checkMarkToolIcon, title: t('editor.toolCheckmark') },
    { id: 'text', icon: Type, title: t('editor.toolText') },
    { id: 'arrow', icon: ArrowUpRight, title: t('editor.toolArrow') },
    { id: lastShapeTool, icon: shapeToolIcon, title: t('editor.toolShape') },
  ];

  const calibBadgeLabel = pageConfig.calibration
    ? `1:${Math.round(pageConfig.calibration.equivalentRatio)} · ${pageConfig.calibration.displayUnit}`
    : t('editor.scaleUnset');

  return (
    <div className="safe-area-top safe-area-bottom safe-area-x relative h-full w-full overflow-hidden bg-[var(--surface)] text-[var(--on-surface)] transition-colors duration-200">
      {/* Full-Bleed Edge-to-Edge Viewport Canvas */}
      <div className="absolute inset-0">
        {pdfDoc ? (
          <PdfCanvasViewport
            pdfDoc={pdfDoc}
            pageNumber={currentPage}
            viewport={viewport}
            ocgVisibility={pageConfig.ocgVisibility}
            baseOpacity={pageConfig.baseOpacity}
            fingerDrawMode={fingerDrawMode}
            orthoSnapDeg={orthoSnapDeg}
            penAutoShapeEnabled={penAutoShapeEnabled}
            penHighlighterEnabled={penHighlighterEnabled}
            activeTool={activeTool}
            checkMarkStyle={checkMarkStyle}
            checkMarkScale={checkMarkScale}
            highlightedAnnotationId={highlightedAnnotationId}
            eraserMode={eraserMode}
            measureMode={measureMode}
            temporaryMeasurements={activeTool === 'measure' ? tempMeasurements : []}
            strokeColor={strokeColor}
            strokeWidthPt={strokeWidthPt}
            layers={customLayers}
            activeLayer={activeLayer}
            annotations={annotations}
            countGroups={countGroups}
            activeCountGroup={activeCountGroup}
            timeFilter={timeFilter}
            selectedAnnotationIds={selectedAnnotationIds}
            calibration={pageConfig.calibration}
            calibrationPick={calibPick}
            alignPick={alignPick}
            ruler={ruler}
            onRulerChange={setRuler}
            onViewportChange={setViewport}
            onPageSizeKnown={handlePageSizeKnown}
            onContainerResize={setContainerSize}
            onCreateAnnotation={handleCreateAnnotation}
            onMoveAnnotations={handleMoveAnnotations}
            onCommitMoveAnnotations={handleCommitMoveAnnotations}
            onPreviewTransformAnnotations={handlePreviewTransformAnnotations}
            onCommitTransformAnnotations={handleCommitTransformAnnotations}
            onEraseHit={handleEraseHit}
            onErasePathSplit={handleErasePathSplit}
            onSelectAnnotations={(annIds) => {
              setSelectedAnnotationIds(annIds);
              if (annIds.length > 0) {
                setDrawerTab('time');
              }
            }}
            onBlockedAction={(reason) => {
              if (!activeLayer) return;
              setStatusToast({
                kind: 'error',
                text:
                  reason === 'locked'
                    ? t('editor.blockedLocked', { name: activeLayer.name })
                    : t('editor.blockedHidden', { name: activeLayer.name }),
                actionLabel:
                  reason === 'locked' ? t('editor.unlockNow') : t('editor.showNow'),
                onAction: () => {
                  if (reason === 'locked') handleToggleLayerLocked(activeLayer.id);
                  else handleToggleLayerVisible(activeLayer.id);
                },
              });
            }}
            onCalibrationPointTap={handleCalibrationPointTap}
            onCalibrationDynamicSubmit={(idx, len, unit) =>
              void handleCalibrationDynamicSubmit(idx, len, unit)
            }
            onCalibrationDynamicDiscard={handleCalibrationDynamicDiscard}
            onAlignPointTap={handleAlignPointTap}
            onCanvasPointerDown={() => {
              if (drawerOpen) setDrawerOpen(false);
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-[var(--on-surface-muted)]">
            Loading PDF...
          </div>
        )}
      </div>

      {/* Top Floating Liquid Glass 3-Capsule Toolbar */}
      <header
        className={`pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center justify-between gap-2 px-3.5 pt-3 lg:flex-nowrap ${
          projectMenuOpen ? 'z-40' : 'z-30'
        }`}
      >
        {/* Left Capsule: Back + Project Switcher Dropdown */}
        <div
          ref={projectMenuRef}
          className="liquid-glass-capsule pointer-events-auto relative flex h-11 min-w-0 items-center gap-1.5 rounded-full px-1.5 pr-2"
        >
          <button
            type="button"
            data-tooltip={t('common.backToBookshelf')}
            data-tooltip-placement="bottom"
            aria-label={t('common.backToBookshelf')}
            onClick={onBack}
            className="liquid-glass-btn inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden 2xl:inline">{t('common.backToBookshelf')}</span>
          </button>

          <button
            type="button"
            aria-expanded={projectMenuOpen}
            aria-pressed={projectMenuOpen}
            aria-haspopup="listbox"
            aria-label={t('editor.switchProject')}
            data-tooltip={t('editor.switchProject')}
            data-tooltip-placement="bottom"
            onClick={() => {
              setProjectMenuOpen((prev) => {
                const next = !prev;
                if (next) void onRefreshProjects();
                return next;
              });
            }}
            className={`flex min-w-0 max-w-[155px] sm:max-w-[210px] items-center gap-1.5 rounded-full px-2.5 py-1 text-left transition-colors ${
              projectMenuOpen
                ? 'liquid-glass-btn-active'
                : 'hover:bg-[var(--glass-btn-hover)] text-[var(--on-surface)]'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold">{project.name}</div>
              <div
                className={`truncate text-[10px] ${
                  projectMenuOpen ? 'opacity-80' : 'text-[var(--on-surface-muted)]'
                }`}
              >
                {activeTool === 'measure' && measureMode === 'temporary'
                  ? t('editor.measureTemporary')
                  : activeLayer
                    ? activeLayer.name
                    : ''}{' '}
                · {fingerDrawMode ? t('editor.fingerHint') : t('editor.pencilHint')}
              </div>
            </div>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                projectMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {projectMenuOpen && (
            <div
              role="listbox"
              aria-label={t('editor.switchProject')}
              className="liquid-glass-sheet absolute left-0 top-[calc(100%+8px)] z-50 w-72 sm:w-80 rounded-2xl p-1.5"
            >
              <div className="max-h-72 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
                {projects.map((item) => {
                  const isCurrent = item.id === project.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      onClick={() => {
                        setProjectMenuOpen(false);
                        if (!isCurrent) {
                          onSelectProject(item);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                        isCurrent
                          ? 'liquid-glass-btn-active'
                          : 'liquid-glass-btn'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold">
                          {item.name}
                        </div>
                        <div
                          className={`truncate text-[10px] ${
                            isCurrent ? 'opacity-80' : 'text-[var(--on-surface-muted)]'
                          }`}
                        >
                          {item.fileName} · {item.pageCount} {t('common.pages')}
                        </div>
                      </div>
                      {isCurrent && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Center Capsule: Undo/Redo + Page Navigation + Zoom + Scale Calibration */}
        <div className="liquid-glass-capsule pointer-events-auto flex h-11 shrink-0 items-center gap-1 rounded-full px-1.5">
          <button
            type="button"
            disabled={undoStack.length === 0}
            data-tooltip={t('editor.undo')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.undo')}
            onClick={handleUndo}
            className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            data-tooltip={t('editor.redo')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.redo')}
            onClick={handleRedo}
            className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-5 w-px bg-[var(--glass-divider)]" />

          <button
            type="button"
            disabled={currentPage <= 1}
            data-tooltip={t('editor.prevPage')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.prevPage')}
            onClick={() => goToPage(currentPage - 1)}
            className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums px-1 text-xs font-medium text-[var(--on-surface)]">
            {t('editor.pageOf', { current: currentPage, total: project.pageCount })}
          </span>
          <button
            type="button"
            disabled={currentPage >= project.pageCount}
            data-tooltip={t('editor.nextPage')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.nextPage')}
            onClick={() => goToPage(currentPage + 1)}
            className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-5 w-px bg-[var(--glass-divider)]" />

          <button
            type="button"
            data-tooltip={t('editor.fitScreen')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.fitScreen')}
            onClick={() => fitToScreen()}
            className="liquid-glass-btn tabular-nums inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>{Math.round(viewport.zoom * 100)}%</span>
          </button>

          {/* Scale Calibration Pill */}
          <button
            type="button"
            data-tooltip={t('calibration.title')}
            data-tooltip-placement="bottom"
            aria-label={t('calibration.title')}
            onClick={() => setCalibModalOpen(true)}
            className={`tabular-nums inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              pageConfig.calibration
                ? 'liquid-glass-btn-active'
                : 'border-[var(--warning)]/55 bg-[#f59e0b]/12 text-[var(--warning-text)] hover:bg-[#f59e0b]/22'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            {calibBadgeLabel}
          </button>
        </div>

        {/* Right Capsule: Actions, Theme Switcher & Drawer Toggle */}
        <div className="liquid-glass-capsule pointer-events-auto flex h-11 shrink-0 items-center gap-1 rounded-full px-1.5">
          {hasClipboard && (
            <button
              type="button"
              data-tooltip={t('editor.pasteInPlace')}
              data-tooltip-placement="bottom"
              aria-label={t('editor.pasteInPlace')}
              onClick={handlePasteInPlace}
              className="liquid-glass-btn-active inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">{t('editor.pasteInPlace')}</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={ruler.visible}
            data-tooltip={t('editor.toolRuler')}
            data-tooltip-placement="bottom"
            aria-label={t('editor.toolRuler')}
            onClick={handleToggleRuler}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${
              ruler.visible ? 'liquid-glass-btn-active' : 'liquid-glass-btn'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-pressed={orthoSnapDeg !== 0}
            data-tooltip={
              orthoSnapDeg === 0
                ? t('editor.orthoSnapTooltipOff')
                : orthoSnapDeg === 15
                  ? t('editor.orthoSnapTooltip15')
                  : t('editor.orthoSnapTooltip45')
            }
            data-tooltip-placement="bottom"
            aria-label={
              orthoSnapDeg === 0
                ? t('editor.orthoSnapTooltipOff')
                : orthoSnapDeg === 15
                  ? t('editor.orthoSnapTooltip15')
                  : t('editor.orthoSnapTooltip45')
            }
            onClick={() =>
              setOrthoSnapDeg((prev) => (prev === 0 ? 15 : prev === 15 ? 45 : 0))
            }
            className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full px-2.5 text-xs ${
              orthoSnapDeg !== 0
                ? 'liquid-glass-btn-active font-semibold'
                : 'liquid-glass-btn font-medium'
            }`}
          >
            {orthoSnapDeg === 0 ? (
              <>
                <Compass className="h-3.5 w-3.5" />
                <span className="hidden 2xl:inline">{t('editor.orthoSnapOff')}</span>
              </>
            ) : (
              <>
                <span className="hidden 2xl:inline">{t('editor.orthoSnapLabel')}</span>
                <span className="tabular-nums leading-none">{orthoSnapDeg}°</span>
              </>
            )}
          </button>

          <button
            type="button"
            aria-pressed={fingerDrawMode}
            data-tooltip={fingerDrawMode ? t('editor.fingerMode') : t('editor.pencilOnlyMode')}
            data-tooltip-placement="bottom"
            aria-label={fingerDrawMode ? t('editor.fingerMode') : t('editor.pencilOnlyMode')}
            onClick={() => setFingerDrawMode((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs ${
              fingerDrawMode
                ? 'liquid-glass-btn-active font-semibold'
                : 'liquid-glass-btn font-medium'
            }`}
          >
            <Pointer className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">
              {fingerDrawMode ? t('editor.fingerMode') : t('editor.pencilOnlyMode')}
            </span>
          </button>

          <button
            type="button"
            data-tooltip={t('saveAs.title')}
            data-tooltip-placement="bottom"
            onClick={() => setSaveAsModalOpen(true)}
            className="liquid-glass-cta inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            {t('editor.saveAs')}
          </button>

          <button
            type="button"
            onClick={onToggleGlassTheme}
            data-tooltip={glassTheme === 'dark' ? t('common.themeLight') : t('common.themeDark')}
            data-tooltip-placement="bottom"
            aria-label={glassTheme === 'dark' ? t('common.themeLight') : t('common.themeDark')}
            className="liquid-glass-btn inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium"
          >
            {glassTheme === 'dark' ? (
              <Sun className="h-3.5 w-3.5 text-[var(--warning)]" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-[var(--on-surface)]" />
            )}
          </button>
        </div>
      </header>

      {/* Left Floating Compact Vertical Liquid Glass Tool Dock (Drawing Tools only) */}
      <div className="liquid-glass-capsule absolute left-3.5 top-[68px] z-20 flex max-h-[calc(100vh-84px)] w-10 flex-col items-center gap-1 overflow-y-auto rounded-[20px] py-1">
        <div className="liquid-glass-sliding-track relative flex shrink-0 flex-col items-center gap-1">
          {(() => {
            const activeToolIdx = toolButtons.findIndex((tb) => tb.id === activeTool);
            if (activeToolIdx < 0) return null;
            return (
              <div
                aria-hidden="true"
                className="liquid-glass-sliding-pill pointer-events-none absolute left-0 top-0 h-8 w-8 rounded-full"
                style={{
                  transform: `translate3d(0, ${activeToolIdx * 36}px, 0)`,
                }}
              />
            );
          })()}
          {toolButtons.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                aria-pressed={active}
                data-tooltip={tool.title}
                data-tooltip-placement="right"
                aria-label={tool.title}
                onClick={() => {
                  setActiveTool(tool.id);
                  if (tool.id !== 'select') setSelectedAnnotationIds([]);
                  if (tool.id === 'count' || tool.id === 'measure') {
                    setDrawerTab('measure');
                  }
                }}
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${
                  active
                    ? 'liquid-glass-btn-active'
                    : 'border border-transparent text-[var(--on-surface)] opacity-85 hover:bg-[var(--glass-btn-hover)] hover:opacity-100'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Top Row 2: Tool Sub-bar (Left) + AutoCAD Property Bar (Right) */}
      <div className="pointer-events-none absolute inset-x-0 top-[68px] z-20 flex flex-wrap items-center justify-between gap-2 pl-[64px] pr-3.5">
        <div className="pointer-events-auto flex items-center">
          {/* Count Mode Floating Sub-bar */}
          {activeTool === 'count' && !calibPick && !alignPick && activeCountGroup && (
            <div className="liquid-glass-capsule flex items-center gap-1.5 rounded-full p-1">
              <button
                type="button"
                aria-label={t('editor.countAddGroup')}
                data-tooltip={t('editor.countAddGroup')}
                data-tooltip-placement="bottom"
                onClick={handleQuickCreateCountGroup}
                className="liquid-glass-btn inline-flex h-7 w-7 items-center justify-center rounded-full"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </button>

              <span
                className="h-3 w-3 shrink-0 rounded-full border border-[var(--glass-btn-border)]"
                style={{ backgroundColor: activeCountGroup.color }}
              />

              <select
                aria-label={t('editor.countGroupSelect')}
                data-tooltip={t('editor.countGroupSelect')}
                data-tooltip-placement="bottom"
                value={activeCountGroup.id}
                onChange={(e) => setActiveCountGroupId(e.target.value)}
                className="liquid-glass-input h-7 max-w-[140px] truncate rounded-full px-2.5 text-xs font-medium"
              >
                {countGroups.map((grp) => (
                  <option
                    key={grp.id}
                    value={grp.id}
                    style={{ backgroundColor: 'var(--glass-option-bg)' }}
                  >
                    {grp.name}
                  </option>
                ))}
              </select>

              <div className="mx-0.5 h-5 w-px bg-[var(--glass-divider)]" />

              <div className="liquid-glass-sliding-track relative flex items-center gap-1">
                {(() => {
                  const shapeOptions: ReadonlyArray<{
                    id: CountMarkerShape;
                    icon: ComponentType<{ className?: string }>;
                    label: string;
                  }> = [
                    { id: 'circle', icon: Circle, label: t('editor.countShapeCircle') },
                    { id: 'square', icon: Square, label: t('editor.countShapeSquare') },
                    {
                      id: 'triangle',
                      icon: Triangle,
                      label: t('editor.countShapeTriangle'),
                    },
                    { id: 'cross', icon: Plus, label: t('editor.countShapeCross') },
                  ];
                  const activeShapeIdx = Math.max(
                    0,
                    shapeOptions.findIndex((s) => s.id === activeCountGroup.markerShape)
                  );
                  return (
                    <>
                      <div
                        aria-hidden="true"
                        className="liquid-glass-sliding-pill pointer-events-none absolute left-0 top-0 h-7 w-7 rounded-full"
                        style={{
                          transform: `translate3d(${activeShapeIdx * 32}px, 0, 0)`,
                        }}
                      />
                      {shapeOptions.map((shape) => {
                        const isSelected = activeCountGroup.markerShape === shape.id;
                        const ShapeIcon = shape.icon;
                        return (
                          <button
                            key={shape.id}
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={shape.label}
                            data-tooltip={shape.label}
                            data-tooltip-placement="bottom"
                            onClick={() =>
                              handleUpdateCountGroupMeta(activeCountGroup.id, {
                                markerShape: shape.id,
                              })
                            }
                            className={`relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-200 ${
                              isSelected
                                ? 'liquid-glass-btn-active'
                                : 'text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                            }`}
                          >
                            <ShapeIcon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </>
                  );
                })()}
              </div>

              <span className="tabular-nums rounded-full bg-[var(--glass-well-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                {t('editor.countNextBadge', { num: activeCountGroup.nextNumber })}
              </span>
            </div>
          )}

          {/* Check Mark Mode Floating Sub-bar */}
          {activeTool === 'checkmark' && !calibPick && !alignPick && (
            <div className="liquid-glass-capsule flex items-center gap-1 rounded-full p-1">
              <div className="liquid-glass-sliding-track relative flex items-center gap-1">
                {(() => {
                  const markOptions = [
                    { id: 'check', icon: Check, label: t('editor.checkmarkCheck') },
                    { id: 'cross', icon: X, label: t('editor.checkmarkCross') },
                    { id: 'circle', icon: Circle, label: t('editor.checkmarkCircle') },
                    { id: 'triangle', icon: Triangle, label: t('editor.checkmarkTriangle') },
                  ] as const;
                  const activeMarkIdx = Math.max(
                    0,
                    markOptions.findIndex((m) => m.id === checkMarkStyle)
                  );
                  return (
                    <>
                      <div
                        aria-hidden="true"
                        className="liquid-glass-sliding-pill pointer-events-none absolute left-0 top-0 h-8 w-8 rounded-full"
                        style={{
                          transform: `translate3d(${activeMarkIdx * 36}px, 0, 0)`,
                        }}
                      />
                      {markOptions.map((mark) => {
                        const isSelected = checkMarkStyle === mark.id;
                        const MarkIcon = mark.icon;
                        return (
                          <button
                            key={mark.id}
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={mark.label}
                            data-tooltip={mark.label}
                            data-tooltip-placement="bottom"
                            onClick={() => selectCheckMarkStyle(mark.id)}
                            className={`relative z-10 inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-200 ${
                              isSelected
                                ? 'liquid-glass-btn-active'
                                : 'text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                            }`}
                          >
                            <MarkIcon className="h-4 w-4" />
                          </button>
                        );
                      })}
                    </>
                  );
                })()}
              </div>

              <div className="mx-0.5 h-5 w-px bg-[var(--glass-divider)]" />

              <button
                type="button"
                disabled={checkMarkScale <= CHECKMARK_SCALE_MIN}
                aria-label={t('editor.checkmarkDecreaseSize')}
                data-tooltip={t('editor.checkmarkDecreaseSize')}
                data-tooltip-placement="bottom"
                onClick={() => stepCheckMarkScale(-CHECKMARK_SCALE_STEP)}
                className="liquid-glass-btn inline-flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={t('editor.checkmarkResetSize')}
                data-tooltip={t('editor.checkmarkResetSize')}
                data-tooltip-placement="bottom"
                onClick={resetCheckMarkScale}
                className="tabular-nums h-7 min-w-[42px] rounded-full px-1.5 text-center text-[11px] font-semibold text-[var(--on-surface)] transition-colors hover:bg-[var(--glass-btn-hover)]"
              >
                {Math.round(checkMarkScale * 100)}%
              </button>
              <button
                type="button"
                disabled={checkMarkScale >= CHECKMARK_SCALE_MAX}
                aria-label={t('editor.checkmarkIncreaseSize')}
                data-tooltip={t('editor.checkmarkIncreaseSize')}
                data-tooltip-placement="bottom"
                onClick={() => stepCheckMarkScale(CHECKMARK_SCALE_STEP)}
                className="liquid-glass-btn inline-flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Shape Mode Floating Sub-bar */}
          {(activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'cloud') &&
            !calibPick &&
            !alignPick && (
              <div className="liquid-glass-capsule flex items-center gap-1 rounded-full p-1">
                {(
                  [
                    { id: 'rect', icon: Square, label: t('editor.toolRect') },
                    { id: 'ellipse', icon: Circle, label: t('editor.toolEllipse') },
                    { id: 'cloud', icon: Cloud, label: t('editor.toolCloud') },
                  ] as const
                ).map((shape) => {
                  const isSelected = activeTool === shape.id;
                  const ShapeIcon = shape.icon;
                  return (
                    <button
                      key={shape.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => selectShapeTool(shape.id)}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs ${
                        isSelected
                          ? 'liquid-glass-btn-active font-semibold'
                          : 'font-medium text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                      }`}
                    >
                      <ShapeIcon className="h-3.5 w-3.5" />
                      {shape.label}
                    </button>
                  );
                })}
              </div>
            )}

          {/* Pen Mode Floating Sub-bar */}
          {activeTool === 'pen' && !calibPick && !alignPick && (
            <div className="liquid-glass-capsule flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                aria-pressed={penAutoShapeEnabled}
                data-tooltip={t('editor.penAutoShapeHint')}
                data-tooltip-placement="bottom"
                onClick={() => setPenAutoShapeEnabled((prev) => !prev)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs ${
                  penAutoShapeEnabled
                    ? 'liquid-glass-btn-active font-semibold'
                    : 'font-medium text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                <Shapes className="h-3.5 w-3.5" />
                {t('editor.penAutoShape')}
              </button>
              <button
                type="button"
                aria-pressed={penHighlighterEnabled}
                data-tooltip={t('editor.penHighlighterHint')}
                data-tooltip-placement="bottom"
                onClick={() => setPenHighlighterEnabled((prev) => !prev)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs ${
                  penHighlighterEnabled
                    ? 'liquid-glass-btn-active font-semibold'
                    : 'font-medium text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                <Highlighter className="h-3.5 w-3.5" />
                {t('editor.penHighlighter')}
              </button>
            </div>
          )}

          {/* Measure Mode Floating Sub-bar */}
          {activeTool === 'measure' && !calibPick && !alignPick && (
            <div className="liquid-glass-capsule flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                aria-pressed={measureMode === 'temporary'}
                data-tooltip={t('editor.measureTempHint')}
                data-tooltip-placement="bottom"
                onClick={() => setMeasureMode('temporary')}
                className={`h-7 rounded-full px-3 text-xs ${
                  measureMode === 'temporary'
                    ? 'liquid-glass-btn-active font-semibold'
                    : 'font-medium text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                {t('editor.measureTemporary')}
              </button>
              <button
                type="button"
                aria-pressed={measureMode === 'permanent'}
                data-tooltip={t('editor.measurePermHint')}
                data-tooltip-placement="bottom"
                onClick={() => {
                  setMeasureMode('permanent');
                  ensureDedicatedToolLayer('measurement');
                }}
                className={`h-7 rounded-full px-3 text-xs ${
                  measureMode === 'permanent'
                    ? 'liquid-glass-btn-active font-semibold'
                    : 'font-medium text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                {t('editor.measurePermanent')}
              </button>
            </div>
          )}

          {/* Eraser Mode Floating Sub-bar */}
          {activeTool === 'eraser' && !calibPick && !alignPick && (
            <div className="liquid-glass-capsule flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                aria-pressed={eraserMode === 'object'}
                data-tooltip={t('editor.eraserObjectHint')}
                data-tooltip-placement="bottom"
                onClick={() => setEraserMode('object')}
                className={`h-7 rounded-full px-3 text-xs font-medium ${
                  eraserMode === 'object'
                    ? 'liquid-glass-btn-active'
                    : 'text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                {t('editor.eraserObject')}
              </button>
              <button
                type="button"
                aria-pressed={eraserMode === 'path'}
                data-tooltip={t('editor.eraserPathHint')}
                data-tooltip-placement="bottom"
                onClick={() => setEraserMode('path')}
                className={`h-7 rounded-full px-3 text-xs font-medium ${
                  eraserMode === 'path'
                    ? 'liquid-glass-btn-active'
                    : 'text-[var(--on-surface)] hover:bg-[var(--glass-btn-hover)]'
                }`}
              >
                {t('editor.eraserPath')}
              </button>
            </div>
          )}
        </div>

        {/* AutoCAD Property Bar (Right): Layer Quick Control + Color Palette + Stroke Width */}
        {(() => {
          const displayedLayer = propertyBarState.layerId
            ? visiblePageLayers.find((l) => l.id === propertyBarState.layerId) ?? null
            : null;
          const activeWidthIdx =
            propertyBarState.strokeWidthPt !== null
              ? PRESET_WIDTHS.findIndex((w) => w === propertyBarState.strokeWidthPt)
              : -1;

          return (
            <div className="liquid-glass-capsule pointer-events-auto flex h-10 items-center gap-2 rounded-full px-2">
              {propertyBarState.isSelectionMode && (
                <span className="tabular-nums rounded-full bg-[var(--glass-well-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                  {t('editor.propertySelectedCount', {
                    count: propertyBarState.selectedCount,
                  })}
                </span>
              )}

              {/* Layer Add (+) + Eye + Lock + Layer Dropdown */}
              <div className="flex items-center gap-1">
                {(() => {
                  const nextLayerName = getNextSequentialLayerName(customLayers);
                  const addLabel = t('editor.propertyQuickAddLayer', {
                    name: nextLayerName,
                  });
                  return (
                    <button
                      type="button"
                      data-tooltip={addLabel}
                      data-tooltip-placement="bottom"
                      aria-label={addLabel}
                      onClick={handleQuickAddSequentialLayer}
                      className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    </button>
                  );
                })()}
                <button
                  type="button"
                  disabled={!displayedLayer}
                  data-tooltip={
                    displayedLayer
                      ? displayedLayer.visible
                        ? t('layers.hideLayer')
                        : t('layers.showLayer')
                      : t('editor.propertyMixed')
                  }
                  data-tooltip-placement="bottom"
                  aria-label={
                    displayedLayer
                      ? displayedLayer.visible
                        ? t('layers.hideLayer')
                        : t('layers.showLayer')
                      : t('editor.propertyMixed')
                  }
                  onClick={() => {
                    if (displayedLayer) handleToggleLayerVisible(displayedLayer.id);
                  }}
                  className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
                >
                  {displayedLayer?.visible === false ? (
                    <EyeOff className="h-3.5 w-3.5 text-[var(--on-surface-muted)]" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!displayedLayer}
                  aria-pressed={Boolean(displayedLayer?.locked)}
                  data-tooltip={
                    displayedLayer
                      ? displayedLayer.locked
                        ? t('layers.unlockLayer')
                        : t('layers.lockLayer')
                      : t('editor.propertyMixed')
                  }
                  data-tooltip-placement="bottom"
                  aria-label={
                    displayedLayer
                      ? displayedLayer.locked
                        ? t('layers.unlockLayer')
                        : t('layers.lockLayer')
                      : t('editor.propertyMixed')
                  }
                  onClick={() => {
                    if (displayedLayer) handleToggleLayerLocked(displayedLayer.id);
                  }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35 ${
                    displayedLayer?.locked
                      ? 'liquid-glass-btn-active'
                      : 'liquid-glass-btn'
                  }`}
                >
                  {displayedLayer?.locked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5 text-[var(--on-surface-muted)]" />
                  )}
                </button>
                <select
                  aria-label={t('editor.propertyLayerHint')}
                  data-tooltip={t('editor.propertyLayerHint')}
                  data-tooltip-placement="bottom"
                  value={displayedLayer?.id ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId) return;
                    if (propertyBarState.isSelectionMode) {
                      handleUpdateSelectedProperties(selectedAnnotationIds, {
                        layerId: nextId,
                      });
                    } else {
                      setActiveLayerId(nextId);
                    }
                  }}
                  className="liquid-glass-input h-7 max-w-[140px] truncate rounded-full px-2.5 text-xs font-medium"
                >
                  {displayedLayer === null && (
                    <option
                      value=""
                      disabled
                      style={{ backgroundColor: 'var(--glass-option-bg)' }}
                    >
                      {' '}
                    </option>
                  )}
                  {visiblePageLayers.map((layer) => (
                    <option
                      key={layer.id}
                      value={layer.id}
                      style={{ backgroundColor: 'var(--glass-option-bg)' }}
                    >
                      {layer.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="h-5 w-px bg-[var(--glass-divider)]" />

              {/* Horizontal 6-Color Palette */}
              <div className="flex items-center gap-1.5 px-0.5">
                {PRESET_COLORS.map((c) => {
                  const colorLabel = PRESET_COLOR_KEYS[c] ? t(PRESET_COLOR_KEYS[c]) : c;
                  const isColorSelected =
                    propertyBarState.color !== null &&
                    propertyBarState.color === c.toLowerCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={isColorSelected}
                      data-tooltip={colorLabel}
                      data-tooltip-placement="bottom"
                      aria-label={colorLabel}
                      onClick={() => {
                        if (propertyBarState.isSelectionMode) {
                          handleUpdateSelectedProperties(selectedAnnotationIds, {
                            color: c,
                          });
                        } else {
                          setStrokeColor(c);
                          if (activeTool === 'count' && activeCountGroup) {
                            handleUpdateCountGroupMeta(activeCountGroup.id, {
                              color: c,
                            });
                          }
                        }
                      }}
                      className={`h-4 w-4 rounded-full border transition-transform ${
                        isColorSelected
                          ? 'scale-115 border-[var(--on-surface)] ring-2 ring-[var(--primary)]/75'
                          : 'border-[var(--glass-btn-border)] hover:scale-105'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  );
                })}
              </div>

              <div className="h-5 w-px bg-[var(--glass-divider)]" />

              {/* Horizontal Stroke Width Track */}
              <div className="liquid-glass-sliding-track relative flex items-center gap-0.5">
                {activeWidthIdx >= 0 && (
                  <div
                    aria-hidden="true"
                    className="liquid-glass-sliding-pill pointer-events-none absolute left-0 top-0 h-6 w-8 rounded-full"
                    style={{
                      transform: `translate3d(${activeWidthIdx * 34}px, 0, 0)`,
                    }}
                  />
                )}
                {PRESET_WIDTHS.map((w) => {
                  const isWidthSelected =
                    propertyBarState.strokeWidthPt !== null &&
                    propertyBarState.strokeWidthPt === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      aria-pressed={isWidthSelected}
                      data-tooltip={t('editor.strokeWidthHint', { width: w })}
                      data-tooltip-placement="bottom"
                      onClick={() => {
                        if (propertyBarState.isSelectionMode) {
                          handleUpdateSelectedProperties(selectedAnnotationIds, {
                            strokeWidthPt: w,
                          });
                        } else {
                          setStrokeWidthPt(w);
                        }
                      }}
                      className={`tabular-nums relative z-10 flex h-6 w-8 items-center justify-center rounded-full text-[10px] font-medium transition-colors duration-200 ${
                        isWidthSelected
                          ? 'liquid-glass-btn-active font-semibold'
                          : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)] hover:text-[var(--on-surface)]'
                      }`}
                    >
                      {w}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Calibration Picking Instruction Banner */}
      {calibPick && (
        <div className="liquid-glass-capsule absolute left-1/2 top-[116px] z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border-[var(--primary)]/50 px-4 py-2 text-xs text-[var(--on-surface)]">
          <Crosshair className="h-4 w-4 text-[var(--accent-text)]" />
          <span>
            {t('editor.pickingCalibBanner', {
              line: calibPick.targetLineIndex + 1,
              total: calibPick.mode === 'six-point' ? 3 : 1,
              step: calibPick.pendingStart ? t('editor.pickingEnd') : t('editor.pickingStart'),
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              setCalibPick(null);
              setCalibModalOpen(true);
            }}
            className="liquid-glass-btn rounded-full px-3 py-1 text-xs font-medium"
          >
            {t('common.cancel')}
          </button>
        </div>
      )}

      {/* Alignment Picking Instruction Banner */}
      {alignPick && (
        <div className="liquid-glass-capsule absolute left-1/2 top-[116px] z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border-[var(--warning)]/55 px-4 py-2 text-xs text-[var(--on-surface)]">
          <Crosshair className="h-4 w-4 text-[var(--warning)]" />
          <span>
            {t('editor.pickingAlignBanner', {
              current: alignPick.points.length + 1,
              total: alignPick.mode === '1pt' ? 1 : 2,
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              setAlignPick(null);
              setCopyLayerOpen(true);
            }}
            className="liquid-glass-btn rounded-full px-3 py-1 text-xs font-medium"
          >
            {t('common.cancel')}
          </button>
        </div>
      )}

      {/* Status / Error Toast */}
      {statusToast && (
        <div
          className={`liquid-glass-capsule absolute left-1/2 top-[116px] z-30 flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2 text-xs ${
            statusToast.kind === 'error'
              ? 'border-[var(--error)]/60 text-[var(--error-text)]'
              : 'border-[var(--primary)]/50 text-[var(--on-surface)]'
          }`}
        >
          {statusToast.kind === 'error' && (
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--error)]" />
          )}
          <span>{statusToast.text}</span>
          {statusToast.actionLabel && statusToast.onAction && (
            <button
              type="button"
              onClick={() => {
                statusToast.onAction?.();
                setStatusToast(null);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                statusToast.kind === 'error'
                  ? 'border-[var(--error)]/60 bg-[#fb7185]/18 text-[var(--error-text)]'
                  : 'liquid-glass-btn-active'
              }`}
            >
              {statusToast.actionLabel}
            </button>
          )}
        </div>
      )}

      {/* AutoCAD Right-Edge Vertical Auto-Hide Inspector Tabs */}
      <div className="liquid-glass-capsule absolute right-2 top-[116px] z-30 flex flex-col gap-1 rounded-2xl p-1">
        {(
          [
            { id: 'layers', icon: Layers, label: t('editor.panelLayers') },
            { id: 'measure', icon: Ruler, label: t('editor.panelMeasure') },
            { id: 'time', icon: Clock, label: t('editor.panelTime') },
            { id: 'versions', icon: GitBranch, label: t('editor.panelVersions') },
          ] as const
        ).map((tab) => {
          const TabIcon = tab.icon;
          const isOpenTab = drawerOpen && drawerTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isOpenTab}
              data-tooltip={tab.label}
              data-tooltip-placement="left"
              aria-label={tab.label}
              onClick={() => {
                if (drawerOpen && drawerTab === tab.id) {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab(tab.id);
                  setDrawerOpen(true);
                }
              }}
              className={`flex w-7 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium transition-colors ${
                isOpenTab
                  ? 'liquid-glass-btn-active font-semibold'
                  : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)] hover:text-[var(--on-surface)]'
              }`}
            >
              <TabIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="writing-vertical-rl leading-none tracking-wider">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right Floating Liquid Glass Inspector Sheet */}
      {drawerOpen && (
        <SideDrawer
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          ocgLayers={ocgLayers}
          ocgVisibility={pageConfig.ocgVisibility}
          onToggleOcgLayer={handleToggleOcgLayer}
          onResetOcgLayers={handleResetOcgLayers}
          baseOpacity={pageConfig.baseOpacity}
          onBaseOpacityChange={handleBaseOpacityChange}
          customLayers={customLayers}
          activeLayerId={activeLayerId}
          onSelectActiveLayer={setActiveLayerId}
          onCreateLayer={handleCreateLayer}
          onToggleLayerVisible={handleToggleLayerVisible}
          onToggleLayerLocked={handleToggleLayerLocked}
          onRenameLayer={handleRenameLayer}
          onChangeLayerOpacity={handleChangeLayerOpacity}
          onMoveLayer={handleMoveLayer}
          onDeleteLayer={handleDeleteLayer}
          onJumpToAnnotation={handleJumpToAnnotation}
          onOpenCopyLayerModal={() => setCopyLayerOpen(true)}
          pageAnnotations={annotations}
          allProjectAnnotations={allProjectAnnotations}
          calibration={pageConfig.calibration}
          countGroups={countGroups}
          activeCountGroupId={activeCountGroupId}
          onSelectCountGroup={setActiveCountGroupId}
          onCreateCountGroup={handleCreateCountGroup}
          onDeleteCountGroup={handleDeleteCountGroup}
          timeFilter={timeFilter}
          onTimeFilterChange={setTimeFilter}
          selectedAnnotations={selectedAnnotations}
          onUpdateAnnotationsPeriod={handleUpdateAnnotationsPeriod}
          onTransferAnnotationsLayer={handleTransferAnnotationsLayer}
          onCopySelectedAnnotations={handleCopySelectedAnnotations}
          onDeleteAnnotationsByIds={handleDeleteAnnotationsByIds}
          onDeleteAnnotationById={handleEraseHit}
          temporaryMeasurements={activeTool === 'measure' ? tempMeasurements : []}
          onDeleteTemporaryMeasurement={(id) =>
            setTempMeasurements((prev) => prev.filter((m) => m.id !== id))
          }
          currentPage={currentPage}
          versionNodes={versionNodes}
          activeVersionNodeId={project.activeVersionNodeId}
          onCreateCheckpoint={(lbl) => void handleCreateCheckpoint(lbl)}
          onCheckoutVersion={(id) => void handleCheckoutVersion(id)}
          onSaveBranchAsProject={(id) => void handleSaveBranchAsProject(id)}
        />
      )}

      {/* Modals */}
      <CalibrationModal
        open={calibModalOpen}
        currentCalibration={pageConfig.calibration}
        pickingSession={calibPick}
        pageCount={project.pageCount}
        onStartPicking={handleStartCalibrationPicking}
        onUpdateSegmentMeta={handleUpdateCalibrationSegmentMeta}
        onResetPicking={() => setCalibPick(null)}
        onApplyCalibration={(res, pages) => void handleApplyCalibration(res, pages)}
        onClose={() => setCalibModalOpen(false)}
      />

      <SaveAsModal
        open={saveAsModalOpen}
        defaultProjectName={project.name}
        currentPage={currentPage}
        pageCount={project.pageCount}
        hasHiddenOcg={hasHiddenOcg}
        busy={exportBusy}
        onSaveAsWorkspaceProject={(name, keep) => void handleSaveAsWorkspace(name, keep)}
        onExportPdf={(opts) => void handleExportPdf(opts)}
        onExportPackage={(fn) => void handleExportPackage(fn)}
        onClose={() => setSaveAsModalOpen(false)}
      />

      <CopyLayerModal
        open={copyLayerOpen}
        currentProject={project}
        currentPage={currentPage}
        currentLayers={customLayers}
        onStartCanvasAlignPick={handleStartAlignPick}
        onExecuteCopy={handleExecuteCopyLayers}
        onClose={() => setCopyLayerOpen(false)}
      />
    </div>
  );
}
