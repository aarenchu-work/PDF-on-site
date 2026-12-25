import { describe, it, expect } from 'vitest';
import { computeFitViewport, pdfToScreen, screenToPdf, snapOrthoStep } from '../cadCoreBridge';

describe('cadCoreBridge fallback coordinate transforms', () => {
  it('computes centered fit viewport for landscape A3 blueprint', () => {
    const vp = computeFitViewport(1190, 842, 1000, 800, 20);
    expect(vp.zoom).toBeCloseTo(960 / 1190, 4);
    expect(vp.offset_x).toBeCloseTo(20, 4);
    expect(vp.offset_y).toBeGreaterThan(20);
  });

  it('roundtrips screen <-> pdf coordinates accurately', () => {
    const vp = { offset_x: 84, offset_y: -32, zoom: 1.75 };
    const pt = { x: 312.5, y: 490.25 };
    const screen = pdfToScreen(vp, pt);
    const back = screenToPdf(vp, screen);
    expect(back.x).toBeCloseTo(pt.x, 6);
    expect(back.y).toBeCloseTo(pt.y, 6);
  });

  it('snaps ortho step for 0, 15, and 45 degrees', () => {
    const anchor = { x: 100, y: 100 };
    const angle18 = (18 * Math.PI) / 180;
    const target = {
      x: anchor.x + 100 * Math.cos(angle18),
      y: anchor.y + 100 * Math.sin(angle18),
    };

    const off = snapOrthoStep(anchor, target, 0);
    expect(off).toEqual(target);

    const snapped15 = snapOrthoStep(anchor, target, 15);
    const deg15 = (Math.atan2(snapped15.y - anchor.y, snapped15.x - anchor.x) * 180) / Math.PI;
    expect(deg15).toBeCloseTo(15, 4);

    const snapped45 = snapOrthoStep(anchor, target, 45);
    const deg45 = (Math.atan2(snapped45.y - anchor.y, snapped45.x - anchor.x) * 180) / Math.PI;
    expect(deg45).toBeCloseTo(0, 4);
  });
});
