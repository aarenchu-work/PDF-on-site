import { useRef, useCallback } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import type { Vec2, ViewportState } from '../types/models';
import { screenToPdf } from '../wasm/cadCoreBridge';

interface ActiveTouch {
  x: number;
  y: number;
}

interface UseViewportGesturesOptions {
  viewport: ViewportState;
  fingerDrawMode: boolean;
  onViewportChange: (next: ViewportState) => void;
  onHoverPenMove?: (pdfPt: Vec2 | null, screenPt: Vec2 | null) => void;
}

export function useViewportGestures({
  viewport,
  fingerDrawMode,
  onViewportChange,
  onHoverPenMove,
}: UseViewportGesturesOptions) {
  const touchesRef = useRef<Map<number, ActiveTouch>>(new Map());
  const vpRef = useRef(viewport);
  vpRef.current = viewport;

  const getLocalPoint = useCallback((e: ReactPointerEvent<HTMLElement>): Vec2 => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'pen') {
        const pt = getLocalPoint(e);
        onHoverPenMove?.(screenToPdf(vpRef.current, pt), pt);
        return;
      }

      if (e.pointerType === 'touch' || e.pointerType === 'mouse') {
        const pt = getLocalPoint(e);
        touchesRef.current.set(e.pointerId, pt);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture errors on synthetic events
        }
      }
    },
    [getLocalPoint, onHoverPenMove]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const pt = getLocalPoint(e);

      if (e.pointerType === 'pen') {
        onHoverPenMove?.(screenToPdf(vpRef.current, pt), pt);
        return;
      }

      const prevTouches = touchesRef.current;
      if (!prevTouches.has(e.pointerId)) return;

      // In fingerDrawMode, single-finger touch draws rather than panning
      if (e.pointerType === 'touch' && fingerDrawMode && prevTouches.size === 1) {
        prevTouches.set(e.pointerId, pt);
        return;
      }

      if (prevTouches.size === 1) {
        const prev = prevTouches.get(e.pointerId)!;
        const dx = pt.x - prev.x;
        const dy = pt.y - prev.y;
        prevTouches.set(e.pointerId, pt);

        onViewportChange({
          ...vpRef.current,
          offset_x: vpRef.current.offset_x + dx,
          offset_y: vpRef.current.offset_y + dy,
        });
        return;
      }

      if (prevTouches.size >= 2) {
        const entries = Array.from(prevTouches.entries());
        const [id1, p1] = entries[0];
        const [id2, p2] = entries[1];

        const oldCenter = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
        const oldDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

        prevTouches.set(e.pointerId, pt);

        const np1 = id1 === e.pointerId ? pt : p1;
        const np2 = id2 === e.pointerId ? pt : p2;
        const newCenter = { x: (np1.x + np2.x) * 0.5, y: (np1.y + np2.y) * 0.5 };
        const newDist = Math.hypot(np2.x - np1.x, np2.y - np1.y);

        const vp = vpRef.current;
        const factor = oldDist > 4 ? newDist / oldDist : 1;
        const nextZoom = Math.min(Math.max(vp.zoom * factor, 0.08), 20);
        const appliedFactor = nextZoom / vp.zoom;

        const nextOffsetX = newCenter.x - (oldCenter.x - vp.offset_x) * appliedFactor;
        const nextOffsetY = newCenter.y - (oldCenter.y - vp.offset_y) * appliedFactor;

        onViewportChange({
          zoom: nextZoom,
          offset_x: nextOffsetX,
          offset_y: nextOffsetY,
        });
      }
    },
    [fingerDrawMode, getLocalPoint, onHoverPenMove, onViewportChange]
  );

  const handlePointerUpOrCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'pen') {
        if (e.type === 'pointerleave' || e.type === 'pointercancel') {
          onHoverPenMove?.(null, null);
        }
        return;
      }
      touchesRef.current.delete(e.pointerId);
    },
    [onHoverPenMove]
  );

  const handleWheel = useCallback(
    (e: ReactWheelEvent<HTMLElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;

      const vp = vpRef.current;
      const factor = Math.exp(-e.deltaY * 0.0018);
      const nextZoom = Math.min(Math.max(vp.zoom * factor, 0.08), 20);
      const applied = nextZoom / vp.zoom;

      onViewportChange({
        zoom: nextZoom,
        offset_x: anchorX - (anchorX - vp.offset_x) * applied,
        offset_y: anchorY - (anchorY - vp.offset_y) * applied,
      });
    },
    [onViewportChange]
  );

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUpOrCancel,
    handleWheel,
  };
}
