import { describe, it, expect } from 'vitest';
import { recognizePenShape } from '../shapeRecognition';
import type { Vec2 } from '../../types/models';

function sampleLine(a: Vec2, b: Vec2, steps = 20, jitter = 0): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wobble = i === 0 || i === steps ? 0 : Math.sin(i * 1.7) * jitter;
    pts.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t + wobble,
    });
  }
  return pts;
}

function sampleCircle(cx: number, cy: number, r: number, steps = 48): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const wobble = 1 + Math.sin(theta * 3) * 0.03;
    pts.push({
      x: cx + r * wobble * Math.cos(theta),
      y: cy + r * wobble * Math.sin(theta),
    });
  }
  return pts;
}

function sampleRect(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  const c0 = { x: x0, y: y0 };
  const c1 = { x: x1, y: y0 };
  const c2 = { x: x1, y: y1 };
  const c3 = { x: x0, y: y1 };
  return [
    ...sampleLine(c0, c1, 10, 0.8),
    ...sampleLine(c1, c2, 10, 0.8).slice(1),
    ...sampleLine(c2, c3, 10, 0.8).slice(1),
    ...sampleLine(c3, c0, 10, 0.8).slice(1),
  ];
}

describe('recognizePenShape', () => {
  it('recognizes a hand-drawn straight line and respects orthoSnapDeg', () => {
    const linePts = sampleLine({ x: 100, y: 100 }, { x: 240, y: 104 }, 20, 1.5);
    const cardinal = recognizePenShape(linePts, 1, 0);
    expect(cardinal).not.toBeNull();
    expect(cardinal?.kind).toBe('stroke');
    expect(cardinal?.isStraightRulerLine).toBe(true);
    expect(cardinal?.points[1].y).toBeCloseTo(100, 4);

    const diagPts = sampleLine({ x: 100, y: 100 }, { x: 200, y: 132 }, 20, 1);
    const snapped15 = recognizePenShape(diagPts, 1, 15);
    expect(snapped15?.kind).toBe('stroke');
    const angleDeg =
      (Math.atan2(
        snapped15!.points[1].y - snapped15!.points[0].y,
        snapped15!.points[1].x - snapped15!.points[0].x
      ) *
        180) /
      Math.PI;
    expect(angleDeg).toBeCloseTo(15, 4);
  });

  it('recognizes a circle and an ellipse', () => {
    const circlePts = sampleCircle(250, 250, 60);
    const circle = recognizePenShape(circlePts, 1, 0);
    expect(circle?.kind).toBe('ellipse');
    const w = Math.abs(circle!.points[1].x - circle!.points[0].x);
    const h = Math.abs(circle!.points[1].y - circle!.points[0].y);
    expect(w).toBeCloseTo(h, 4);

    const ellipsePts = circlePts.map((p) => ({
      x: 250 + (p.x - 250) * 1.8,
      y: p.y,
    }));
    const ellipse = recognizePenShape(ellipsePts, 1, 0);
    expect(ellipse?.kind).toBe('ellipse');
    const ew = Math.abs(ellipse!.points[1].x - ellipse!.points[0].x);
    const eh = Math.abs(ellipse!.points[1].y - ellipse!.points[0].y);
    expect(ew).toBeGreaterThan(eh * 1.5);
  });

  it('recognizes an axis-aligned rectangle and a triangle', () => {
    const rectPts = sampleRect(50, 60, 210, 160);
    const rect = recognizePenShape(rectPts, 1, 0);
    expect(rect?.kind).toBe('rect');

    const triPts = [
      ...sampleLine({ x: 100, y: 200 }, { x: 200, y: 200 }, 10, 0.8),
      ...sampleLine({ x: 200, y: 200 }, { x: 150, y: 110 }, 10, 0.8).slice(1),
      ...sampleLine({ x: 150, y: 110 }, { x: 100, y: 200 }, 10, 0.8).slice(1),
    ];
    const tri = recognizePenShape(triPts, 1, 0);
    expect(tri?.kind).toBe('stroke');
    expect(tri?.points).toHaveLength(4);
  });

  it('returns null for tiny handwriting or open L-shapes', () => {
    const tinyCircle = sampleCircle(50, 50, 6);
    expect(recognizePenShape(tinyCircle, 1, 0)).toBeNull();

    const lShape = [
      ...sampleLine({ x: 100, y: 100 }, { x: 100, y: 180 }, 10),
      ...sampleLine({ x: 100, y: 180 }, { x: 170, y: 180 }, 10).slice(1),
    ];
    expect(recognizePenShape(lShape, 1, 0)).toBeNull();
  });

  it('snaps straight line endpoints onto nearby existing lines and shapes', () => {
    const existingRect = {
      id: 'rect-1',
      projectId: 'p1',
      pageNumber: 1,
      layerId: 'l1',
      kind: 'rect' as const,
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 200 },
      ],
      color: '#2665fd',
      strokeWidthPt: 3,
      opacity: 1,
      createdAt: '2026-12-25T10:00:00.000Z',
      dateKey: '2026-12-25',
      period: 'AM' as const,
      periodManuallySet: false,
    };
    const existingLine = {
      ...existingRect,
      id: 'line-1',
      kind: 'stroke' as const,
      points: [
        { x: 300, y: 100 },
        { x: 300, y: 220 },
      ],
    };

    // Draw a line starting near rect's top-right corner (220, 112 -> ~19.7px away)
    // and ending near line-1's edge (284, 155 -> 16px away)
    const handLine = sampleLine({ x: 220, y: 112 }, { x: 284, y: 155 }, 20, 0.8);
    const recognized = recognizePenShape(handLine, 1, 0, [existingRect, existingLine]);

    expect(recognized?.kind).toBe('stroke');
    expect(recognized?.isStraightRulerLine).toBe(true);
    expect(recognized?.points[0]).toEqual({ x: 200, y: 100 });
    expect(recognized?.points[1].x).toBeCloseTo(300, 4);
    expect(recognized?.points[1].y).toBeCloseTo(155, 4);
  });
});
