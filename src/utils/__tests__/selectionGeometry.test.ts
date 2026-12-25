import { describe, it, expect } from 'vitest';
import {
  annotationIntersectsRect,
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
});
