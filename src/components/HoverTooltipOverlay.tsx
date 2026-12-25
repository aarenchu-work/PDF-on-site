import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeTooltipCoordinates,
  isHoverPointerType,
  type ResolvedTooltipPlacement,
  type TooltipPlacement,
} from '../utils/tooltipPosition';

interface ActiveTooltip {
  target: HTMLElement;
  text: string;
  preferredPlacement: TooltipPlacement;
}

const INITIAL_SHOW_DELAY_MS = 140;
const WARM_WINDOW_MS = 350;

function parsePlacement(raw: string | undefined): TooltipPlacement {
  if (
    raw === 'top' ||
    raw === 'bottom' ||
    raw === 'left' ||
    raw === 'right' ||
    raw === 'auto'
  ) {
    return raw;
  }
  return 'auto';
}

function pointInRect(x: number, y: number, rect: DOMRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/**
 * Resolves the hovered [data-tooltip] element, including disabled buttons
 * whose pointer events are dispatched to their nearest enabled ancestor.
 */
function resolveTooltipTarget(event: PointerEvent): HTMLElement | null {
  const rawTarget = event.target;
  if (!(rawTarget instanceof Element)) return null;

  const direct = rawTarget.closest('[data-tooltip]');
  if (direct instanceof HTMLElement && direct.dataset.tooltip?.trim()) {
    return direct;
  }

  // Only scan immediate container descendants (never root/canvas) for disabled controls
  if (
    rawTarget.childElementCount > 0 &&
    rawTarget.tagName !== 'BODY' &&
    rawTarget.tagName !== 'HTML'
  ) {
    const disabledCandidates = rawTarget.querySelectorAll<HTMLElement>(
      '[disabled][data-tooltip]'
    );
    for (const candidate of disabledCandidates) {
      if (!candidate.dataset.tooltip?.trim()) continue;
      if (pointInRect(event.clientX, event.clientY, candidate.getBoundingClientRect())) {
        return candidate;
      }
    }
  }

  return null;
}

export function HoverTooltipOverlay() {
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const [coords, setCoords] = useState<{
    x: number;
    y: number;
    placement: ResolvedTooltipPlacement;
  } | null>(null);

  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<ActiveTooltip | null>(null);
  const pendingTargetRef = useRef<HTMLElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const lastHiddenAtRef = useRef<number>(0);
  const suppressedTargetRef = useRef<HTMLElement | null>(null);

  activeRef.current = active;

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      pendingTargetRef.current = null;
    };

    const hideTooltip = () => {
      clearTimer();
      if (activeRef.current) {
        lastHiddenAtRef.current = Date.now();
        setActive(null);
        setCoords(null);
      }
    };

    const activateTarget = (target: HTMLElement) => {
      const text = target.dataset.tooltip?.trim();
      if (!text || !target.isConnected) {
        hideTooltip();
        return;
      }
      setActive({
        target,
        text,
        preferredPlacement: parsePlacement(target.dataset.tooltipPlacement),
      });
    };

    const handlePointerHover = (e: PointerEvent) => {
      if (!isHoverPointerType(e.pointerType) || e.buttons !== 0) {
        hideTooltip();
        return;
      }

      const target = resolveTooltipTarget(e);
      if (!target) {
        suppressedTargetRef.current = null;
        hideTooltip();
        return;
      }

      if (suppressedTargetRef.current === target) {
        return;
      }
      suppressedTargetRef.current = null;

      const text = target.dataset.tooltip?.trim() ?? '';
      if (!text) {
        hideTooltip();
        return;
      }

      if (activeRef.current?.target === target) {
        if (activeRef.current.text !== text) {
          setActive({
            target,
            text,
            preferredPlacement: parsePlacement(target.dataset.tooltipPlacement),
          });
        }
        return;
      }

      if (pendingTargetRef.current === target) {
        return;
      }

      clearTimer();
      const isWarm =
        activeRef.current !== null ||
        Date.now() - lastHiddenAtRef.current < WARM_WINDOW_MS;

      if (isWarm) {
        activateTarget(target);
      } else {
        pendingTargetRef.current = target;
        showTimerRef.current = window.setTimeout(() => {
          showTimerRef.current = null;
          pendingTargetRef.current = null;
          activateTarget(target);
        }, INITIAL_SHOW_DELAY_MS);
      }
    };

    const handlePointerOut = (e: PointerEvent) => {
      const currentTarget = activeRef.current?.target ?? pendingTargetRef.current;
      if (!currentTarget) {
        if (e.relatedTarget === null) suppressedTargetRef.current = null;
        return;
      }

      // relatedTarget === null happens when Apple Pencil leaves hover range or cursor leaves viewport
      if (e.relatedTarget === null) {
        suppressedTargetRef.current = null;
        hideTooltip();
        return;
      }

      if (e.relatedTarget instanceof Node && currentTarget.contains(e.relatedTarget)) {
        return;
      }

      const nextTooltip =
        e.relatedTarget instanceof Element
          ? e.relatedTarget.closest('[data-tooltip]')
          : null;
      if (!nextTooltip) {
        suppressedTargetRef.current = null;
        hideTooltip();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = resolveTooltipTarget(e);
      if (target) {
        suppressedTargetRef.current = target;
      }
      hideTooltip();
    };

    const handleScrollOrKey = () => {
      hideTooltip();
    };

    document.addEventListener('pointerover', handlePointerHover, true);
    document.addEventListener('pointermove', handlePointerHover, true);
    document.addEventListener('pointerout', handlePointerOut, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointercancel', hideTooltip, true);
    window.addEventListener('scroll', handleScrollOrKey, true);
    window.addEventListener('wheel', handleScrollOrKey, { passive: true });
    window.addEventListener('keydown', handleScrollOrKey, true);
    window.addEventListener('blur', hideTooltip);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', handlePointerHover, true);
      document.removeEventListener('pointermove', handlePointerHover, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointercancel', hideTooltip, true);
      window.removeEventListener('scroll', handleScrollOrKey, true);
      window.removeEventListener('wheel', handleScrollOrKey);
      window.removeEventListener('keydown', handleScrollOrKey, true);
      window.removeEventListener('blur', hideTooltip);
    };
  }, []);

  // Guard against target unmounting while hovered (e.g. closing modal, deleting item)
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (!active.target.isConnected) {
        setActive(null);
        setCoords(null);
        return;
      }
      const latestText = active.target.dataset.tooltip?.trim() ?? '';
      if (!latestText) {
        setActive(null);
        setCoords(null);
      } else if (latestText !== active.text) {
        setActive((prev) => (prev ? { ...prev, text: latestText } : null));
      }
    }, 180);
    return () => window.clearInterval(id);
  }, [active]);

  useLayoutEffect(() => {
    if (!active || !tooltipRef.current) return;
    if (!active.target.isConnected) {
      setActive(null);
      setCoords(null);
      return;
    }

    const anchorRect = active.target.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();
    const next = computeTooltipCoordinates({
      anchorRect,
      tooltipSize: {
        width: tooltipRect.width || 120,
        height: tooltipRect.height || 28,
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      preferredPlacement: active.preferredPlacement,
    });
    setCoords(next);
  }, [active]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      className="liquid-glass-tooltip pointer-events-none fixed left-0 top-0 z-[9999] max-w-[260px] select-none rounded-xl px-2.5 py-1 text-center text-[11px] font-medium leading-snug tracking-tight transition-opacity duration-150"
      style={{
        transform: coords
          ? `translate3d(${coords.x}px, ${coords.y}px, 0)`
          : 'translate3d(-9999px, -9999px, 0)',
        opacity: coords ? 1 : 0,
      }}
    >
      {active.text}
    </div>,
    document.body
  );
}
