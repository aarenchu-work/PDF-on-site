import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, ArrowRightLeft, Crosshair } from 'lucide-react';
import type { LayerRecord, ProjectRecord, SimilarityTransform2D, Vec2 } from '../types/models';
import { listProjectLayers, listProjects } from '../storage/db';
import {
  computeOnePointAlignment,
  computeTwoPointAlignment,
} from '../wasm/cadCoreBridge';

interface CopyLayerModalProps {
  open: boolean;
  currentProject: ProjectRecord;
  currentPage: number;
  currentLayers: LayerRecord[];
  onStartCanvasAlignPick: (
    mode: '1pt' | '2pt',
    onPicked: (dstPoints: Vec2[]) => void
  ) => void;
  onExecuteCopy: (params: {
    sourceProjectId: string;
    sourcePageNumber: number;
    sourceLayerIds: string[];
    targetProjectId: string;
    targetPageNumbers: number[];
    copyCalibrationIfMissing: boolean;
    preserveTimestamps: boolean;
    newLayerPrefix?: string;
    alignment: SimilarityTransform2D | null;
  }) => Promise<void>;
  onClose: () => void;
}

export function CopyLayerModal({
  open,
  currentProject,
  currentPage,
  currentLayers,
  onStartCanvasAlignPick,
  onExecuteCopy,
  onClose,
}: CopyLayerModalProps) {
  const { t } = useTranslation();
  const [direction, setDirection] = useState<'pull' | 'push'>('pull');
  const [allProjects, setAllProjects] = useState<ProjectRecord[]>([]);

  // Pull state (import from another project/page -> current project/page)
  const [sourceProjectId, setSourceProjectId] = useState<string>(currentProject.id);
  const [sourcePage, setSourcePage] = useState<number>(1);
  const [sourceLayers, setSourceLayers] = useState<LayerRecord[]>([]);
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);

  // Push state (current project/page -> target project/pages)
  const [targetProjectId, setTargetProjectId] = useState<string>(currentProject.id);
  const [targetPageInput, setTargetPageInput] = useState<string>(
    currentProject.pageCount > 1
      ? String(currentPage === 1 ? 2 : 1)
      : '1'
  );

  const [copyCalibration, setCopyCalibration] = useState(true);
  const [preserveTimestamps, setPreserveTimestamps] = useState(true);

  // Optional Alignment (shift / scale if updated sheet moved slightly)
  const [alignMode, setAlignMode] = useState<'exact' | '1pt' | '2pt'>('exact');
  const [srcPointA, setSrcPointA] = useState({ x: '100', y: '100' });
  const [srcPointB, setSrcPointB] = useState({ x: '500', y: '100' });
  const [dstPoints, setDstPoints] = useState<Vec2[]>([]);
  const [allowRotation, setAllowRotation] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void listProjects().then((list) => {
      setAllProjects(list);
      const other = list.find((p) => p.id !== currentProject.id);
      if (direction === 'pull' && other && sourceProjectId === currentProject.id) {
        setSourceProjectId(other.id);
      }
    });
  }, [open, currentProject.id, direction, sourceProjectId]);

  useEffect(() => {
    if (!open) return;
    if (direction === 'push') {
      setSourceLayers(currentLayers.filter((l) => l.scope === 'document' || l.scope === currentPage));
      setSelectedLayerIds(currentLayers.slice(0, 1).map((l) => l.id));
    } else {
      void listProjectLayers(sourceProjectId).then((layers) => {
        const scoped = layers.filter((l) => l.scope === 'document' || l.scope === sourcePage);
        setSourceLayers(scoped);
        setSelectedLayerIds(scoped.slice(0, 1).map((l) => l.id));
      });
    }
  }, [open, direction, sourceProjectId, sourcePage, currentLayers, currentPage]);

  if (!open) return null;

  const sourceProjObj = allProjects.find((p) => p.id === sourceProjectId) ?? currentProject;
  const targetProjObj = allProjects.find((p) => p.id === targetProjectId) ?? currentProject;

  const toggleLayerSelection = (id: string) => {
    setSelectedLayerIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleApply = async () => {
    if (selectedLayerIds.length === 0) return;
    setBusy(true);
    try {
      let alignment: SimilarityTransform2D | null = null;
      if (alignMode === '1pt' && dstPoints.length >= 1) {
        alignment = computeOnePointAlignment(
          { x: Number(srcPointA.x) || 0, y: Number(srcPointA.y) || 0 },
          dstPoints[0]
        );
      } else if (alignMode === '2pt' && dstPoints.length >= 2) {
        alignment = computeTwoPointAlignment(
          { x: Number(srcPointA.x) || 0, y: Number(srcPointA.y) || 0 },
          { x: Number(srcPointB.x) || 100, y: Number(srcPointB.y) || 0 },
          dstPoints[0],
          dstPoints[1],
          allowRotation
        );
      }

      if (direction === 'pull') {
        await onExecuteCopy({
          sourceProjectId,
          sourcePageNumber: sourcePage,
          sourceLayerIds: selectedLayerIds,
          targetProjectId: currentProject.id,
          targetPageNumbers: [currentPage],
          copyCalibrationIfMissing: copyCalibration,
          preserveTimestamps,
          newLayerPrefix:
            sourceProjectId !== currentProject.id ? sourceProjObj.name : `P.${sourcePage}`,
          alignment,
        });
      } else {
        const parsedPages = targetPageInput
          .split(',')
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= targetProjObj.pageCount);
        const targets = parsedPages.length > 0 ? parsedPages : [1];

        await onExecuteCopy({
          sourceProjectId: currentProject.id,
          sourcePageNumber: currentPage,
          sourceLayerIds: selectedLayerIds,
          targetProjectId,
          targetPageNumbers: targets,
          copyCalibrationIfMissing: copyCalibration,
          preserveTimestamps,
          newLayerPrefix:
            targetProjectId !== currentProject.id ? currentProject.name : `from P.${currentPage}`,
          alignment,
        });
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd]">
        <div className="flex items-center justify-between border-b border-[#475569]/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-[#2665fd]" />
            <h2 className="text-base font-semibold">{t('copyLayer.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#0b1326]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Direction Tabs */}
        <div className="grid grid-cols-2 gap-1.5 border-b border-[#475569]/60 p-3">
          <button
            type="button"
            onClick={() => setDirection('pull')}
            className={`h-9 rounded-[8px] border text-xs font-medium ${
              direction === 'pull'
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
            }`}
          >
            {t('copyLayer.modePull')}
          </button>
          <button
            type="button"
            onClick={() => setDirection('push')}
            className={`h-9 rounded-[8px] border text-xs font-medium ${
              direction === 'push'
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
            }`}
          >
            {t('copyLayer.modePush')}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {direction === 'pull' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <label className="text-xs text-[#93a3c8]">{t('copyLayer.sourceProject')}</label>
                <select
                  value={sourceProjectId}
                  onChange={(e) => {
                    setSourceProjectId(e.target.value);
                    setSourcePage(1);
                  }}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 text-xs text-[#dae2fd]"
                >
                  {allProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[#93a3c8]">{t('copyLayer.sourcePage')}</label>
                <select
                  value={sourcePage}
                  onChange={(e) => setSourcePage(Number(e.target.value))}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 text-xs text-[#dae2fd]"
                >
                  {Array.from({ length: sourceProjObj.pageCount }, (_, i) => i + 1).map((p) => (
                    <option key={p} value={p}>
                      P.{p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <label className="text-xs text-[#93a3c8]">{t('copyLayer.targetProject')}</label>
                <select
                  value={targetProjectId}
                  onChange={(e) => setTargetProjectId(e.target.value)}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 text-xs text-[#dae2fd]"
                >
                  {allProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[#93a3c8]">{t('copyLayer.targetPages')}</label>
                <input
                  type="text"
                  value={targetPageInput}
                  onChange={(e) => setTargetPageInput(e.target.value)}
                  placeholder="1,2"
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 text-xs text-[#dae2fd]"
                />
              </div>
            </div>
          )}

          {/* Layer Checklist */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
              {t('copyLayer.selectLayers')}
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-[8px] border border-[#475569] bg-[#0b1326] p-2">
              {sourceLayers.map((l) => (
                <label
                  key={l.id}
                  className="flex cursor-pointer items-center justify-between rounded-[8px] px-2 py-1.5 text-xs hover:bg-[#172442]"
                >
                  <span>{l.name}</span>
                  <input
                    type="checkbox"
                    checked={selectedLayerIds.includes(l.id)}
                    onChange={() => toggleLayerSelection(l.id)}
                    className="h-4 w-4 accent-[#2665fd]"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Options */}
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2 text-xs">
              <span>{t('copyLayer.copyCalibration')}</span>
              <input
                type="checkbox"
                checked={copyCalibration}
                onChange={(e) => setCopyCalibration(e.target.checked)}
                className="h-4 w-4 accent-[#2665fd]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2 text-xs">
              <span>{t('copyLayer.preserveTime')}</span>
              <input
                type="checkbox"
                checked={preserveTimestamps}
                onChange={(e) => setPreserveTimestamps(e.target.checked)}
                className="h-4 w-4 accent-[#2665fd]"
              />
            </label>
          </div>

          {/* Optional Sheet Alignment */}
          <div className="space-y-2 rounded-[8px] border border-[#475569] bg-[#0b1326] p-3">
            <div className="text-xs font-medium text-[#dae2fd]">
              {t('copyLayer.alignTitle')}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'exact', label: t('copyLayer.alignExact') },
                  { id: '1pt', label: t('copyLayer.align1Pt') },
                  { id: '2pt', label: t('copyLayer.align2Pt') },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAlignMode(m.id)}
                  className={`h-8 rounded-[8px] border text-[11px] font-medium ${
                    alignMode === m.id
                      ? 'border-[#2665fd] bg-[#2665fd] text-white'
                      : 'border-[#475569] bg-[#111c36] text-[#93a3c8]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {alignMode !== 'exact' && (
              <div className="space-y-2 pt-1 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={srcPointA.x}
                    onChange={(e) => setSrcPointA((p) => ({ ...p, x: e.target.value }))}
                    placeholder="Src A X (pt)"
                    className="h-8 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs"
                  />
                  <input
                    type="number"
                    value={srcPointA.y}
                    onChange={(e) => setSrcPointA((p) => ({ ...p, y: e.target.value }))}
                    placeholder="Src A Y (pt)"
                    className="h-8 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs"
                  />
                </div>
                {alignMode === '2pt' && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={srcPointB.x}
                        onChange={(e) => setSrcPointB((p) => ({ ...p, x: e.target.value }))}
                        placeholder="Src B X (pt)"
                        className="h-8 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs"
                      />
                      <input
                        type="number"
                        value={srcPointB.y}
                        onChange={(e) => setSrcPointB((p) => ({ ...p, y: e.target.value }))}
                        placeholder="Src B Y (pt)"
                        className="h-8 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-[#93a3c8]">
                      <input
                        type="checkbox"
                        checked={allowRotation}
                        onChange={(e) => setAllowRotation(e.target.checked)}
                        className="accent-[#2665fd]"
                      />
                      {t('copyLayer.allowRotation')}
                    </label>
                  </>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#93a3c8]">
                    {dstPoints.length > 0
                      ? t('copyLayer.pickedCount', { count: dstPoints.length })
                      : t('copyLayer.pickDstHint')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onStartCanvasAlignPick(alignMode, (pts) => setDstPoints(pts))
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-[8px] bg-[#2665fd] px-2.5 text-xs font-medium text-white"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {t('copyLayer.pickDstBtn')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#475569]/70 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-xs"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy || selectedLayerIds.length === 0}
            onClick={() => void handleApply()}
            className="h-9 rounded-[8px] bg-[#2665fd] px-4 text-xs font-medium text-white disabled:opacity-50"
          >
            {t('copyLayer.executeBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
