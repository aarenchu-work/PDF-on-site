import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Crosshair, CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react';
import type {
  CalibrationResult,
  CalibrationSegment,
  LengthUnit,
  Vec2,
} from '../types/models';
import {
  solveMultiPointCalibration,
  solvePresetMmPerPt,
  solveTwoPointCalibration,
} from '../wasm/cadCoreBridge';
import { parsePageRangeInput } from '../utils/pageRanges';

const PRESET_DENOMINATORS = [10, 20, 25, 50, 100, 150, 200, 500];
const UNITS: LengthUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

export interface PickedCalibrationLine {
  start: Vec2;
  end: Vec2;
  realLength: number | null;
  unit: LengthUnit;
}

export interface CalibrationPickingSession {
  mode: 'six-point' | 'two-point';
  targetLineIndex: number; // 0..2
  segments: (PickedCalibrationLine | null)[];
  pendingStart: Vec2 | null;
  pendingEndForInput: Vec2 | null; // Set right after tapping 2nd point to show AutoCAD dynamic input
  defaultUnit: LengthUnit;
}

interface CalibrationModalProps {
  open: boolean;
  currentCalibration: CalibrationResult | null;
  pickingSession: CalibrationPickingSession | null;
  pageCount: number;
  onStartPicking: (
    mode: 'six-point' | 'two-point',
    lineIndex: number,
    defaultUnit: LengthUnit
  ) => void;
  onUpdateSegmentMeta: (index: number, realLength: number | null, unit: LengthUnit) => void;
  onResetPicking: () => void;
  onApplyCalibration: (result: CalibrationResult, targetPages: number[]) => void;
  onClose: () => void;
}

export function CalibrationModal({
  open,
  currentCalibration,
  pickingSession,
  pageCount,
  onStartPicking,
  onUpdateSegmentMeta,
  onResetPicking,
  onApplyCalibration,
  onClose,
}: CalibrationModalProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'six-point' | 'two-point' | 'preset'>(
    currentCalibration?.mode ?? 'six-point'
  );
  const [displayUnit, setDisplayUnit] = useState<LengthUnit>(
    currentCalibration?.displayUnit ?? 'mm'
  );
  const [presetDenom, setPresetDenom] = useState<number>(
    currentCalibration?.presetRatioDenominator ?? 100
  );
  const [customDenom, setCustomDenom] = useState<string>(
    String(currentCalibration?.presetRatioDenominator ?? 100)
  );
  const [lengths, setLengths] = useState<string[]>(['', '', '']);
  const [lineUnits, setLineUnits] = useState<LengthUnit[]>(['mm', 'mm', 'mm']);
  const [pagesInput, setPagesInput] = useState<string>(
    pageCount > 1 ? `1-${pageCount}` : '1'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPagesInput(pageCount > 1 ? `1-${pageCount}` : '1');
    }
  }, [open, pageCount]);

  // Sync local fields when CalibrationModal opens or pickingSession updates
  useEffect(() => {
    if (!open) return;
    if (pickingSession) {
      setTab(pickingSession.mode);
      setLengths(
        [0, 1, 2].map((i) => {
          const val = pickingSession.segments[i]?.realLength;
          return val !== null && val !== undefined && val > 0 ? String(val) : '';
        })
      );
      setLineUnits(
        [0, 1, 2].map(
          (i) => pickingSession.segments[i]?.unit ?? pickingSession.defaultUnit ?? displayUnit
        )
      );
    } else if (currentCalibration?.segments && currentCalibration.segments.length > 0) {
      setTab(currentCalibration.mode);
      setLengths(
        [0, 1, 2].map((i) => {
          const seg = currentCalibration.segments?.[i];
          return seg ? String(seg.realLength) : '';
        })
      );
      setLineUnits(
        [0, 1, 2].map((i) => currentCalibration.segments?.[i]?.unit ?? currentCalibration.displayUnit)
      );
    }
  }, [open, pickingSession, currentCalibration, displayUnit]);

  if (!open) return null;

  const pickedSegments = pickingSession?.segments ?? [null, null, null];

  const computePreview = () => {
    try {
      if (tab === 'preset') {
        const denom = Number(customDenom) || presetDenom;
        if (denom <= 0) return null;
        return {
          mode: 'preset' as const,
          mmPerPdfPoint: solvePresetMmPerPt(denom),
          equivalentRatio: denom,
          presetRatioDenominator: denom,
        };
      }

      const requiredCount = tab === 'six-point' ? 3 : 1;
      const segInputs: CalibrationSegment[] = [];
      for (let i = 0; i < requiredCount; i++) {
        const coords = pickedSegments[i] ?? currentCalibration?.segments?.[i] ?? null;
        const val = Number(lengths[i]);
        if (!coords || !Number.isFinite(val) || val <= 0) return null;
        segInputs.push({
          start: coords.start,
          end: coords.end,
          realLength: val,
          unit: lineUnits[i],
        });
      }

      const solved =
        tab === 'six-point'
          ? solveMultiPointCalibration(segInputs)
          : solveTwoPointCalibration(segInputs[0]);

      return {
        mode: tab,
        ...solved,
        residuals: solved.segments,
        segments: segInputs,
      };
    } catch {
      return null;
    }
  };

  const preview = computePreview();

  const handleConfirm = () => {
    setErrorMsg(null);
    if (!preview) {
      setErrorMsg(t('calibration.incompleteError'));
      return;
    }
    const result: CalibrationResult = {
      mode: preview.mode,
      mmPerPdfPoint: preview.mmPerPdfPoint,
      equivalentRatio: preview.equivalentRatio,
      displayUnit,
      maxDeviationPercent:
        'maxDeviationPercent' in preview ? preview.maxDeviationPercent : undefined,
      rmsDeviationPercent:
        'rmsDeviationPercent' in preview ? preview.rmsDeviationPercent : undefined,
      xyAnisotropyPercent:
        'xyAnisotropyPercent' in preview ? preview.xyAnisotropyPercent : undefined,
      quality: 'quality' in preview ? preview.quality : undefined,
      presetRatioDenominator:
        'presetRatioDenominator' in preview ? preview.presetRatioDenominator : undefined,
      segments: 'segments' in preview ? preview.segments : undefined,
      updatedAt: new Date().toISOString(),
    };
    const targetPages = parsePageRangeInput(pagesInput, pageCount);
    if (targetPages.length === 0) {
      setErrorMsg(t('calibration.applyPagesInvalid', { count: pageCount }));
      return;
    }
    onApplyCalibration(result, targetPages);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#475569]/70 px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">{t('calibration.title')}</h2>
            <p className="text-xs text-[#93a3c8]">{t('calibration.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#0b1326] text-[#dae2fd]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-[#475569]/60 p-3">
          {(
            [
              { id: 'six-point', label: t('calibration.modeSixPoint') },
              { id: 'two-point', label: t('calibration.modeTwoPoint') },
              { id: 'preset', label: t('calibration.modePreset') },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrorMsg(null);
              }}
              className={`h-9 rounded-[8px] border px-2 text-xs font-medium ${
                tab === item.id
                  ? 'border-[#2665fd] bg-[#2665fd] text-white'
                  : 'border-[#475569] bg-[#0b1326] text-[#dae2fd] hover:bg-[#172442]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Display Unit */}
          <div className="flex items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2.5">
            <span className="text-xs font-medium text-[#dae2fd]">
              {t('calibration.displayUnitLabel')}
            </span>
            <div className="flex gap-1">
              {UNITS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setDisplayUnit(u)}
                  className={`h-7 rounded-[8px] border px-2 text-xs font-medium ${
                    displayUnit === u
                      ? 'border-[#2665fd] bg-[#2665fd] text-white'
                      : 'border-[#475569] bg-[#111c36] text-[#93a3c8]'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          {tab === 'preset' ? (
            <div className="space-y-3 rounded-[8px] border border-[#475569] bg-[#0b1326] p-3">
              <div className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
                {t('calibration.presetGridLabel')}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PRESET_DENOMINATORS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setPresetDenom(d);
                      setCustomDenom(String(d));
                    }}
                    className={`h-9 rounded-[8px] border text-xs font-semibold ${
                      Number(customDenom) === d
                        ? 'border-[#2665fd] bg-[#2665fd] text-white'
                        : 'border-[#475569] bg-[#111c36] text-[#dae2fd]'
                    }`}
                  >
                    1:{d}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs text-[#93a3c8]">1 :</span>
                <input
                  type="number"
                  min={1}
                  value={customDenom}
                  onChange={(e) => setCustomDenom(e.target.value)}
                  className="h-9 w-32 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-sm text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Primary Action: Launch AutoCAD-style interactive picking */}
              <div className="rounded-[8px] border border-[#2665fd]/70 bg-[#0b1326] p-3">
                <p className="text-xs text-[#93a3c8]">
                  {tab === 'six-point'
                    ? t('calibration.sixPointHint')
                    : t('calibration.twoPointHint')}
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onStartPicking(tab, 0, displayUnit)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[#2665fd] px-3.5 text-xs font-medium text-white"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {t('calibration.startPickingBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetPicking();
                      setLengths(['', '', '']);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-[11px] text-[#93a3c8] hover:text-[#dae2fd]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('calibration.resetPoints')}
                  </button>
                </div>
              </div>

              {Array.from({ length: tab === 'six-point' ? 3 : 1 }, (_, idx) => {
                const seg = pickedSegments[idx] ?? currentCalibration?.segments?.[idx] ?? null;
                const pdfLen = seg
                  ? Math.hypot(seg.end.x - seg.start.x, seg.end.y - seg.start.y)
                  : null;
                const residual =
                  preview && 'residuals' in preview && preview.residuals
                    ? preview.residuals[idx]
                    : undefined;
                const isHighError =
                  residual !== undefined && residual.deviationPercent > 2.5;

                return (
                  <div
                    key={idx}
                    className={`rounded-[8px] border bg-[#0b1326] p-3 ${
                      isHighError ? 'border-[#ffb4ab]' : 'border-[#475569]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#dae2fd]">
                          {t('calibration.lineLabel', { index: idx + 1 })}
                        </span>
                        {pdfLen !== null ? (
                          <span className="rounded-[8px] border border-[#475569] px-1.5 py-0.5 text-[10px] text-[#93a3c8]">
                            {pdfLen.toFixed(1)} pt
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#93a3c8]">
                            {t('calibration.notPickedYet')}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartPicking(tab, idx, lineUnits[idx])}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-xs font-medium text-[#dae2fd] hover:border-[#2665fd]"
                      >
                        <Crosshair className="h-3.5 w-3.5 text-[#2665fd]" />
                        {seg
                          ? t('calibration.repickLine')
                          : t('calibration.pickLine')}
                      </button>
                    </div>

                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min={0.001}
                        value={lengths[idx]}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setLengths((prev) =>
                            prev.map((v, i) => (i === idx ? raw : v))
                          );
                          const parsed = Number(raw);
                          onUpdateSegmentMeta(
                            idx,
                            Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                            lineUnits[idx]
                          );
                        }}
                        placeholder="3000"
                        className="h-9 min-w-0 flex-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2.5 text-sm text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                      />
                      <select
                        value={lineUnits[idx]}
                        onChange={(e) => {
                          const nextU = e.target.value as LengthUnit;
                          setLineUnits((prev) =>
                            prev.map((u, i) => (i === idx ? nextU : u))
                          );
                          const parsed = Number(lengths[idx]);
                          onUpdateSegmentMeta(
                            idx,
                            Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                            nextU
                          );
                        }}
                        className="h-9 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 text-xs text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    {residual && (
                      <div
                        className={`mt-2 flex items-center justify-between text-[11px] ${
                          isHighError ? 'text-[#ffb4ab]' : 'text-[#93a3c8]'
                        }`}
                      >
                        <span>
                          {t('calibration.lineFitted', {
                            ratio: (residual.individualMmPerPt / (25.4 / 72)).toFixed(1),
                          })}
                        </span>
                        <span>
                          {t('calibration.lineDev', {
                            dev: residual.deviationPercent.toFixed(2),
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Live Calculation Summary */}
          {preview && (
            <div
              className={`rounded-[8px] border bg-[#0b1326] p-3 ${
                'quality' in preview && preview.quality === 'warning'
                  ? 'border-[#ffb4ab]'
                  : 'border-[#2665fd]'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {'quality' in preview && preview.quality === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-[#ffb4ab]" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-[#2665fd]" />
                  )}
                  <span className="text-sm font-semibold">
                    {t('calibration.calculatedRatio', {
                      ratio: preview.equivalentRatio.toFixed(2),
                    })}
                  </span>
                </div>
                {'maxDeviationPercent' in preview &&
                  preview.maxDeviationPercent !== undefined && (
                    <span
                      className={`text-xs font-medium ${
                        preview.quality === 'warning' ? 'text-[#ffb4ab]' : 'text-[#93a3c8]'
                      }`}
                    >
                      ±{preview.maxDeviationPercent.toFixed(2)}%
                    </span>
                  )}
              </div>

              {'quality' in preview && preview.quality && (
                <p
                  className={`mt-1.5 text-xs ${
                    preview.quality === 'warning' ? 'text-[#ffb4ab]' : 'text-[#93a3c8]'
                  }`}
                >
                  {preview.quality === 'excellent'
                    ? t('calibration.qualityExcellent')
                    : preview.quality === 'acceptable'
                      ? t('calibration.qualityAcceptable')
                      : t('calibration.qualityWarning')}
                </p>
              )}

              {'xyAnisotropyPercent' in preview &&
                preview.xyAnisotropyPercent !== undefined &&
                preview.xyAnisotropyPercent > 1.0 && (
                  <p className="mt-1 text-[11px] text-[#ffb4ab]">
                    {t('calibration.xySkewHint', {
                      pct: preview.xyAnisotropyPercent.toFixed(2),
                    })}
                  </p>
                )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[8px] border border-[#ffb4ab] bg-[#ffb4ab]/10 px-3 py-2 text-xs text-[#ffb4ab]">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#475569]/70 px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-[#dae2fd]">
            <span className="shrink-0 text-[#93a3c8]">
              {t('calibration.applyPagesLabel')}
            </span>
            <input
              type="text"
              value={pagesInput}
              onChange={(e) => setPagesInput(e.target.value)}
              title={t('calibration.applyPagesHint', { count: pageCount })}
              placeholder={pageCount > 1 ? `1-${pageCount}` : '1'}
              className="h-8 w-28 rounded-[8px] border border-[#475569] bg-[#0b1326] px-2 text-xs font-medium text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-[8px] border border-[#475569] bg-[#0b1326] px-3.5 text-xs font-medium text-[#dae2fd]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="h-9 rounded-[8px] bg-[#2665fd] px-4 text-xs font-medium text-white"
            >
              {t('calibration.applyButton')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
