import { describe, it, expect } from 'vitest';
import {
  annotationIntersectsRect,
  findAnnotationsInMarquee,
  findAnnotationsInRect,
  normalizeSelectionRect,
} from '../selectionGeometry';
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
    strokeWidthPt: 3,
    opacity: 1,
    createdAt: '2026-12-25T10:00:00.000Z',
    dateKey: '2026-12-25',
    period: 'AM',
    periodManuallySet: false,
    ...overrides,
  };
}

describe('selectionGeometry', () => {
  it('selects all annotations inside or crossing the marquee rectangle', () => {
    const insideStroke = makeAnn({
      id: 'inside',
      kind: 'stroke',
      points: [
        { x: 110, y: 110 },
        { x: 140, y: 140 },
      ],
    });
    const crossingLine = makeAnn({
      id: 'crossing',
      kind: 'arrow',
      points: [
        { x: 50, y: 130 },
        { x: 250, y: 130 },
      ],
    });
    const countInside = makeAnn({
      id: 'count-1',
      kind: 'count',
      points: [{ x: 160, y: 160 }],
    });
    const outsideStroke = makeAnn({
      id: 'outside',
      kind: 'stroke',
      points: [
        { x: 300, y: 300 },
        { x: 340, y: 340 },
      ],
    });

    const rect = normalizeSelectionRect({ x: 190, y: 190 }, { x: 100, y: 100 });
    const hits = findAnnotationsInRect(
      [insideStroke, crossingLine, countInside, outsideStroke],
      rect,
      1
    );

    expect(hits).toEqual(['inside', 'crossing', 'count-1']);
  });

  it('does not falsely select a huge enclosing rectangle when boxing only its interior', () => {
    const bigFrame = makeAnn({
      id: 'big-rect',
      kind: 'rect',
      points: [
        { x: 0, y: 0 },
        { x: 500, y: 500 },
      ],
    });
    const innerRect = normalizeSelectionRect({ x: 100, y: 100 }, { x: 200, y: 200 });

    expect(annotationIntersectsRect(bigFrame, innerRect, 1)).toBe(false);

    const edgeRect = normalizeSelectionRect({ x: -10, y: 50 }, { x: 20, y: 120 });
    expect(annotationIntersectsRect(bigFrame, edgeRect, 1)).toBe(true);
  });

  it('uses AutoCAD Window (L->R, enclosed only) vs Crossing (R->L, touching)', () => {
    const insideStroke = makeAnn({
      id: 'inside',
      kind: 'stroke',
      points: [
        { x: 120, y: 120 },
        { x: 160, y: 160 },
      ],
    });
    const crossingStroke = makeAnn({
      id: 'crossing',
      kind: 'stroke',
      points: [
        { x: 50, y: 140 },
        { x: 250, y: 140 },
      ],
    });
    const list = [insideStroke, crossingStroke];

    // Left-to-right (Window): only fully enclosed item is selected
    expect(
      findAnnotationsInMarquee(list, { x: 100, y: 100 }, { x: 200, y: 200 }, 1)
    ).toEqual(['inside']);

    // Right-to-left (Crossing): both enclosed and intersecting items are selected
    expect(
      findAnnotationsInMarquee(list, { x: 200, y: 200 }, { x: 100, y: 100 }, 1)
    ).toEqual(['inside', 'crossing']);
  });

  it('selects check marks of all 4 styles under Window and Crossing marquees', () => {
    const checkMark = makeAnn({
      id: 'cm-check',
      kind: 'checkmark',
      checkMarkStyle: 'check',
      points: [{ x: 150, y: 150 }],
    });
    const triMark = makeAnn({
      id: 'cm-tri',
      kind: 'checkmark',
      checkMarkStyle: 'triangle',
      points: [{ x: 260, y: 150 }],
    });
    const list = [checkMark, triMark];

    // Window enclosing cm-check only
    expect(
      findAnnotationsInMarquee(list, { x: 120, y: 120 }, { x: 180, y: 180 }, 1)
    ).toEqual(['cm-check']);

    // Crossing touching triMark's left edge near 260 - 11.7*0.78 ~ 251
    expect(
      findAnnotationsInMarquee(list, { x: 256, y: 170 }, { x: 120, y: 120 }, 1)
    ).toEqual(['cm-check', 'cm-tri']);
  });
});
