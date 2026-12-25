import { describe, expect, it } from 'vitest';
import {
  computeTooltipCoordinates,
  isHoverPointerType,
  pickDefaultPlacement,
} from '../tooltipPosition';

describe('tooltipPosition', () => {
  it('allows hover tooltips only for Apple Pencil (pen) and mouse, never finger touch', () => {
    expect(isHoverPointerType('pen')).toBe(true);
    expect(isHoverPointerType('mouse')).toBe(true);
    expect(isHoverPointerType('touch')).toBe(false);
    expect(isHoverPointerType('')).toBe(false);
  });

  it('auto-picks optimal placement based on toolbar dock location', () => {
    const viewport = { width: 1024, height: 768 };

    // Left vertical tool dock
    expect(
      pickDefaultPlacement(
        { left: 20, top: 140, right: 56, bottom: 176, width: 36, height: 36 },
        viewport
      )
    ).toBe('right');

    // Top floating header capsule
    expect(
      pickDefaultPlacement(
        { left: 320, top: 16, right: 352, bottom: 48, width: 32, height: 32 },
        viewport
      )
    ).toBe('bottom');

    // Right inspector drawer
    expect(
      pickDefaultPlacement(
        { left: 940, top: 200, right: 972, bottom: 232, width: 32, height: 32 },
        viewport
      )
    ).toBe('left');

    // Middle of workspace (e.g. virtual ruler controls)
    expect(
      pickDefaultPlacement(
        { left: 480, top: 380, right: 512, bottom: 412, width: 32, height: 32 },
        viewport
      )
    ).toBe('top');
  });

  it('flips placement when preferred side would overflow viewport and clamps within margins', () => {
    const viewport = { width: 400, height: 300 };

    // Too close to top edge -> flips from top to bottom
    const flippedBottom = computeTooltipCoordinates({
      anchorRect: { left: 180, top: 10, right: 212, bottom: 42, width: 32, height: 32 },
      tooltipSize: { width: 100, height: 28 },
      viewport,
      preferredPlacement: 'top',
    });
    expect(flippedBottom.placement).toBe('bottom');
    expect(flippedBottom.y).toBe(52); // 42 + 10 gap
    expect(flippedBottom.x).toBe(146); // centered around 196 - 50

    // Clamped inside right margin when anchor is near right edge
    const clampedRight = computeTooltipCoordinates({
      anchorRect: { left: 360, top: 20, right: 392, bottom: 52, width: 32, height: 32 },
      tooltipSize: { width: 140, height: 28 },
      viewport,
      preferredPlacement: 'bottom',
    });
    expect(clampedRight.x).toBe(252); // 400 - 140 - 8 margin
  });
});
