import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Layers,
  Clock,
  Ruler,
  GitBranch,
  RotateCcw,
  Plus,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Check,
  ArrowRightLeft,
  Copy,
  CheckCircle2,
  Circle,
  Triangle,
  X,
  ChevronRight,
  ChevronDown,
  MapPin,
} from 'lucide-react';
import type {
  AnnotationRecord,
  CalibrationResult,
  CountGroupRecord,
  CountMarkerShape,
  LayerRecord,
  OcgLayerInfo,
  TimeHighlightFilter,
  TimePeriod,
  VersionNodeRecord,
} from '../types/models';
import { summarizeAnnotationTimes } from '../utils/timeUtils';
import {
  formatLengthFromMm,
  measureDistanceMm,
  validateVersionDag,
} from '../wasm/cadCoreBridge';

const MM_PER_PDF_PT = 25.4 / 72;
const COUNT_COLORS = ['#007aff', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4'];
const COUNT_COLOR_KEYS: Record<string, string> = {
  '#007aff': 'editor.colorBlue',
  '#22c55e': 'editor.colorGreen',
  '#f59e0b': 'editor.colorAmber',
  '#ef4444': 'editor.colorRed',
  '#a855f7': 'editor.colorPurple',
  '#06b6d4': 'editor.colorCyan',
};
const COUNT_SHAPES: CountMarkerShape[] = ['circle', 'square', 'triangle', 'cross'];

export type DrawerTab = 'layers' | 'measure' | 'time' | 'versions';

interface SideDrawerProps {
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  ocgLayers: OcgLayerInfo[];
  ocgVisibility: Record<string, boolean>;
  onToggleOcgLayer: (id: string) => void;
  onResetOcgLayers: () => void;
  baseOpacity: number;
  onBaseOpacityChange: (value: number) => void;
  customLayers: LayerRecord[];
  activeLayerId: string;
  onSelectActiveLayer: (layerId: string) => void;
  onCreateLayer: (name: string, scope: 'document' | number) => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleLayerLocked: (layerId: string) => void;
  onRenameLayer: (layerId: string, name: string) => void;
  onChangeLayerOpacity: (layerId: string, opacity: number) => void;
  onMoveLayer: (layerId: string, direction: 'up' | 'down') => void;
  onDeleteLayer: (layerId: string) => void;
  onJumpToAnnotation: (annotation: AnnotationRecord) => void;
  onOpenCopyLayerModal: () => void;
  pageAnnotations: AnnotationRecord[];
  allProjectAnnotations: AnnotationRecord[];
  calibration: CalibrationResult | null;
  countGroups: CountGroupRecord[];
  activeCountGroupId: string;
  onSelectCountGroup: (groupId: string) => void;
  onCreateCountGroup: (name: string, color: string, shape: CountMarkerShape) => void;
  onDeleteCountGroup: (groupId: string) => void;
  timeFilter: TimeHighlightFilter;
  onTimeFilterChange: (next: TimeHighlightFilter) => void;
  selectedAnnotations: AnnotationRecord[];
  onUpdateAnnotationsPeriod: (annotationIds: string[], period: TimePeriod) => void;
  onTransferAnnotationsLayer: (annotationIds: string[], targetLayerId: string) => void;
  onCopySelectedAnnotations: (annotations: AnnotationRecord[]) => void;
  onDeleteAnnotationsByIds: (annotationIds: string[]) => void;
  onDeleteAnnotationById: (annotationId: string) => void;
  temporaryMeasurements?: AnnotationRecord[];
  onDeleteTemporaryMeasurement?: (id: string) => void;
  currentPage: number;
  versionNodes: VersionNodeRecord[];
  activeVersionNodeId: string;
  onCreateCheckpoint: (label: string) => void;
  onCheckoutVersion: (nodeId: string) => void;
  onSaveBranchAsProject: (nodeId: string) => void;
}

interface TreeRow {
  node: VersionNodeRecord;
  depth: number;
}

function buildIndentedVersionTree(nodes: VersionNodeRecord[]): TreeRow[] {
  const byParent = new Map<string | null, VersionNodeRecord[]>();
  for (const n of nodes) {
    const key = n.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(n);
    byParent.set(key, arr);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  const out: TreeRow[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      out.push({ node: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const n of nodes) {
    if (!visited.has(n.id)) out.push({ node: n, depth: 0 });
  }
  return out;
}

export function SideDrawer({
  activeTab,
  onTabChange,
  ocgLayers,
  ocgVisibility,
  onToggleOcgLayer,
  onResetOcgLayers,
  baseOpacity,
  onBaseOpacityChange,
  customLayers,
  activeLayerId,
  onSelectActiveLayer,
  onCreateLayer,
  onToggleLayerVisible,
  onToggleLayerLocked,
  onRenameLayer,
  onChangeLayerOpacity,
  onMoveLayer,
  onDeleteLayer,
  onJumpToAnnotation,
  onOpenCopyLayerModal,
  pageAnnotations,
  allProjectAnnotations,
  calibration,
  countGroups,
  activeCountGroupId,
  onSelectCountGroup,
  onCreateCountGroup,
  onDeleteCountGroup,
  timeFilter,
  onTimeFilterChange,
  selectedAnnotations,
  onUpdateAnnotationsPeriod,
  onTransferAnnotationsLayer,
  onCopySelectedAnnotations,
  onDeleteAnnotationsByIds,
  onDeleteAnnotationById,
  temporaryMeasurements = [],
  onDeleteTemporaryMeasurement,
  currentPage,
  versionNodes,
  activeVersionNodeId,
  onCreateCheckpoint,
  onCheckoutVersion,
  onSaveBranchAsProject,
}: SideDrawerProps) {
  const { t } = useTranslation();
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerScope, setNewLayerScope] = useState<'document' | 'page'>('document');
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [expandedMarkLayerIds, setExpandedMarkLayerIds] = useState<
    Record<string, boolean>
  >({});

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(COUNT_COLORS[0]);
  const [newGroupShape, setNewGroupShape] = useState<CountMarkerShape>('circle');

  const [checkpointLabel, setCheckpointLabel] = useState('');

  const tabs: { id: DrawerTab; label: string; icon: typeof Layers }[] = [
    { id: 'layers', label: t('editor.panelLayers'), icon: Layers },
    { id: 'measure', label: t('editor.panelMeasure'), icon: Ruler },
    { id: 'time', label: t('editor.panelTime'), icon: Clock },
    { id: 'versions', label: t('editor.panelVersions'), icon: GitBranch },
  ];

  const visiblePageLayers = customLayers.filter(
    (l) => l.scope === 'document' || l.scope === currentPage
  );
  const timeBuckets = summarizeAnnotationTimes(
    pageAnnotations,
    timeFilter.useAmPmPrecision
  );

  const pageMeasurements = pageAnnotations.filter(
    (a) => a.kind === 'measurement' && a.points.length >= 2
  );

  const treeRows = useMemo(() => buildIndentedVersionTree(versionNodes), [versionNodes]);
  const dagHealth = useMemo(
    () =>
      validateVersionDag(
        versionNodes.map((n) => ({
          id: n.id,
          parentId: n.parentId,
          timestamp: n.timestamp,
        }))
      ),
    [versionNodes]
  );

  const handleAddLayer = () => {
    const trimmed = newLayerName.trim();
    if (!trimmed) return;
    onCreateLayer(trimmed, newLayerScope === 'document' ? 'document' : currentPage);
    setNewLayerName('');
  };

  const handleAddCountGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    onCreateCountGroup(trimmed, newGroupColor, newGroupShape);
    setNewGroupName('');
  };

  const handleSaveCheckpoint = () => {
    const trimmed = checkpointLabel.trim();
    if (!trimmed) return;
    onCreateCheckpoint(trimmed);
    setCheckpointLabel('');
  };

  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === activeTab)
  );

  return (
    <aside className="liquid-glass-sheet liquid-glass-drawer-apple absolute bottom-3.5 right-[44px] top-[116px] z-20 flex w-80 max-w-[calc(100vw-60px)] flex-col overflow-hidden rounded-[24px] text-[var(--on-surface)]">
      {/* Segmented Liquid Glass Tab Header (iOS sliding pill transition) */}
      <div className="border-b border-[var(--glass-divider)] p-2.5">
        <div className="liquid-glass-sliding-track relative grid grid-cols-4 rounded-2xl bg-[var(--glass-well-bg)] p-1">
          <div
            aria-hidden="true"
            className="liquid-glass-sliding-pill pointer-events-none absolute bottom-1 left-1 top-1 rounded-xl"
            style={{
              width: 'calc((100% - 8px) / 4)',
              transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
            }}
          />
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                data-tooltip={tab.label}
                data-tooltip-placement="bottom"
                onClick={() => onTabChange(tab.id)}
                className={`relative z-10 flex h-9 flex-col items-center justify-center rounded-xl text-[10px] font-medium transition-colors duration-200 ${
                  active
                    ? 'liquid-glass-btn-active font-semibold'
                    : 'text-[var(--on-surface-muted)] hover:text-[var(--on-surface)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {activeTab === 'layers' && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={onOpenCopyLayerModal}
              className="liquid-glass-btn flex h-9 w-full items-center justify-center gap-1.5 rounded-full text-xs font-medium"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              {t('layers.copyLayersBtn')}
            </button>

            {/* Custom Markup Layers CRUD */}
            <section className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
                {t('layers.customSection')}
              </h3>

              <div className="liquid-glass-card space-y-2 rounded-2xl p-2.5">
                <input
                  type="text"
                  value={newLayerName}
                  onChange={(e) => setNewLayerName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddLayer();
                  }}
                  placeholder={t('layers.newLayerPlaceholder')}
                  className="liquid-glass-input h-9 w-full rounded-xl px-3 text-xs placeholder-[var(--on-surface-muted)]"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setNewLayerScope('document')}
                      className={`h-7 rounded-full px-2.5 text-[11px] font-medium ${
                        newLayerScope === 'document'
                          ? 'liquid-glass-btn-active'
                          : 'liquid-glass-btn text-[var(--on-surface-muted)]'
                      }`}
                    >
                      {t('layers.scopeNewDoc')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewLayerScope('page')}
                      className={`h-7 rounded-full px-2.5 text-[11px] font-medium ${
                        newLayerScope === 'page'
                          ? 'liquid-glass-btn-active'
                          : 'liquid-glass-btn text-[var(--on-surface-muted)]'
                      }`}
                    >
                      {t('layers.scopeNewPage')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddLayer}
                    disabled={!newLayerName.trim()}
                    className="liquid-glass-cta inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t('common.add')}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {[...visiblePageLayers].reverse().map((layer, revIdx) => {
                  const isActive = layer.id === activeLayerId;
                  const isEditing = editingLayerId === layer.id;
                  const countInLayer = pageAnnotations.filter(
                    (a) => a.layerId === layer.id
                  ).length;
                  const layerProjectAnns = allProjectAnnotations.filter(
                    (a) => a.layerId === layer.id
                  );
                  const totalInLayer = layerProjectAnns.length;
                  const layerCheckmarks = layerProjectAnns
                    .filter((a) => a.kind === 'checkmark' && a.points.length >= 1)
                    .sort((a, b) =>
                      a.pageNumber !== b.pageNumber
                        ? a.pageNumber - b.pageNumber
                        : a.createdAt.localeCompare(b.createdAt)
                    );
                  const marksExpanded =
                    expandedMarkLayerIds[layer.id] ?? isActive;

                  return (
                    <div
                      key={layer.id}
                      className={`liquid-glass-card rounded-2xl p-2.5 transition-all ${
                        isActive ? 'border-[var(--primary)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && editingName.trim()) {
                                    onRenameLayer(layer.id, editingName.trim());
                                    setEditingLayerId(null);
                                  }
                                }}
                                className="liquid-glass-input h-7 w-full rounded-lg px-2 text-xs"
                              />
                              <button
                                type="button"
                                data-tooltip={t('common.confirm')}
                                aria-label={t('common.confirm')}
                                onClick={() => {
                                  if (editingName.trim()) {
                                    onRenameLayer(layer.id, editingName.trim());
                                  }
                                  setEditingLayerId(null);
                                }}
                                className="liquid-glass-cta flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-layer-title="true"
                              onClick={() => onSelectActiveLayer(layer.id)}
                              className="flex w-full items-center gap-1.5 text-left"
                            >
                              <span
                                className={`truncate text-sm font-medium ${
                                  layer.visible
                                    ? 'text-[var(--on-surface)]'
                                    : 'text-[var(--on-surface-muted)] line-through'
                                }`}
                              >
                                {layer.name}
                              </span>
                              <span
                                data-tooltip={
                                  layer.scope === 'document'
                                    ? t('layers.pageTotalCountHint', {
                                        page: countInLayer,
                                        total: totalInLayer,
                                      })
                                    : undefined
                                }
                                className="tabular-nums shrink-0 rounded-full border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)] px-2 py-0.5 text-[10px] text-[var(--on-surface-muted)]"
                              >
                                {layer.scope === 'document'
                                  ? `${countInLayer} / ${totalInLayer}`
                                  : countInLayer}
                              </span>
                            </button>
                          )}

                          <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                            <span className="rounded-full border border-[var(--glass-divider)] px-2 py-0.5 text-[var(--on-surface-muted)]">
                              {layer.scope === 'document'
                                ? t('layers.scopeDocument')
                                : t('layers.scopePageOnly', { page: layer.scope })}
                            </span>
                            {isActive && (
                              <span
                                className="rounded-full border px-2 py-0.5 font-semibold"
                                style={{
                                  background: 'var(--drawer-badge-bg)',
                                  borderColor: 'var(--drawer-badge-border)',
                                  color: 'var(--drawer-badge-text)',
                                }}
                              >
                                {t('layers.activeBadge')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            data-tooltip={
                              layer.visible ? t('layers.hideLayer') : t('layers.showLayer')
                            }
                            aria-label={
                              layer.visible ? t('layers.hideLayer') : t('layers.showLayer')
                            }
                            onClick={() => onToggleLayerVisible(layer.id)}
                            className="liquid-glass-btn flex h-8 w-8 items-center justify-center rounded-full"
                          >
                            {layer.visible ? (
                              <Eye className="h-4 w-4 text-[var(--accent-text)]" />
                            ) : (
                              <EyeOff className="h-4 w-4 text-[var(--on-surface-muted)]" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-pressed={layer.locked}
                            data-tooltip={
                              layer.locked ? t('layers.unlockLayer') : t('layers.lockLayer')
                            }
                            aria-label={
                              layer.locked ? t('layers.unlockLayer') : t('layers.lockLayer')
                            }
                            onClick={() => onToggleLayerLocked(layer.id)}
                            className={`flex h-8 w-8 items-center justify-center rounded-full ${
                              layer.locked
                                ? 'liquid-glass-btn-active'
                                : 'liquid-glass-btn'
                            }`}
                          >
                            {layer.locked ? (
                              <Lock className="h-4 w-4" />
                            ) : (
                              <Unlock className="h-4 w-4 text-[var(--on-surface-muted)]" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isActive && (
                        <div className="mt-2.5 space-y-2 border-t border-[var(--glass-divider)] pt-2">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="shrink-0 text-[var(--on-surface-muted)]">
                              {t('layers.opacityLabel')}
                            </span>
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={layer.opacity}
                              onChange={(e) =>
                                onChangeLayerOpacity(layer.id, Number(e.target.value))
                              }
                              className="glass-slider w-full"
                            />
                            <span className="tabular-nums w-8 text-right text-[var(--on-surface)]">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={revIdx === 0}
                                data-tooltip={t('layers.moveUp')}
                                aria-label={t('layers.moveUp')}
                                onClick={() => onMoveLayer(layer.id, 'up')}
                                className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={revIdx === visiblePageLayers.length - 1}
                                data-tooltip={t('layers.moveDown')}
                                aria-label={t('layers.moveDown')}
                                onClick={() => onMoveLayer(layer.id, 'down')}
                                className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="flex gap-1">
                              <button
                                type="button"
                                data-tooltip={t('common.rename')}
                                aria-label={t('common.rename')}
                                onClick={() => {
                                  setEditingLayerId(layer.id);
                                  setEditingName(layer.name);
                                }}
                                className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={customLayers.length <= 1}
                                data-tooltip={
                                  customLayers.length <= 1
                                    ? t('layers.cannotDeleteLast')
                                    : t('common.delete')
                                }
                                aria-label={
                                  customLayers.length <= 1
                                    ? t('layers.cannotDeleteLast')
                                    : t('common.delete')
                                }
                                onClick={() => onDeleteLayer(layer.id)}
                                className="liquid-glass-btn flex h-7 w-7 items-center justify-center rounded-full text-[var(--error)] disabled:opacity-35"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {layerCheckmarks.length > 0 && (
                        <div className="mt-2 border-t border-[var(--glass-divider)] pt-1.5">
                          <button
                            type="button"
                            aria-expanded={marksExpanded}
                            onClick={() =>
                              setExpandedMarkLayerIds((prev) => ({
                                ...prev,
                                [layer.id]: !marksExpanded,
                              }))
                            }
                            className="flex w-full items-center justify-between rounded-lg px-1 py-0.5 text-[11px] font-medium text-[var(--on-surface-muted)] hover:text-[var(--on-surface)]"
                          >
                            <span className="flex items-center gap-1">
                              {marksExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {t('layers.markListToggle', {
                                  count: layerCheckmarks.length,
                                })}
                              </span>
                            </span>
                          </button>
                          {marksExpanded && (
                            <div className="mt-1 max-h-40 space-y-1 overflow-y-auto pr-0.5">
                              {layerCheckmarks.map((mark, idx) => {
                                const pt = mark.points[0];
                                const MarkIcon =
                                  mark.checkMarkStyle === 'cross'
                                    ? X
                                    : mark.checkMarkStyle === 'circle'
                                      ? Circle
                                      : mark.checkMarkStyle === 'triangle'
                                        ? Triangle
                                        : Check;
                                return (
                                  <button
                                    key={mark.id}
                                    type="button"
                                    data-tooltip={t('layers.jumpToMarkHint')}
                                    onClick={() => onJumpToAnnotation(mark)}
                                    className="liquid-glass-btn flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1 text-left text-[11px] transition-colors"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <MarkIcon
                                        className="h-3 w-3 shrink-0"
                                        style={{ color: mark.color }}
                                      />
                                      <span className="tabular-nums font-medium text-[var(--on-surface)]">
                                        #{idx + 1}
                                      </span>
                                      <span className="tabular-nums truncate text-[var(--on-surface-muted)]">
                                        P.{mark.pageNumber} ({Math.round(pt.x)},{' '}
                                        {Math.round(pt.y)})
                                      </span>
                                    </span>
                                    <MapPin className="h-3 w-3 shrink-0 text-[var(--accent-text)]" />
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Base PDF Dimming */}
            <div className="liquid-glass-card rounded-2xl p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-medium">
                <span className="text-[var(--on-surface)]">{t('layers.baseOpacity')}</span>
                <span className="tabular-nums text-[var(--on-surface-muted)]">
                  {Math.round(baseOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={baseOpacity}
                onChange={(e) => onBaseOpacityChange(Number(e.target.value))}
                className="glass-slider w-full"
              />
            </div>

            {/* Native PDF CAD OCG Layers */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
                  {t('layers.ocgSection')}
                </h3>
                {ocgLayers.length > 0 && (
                  <button
                    type="button"
                    onClick={onResetOcgLayers}
                    className="liquid-glass-btn inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('layers.ocgReset')}
                  </button>
                )}
              </div>

              {ocgLayers.length === 0 ? (
                <div className="liquid-glass-card rounded-2xl p-3 text-xs text-[var(--on-surface-muted)]">
                  {t('layers.ocgEmpty')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {ocgLayers.map((ocg) => {
                    const isVisible = ocgVisibility[ocg.id] ?? ocg.visible;
                    return (
                      <button
                        key={ocg.id}
                        type="button"
                        data-tooltip={isVisible ? t('layers.hideLayer') : t('layers.showLayer')}
                        onClick={() => onToggleOcgLayer(ocg.id)}
                        className="liquid-glass-card flex h-10 w-full items-center justify-between rounded-xl px-3 text-left text-sm transition-colors hover:bg-[var(--glass-btn-hover)]"
                      >
                        <span
                          className={`truncate ${
                            isVisible
                              ? 'text-[var(--on-surface)]'
                              : 'text-[var(--on-surface-muted)] line-through'
                          }`}
                        >
                          {ocg.name}
                        </span>
                        {isVisible ? (
                          <Eye className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                        ) : (
                          <EyeOff className="h-4 w-4 shrink-0 text-[var(--on-surface-muted)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'measure' && (
          <div className="space-y-5">
            {/* Count Groups CRUD */}
            <section className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
                {t('measure.countSection')}
              </h3>

              <div className="liquid-glass-card space-y-2 rounded-2xl p-2.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddCountGroup();
                  }}
                  placeholder={t('measure.newGroupPlaceholder')}
                  className="liquid-glass-input h-9 w-full rounded-xl px-3 text-xs placeholder-[var(--on-surface-muted)]"
                />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {COUNT_COLORS.map((c) => {
                      const colorLabel = COUNT_COLOR_KEYS[c] ? t(COUNT_COLOR_KEYS[c]) : c;
                      return (
                        <button
                          key={c}
                          type="button"
                          data-swatch="true"
                          data-tooltip={colorLabel}
                          aria-label={colorLabel}
                          onClick={() => setNewGroupColor(c)}
                          className={`h-5 w-5 rounded-full border ${
                            newGroupColor === c
                              ? 'border-[var(--on-surface)] ring-2 ring-[var(--primary)]/60'
                              : 'border-[var(--glass-btn-border)]'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      );
                    })}
                  </div>

                  <select
                    value={newGroupShape}
                    onChange={(e) => setNewGroupShape(e.target.value as CountMarkerShape)}
                    className="liquid-glass-input h-7 rounded-lg px-1.5 text-[11px]"
                  >
                    {COUNT_SHAPES.map((s) => (
                      <option
                        key={s}
                        value={s}
                        style={{ backgroundColor: 'var(--glass-option-bg)' }}
                      >
                        {s}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={!newGroupName.trim()}
                    onClick={handleAddCountGroup}
                    className="liquid-glass-cta inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t('common.add')}
                  </button>
                </div>
              </div>

              {countGroups.length === 0 ? (
                <div className="liquid-glass-card rounded-2xl p-3 text-xs text-[var(--on-surface-muted)]">
                  {t('measure.noGroups')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {countGroups.map((grp) => {
                    const pageCountNum = pageAnnotations.filter(
                      (a) => a.kind === 'count' && a.countGroupId === grp.id
                    ).length;
                    const totalCountNum = allProjectAnnotations.filter(
                      (a) => a.kind === 'count' && a.countGroupId === grp.id
                    ).length;
                    const isActive = grp.id === activeCountGroupId;

                    return (
                      <div
                        key={grp.id}
                        className={`liquid-glass-card flex items-center justify-between gap-2 rounded-2xl p-2.5 ${
                          isActive ? 'border-[var(--primary)]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectCountGroup(grp.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--glass-btn-border)]"
                            style={{ backgroundColor: grp.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-[var(--on-surface)]">
                              {grp.name}
                            </div>
                            <div className="tabular-nums text-[11px] text-[var(--on-surface-muted)]">
                              {t('measure.pageCount', { count: pageCountNum })} ·{' '}
                              {t('measure.totalCount', { count: totalCountNum })}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-tooltip={t('common.delete')}
                          aria-label={t('common.delete')}
                          onClick={() => onDeleteCountGroup(grp.id)}
                          className="liquid-glass-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--error)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Measurements List */}
            <section className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
                {t('measure.measurementsSection')}
              </h3>

              {pageMeasurements.length === 0 && temporaryMeasurements.length === 0 ? (
                <div className="liquid-glass-card rounded-2xl p-3 text-xs text-[var(--on-surface-muted)]">
                  {t('measure.noMeasurements')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {[
                    ...temporaryMeasurements.map((m, idx) => ({
                      item: m,
                      idx,
                      isTemp: true,
                      onDelete: onDeleteTemporaryMeasurement,
                    })),
                    ...pageMeasurements.map((m, idx) => ({
                      item: m,
                      idx,
                      isTemp: false,
                      onDelete: onDeleteAnnotationById,
                    })),
                  ].map(({ item: m, idx, isTemp, onDelete }) => {
                    const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
                    const unit =
                      m.measureUnitOverride ?? (calibration ? calibration.displayUnit : 'mm');
                    const distMm = measureDistanceMm(m.points[0], m.points[1], mmPerPt);
                    const formatted = calibration
                      ? formatLengthFromMm(distMm, unit)
                      : `${formatLengthFromMm(distMm, 'mm')}*`;

                    return (
                      <div
                        key={m.id}
                        className="liquid-glass-card flex items-center justify-between rounded-xl px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: m.color }}
                          />
                          {isTemp && (
                            <span className="rounded bg-[var(--primary)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-text)]">
                              {t('editor.measureTemporary')}
                            </span>
                          )}
                          <span className="tabular-nums text-[var(--on-surface-muted)]">
                            #{idx + 1}
                          </span>
                          <span className="tabular-nums font-semibold text-[var(--on-surface)]">
                            {formatted}
                          </span>
                        </div>
                        {onDelete && (
                          <button
                            type="button"
                            data-tooltip={t('common.delete')}
                            aria-label={t('common.delete')}
                            onClick={() => onDelete(m.id)}
                            className="text-[var(--error)] hover:opacity-80"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'time' && (
          <div className="space-y-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
              {t('time.section')}
            </h3>

            {selectedAnnotations.length > 0 && (() => {
              const selectedIds = selectedAnnotations.map((a) => a.id);
              const uniqueDates = Array.from(new Set(selectedAnnotations.map((a) => a.dateKey))).sort();
              const dateDisplay =
                uniqueDates.length === 1
                  ? uniqueDates[0]
                  : `${uniqueDates[0]} ~ ${uniqueDates[uniqueDates.length - 1]}`;
              const allAm = selectedAnnotations.every((a) => a.period === 'AM');
              const allPm = selectedAnnotations.every((a) => a.period === 'PM');
              const uniqueLayers = new Set(selectedAnnotations.map((a) => a.layerId));
              const commonLayerId =
                uniqueLayers.size === 1 ? selectedAnnotations[0].layerId : '';

              return (
                <div className="liquid-glass-card space-y-2.5 rounded-2xl border-[var(--primary)]/60 p-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--on-surface)]">
                    <span>{t('time.selectedTitle')}</span>
                    {selectedAnnotations.length > 1 && (
                      <span className="tabular-nums rounded-full bg-[var(--glass-well-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--on-surface-muted)]">
                        {t('time.itemsCount', { count: selectedAnnotations.length })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--on-surface-muted)]">
                    <span>{t('time.selectedDate')}</span>
                    <span className="tabular-nums font-medium text-[var(--on-surface)]">
                      {dateDisplay}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--on-surface-muted)]">{t('time.selectedPeriod')}</span>
                    <div className="flex gap-1">
                      {(['AM', 'PM'] as const).map((p) => {
                        const isActive = p === 'AM' ? allAm : allPm;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => onUpdateAnnotationsPeriod(selectedIds, p)}
                            className={`h-7 rounded-full px-3 text-xs font-medium ${
                              isActive ? 'liquid-glass-btn-active' : 'liquid-glass-btn'
                            }`}
                          >
                            {p === 'AM' ? t('time.am') : t('time.pm')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1 text-xs">
                    <span className="text-[var(--on-surface-muted)]">
                      {t('editor.transferLayer')}
                    </span>
                    <select
                      value={commonLayerId}
                      onChange={(e) => {
                        if (e.target.value) {
                          onTransferAnnotationsLayer(selectedIds, e.target.value);
                        }
                      }}
                      className="liquid-glass-input h-8 w-full rounded-xl px-2 text-xs"
                    >
                      {commonLayerId === '' && (
                        <option
                          value=""
                          disabled
                          style={{ backgroundColor: 'var(--glass-option-bg)' }}
                        >
                          {t('layers.mixedLayers')}
                        </option>
                      )}
                      {visiblePageLayers
                        .filter((l) => !l.locked)
                        .map((l) => (
                          <option
                            key={l.id}
                            value={l.id}
                            style={{ backgroundColor: 'var(--glass-option-bg)' }}
                          >
                            {l.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onCopySelectedAnnotations(selectedAnnotations)}
                      className="liquid-glass-btn flex h-8 items-center justify-center gap-1 rounded-full text-xs font-medium"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {t('editor.copySelected')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAnnotationsByIds(selectedIds)}
                      className="flex h-8 items-center justify-center gap-1 rounded-full border border-[var(--error)]/55 bg-[#fb7185]/15 text-xs font-medium text-[var(--error-text)] hover:bg-[#fb7185]/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Time Precision & Display Mode */}
            <div className="liquid-glass-card space-y-3 rounded-2xl p-3">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--on-surface)]">
                  {t('time.amPmToggle')}
                </span>
                <input
                  type="checkbox"
                  checked={timeFilter.useAmPmPrecision}
                  onChange={(e) =>
                    onTimeFilterChange({
                      ...timeFilter,
                      useAmPmPrecision: e.target.checked,
                      selectedPeriod: e.target.checked ? timeFilter.selectedPeriod : null,
                    })
                  }
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--on-surface-muted)]">
                  {t('time.modeLabel')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onTimeFilterChange({ ...timeFilter, mode: 'highlight' })
                    }
                    className={`h-8 rounded-full text-xs font-medium ${
                      timeFilter.mode === 'highlight'
                        ? 'liquid-glass-btn-active'
                        : 'liquid-glass-btn'
                    }`}
                  >
                    {t('time.modeHighlight')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onTimeFilterChange({ ...timeFilter, mode: 'isolate' })
                    }
                    className={`h-8 rounded-full text-xs font-medium ${
                      timeFilter.mode === 'isolate'
                        ? 'liquid-glass-btn-active'
                        : 'liquid-glass-btn'
                    }`}
                  >
                    {t('time.modeIsolate')}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--on-surface-muted)]">
                  {t('time.newStampLabel')}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['auto', 'AM', 'PM'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() =>
                        onTimeFilterChange({
                          ...timeFilter,
                          newAnnotationPeriodOverride: opt,
                        })
                      }
                      className={`h-8 rounded-full text-xs font-medium ${
                        timeFilter.newAnnotationPeriodOverride === opt
                          ? 'liquid-glass-btn-active'
                          : 'liquid-glass-btn'
                      }`}
                    >
                      {opt === 'auto'
                        ? t('time.stampAuto')
                        : opt === 'AM'
                          ? t('time.stampAM')
                          : t('time.stampPM')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {timeFilter.selectedDateKey && (
              <button
                type="button"
                onClick={() =>
                  onTimeFilterChange({
                    ...timeFilter,
                    selectedDateKey: null,
                    selectedPeriod: null,
                  })
                }
                className="liquid-glass-btn flex h-9 w-full items-center justify-center rounded-full text-xs font-medium"
              >
                {t('time.clearFilter')}
              </button>
            )}

            {timeBuckets.length === 0 ? (
              <div className="liquid-glass-card rounded-2xl p-3 text-xs text-[var(--on-surface-muted)]">
                {t('time.empty')}
              </div>
            ) : (
              <div className="space-y-1.5">
                {timeBuckets.map((bucket) => {
                  const isSelected =
                    timeFilter.selectedDateKey === bucket.dateKey &&
                    timeFilter.selectedPeriod === bucket.period;
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      onClick={() =>
                        onTimeFilterChange(
                          isSelected
                            ? {
                                ...timeFilter,
                                selectedDateKey: null,
                                selectedPeriod: null,
                              }
                            : {
                                ...timeFilter,
                                selectedDateKey: bucket.dateKey,
                                selectedPeriod: bucket.period,
                              }
                        )
                      }
                      className={`flex h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-medium transition-all ${
                        isSelected
                          ? 'liquid-glass-btn-active'
                          : 'liquid-glass-card hover:bg-[var(--glass-btn-hover)]'
                      }`}
                    >
                      <span className="tabular-nums">
                        {bucket.dateKey}
                        {bucket.period
                          ? ` · ${bucket.period === 'AM' ? t('time.am') : t('time.pm')}`
                          : ''}
                      </span>
                      <span className="tabular-nums rounded-full border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)] px-2 py-0.5 text-[11px]">
                        {t('time.itemsCount', { count: bucket.count })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'versions' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
                {t('versions.section')}
              </h3>
              {dagHealth.valid && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--on-surface-muted)]">
                  <CheckCircle2 className="h-3 w-3 text-[var(--success)]" />
                  {t('versions.dagHealthy', { count: dagHealth.nodeCount })}
                </span>
              )}
            </div>

            <div className="liquid-glass-card space-y-2 rounded-2xl p-2.5">
              <input
                type="text"
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveCheckpoint();
                }}
                placeholder={t('versions.checkpointPlaceholder')}
                className="liquid-glass-input h-9 w-full rounded-xl px-3 text-xs placeholder-[var(--on-surface-muted)]"
              />
              <button
                type="button"
                disabled={!checkpointLabel.trim()}
                onClick={handleSaveCheckpoint}
                className="liquid-glass-cta flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-xs font-medium disabled:opacity-40"
              >
                <GitBranch className="h-3.5 w-3.5" />
                {t('versions.createCheckpoint')}
              </button>
            </div>

            <p className="text-[11px] text-[var(--on-surface-muted)]">
              {t('versions.checkoutHint')}
            </p>

            <div className="space-y-2">
              {treeRows.map(({ node, depth }) => {
                const isCurrent = node.id === activeVersionNodeId;
                return (
                  <div
                    key={node.id}
                    style={{ marginLeft: `${Math.min(depth, 5) * 14}px` }}
                    className={`liquid-glass-card rounded-2xl p-2.5 ${
                      isCurrent ? 'border-[var(--primary)]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onCheckoutVersion(node.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-[var(--on-surface)]">
                          {node.label}
                        </span>
                        {isCurrent && (
                          <span className="liquid-glass-cta shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium">
                            {t('versions.activeBadge')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--on-surface-muted)]">
                        {node.note} · {node.annotationCount} items
                      </p>
                      <p className="tabular-nums mt-1 text-[10px] text-[var(--on-surface-muted)]">
                        {new Date(node.timestamp).toLocaleString()}
                      </p>
                    </button>

                    <div className="mt-2 flex justify-end border-t border-[var(--glass-divider)] pt-1.5">
                      <button
                        type="button"
                        onClick={() => onSaveBranchAsProject(node.id)}
                        className="liquid-glass-btn inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10px]"
                      >
                        <Copy className="h-3 w-3" />
                        {t('versions.saveBranchAs')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
