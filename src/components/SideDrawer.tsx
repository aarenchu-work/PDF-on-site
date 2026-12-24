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
  FileSpreadsheet,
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
const COUNT_COLORS = ['#2665fd', '#22c55e', '#facc15', '#ef4444', '#a855f7', '#06b6d4'];
const COUNT_SHAPES: CountMarkerShape[] = ['circle', 'square', 'triangle', 'cross'];

export type DrawerTab = 'layers' | 'measure' | 'time' | 'pages' | 'versions';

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
  selectedAnnotation: AnnotationRecord | null;
  onUpdateAnnotationPeriod: (annotationId: string, period: TimePeriod) => void;
  onTransferAnnotationLayer: (annotationId: string, targetLayerId: string) => void;
  onCopySelectedAnnotation: (annotation: AnnotationRecord) => void;
  onDeleteAnnotationById: (annotationId: string) => void;
  pageCount: number;
  currentPage: number;
  onSelectPage: (page: number) => void;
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
  selectedAnnotation,
  onUpdateAnnotationPeriod,
  onTransferAnnotationLayer,
  onCopySelectedAnnotation,
  onDeleteAnnotationById,
  pageCount,
  currentPage,
  onSelectPage,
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

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(COUNT_COLORS[0]);
  const [newGroupShape, setNewGroupShape] = useState<CountMarkerShape>('circle');

  const [checkpointLabel, setCheckpointLabel] = useState('');

  const tabs: { id: DrawerTab; label: string; icon: typeof Layers }[] = [
    { id: 'layers', label: t('editor.panelLayers'), icon: Layers },
    { id: 'measure', label: t('editor.panelMeasure'), icon: Ruler },
    { id: 'time', label: t('editor.panelTime'), icon: Clock },
    { id: 'pages', label: t('editor.panelPages'), icon: FileSpreadsheet },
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

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-[#475569]/70 bg-[#111c36] text-[#dae2fd]">
      {/* Tab Header */}
      <div className="grid grid-cols-5 gap-1 border-b border-[#475569]/60 p-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex h-9 flex-col items-center justify-center rounded-[8px] border text-[10px] font-medium transition-colors ${
                active
                  ? 'border-[#2665fd] bg-[#2665fd] text-white'
                  : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {activeTab === 'layers' && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={onOpenCopyLayerModal}
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-[8px] border border-[#2665fd] bg-[#2665fd]/15 text-xs font-medium text-[#dae2fd] hover:bg-[#2665fd]/25"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-[#2665fd]" />
              {t('layers.copyLayersBtn')}
            </button>

            {/* Custom Markup Layers CRUD */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                {t('layers.customSection')}
              </h3>

              <div className="space-y-2 rounded-[8px] border border-[#475569] bg-[#0b1326] p-2.5">
                <input
                  type="text"
                  value={newLayerName}
                  onChange={(e) => setNewLayerName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddLayer();
                  }}
                  placeholder={t('layers.newLayerPlaceholder')}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs text-[#dae2fd] placeholder-[#93a3c8] focus:border-[#2665fd] focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setNewLayerScope('document')}
                      className={`h-8 rounded-[8px] border px-2 text-[11px] font-medium ${
                        newLayerScope === 'document'
                          ? 'border-[#2665fd] bg-[#2665fd] text-white'
                          : 'border-[#475569] bg-[#111c36] text-[#93a3c8]'
                      }`}
                    >
                      {t('layers.scopeNewDoc')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewLayerScope('page')}
                      className={`h-8 rounded-[8px] border px-2 text-[11px] font-medium ${
                        newLayerScope === 'page'
                          ? 'border-[#2665fd] bg-[#2665fd] text-white'
                          : 'border-[#475569] bg-[#111c36] text-[#93a3c8]'
                      }`}
                    >
                      {t('layers.scopeNewPage')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddLayer}
                    disabled={!newLayerName.trim()}
                    className="inline-flex h-8 items-center gap-1 rounded-[8px] bg-[#2665fd] px-2.5 text-xs font-medium text-white disabled:opacity-45"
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

                  return (
                    <div
                      key={layer.id}
                      className={`rounded-[8px] border bg-[#0b1326] p-2.5 transition-colors ${
                        isActive ? 'border-[#2665fd]' : 'border-[#475569]'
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
                                className="h-7 w-full rounded-[8px] border border-[#2665fd] bg-[#111c36] px-2 text-xs text-[#dae2fd] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingName.trim()) {
                                    onRenameLayer(layer.id, editingName.trim());
                                  }
                                  setEditingLayerId(null);
                                }}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2665fd] text-white"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectActiveLayer(layer.id)}
                              className="flex w-full items-center gap-1.5 text-left"
                            >
                              <span
                                className={`truncate text-sm font-medium ${
                                  layer.visible
                                    ? 'text-[#dae2fd]'
                                    : 'text-[#93a3c8] line-through'
                                }`}
                              >
                                {layer.name}
                              </span>
                              <span className="shrink-0 rounded-[8px] border border-[#475569] px-1.5 py-0.5 text-[10px] text-[#93a3c8]">
                                {countInLayer}
                              </span>
                            </button>
                          )}

                          <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                            <span className="rounded-[8px] border border-[#475569]/70 px-1.5 py-0.5 text-[#93a3c8]">
                              {layer.scope === 'document'
                                ? t('layers.scopeDocument')
                                : t('layers.scopePageOnly', { page: layer.scope })}
                            </span>
                            {isActive && (
                              <span className="rounded-[8px] bg-[#2665fd]/20 px-1.5 py-0.5 font-medium text-[#dae2fd]">
                                {t('layers.activeBadge')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleLayerVisible(layer.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] hover:bg-[#172442]"
                          >
                            {layer.visible ? (
                              <Eye className="h-4 w-4 text-[#2665fd]" />
                            ) : (
                              <EyeOff className="h-4 w-4 text-[#93a3c8]" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleLayerLocked(layer.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] hover:bg-[#172442]"
                          >
                            {layer.locked ? (
                              <Lock className="h-4 w-4 text-[#ffb4ab]" />
                            ) : (
                              <Unlock className="h-4 w-4 text-[#93a3c8]" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isActive && (
                        <div className="mt-2.5 space-y-2 border-t border-[#475569]/50 pt-2">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="shrink-0 text-[#93a3c8]">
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
                              className="w-full accent-[#2665fd]"
                            />
                            <span className="w-8 text-right text-[#dae2fd]">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={revIdx === 0}
                                title={t('layers.moveUp')}
                                onClick={() => onMoveLayer(layer.id, 'up')}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd] disabled:opacity-35"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={revIdx === visiblePageLayers.length - 1}
                                title={t('layers.moveDown')}
                                onClick={() => onMoveLayer(layer.id, 'down')}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd] disabled:opacity-35"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="flex gap-1">
                              <button
                                type="button"
                                title={t('common.rename')}
                                onClick={() => {
                                  setEditingLayerId(layer.id);
                                  setEditingName(layer.name);
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd] hover:bg-[#172442]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={customLayers.length <= 1}
                                title={
                                  customLayers.length <= 1
                                    ? t('layers.cannotDeleteLast')
                                    : t('common.delete')
                                }
                                onClick={() => onDeleteLayer(layer.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#ffb4ab] hover:bg-[#172442] disabled:opacity-35"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Base PDF Dimming */}
            <div className="rounded-[8px] border border-[#475569] bg-[#0b1326] p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-medium">
                <span className="text-[#dae2fd]">{t('layers.baseOpacity')}</span>
                <span className="text-[#93a3c8]">{Math.round(baseOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={baseOpacity}
                onChange={(e) => onBaseOpacityChange(Number(e.target.value))}
                className="w-full accent-[#2665fd]"
              />
            </div>

            {/* Native PDF CAD OCG Layers */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                  {t('layers.ocgSection')}
                </h3>
                {ocgLayers.length > 0 && (
                  <button
                    type="button"
                    onClick={onResetOcgLayers}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[#475569] bg-[#0b1326] px-2 py-1 text-[11px] font-medium text-[#dae2fd] hover:bg-[#172442]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('layers.ocgReset')}
                  </button>
                )}
              </div>

              {ocgLayers.length === 0 ? (
                <div className="rounded-[8px] border border-[#475569]/70 bg-[#0b1326] p-3 text-xs text-[#93a3c8]">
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
                        onClick={() => onToggleOcgLayer(ocg.id)}
                        className="flex h-10 w-full items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-left text-sm hover:bg-[#172442]"
                      >
                        <span
                          className={`truncate ${
                            isVisible ? 'text-[#dae2fd]' : 'text-[#93a3c8] line-through'
                          }`}
                        >
                          {ocg.name}
                        </span>
                        {isVisible ? (
                          <Eye className="h-4 w-4 shrink-0 text-[#2665fd]" />
                        ) : (
                          <EyeOff className="h-4 w-4 shrink-0 text-[#93a3c8]" />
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
              <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                {t('measure.countSection')}
              </h3>

              <div className="space-y-2 rounded-[8px] border border-[#475569] bg-[#0b1326] p-2.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddCountGroup();
                  }}
                  placeholder={t('measure.newGroupPlaceholder')}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs text-[#dae2fd] placeholder-[#93a3c8] focus:border-[#2665fd] focus:outline-none"
                />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {COUNT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewGroupColor(c)}
                        className={`h-5 w-5 rounded-[8px] border ${
                          newGroupColor === c ? 'border-white' : 'border-[#475569]'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>

                  <select
                    value={newGroupShape}
                    onChange={(e) => setNewGroupShape(e.target.value as CountMarkerShape)}
                    className="h-7 rounded-[8px] border border-[#475569] bg-[#111c36] px-1.5 text-[11px] text-[#dae2fd]"
                  >
                    {COUNT_SHAPES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={!newGroupName.trim()}
                    onClick={handleAddCountGroup}
                    className="inline-flex h-7 items-center gap-1 rounded-[8px] bg-[#2665fd] px-2 text-xs font-medium text-white disabled:opacity-45"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t('common.add')}
                  </button>
                </div>
              </div>

              {countGroups.length === 0 ? (
                <div className="rounded-[8px] border border-[#475569]/70 bg-[#0b1326] p-3 text-xs text-[#93a3c8]">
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
                        className={`flex items-center justify-between gap-2 rounded-[8px] border bg-[#0b1326] p-2.5 ${
                          isActive ? 'border-[#2665fd]' : 'border-[#475569]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectCountGroup(grp.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-[8px]"
                            style={{ backgroundColor: grp.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-[#dae2fd]">
                              {grp.name}
                            </div>
                            <div className="text-[11px] text-[#93a3c8]">
                              {t('measure.pageCount', { count: pageCountNum })} ·{' '}
                              {t('measure.totalCount', { count: totalCountNum })}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteCountGroup(grp.id)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] text-[#ffb4ab]"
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
              <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                {t('measure.measurementsSection')}
              </h3>

              {pageMeasurements.length === 0 ? (
                <div className="rounded-[8px] border border-[#475569]/70 bg-[#0b1326] p-3 text-xs text-[#93a3c8]">
                  {t('measure.noMeasurements')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pageMeasurements.map((m, idx) => {
                    const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
                    const unit = m.measureUnitOverride ?? (calibration ? calibration.displayUnit : 'mm');
                    const distMm = measureDistanceMm(m.points[0], m.points[1], mmPerPt);
                    const formatted = calibration
                      ? formatLengthFromMm(distMm, unit)
                      : `${formatLengthFromMm(distMm, 'mm')}*`;

                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-[8px]"
                            style={{ backgroundColor: m.color }}
                          />
                          <span className="text-[#93a3c8]">#{idx + 1}</span>
                          <span className="font-semibold text-[#dae2fd]">{formatted}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteAnnotationById(m.id)}
                          className="text-[#ffb4ab] hover:opacity-80"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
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
            <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
              {t('time.section')}
            </h3>

            {/* Selected Annotation Time, Layer Transfer, Copy & Delete */}
            {selectedAnnotation && (
              <div className="space-y-2.5 rounded-[8px] border border-[#2665fd] bg-[#0b1326] p-3">
                <div className="text-xs font-semibold text-[#dae2fd]">
                  {t('time.selectedTitle')}
                </div>
                <div className="flex items-center justify-between text-xs text-[#93a3c8]">
                  <span>{t('time.selectedDate')}</span>
                  <span className="font-medium text-[#dae2fd]">
                    {selectedAnnotation.dateKey}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#93a3c8]">{t('time.selectedPeriod')}</span>
                  <div className="flex gap-1">
                    {(['AM', 'PM'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onUpdateAnnotationPeriod(selectedAnnotation.id, p)}
                        className={`h-7 rounded-[8px] border px-2.5 text-xs font-medium ${
                          selectedAnnotation.period === p
                            ? 'border-[#2665fd] bg-[#2665fd] text-white'
                            : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
                        }`}
                      >
                        {p === 'AM' ? t('time.am') : t('time.pm')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Transfer to another unlocked layer */}
                <div className="space-y-1 text-xs">
                  <span className="text-[#93a3c8]">{t('editor.transferLayer')}</span>
                  <select
                    value={selectedAnnotation.layerId}
                    onChange={(e) =>
                      onTransferAnnotationLayer(selectedAnnotation.id, e.target.value)
                    }
                    className="h-8 w-full rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs text-[#dae2fd]"
                  >
                    {visiblePageLayers
                      .filter((l) => !l.locked)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onCopySelectedAnnotation(selectedAnnotation)}
                    className="flex h-8 items-center justify-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] text-xs font-medium text-[#dae2fd]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {t('editor.copySelected')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAnnotationById(selectedAnnotation.id)}
                    className="flex h-8 items-center justify-center gap-1 rounded-[8px] border border-[#ffb4ab]/60 bg-[#ffb4ab]/10 text-xs font-medium text-[#ffb4ab]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            )}

            {/* Time Precision & Display Mode */}
            <div className="space-y-3 rounded-[8px] border border-[#475569] bg-[#0b1326] p-3">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#dae2fd]">{t('time.amPmToggle')}</span>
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
                  className="h-4 w-4 accent-[#2665fd]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-[11px] text-[#93a3c8]">{t('time.modeLabel')}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onTimeFilterChange({ ...timeFilter, mode: 'highlight' })
                    }
                    className={`h-8 rounded-[8px] border text-xs font-medium ${
                      timeFilter.mode === 'highlight'
                        ? 'border-[#2665fd] bg-[#2665fd] text-white'
                        : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
                    }`}
                  >
                    {t('time.modeHighlight')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onTimeFilterChange({ ...timeFilter, mode: 'isolate' })
                    }
                    className={`h-8 rounded-[8px] border text-xs font-medium ${
                      timeFilter.mode === 'isolate'
                        ? 'border-[#2665fd] bg-[#2665fd] text-white'
                        : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
                    }`}
                  >
                    {t('time.modeIsolate')}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-[#93a3c8]">{t('time.newStampLabel')}</div>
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
                      className={`h-8 rounded-[8px] border text-xs font-medium ${
                        timeFilter.newAnnotationPeriodOverride === opt
                          ? 'border-[#2665fd] bg-[#2665fd] text-white'
                          : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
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
                className="flex h-9 w-full items-center justify-center rounded-[8px] border border-[#475569] bg-[#0b1326] text-xs font-medium text-[#dae2fd] hover:border-[#2665fd]"
              >
                {t('time.clearFilter')}
              </button>
            )}

            {timeBuckets.length === 0 ? (
              <div className="rounded-[8px] border border-[#475569]/70 bg-[#0b1326] p-3 text-xs text-[#93a3c8]">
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
                      className={`flex h-10 w-full items-center justify-between rounded-[8px] border px-3 text-xs font-medium transition-colors ${
                        isSelected
                          ? 'border-[#2665fd] bg-[#2665fd] text-white'
                          : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
                      }`}
                    >
                      <span>
                        {bucket.dateKey}
                        {bucket.period
                          ? ` · ${bucket.period === 'AM' ? t('time.am') : t('time.pm')}`
                          : ''}
                      </span>
                      <span
                        className={`rounded-[8px] px-2 py-0.5 text-[11px] ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'border border-[#475569] text-[#93a3c8]'
                        }`}
                      >
                        {t('time.itemsCount', { count: bucket.count })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'pages' && (
          <div className="space-y-2">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((page) => {
              const active = page === currentPage;
              return (
                <button
                  key={page}
                  type="button"
                  onClick={() => onSelectPage(page)}
                  className={`flex h-11 w-full items-center justify-between rounded-[8px] border px-3 text-sm font-medium ${
                    active
                      ? 'border-[#2665fd] bg-[#2665fd] text-white'
                      : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
                  }`}
                >
                  <span>
                    {t('editor.pageOf', { current: page, total: pageCount })}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'versions' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                {t('versions.section')}
              </h3>
              {dagHealth.valid && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[#93a3c8]">
                  <CheckCircle2 className="h-3 w-3 text-[#2665fd]" />
                  {t('versions.dagHealthy', { count: dagHealth.nodeCount })}
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-[8px] border border-[#475569] bg-[#0b1326] p-2.5">
              <input
                type="text"
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveCheckpoint();
                }}
                placeholder={t('versions.checkpointPlaceholder')}
                className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs text-[#dae2fd] placeholder-[#93a3c8] focus:border-[#2665fd] focus:outline-none"
              />
              <button
                type="button"
                disabled={!checkpointLabel.trim()}
                onClick={handleSaveCheckpoint}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#2665fd] text-xs font-medium text-white disabled:opacity-45"
              >
                <GitBranch className="h-3.5 w-3.5" />
                {t('versions.createCheckpoint')}
              </button>
            </div>

            <p className="text-[11px] text-[#93a3c8]">{t('versions.checkoutHint')}</p>

            <div className="space-y-2">
              {treeRows.map(({ node, depth }) => {
                const isCurrent = node.id === activeVersionNodeId;
                return (
                  <div
                    key={node.id}
                    style={{ marginLeft: `${Math.min(depth, 5) * 14}px` }}
                    className={`rounded-[8px] border bg-[#0b1326] p-2.5 ${
                      isCurrent ? 'border-[#2665fd]' : 'border-[#475569]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onCheckoutVersion(node.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#dae2fd]">
                          {node.label}
                        </span>
                        {isCurrent && (
                          <span className="shrink-0 rounded-[8px] bg-[#2665fd] px-1.5 py-0.5 text-[10px] font-medium text-white">
                            {t('versions.activeBadge')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#93a3c8]">
                        {node.note} · {node.annotationCount} items
                      </p>
                      <p className="mt-1 text-[10px] text-[#93a3c8]">
                        {new Date(node.timestamp).toLocaleString()}
                      </p>
                    </button>

                    <div className="mt-2 flex justify-end border-t border-[#475569]/40 pt-1.5">
                      <button
                        type="button"
                        onClick={() => onSaveBranchAsProject(node.id)}
                        className="inline-flex h-6 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-[10px] text-[#dae2fd] hover:border-[#2665fd]"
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
