import { describe, it, expect } from 'vitest';
import { computeFitViewport, pdfToScreen, screenToPdf } from '../cadCoreBridge';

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
});
