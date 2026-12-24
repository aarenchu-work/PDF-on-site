import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  PanelRight,
  PenTool,
  Highlighter,
  Eraser,
  MousePointer2,
  Hand,
  Ruler,
  Crosshair,
  Hash,
  Type,
  ArrowUpRight,
  Square,
  Circle,
  Cloud,
  Languages,
  Undo2,
  Redo2,
  AlertTriangle,
  Compass,
  Save,
  FileUp,
  ClipboardPaste,
} from 'lucide-react';
import type {
  ActiveTool,
  AnnotationKind,
  AnnotationRecord,
  CalibrationResult,
  CalibrationSegment,
  CountGroupRecord,
  CountMarkerShape,
  EraserMode,
  Language,
  LayerRecord,
  LengthUnit,
  OcgLayerInfo,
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
  replaceProjectPdfBinary,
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
import { applyHistoryRedo, applyHistoryUndo, type HistoryCommand } from '../state/history';
import { getAnnotationClipboard, setAnnotationClipboard } from '../state/clipboard';
import { PdfCanvasViewport, type AlignPickSession } from './PdfCanvasViewport';
import { SideDrawer, type DrawerTab } from './SideDrawer';
import { CalibrationModal, type CalibrationPickingSession } from './CalibrationModal';
import { SaveAsModal } from './SaveAsModal';
import { CopyLayerModal } from './CopyLayerModal';

const PRESET_COLORS = ['#2665fd', '#ef4444', '#facc15', '#22c55e', '#f8fafc', '#0f172a'];
const PRESET_WIDTHS = [1.5, 3, 5, 8];

interface EditorWorkspaceProps {
  project: ProjectRecord;
  onBack: () => void;
  onProjectUpdated: (updated: ProjectRecord) => void;
  onToggleLanguage: (next: Language) => void;
}

export function EditorWorkspace({
  project,
  onBack,
  onProjectUpdated,
  onToggleLanguage,
}: EditorWorkspaceProps) {
  const { t, i18n } = useTranslation();
  const currentLang: Language = i18n.language === 'en' ? 'en' : 'zh-TW';
  const replacePdfInputRef = useRef<HTMLInputElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfReloadToken, setPdfReloadToken] = useState<number>(0);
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
  const [activeLayerId, setActiveLayerId] = useState<string>('');
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [allProjectAnnotations, setAllProjectAnnotations] = useState<AnnotationRecord[]>([]);
  const [countGroups, setCountGroups] = useState<CountGroupRecord[]>([]);
  const [activeCountGroupId, setActiveCountGroupId] = useState<string>('');

  const [undoStack, setUndoStack] = useState<HistoryCommand[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryCommand[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [hasClipboard, setHasClipboard] = useState<boolean>(() => Boolean(getAnnotationClipboard()));

  const [versionNodes, setVersionNodes] = useState<VersionNodeRecord[]>([]);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('layers');
  const [fingerDrawMode, setFingerDrawMode] = useState<boolean>(false);
  const [orthoSnapEnabled, setOrthoSnapEnabled] = useState<boolean>(false);

  const [activeTool, setActiveTool] = useState<ActiveTool>('pen');
  const [eraserMode, setEraserMode] = useState<EraserMode>('object');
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
  }, [project.id, pdfReloadToken, refreshProjectMeta]);

  // Load page config & page annotations on page switch
  useEffect(() => {
    let cancelled = false;
    setUndoStack([]);
    setRedoStack([]);
    setSelectedAnnotationId(null);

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

  // Escape key cancels active picking mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (calibPick) {
          setCalibPick(null);
          setCalibModalOpen(true);
        }
        if (alignPick) {
          setAlignPick(null);
          setCopyLayerOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alignPick, calibPick]);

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

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnotationId) ?? null,
    [annotations, selectedAnnotationId]
  );

  const hasHiddenOcg = useMemo(
    () => ocgLayers.some((o) => (pageConfig.ocgVisibility[o.id] ?? o.visible) === false),
    [ocgLayers, pageConfig.ocgVisibility]
  );

  const fitToScreen = useCallback(
    (wPt = pageSize.widthPt, hPt = pageSize.heightPt) => {
      const next = computeFitViewport(wPt, hPt, containerSize.width, containerSize.height, 28);
      setViewport(next);
    },
    [containerSize.width, containerSize.height, pageSize.widthPt, pageSize.heightPt]
  );

  const handlePageSizeKnown = useCallback(
    (size: { widthPt: number; heightPt: number }) => {
      setPageSize(size);
      if (hasFittedPage !== currentPage && containerSize.width > 10) {
        const next = computeFitViewport(
          size.widthPt,
          size.heightPt,
          containerSize.width,
          containerSize.height,
          28
        );
        setViewport(next);
        setHasFittedPage(currentPage);
        setRuler((prev) => ({
          ...prev,
          center: { x: size.widthPt * 0.5, y: size.heightPt * 0.5 },
        }));
      }
    },
    [containerSize.height, containerSize.width, currentPage, hasFittedPage]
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
    (name: string, scope: 'document' | number) => {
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
      overrideColor?: string;
    }) => {
      if (!activeLayer || !activeLayer.visible || activeLayer.locked) return;

      const ts = createTimestampMeta(timeFilter.newAnnotationPeriodOverride);
      const item: AnnotationRecord = {
        id: crypto.randomUUID(),
        projectId: project.id,
        pageNumber: currentPage,
        layerId: activeLayer.id,
        kind: params.kind,
        points: params.points,
        color: params.overrideColor ?? strokeColor,
        strokeWidthPt:
          params.kind === 'highlight'
            ? strokeWidthPt * 3
            : params.kind === 'measurement'
              ? Math.max(strokeWidthPt, 1.8)
              : strokeWidthPt,
        opacity: 1,
        isStraightRulerLine: params.isStraightRulerLine,
        text: params.text,
        fontSizePt: params.fontSizePt,
        textBgEnabled: true,
        countGroupId: params.countGroupId,
        countNumber: params.countNumber,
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
      currentPage,
      project.id,
      strokeColor,
      strokeWidthPt,
      timeFilter.newAnnotationPeriodOverride,
    ]
  );

  const handleMoveAnnotation = useCallback((annotationId: string, deltaPdf: Vec2) => {
    setAnnotations((prev) =>
      prev.map((a) => {
        if (a.id !== annotationId) return a;
        const moved: AnnotationRecord = {
          ...a,
          points: a.points.map((p) => ({ x: p.x + deltaPdf.x, y: p.y + deltaPdf.y })),
        };
        void saveAnnotation(moved);
        return moved;
      })
    );
  }, []);

  const handleEraseHit = useCallback(
    (annotationId: string) => {
      const target = annotations.find((a) => a.id === annotationId);
      if (!target) return;
      setAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
      setAllProjectAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
      setUndoStack((prev) => [...prev, { type: 'delete', annotation: target }]);
      setRedoStack([]);
      if (selectedAnnotationId === annotationId) setSelectedAnnotationId(null);
      void deleteAnnotation(annotationId);
    },
    [annotations, selectedAnnotationId]
  );

  const handleErasePathSplit = useCallback(
    (removedId: string, survivingPolylines: Vec2[][]) => {
      const target = annotations.find((a) => a.id === removedId);
      if (!target) return;

      const added: AnnotationRecord[] = survivingPolylines
        .filter((pts) => pts.length >= 2)
        .map((pts) => ({
          ...target,
          id: crypto.randomUUID(),
          points: pts,
        }));

      setAnnotations((prev) => [...prev.filter((a) => a.id !== removedId), ...added]);
      setAllProjectAnnotations((prev) => [
        ...prev.filter((a) => a.id !== removedId),
        ...added,
      ]);
      setUndoStack((prev) => [...prev, { type: 'replace', removed: target, added }]);
      setRedoStack([]);
      if (selectedAnnotationId === removedId) setSelectedAnnotationId(null);

      void deleteAnnotation(removedId);
      if (added.length > 0) void saveAnnotationsBulk(added);
    },
    [annotations, selectedAnnotationId]
  );

  const handleUpdateAnnotationPeriod = useCallback(
    (annotationId: string, period: TimePeriod) => {
      const before = annotations.find((a) => a.id === annotationId);
      if (!before || before.period === period) return;
      const after: AnnotationRecord = { ...before, period, periodManuallySet: true };
      setAnnotations((prev) => prev.map((a) => (a.id === annotationId ? after : a)));
      setUndoStack((prev) => [...prev, { type: 'update', before, after }]);
      setRedoStack([]);
      void saveAnnotation(after);
    },
    [annotations]
  );

  const handleTransferAnnotationLayer = useCallback(
    (annotationId: string, targetLayerId: string) => {
      const before = annotations.find((a) => a.id === annotationId);
      if (!before || before.layerId === targetLayerId) return;
      const after: AnnotationRecord = { ...before, layerId: targetLayerId };
      setAnnotations((prev) => prev.map((a) => (a.id === annotationId ? after : a)));
      setUndoStack((prev) => [...prev, { type: 'update', before, after }]);
      setRedoStack([]);
      void saveAnnotation(after);
    },
    [annotations]
  );

  const handleCopySelectedAnnotation = useCallback((ann: AnnotationRecord) => {
    setAnnotationClipboard(ann);
    setHasClipboard(true);
  }, []);

  const handlePasteInPlace = useCallback(() => {
    const clip = getAnnotationClipboard();
    if (!clip || !activeLayer || !activeLayer.visible || activeLayer.locked) return;
    const ts = createTimestampMeta(timeFilter.newAnnotationPeriodOverride);
    const pasted: AnnotationRecord = {
      ...clip,
      id: crypto.randomUUID(),
      projectId: project.id,
      pageNumber: currentPage,
      layerId: activeLayer.id,
      points: clip.points.map((p) => ({ ...p })),
      ...ts,
    };
    setAnnotations((prev) => [...prev, pasted]);
    setAllProjectAnnotations((prev) => [...prev, pasted]);
    setUndoStack((prev) => [...prev, { type: 'add', annotation: pasted }]);
    setRedoStack([]);
    setSelectedAnnotationId(pasted.id);
    void saveAnnotation(pasted);
  }, [activeLayer, currentPage, project.id, timeFilter.newAnnotationPeriodOverride]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const cmd = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, cmd]);
    setAnnotations((prev) => applyHistoryUndo(prev, cmd));

    if (cmd.type === 'add') void deleteAnnotation(cmd.annotation.id);
    else if (cmd.type === 'delete') void saveAnnotation(cmd.annotation);
    else if (cmd.type === 'update') void saveAnnotation(cmd.before);
    else {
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
    else if (cmd.type === 'delete') void deleteAnnotation(cmd.annotation.id);
    else if (cmd.type === 'update') void saveAnnotation(cmd.after);
    else {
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

  // Replace Base PDF handler
  const handleReplaceBasePdf = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      // Auto-checkpoint before replacing base PDF
      const preNode = await createVersionCheckpoint({
        projectId: project.id,
        parentId: project.activeVersionNodeId,
        label: `Before ${file.name}`,
        note: project.fileName,
        kind: 'milestone',
      });

      const buffer = await file.arrayBuffer();
      const doc = await loadPdfDocument(buffer);
      const pageCount = doc.numPages;
      await doc.destroy();

      const updated = await replaceProjectPdfBinary(project.id, buffer, pageCount, file.name);
      if (updated) {
        onProjectUpdated({ ...updated, activeVersionNodeId: preNode.id });
        setPdfReloadToken((n) => n + 1);
        setStatusToast({ kind: 'info', text: t('editor.replacePdfSuccess') });
      }
    },
    [onProjectUpdated, project.activeVersionNodeId, project.fileName, project.id, t]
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

  const toolButtons: { id: ActiveTool; icon: typeof Hand; title: string }[] = [
    { id: 'pan', icon: Hand, title: t('editor.toolPan') },
    { id: 'pen', icon: PenTool, title: t('editor.toolPen') },
    { id: 'highlighter', icon: Highlighter, title: t('editor.toolHighlighter') },
    { id: 'eraser', icon: Eraser, title: t('editor.toolEraser') },
    { id: 'select', icon: MousePointer2, title: t('editor.toolSelect') },
    { id: 'measure', icon: Crosshair, title: t('editor.toolMeasure') },
    { id: 'count', icon: Hash, title: t('editor.toolCount') },
    { id: 'text', icon: Type, title: t('editor.toolText') },
    { id: 'arrow', icon: ArrowUpRight, title: t('editor.toolArrow') },
    { id: 'rect', icon: Square, title: t('editor.toolRect') },
    { id: 'ellipse', icon: Circle, title: t('editor.toolEllipse') },
    { id: 'cloud', icon: Cloud, title: t('editor.toolCloud') },
  ];

  const calibBadgeLabel = pageConfig.calibration
    ? `1:${Math.round(pageConfig.calibration.equivalentRatio)} · ${pageConfig.calibration.displayUnit}`
    : t('editor.scaleUnset');

  return (
    <div className="safe-area-top safe-area-bottom safe-area-x flex h-full w-full flex-col bg-[#0b1326] text-[#dae2fd]">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#475569]/70 bg-[#0b1326] px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-[#475569] bg-[#111c36] px-3 text-sm font-medium text-[#dae2fd] hover:bg-[#172442]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.backToBookshelf')}</span>
          </button>

          <div className="max-w-[150px] sm:max-w-[210px]">
            <div className="truncate text-sm font-semibold text-[#dae2fd]">{project.name}</div>
            <div className="truncate text-[11px] text-[#93a3c8]">
              {activeLayer ? activeLayer.name : ''} ·{' '}
              {fingerDrawMode ? t('editor.fingerHint') : t('editor.pencilHint')}
            </div>
          </div>
        </div>

        {/* Undo/Redo + Page Navigation + Scale Calibration */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={undoStack.length === 0}
            title={t('editor.undo')}
            onClick={handleUndo}
            className="inline-flex h-10 w-9 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd] disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            title={t('editor.redo')}
            onClick={handleRedo}
            className="inline-flex h-10 w-9 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd] disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => goToPage(currentPage - 1)}
            className="inline-flex h-10 w-9 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 py-2 text-xs font-medium">
            {t('editor.pageOf', { current: currentPage, total: project.pageCount })}
          </span>
          <button
            type="button"
            disabled={currentPage >= project.pageCount}
            onClick={() => goToPage(currentPage + 1)}
            className="inline-flex h-10 w-9 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => fitToScreen()}
            className="inline-flex h-10 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs font-medium"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>{Math.round(viewport.zoom * 100)}%</span>
          </button>

          {/* Scale Calibration Pill */}
          <button
            type="button"
            onClick={() => setCalibModalOpen(true)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium ${
              pageConfig.calibration
                ? 'border-[#2665fd] bg-[#2665fd]/20 text-[#dae2fd]'
                : 'border-[#ffb4ab]/60 bg-[#111c36] text-[#ffb4ab]'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            {calibBadgeLabel}
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {hasClipboard && (
            <button
              type="button"
              onClick={handlePasteInPlace}
              className="inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-[#2665fd] bg-[#2665fd]/20 px-2.5 text-xs font-medium text-[#dae2fd]"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-[#2665fd]" />
              {t('editor.pasteInPlace')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setOrthoSnapEnabled((prev) => !prev)}
            className={`inline-flex h-10 items-center gap-1 rounded-[8px] border px-2.5 text-xs font-medium ${
              orthoSnapEnabled
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{t('editor.orthoSnap')}</span>
          </button>

          <button
            type="button"
            onClick={() => setFingerDrawMode((prev) => !prev)}
            className={`inline-flex h-10 items-center gap-1 rounded-[8px] border px-2.5 text-xs font-medium ${
              fingerDrawMode
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
            }`}
          >
            <Hand className="h-4 w-4" />
            <span className="hidden xl:inline">
              {fingerDrawMode ? t('editor.fingerMode') : t('editor.pencilOnlyMode')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => replacePdfInputRef.current?.click()}
            title={t('editor.replacePdf')}
            className="inline-flex h-10 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs font-medium text-[#dae2fd] hover:bg-[#172442]"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('editor.replacePdf')}</span>
          </button>
          <input
            ref={replacePdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => void handleReplaceBasePdf(e)}
          />

          <button
            type="button"
            onClick={() => setSaveAsModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-[#2665fd] px-3 text-xs font-medium text-white hover:bg-[#1d54dc]"
          >
            <Save className="h-3.5 w-3.5" />
            {t('editor.saveAs')}
          </button>

          <button
            type="button"
            onClick={() => onToggleLanguage(currentLang === 'zh-TW' ? 'en' : 'zh-TW')}
            className="inline-flex h-10 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs font-medium"
          >
            <Languages className="h-3.5 w-3.5" />
            {t('common.language')}
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-[8px] border ${
              drawerOpen
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Tool Dock */}
        <div className="z-20 flex w-16 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-[#475569]/60 bg-[#111c36] py-2">
          {toolButtons.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                title={tool.title}
                onClick={() => {
                  setActiveTool(tool.id);
                  if (tool.id !== 'select') setSelectedAnnotationId(null);
                  if (tool.id === 'count' || tool.id === 'measure') {
                    setDrawerOpen(true);
                    setDrawerTab('measure');
                  }
                }}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border transition-colors ${
                  active
                    ? 'border-[#2665fd] bg-[#2665fd] text-white'
                    : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}

          <div className="my-0.5 h-px w-8 bg-[#475569]/60" />

          <button
            type="button"
            title={t('editor.toolRuler')}
            onClick={handleToggleRuler}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border transition-colors ${
              ruler.visible
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
            }`}
          >
            <Ruler className="h-4 w-4" />
          </button>

          <div className="my-0.5 h-px w-8 bg-[#475569]/60" />

          <div className="grid grid-cols-2 gap-1 px-1">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => setStrokeColor(c)}
                className={`h-4 w-4 rounded-[8px] border ${
                  strokeColor === c ? 'border-white ring-1 ring-[#2665fd]' : 'border-[#475569]'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <div className="flex flex-col gap-1 pt-0.5">
            {PRESET_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setStrokeWidthPt(w)}
                className={`flex h-6 w-10 items-center justify-center rounded-[8px] border text-[10px] font-medium ${
                  strokeWidthPt === w
                    ? 'border-[#2665fd] bg-[#2665fd]/25 text-[#dae2fd]'
                    : 'border-[#475569] bg-[#0b1326] text-[#93a3c8]'
                }`}
              >
                {w}pt
              </button>
            ))}
          </div>
        </div>

        {/* Viewport Canvas */}
        <div className="relative min-w-0 flex-1">
          {pdfDoc ? (
            <PdfCanvasViewport
              pdfDoc={pdfDoc}
              pageNumber={currentPage}
              viewport={viewport}
              ocgVisibility={pageConfig.ocgVisibility}
              baseOpacity={pageConfig.baseOpacity}
              fingerDrawMode={fingerDrawMode}
              orthoSnapEnabled={orthoSnapEnabled}
              activeTool={activeTool}
              eraserMode={eraserMode}
              strokeColor={strokeColor}
              strokeWidthPt={strokeWidthPt}
              layers={customLayers}
              activeLayer={activeLayer}
              annotations={annotations}
              countGroups={countGroups}
              activeCountGroup={activeCountGroup}
              timeFilter={timeFilter}
              selectedAnnotationId={selectedAnnotationId}
              calibration={pageConfig.calibration}
              calibrationPick={calibPick}
              alignPick={alignPick}
              ruler={ruler}
              onRulerChange={setRuler}
              onViewportChange={setViewport}
              onPageSizeKnown={handlePageSizeKnown}
              onContainerResize={setContainerSize}
              onCreateAnnotation={handleCreateAnnotation}
              onMoveAnnotation={handleMoveAnnotation}
              onEraseHit={handleEraseHit}
              onErasePathSplit={handleErasePathSplit}
              onSelectAnnotation={(annId) => {
                setSelectedAnnotationId(annId);
                if (annId) {
                  setDrawerOpen(true);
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
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-[#93a3c8]">
              Loading PDF...
            </div>
          )}

          {/* Eraser Mode Sub-bar (Whole Object vs Path Eraser) */}
          {activeTool === 'eraser' && !calibPick && !alignPick && (
            <div className="absolute left-3 top-3 z-30 flex items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36]/95 p-1">
              <button
                type="button"
                onClick={() => setEraserMode('object')}
                className={`h-7 rounded-[8px] px-2.5 text-xs font-medium ${
                  eraserMode === 'object'
                    ? 'bg-[#2665fd] text-white'
                    : 'text-[#dae2fd] hover:bg-[#172442]'
                }`}
              >
                {t('editor.eraserObject')}
              </button>
              <button
                type="button"
                onClick={() => setEraserMode('path')}
                className={`h-7 rounded-[8px] px-2.5 text-xs font-medium ${
                  eraserMode === 'path'
                    ? 'bg-[#2665fd] text-white'
                    : 'text-[#dae2fd] hover:bg-[#172442]'
                }`}
              >
                {t('editor.eraserPath')}
              </button>
            </div>
          )}

          {/* Calibration Picking Instruction Banner */}
          {calibPick && (
            <div className="absolute left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[8px] border border-[#2665fd] bg-[#111c36] px-4 py-2 text-xs text-[#dae2fd]">
              <Crosshair className="h-4 w-4 text-[#2665fd]" />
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
                className="rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 py-1 text-xs"
              >
                {t('common.cancel')}
              </button>
            </div>
          )}

          {/* Alignment Picking Instruction Banner */}
          {alignPick && (
            <div className="absolute left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[8px] border border-[#facc15] bg-[#111c36] px-4 py-2 text-xs text-[#dae2fd]">
              <Crosshair className="h-4 w-4 text-[#facc15]" />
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
                className="rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 py-1 text-xs"
              >
                {t('common.cancel')}
              </button>
            </div>
          )}

          {/* Status / Error Toast */}
          {statusToast && (
            <div
              className={`absolute left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[8px] border bg-[#111c36] px-4 py-2.5 text-xs ${
                statusToast.kind === 'error'
                  ? 'border-[#ffb4ab] text-[#ffb4ab]'
                  : 'border-[#2665fd] text-[#dae2fd]'
              }`}
            >
              {statusToast.kind === 'error' && <AlertTriangle className="h-4 w-4 shrink-0" />}
              <span>{statusToast.text}</span>
              {statusToast.actionLabel && statusToast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    statusToast.onAction?.();
                    setStatusToast(null);
                  }}
                  className={`shrink-0 rounded-[8px] border px-2.5 py-1 font-medium ${
                    statusToast.kind === 'error'
                      ? 'border-[#ffb4ab] bg-[#ffb4ab]/15 text-[#ffb4ab]'
                      : 'border-[#2665fd] bg-[#2665fd]/20 text-[#dae2fd]'
                  }`}
                >
                  {statusToast.actionLabel}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Side Drawer */}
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
            selectedAnnotation={selectedAnnotation}
            onUpdateAnnotationPeriod={handleUpdateAnnotationPeriod}
            onTransferAnnotationLayer={handleTransferAnnotationLayer}
            onCopySelectedAnnotation={handleCopySelectedAnnotation}
            onDeleteAnnotationById={handleEraseHit}
            pageCount={project.pageCount}
            currentPage={currentPage}
            onSelectPage={goToPage}
            versionNodes={versionNodes}
            activeVersionNodeId={project.activeVersionNodeId}
            onCreateCheckpoint={(lbl) => void handleCreateCheckpoint(lbl)}
            onCheckoutVersion={(id) => void handleCheckoutVersion(id)}
            onSaveBranchAsProject={(id) => void handleSaveBranchAsProject(id)}
          />
        )}
      </div>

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
