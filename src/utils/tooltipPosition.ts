export type TooltipPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right';
export type ResolvedTooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SizeLike {
  width: number;
  height: number;
}

/**
 * Only pen (Apple Pencil hover) and mouse support true pointer hover.
 * Finger touch does not hover and can otherwise leave tooltips stuck after tap.
 */
export function isHoverPointerType(pointerType: string): boolean {
  return pointerType === 'pen' || pointerType === 'mouse';
}

export function pickDefaultPlacement(
  anchorRect: RectLike,
  viewport: SizeLike
): ResolvedTooltipPlacement {
  if (anchorRect.left < 100) return 'right';
  if (anchorRect.top < 80) return 'bottom';
  if (viewport.width - anchorRect.right < 120) return 'left';
  return 'top';
}

function getRawOrigin(
  placement: ResolvedTooltipPlacement,
  anchorRect: RectLike,
  tooltipSize: SizeLike,
  gap: number
): { x: number; y: number } {
  const centerX = anchorRect.left + anchorRect.width / 2;
  const centerY = anchorRect.top + anchorRect.height / 2;

  switch (placement) {
    case 'right':
      return {
        x: anchorRect.right + gap,
        y: centerY - tooltipSize.height / 2,
      };
    case 'left':
      return {
        x: anchorRect.left - gap - tooltipSize.width,
        y: centerY - tooltipSize.height / 2,
      };
    case 'bottom':
      return {
        x: centerX - tooltipSize.width / 2,
        y: anchorRect.bottom + gap,
      };
    case 'top':
    default:
      return {
        x: centerX - tooltipSize.width / 2,
        y: anchorRect.top - gap - tooltipSize.height,
      };
  }
}

function fitsOnSide(
  placement: ResolvedTooltipPlacement,
  origin: { x: number; y: number },
  tooltipSize: SizeLike,
  viewport: SizeLike,
  margin: number
): boolean {
  switch (placement) {
    case 'right':
      return origin.x + tooltipSize.width <= viewport.width - margin;
    case 'left':
      return origin.x >= margin;
    case 'bottom':
      return origin.y + tooltipSize.height <= viewport.height - margin;
    case 'top':
      return origin.y >= margin;
  }
}

function flipPlacement(placement: ResolvedTooltipPlacement): ResolvedTooltipPlacement {
  switch (placement) {
    case 'right':
      return 'left';
    case 'left':
      return 'right';
    case 'bottom':
      return 'top';
    case 'top':
      return 'bottom';
  }
}

export function computeTooltipCoordinates(params: {
  anchorRect: RectLike;
  tooltipSize: SizeLike;
  viewport: SizeLike;
  preferredPlacement?: TooltipPlacement;
  gap?: number;
  margin?: number;
}): { x: number; y: number; placement: ResolvedTooltipPlacement } {
  const {
    anchorRect,
    tooltipSize,
    viewport,
    preferredPlacement = 'auto',
    gap = 10,
    margin = 8,
  } = params;

  let placement: ResolvedTooltipPlacement =
    preferredPlacement === 'auto'
      ? pickDefaultPlacement(anchorRect, viewport)
      : preferredPlacement;

  let origin = getRawOrigin(placement, anchorRect, tooltipSize, gap);
  if (!fitsOnSide(placement, origin, tooltipSize, viewport, margin)) {
    const flipped = flipPlacement(placement);
    const flippedOrigin = getRawOrigin(flipped, anchorRect, tooltipSize, gap);
    if (fitsOnSide(flipped, flippedOrigin, tooltipSize, viewport, margin)) {
      placement = flipped;
      origin = flippedOrigin;
    }
  }

  const maxX = Math.max(margin, viewport.width - tooltipSize.width - margin);
  const maxY = Math.max(margin, viewport.height - tooltipSize.height - margin);

  return {
    x: Math.round(Math.min(Math.max(origin.x, margin), maxX)),
    y: Math.round(Math.min(Math.max(origin.y, margin), maxY)),
    placement,
  };
}
