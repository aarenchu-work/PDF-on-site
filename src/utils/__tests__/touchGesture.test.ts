import { describe, it, expect } from 'vitest';
import {
  computeTwoFingerPanZoom,
  shouldDeferTouchToolUntilUp,
} from '../touchGesture';

describe('touch gesture disambiguation & two-finger pan/zoom', () => {
  it('defers tap-only tools and pending measurement completion until pointerup', () => {
    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'count',
        calibrationPickActive: false,
        alignPickActive: false,
        hasPendingMeasureStart: false,
      })
    ).toBe(true);

    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'text',
        calibrationPickActive: false,
        alignPickActive: false,
        hasPendingMeasureStart: false,
      })
    ).toBe(true);

    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'measure',
        calibrationPickActive: false,
        alignPickActive: false,
        hasPendingMeasureStart: true,
      })
    ).toBe(false);

    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'measure',
        calibrationPickActive: false,
        alignPickActive: false,
        hasPendingMeasureStart: false,
      })
    ).toBe(false);

    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'pen',
        calibrationPickActive: false,
        alignPickActive: false,
        hasPendingMeasureStart: false,
      })
    ).toBe(false);

    expect(
      shouldDeferTouchToolUntilUp({
        activeTool: 'count',
        calibrationPickActive: true,
        alignPickActive: false,
        hasPendingMeasureStart: false,
      })
    ).toBe(false);
  });

  it('pans the viewport cleanly when two fingers move in parallel', () => {
    const startVp = { zoom: 1.5, offset_x: 100, offset_y: 200 };
    const nextVp = computeTwoFingerPanZoom(
      startVp,
      { x: 300, y: 400 },
      { x: 400, y: 400 },
      { x: 335, y: 380 },
      { x: 435, y: 380 }
    );

    expect(nextVp.zoom).toBeCloseTo(1.5, 6);
    expect(nextVp.offset_x).toBeCloseTo(135, 6);
    expect(nextVp.offset_y).toBeCloseTo(180, 6);
  });

  it('zooms around the midpoint when two fingers pinch without shifting center', () => {
    const startVp = { zoom: 1, offset_x: 0, offset_y: 0 };
    const nextVp = computeTwoFingerPanZoom(
      startVp,
      { x: 150, y: 200 },
      { x: 250, y: 200 },
      { x: 100, y: 200 },
      { x: 300, y: 200 }
    );

    expect(nextVp.zoom).toBeCloseTo(2, 6);
    expect(nextVp.offset_x).toBeCloseTo(-200, 6);
    expect(nextVp.offset_y).toBeCloseTo(-200, 6);
  });

  it('clamps zoom between 0.08 and 20', () => {
    const zoomedOut = computeTwoFingerPanZoom(
      { zoom: 0.1, offset_x: 0, offset_y: 0 },
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 80, y: 0 },
      { x: 120, y: 0 }
    );
    expect(zoomedOut.zoom).toBe(0.08);

    const zoomedIn = computeTwoFingerPanZoom(
      { zoom: 15, offset_x: 0, offset_y: 0 },
      { x: 90, y: 0 },
      { x: 110, y: 0 },
      { x: 0, y: 0 },
      { x: 200, y: 0 }
    );
    expect(zoomedIn.zoom).toBe(20);
  });
});
