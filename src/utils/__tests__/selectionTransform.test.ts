import { describe, it, expect } from 'vitest';
import {
  getAnnotationBounds,
  getOrientedBoxHandlePositions,
  getSelectionOrientedBox,
  hitTestSelectionHandle,
  rotateAnnotationAround,
  scaleAnnotationFromPivot,
} from '../selectionTransform';
import type { AnnotationRecord } from '../../types/models';

function makeAnn(overrides: Partial<AnnotationRecord>): AnnotationRecord {
  return {
    id: 'a1',
    projectId: 'p1',
    pageNumber: 1,
    layerId: 'l1',
    kind: 'stroke',
    points: [],
    color: '#2665fd',
    strokeWidthPt: 2,
    opacity: 1,
    createdAt: '2026-12-28T10:00:00.000Z',
    dateKey: '2026-12-28',
    period: 'AM',
    periodManuallySet: false,
    ...overrides,
  };
}

describe('selectionTransform', () => {
  it('scales polyline strokes and text font sizes uniformly from pivot', () => {
    const line = makeAnn({
      kind: 'stroke',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
    });
    const scaledLine = scaleAnnotationFromPivot(line, { x: 100, y: 100 }, 2);
    expect(scaledLine.points[0]).toEqual({ x: 100, y: 100 });
    expect(scaledLine.points[1]).toEqual({ x: 300, y: 100 });

    const text = makeAnn({
      kind: 'text',
      points: [{ x: 100, y: 100 }],
      fontSizePt: 14,
      text: 'Note',
    });
    const scaledText = scaleAnnotationFromPivot(text, { x: 100, y: 100 }, 1.5);
    expect(scaledText.fontSizePt).toBeCloseTo(21, 4);
  });

  it('rotates strokes directly and stores rotationRad on rects while keeping AABB accurate', () => {
    const line = makeAnn({
      kind: 'stroke',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
    });
    const rotatedLine = rotateAnnotationAround(line, { x: 100, y: 100 }, Math.PI / 2);
    expect(rotatedLine.points[1].x).toBeCloseTo(100, 6);
    expect(rotatedLine.points[1].y).toBeCloseTo(200, 6);

    const rect = makeAnn({
      kind: 'rect',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 140 },
      ],
    });
    const rotatedRect = rotateAnnotationAround(rect, { x: 150, y: 120 }, Math.PI / 2);
    expect(rotatedRect.rotationRad).toBeCloseTo(Math.PI / 2, 6);
    // Center stays at (150, 120)
    expect(rotatedRect.points[0]).toEqual({ x: 100, y: 100 });
    // After 90-degree rotation, width(100) and height(40) swap in AABB (plus 2pt pad on each side)
    const bounds = getAnnotationBounds(rotatedRect, 1);
    expect(bounds.maxX - bounds.minX).toBeCloseTo(44, 4);
    expect(bounds.maxY - bounds.minY).toBeCloseTo(104, 4);
  });

  it('hit-tests corner scale and top rotate handles on selection box', () => {
    const rect = makeAnn({
      kind: 'rect',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 200 },
      ],
    });
    const box = getSelectionOrientedBox([rect], 1)!;
    const handles = getOrientedBoxHandlePositions(box, 1);
    expect(hitTestSelectionHandle(handles.rotate, box, 1)).toBe('rotate');
    expect(hitTestSelectionHandle(handles['scale-se'], box, 1)).toBe('scale-se');
    expect(hitTestSelectionHandle({ x: 150, y: 150 }, box, 1)).toBeNull();
  });

  it('scales and rotates single-point check marks using checkMarkScale and rotationRad', () => {
    const tri = makeAnn({
      kind: 'checkmark',
      checkMarkStyle: 'triangle',
      points: [{ x: 200, y: 200 }],
      checkMarkScale: 1,
    });
    const box = getSelectionOrientedBox([tri], 1)!;
    expect(box.center).toEqual({ x: 200, y: 200 });

    const scaled = scaleAnnotationFromPivot(tri, { x: 200, y: 200 }, 2);
    expect(scaled.checkMarkScale).toBe(2);

    const rotated = rotateAnnotationAround(tri, { x: 200, y: 200 }, Math.PI / 4);
    expect(rotated.rotationRad).toBeCloseTo(Math.PI / 4, 6);
    expect(rotated.points[0]).toEqual({ x: 200, y: 200 });
  });
});
