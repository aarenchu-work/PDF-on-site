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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ backgroundColor: 'var(--glass-modal-backdrop)' }}
    >
      <div className="liquid-glass-sheet flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[26px] text-[var(--on-surface)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--glass-divider)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold">{t('calibration.title')}</h2>
            <p className="text-xs text-[var(--on-surface-muted)]">{t('calibration.subtitle')}</p>
          </div>
          <button
            type="button"
            data-tooltip={t('common.close')}
            aria-label={t('common.close')}
            onClick={onClose}
            className="liquid-glass-btn flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="border-b border-[var(--glass-divider)] px-4 py-2.5">
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--glass-well-bg)] p-1">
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
                className={`h-8 rounded-xl px-2 text-xs font-medium ${
                  tab === item.id
                    ? 'liquid-glass-btn-active'
                    : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)] hover:text-[var(--on-surface)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Display Unit */}
          <div className="liquid-glass-card flex items-center justify-between rounded-2xl px-3.5 py-2.5">
            <span className="text-xs font-medium text-[var(--on-surface)]">
              {t('calibration.displayUnitLabel')}
            </span>
            <div className="flex gap-1">
              {UNITS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setDisplayUnit(u)}
                  className={`h-7 rounded-full px-2.5 text-xs font-medium ${
                    displayUnit === u
                      ? 'liquid-glass-btn-active'
                      : 'liquid-glass-btn text-[var(--on-surface-muted)]'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          {tab === 'preset' ? (
            <div className="liquid-glass-card space-y-3 rounded-2xl p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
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
                    className={`tabular-nums h-9 rounded-xl text-xs font-semibold ${
                      Number(customDenom) === d ? 'liquid-glass-btn-active' : 'liquid-glass-btn'
                    }`}
                  >
                    1:{d}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs text-[var(--on-surface-muted)]">1 :</span>
                <input
                  type="number"
                  min={1}
                  value={customDenom}
                  onChange={(e) => setCustomDenom(e.target.value)}
                  className="liquid-glass-input tabular-nums h-9 w-32 rounded-xl px-3 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="liquid-glass-card rounded-2xl p-3.5">
                <p className="text-xs text-[var(--on-surface-muted)]">
                  {tab === 'six-point'
                    ? t('calibration.sixPointHint')
                    : t('calibration.twoPointHint')}
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onStartPicking(tab, 0, displayUnit)}
                    className="liquid-glass-cta inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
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
                    className="liquid-glass-btn inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] text-[var(--on-surface-muted)]"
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
                    className={`liquid-glass-card rounded-2xl p-3.5 ${
                      isHighError ? 'border-[var(--error)]/60' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--on-surface)]">
                          {t('calibration.lineLabel', { index: idx + 1 })}
                        </span>
                        {pdfLen !== null ? (
                          <span className="tabular-nums rounded-full border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)] px-2 py-0.5 text-[10px] text-[var(--on-surface-muted)]">
                            {pdfLen.toFixed(1)} pt
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--on-surface-muted)]">
                            {t('calibration.notPickedYet')}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartPicking(tab, idx, lineUnits[idx])}
                        className="liquid-glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium"
                      >
                        <Crosshair className="h-3.5 w-3.5 text-[var(--accent-text)]" />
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
                        className="liquid-glass-input tabular-nums h-9 min-w-0 flex-1 rounded-xl px-3 text-sm"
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
                        className="liquid-glass-input h-9 rounded-xl px-2.5 text-xs"
                      >
                        {UNITS.map((u) => (
                          <option
                            key={u}
                            value={u}
                            style={{ backgroundColor: 'var(--glass-option-bg)' }}
                          >
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    {residual && (
                      <div
                        className={`tabular-nums mt-2 flex items-center justify-between text-[11px] ${
                          isHighError ? 'text-[var(--error)]' : 'text-[var(--on-surface-muted)]'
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
              className={`liquid-glass-card rounded-2xl p-3.5 ${
                'quality' in preview && preview.quality === 'warning'
                  ? 'border-[var(--warning)]/60'
                  : 'border-[var(--primary)]/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {'quality' in preview && preview.quality === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                  )}
                  <span className="tabular-nums text-sm font-semibold">
                    {t('calibration.calculatedRatio', {
                      ratio: preview.equivalentRatio.toFixed(2),
                    })}
                  </span>
                </div>
                {'maxDeviationPercent' in preview &&
                  preview.maxDeviationPercent !== undefined && (
                    <span
                      className={`tabular-nums text-xs font-medium ${
                        preview.quality === 'warning'
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--on-surface-muted)]'
                      }`}
                    >
                      ±{preview.maxDeviationPercent.toFixed(2)}%
                    </span>
                  )}
              </div>

              {'quality' in preview && preview.quality && (
                <p
                  className={`mt-1.5 text-xs ${
                    preview.quality === 'warning'
                      ? 'text-[var(--warning-text)]'
                      : 'text-[var(--on-surface-muted)]'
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
                  <p className="mt-1 text-[11px] text-[var(--warning-text)]">
                    {t('calibration.xySkewHint', {
                      pct: preview.xyAnisotropyPercent.toFixed(2),
                    })}
                  </p>
                )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-2xl border border-[var(--error)]/60 bg-[#fb7185]/15 px-3.5 py-2.5 text-xs text-[var(--error-text)]">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--glass-divider)] px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs text-[var(--on-surface)]">
            <span className="shrink-0 text-[var(--on-surface-muted)]">
              {t('calibration.applyPagesLabel')}
            </span>
            <input
              type="text"
              value={pagesInput}
              onChange={(e) => setPagesInput(e.target.value)}
              data-tooltip={t('calibration.applyPagesHint', { count: pageCount })}
              placeholder={pageCount > 1 ? `1-${pageCount}` : '1'}
              className="liquid-glass-input tabular-nums h-8 w-28 rounded-full px-3 text-xs font-medium"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="liquid-glass-btn h-9 rounded-full px-4 text-xs font-medium"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="liquid-glass-cta h-9 rounded-full px-5 text-xs font-semibold"
            >
              {t('calibration.applyButton')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
