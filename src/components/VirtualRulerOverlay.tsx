import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCw, Magnet } from 'lucide-react';
import type { CalibrationResult, ViewportState, VirtualRulerState } from '../types/models';

const MM_PER_PDF_PT = 25.4 / 72;

interface VirtualRulerOverlayProps {
  ruler: VirtualRulerState;
  viewport: ViewportState;
  lengthPx: number;
  halfWidthPx: number;
  calibration: CalibrationResult | null;
  activeSnapEdge: number; // -1, 0, +1
  onRotateDeltaDeg: (deltaDeg: number) => void;
  onSetExactDeg: (deg: number) => void;
  onDragRotateAngle: (nextAngleRad: number) => void;
  onToggleAngleSnap: () => void;
}

function niceTickStepMm(targetMmPerPx: number, minScreenStepPx = 56): number {
  const minMm = targetMmPerPx * minScreenStepPx;
  const exp = Math.floor(Math.log10(Math.max(minMm, 0.001)));
  const pow = 10 ** exp;
  const norm = minMm / pow;
  if (norm <= 1) return pow;
  if (norm <= 2) return 2 * pow;
  if (norm <= 5) return 5 * pow;
  return 10 * pow;
}

function formatTickLabel(mm: number, unit: string): string {
  if (unit === 'm') {
    const val = mm / 1000;
    return Number.isInteger(val) ? `${val}m` : `${val.toFixed(1)}m`;
  }
  if (unit === 'cm') {
    const val = mm / 10;
    return Number.isInteger(val) ? `${val}cm` : `${val.toFixed(1)}cm`;
  }
  if (unit === 'in') {
    const val = mm / 25.4;
    return `${val.toFixed(1)}"`;
  }
  if (unit === 'ft') {
    const val = mm / 304.8;
    return `${val.toFixed(1)}'`;
  }
  return mm >= 1000 ? `${(mm / 1000).toFixed(1)}m` : `${Math.round(mm)}`;
}

export function VirtualRulerOverlay({
  ruler,
  viewport,
  lengthPx,
  halfWidthPx,
  calibration,
  activeSnapEdge,
  onRotateDeltaDeg,
  onSetExactDeg,
  onDragRotateAngle,
  onToggleAngleSnap,
}: VirtualRulerOverlayProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rotateDragRef = useRef<{
    pointerId: number;
    startPointerAngle: number;
    startRulerAngle: number;
  } | null>(null);

  const [editingAngle, setEditingAngle] = useState(false);
  const [angleInput, setAngleInput] = useState('');

  if (!ruler.visible) return null;

  const centerScreenX = ruler.center.x * viewport.zoom + viewport.offset_x;
  const centerScreenY = ruler.center.y * viewport.zoom + viewport.offset_y;
  const deg = (ruler.angleRad * 180) / Math.PI;
  const displayDeg = ruler.snappedDeg !== null ? ruler.snappedDeg : deg;

  const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
  const displayUnit = calibration ? calibration.displayUnit : 'mm';
  const mmPerPx = mmPerPt / Math.max(viewport.zoom, 0.05);
  const majorStepMm = niceTickStepMm(mmPerPx, 64);
  const majorStepPx = majorStepMm / mmPerPx;
  const minorDivisions = 5;
  const minorStepPx = majorStepPx / minorDivisions;

  const halfLen = lengthPx * 0.5;
  const tickIndices: { offsetPx: number; isMajor: boolean; label?: string }[] = [];
  if (minorStepPx >= 4) {
    const maxMinorCount = Math.floor(halfLen / minorStepPx);
    for (let i = -maxMinorCount; i <= maxMinorCount; i++) {
      const isMajor = i % minorDivisions === 0;
      const offsetPx = i * minorStepPx;
      const mmVal = Math.abs(i / minorDivisions) * majorStepMm;
      tickIndices.push({
        offsetPx,
        isMajor,
        label: isMajor && i !== 0 ? formatTickLabel(mmVal, displayUnit) : undefined,
      });
    }
  }

  const getPointerAngleFromCenter = (clientX: number, clientY: number): number => {
    const parentRect = rootRef.current?.parentElement?.getBoundingClientRect();
    const localX = parentRect ? clientX - parentRect.left : clientX;
    const localY = parentRect ? clientY - parentRect.top : clientY;
    return Math.atan2(localY - centerScreenY, localX - centerScreenX);
  };

  const handleRotateHandlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    rotateDragRef.current = {
      pointerId: e.pointerId,
      startPointerAngle: getPointerAngleFromCenter(e.clientX, e.clientY),
      startRulerAngle: ruler.angleRad,
    };
  };

  const handleRotateHandlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!rotateDragRef.current || rotateDragRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const currentPointerAngle = getPointerAngleFromCenter(e.clientX, e.clientY);
    let delta = currentPointerAngle - rotateDragRef.current.startPointerAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    onDragRotateAngle(rotateDragRef.current.startRulerAngle + delta);
  };

  const handleRotateHandlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (rotateDragRef.current?.pointerId === e.pointerId) {
      e.stopPropagation();
      rotateDragRef.current = null;
    }
  };

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute left-0 top-0 z-10 select-none"
      style={{
        width: `${lengthPx}px`,
        height: `${halfWidthPx * 2}px`,
        transformOrigin: '50% 50%',
        transform: `translate3d(${centerScreenX - halfLen}px, ${centerScreenY - halfWidthPx}px, 0) rotate(${ruler.angleRad}rad)`,
      }}
    >
      {/* Left Rotation Handle */}
      <button
        type="button"
        data-tooltip={t('ruler.rotateHandleHint')}
        aria-label={t('ruler.rotateHandleHint')}
        onPointerDown={handleRotateHandlePointerDown}
        onPointerMove={handleRotateHandlePointerMove}
        onPointerUp={handleRotateHandlePointerUp}
        onPointerCancel={handleRotateHandlePointerUp}
        className="liquid-glass-capsule pointer-events-auto absolute -left-10 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-grab items-center justify-center rounded-full text-[var(--on-surface)] active:cursor-grabbing"
      >
        <RotateCw className="h-4 w-4 text-[var(--accent-text)]" />
      </button>

      {/* Right Rotation Handle */}
      <button
        type="button"
        data-tooltip={t('ruler.rotateHandleHint')}
        aria-label={t('ruler.rotateHandleHint')}
        onPointerDown={handleRotateHandlePointerDown}
        onPointerMove={handleRotateHandlePointerMove}
        onPointerUp={handleRotateHandlePointerUp}
        onPointerCancel={handleRotateHandlePointerUp}
        className="liquid-glass-capsule pointer-events-auto absolute -right-10 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-grab items-center justify-center rounded-full text-[var(--on-surface)] active:cursor-grabbing"
      >
        <RotateCw className="h-4 w-4 text-[var(--accent-text)]" />
      </button>

      {/* Translucent Liquid Glass ruler body */}
      <div
        className="relative h-full w-full overflow-hidden rounded-2xl border backdrop-blur-md"
        style={{
          backgroundColor: 'var(--glass-ruler-bg)',
          boxShadow: 'var(--glass-specular), var(--glass-shadow)',
          borderColor: activeSnapEdge !== 0 ? 'var(--primary)' : 'var(--glass-border)',
        }}
      >
        {/* Top Edge Highlight */}
        <div
          className="absolute left-0 top-0 h-[2px] w-full transition-colors"
          style={{
            backgroundColor: activeSnapEdge === -1 ? 'var(--primary)' : 'var(--glass-ruler-edge)',
          }}
        />
        {/* Bottom Edge Highlight */}
        <div
          className="absolute bottom-0 left-0 h-[2px] w-full transition-colors"
          style={{
            backgroundColor: activeSnapEdge === 1 ? 'var(--primary)' : 'var(--glass-ruler-edge)',
          }}
        />

        {/* Ticks along top and bottom edges */}
        {tickIndices.map((tick, idx) => {
          const left = halfLen + tick.offsetPx;
          const h = tick.isMajor ? 11 : 5;
          return (
            <div key={idx} className="absolute top-0 bottom-0" style={{ left: `${left}px` }}>
              <div
                className="w-px"
                style={{ height: `${h}px`, backgroundColor: 'var(--glass-ruler-tick)' }}
              />
              <div
                className="absolute bottom-0 w-px"
                style={{ height: `${h}px`, backgroundColor: 'var(--glass-ruler-tick)' }}
              />
              {tick.label && (
                <span className="tabular-nums absolute left-1 top-2.5 text-[9px] font-medium text-[var(--on-surface-muted)]">
                  {tick.label}
                </span>
              )}
            </div>
          );
        })}

        {/* Center Axis Controls */}
        <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-between px-2.5">
          <div
            className="pointer-events-auto flex items-center gap-1"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-tooltip={t('ruler.rotateMinusOne')}
              onClick={() => onRotateDeltaDeg(-1)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              -1°
            </button>
            <button
              type="button"
              data-tooltip={t('ruler.negFortyFiveDegTitle')}
              onClick={() => onSetExactDeg(-45)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              {t('ruler.negFortyFiveDeg')}
            </button>
            <button
              type="button"
              data-tooltip={t('ruler.zeroDegTitle')}
              onClick={() => onSetExactDeg(0)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              {t('ruler.zeroDeg')}
            </button>
          </div>

          <div
            className="liquid-glass-capsule pointer-events-auto flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold text-[var(--on-surface)]"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {editingAngle ? (
              <input
                type="number"
                step="0.5"
                autoFocus
                value={angleInput}
                onChange={(e) => setAngleInput(e.target.value)}
                onBlur={() => {
                  const parsed = Number(angleInput);
                  if (Number.isFinite(parsed)) onSetExactDeg(parsed);
                  setEditingAngle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = Number(angleInput);
                    if (Number.isFinite(parsed)) onSetExactDeg(parsed);
                    setEditingAngle(false);
                  } else if (e.key === 'Escape') {
                    setEditingAngle(false);
                  }
                }}
                className="liquid-glass-input tabular-nums h-5 w-14 rounded-full px-1 text-center text-xs"
              />
            ) : (
              <button
                type="button"
                data-tooltip={t('ruler.editAngleHint')}
                onClick={() => {
                  setAngleInput(displayDeg.toFixed(1));
                  setEditingAngle(true);
                }}
                className={`tabular-nums ${
                  ruler.snappedDeg !== null ? 'text-[var(--accent-text)]' : 'text-[var(--on-surface)]'
                }`}
              >
                {displayDeg.toFixed(1)}°
              </button>
            )}

            <button
              type="button"
              aria-pressed={ruler.angleSnapEnabled}
              data-tooltip={ruler.angleSnapEnabled ? t('ruler.snapOn') : t('ruler.snapOff')}
              onClick={onToggleAngleSnap}
              className={`inline-flex h-5 items-center gap-0.5 rounded-full border px-1.5 text-[10px] font-medium ${
                ruler.angleSnapEnabled
                  ? 'liquid-glass-btn-active'
                  : 'border-[var(--glass-btn-border)] text-[var(--on-surface-muted)]'
              }`}
            >
              <Magnet className="h-2.5 w-2.5" />
              {t('ruler.snapBadge')}
            </button>
          </div>

          <div
            className="pointer-events-auto flex items-center gap-1"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-tooltip={t('ruler.fortyFiveDegTitle')}
              onClick={() => onSetExactDeg(45)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              {t('ruler.fortyFiveDeg')}
            </button>
            <button
              type="button"
              data-tooltip={t('ruler.ninetyDegTitle')}
              onClick={() => onSetExactDeg(90)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              {t('ruler.ninetyDeg')}
            </button>
            <button
              type="button"
              data-tooltip={t('ruler.rotatePlusOne')}
              onClick={() => onRotateDeltaDeg(1)}
              className="liquid-glass-btn tabular-nums h-6 rounded-full px-2 text-[11px] font-medium"
            >
              +1°
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
