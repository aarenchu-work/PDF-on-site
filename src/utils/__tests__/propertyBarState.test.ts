import { describe, it, expect } from 'vitest';
import {
  buildAnnotationPropertyUpdatePairs,
  resolvePropertyBarState,
} from '../propertyBarState';
import type { AnnotationRecord } from '../../types/models';

function makeAnn(overrides: Partial<AnnotationRecord>): AnnotationRecord {
  return {
    id: 'a1',
    projectId: 'p1',
    pageNumber: 1,
    layerId: 'layer-a',
    kind: 'stroke',
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ],
    color: '#2665fd',
    strokeWidthPt: 3,
    opacity: 1,
    createdAt: '2026-12-28T10:00:00.000Z',
    dateKey: '2026-12-28',
    period: 'AM',
    periodManuallySet: false,
    ...overrides,
  };
}

describe('propertyBarState', () => {
  it('returns active drawing defaults when nothing is selected', () => {
    const res = resolvePropertyBarState({
      selectedAnnotations: [],
      activeLayerId: 'layer-a',
      strokeColor: '#EF4444',
      strokeWidthPt: 5,
    });
    expect(res).toEqual({
      isSelectionMode: false,
      selectedCount: 0,
      layerId: 'layer-a',
      color: '#ef4444',
      strokeWidthPt: 5,
    });
  });

  it('shows common properties when multiple selected items agree, and blanks (null) when they differ', () => {
    const item1 = makeAnn({
      id: 'a1',
      layerId: 'layer-a',
      color: '#2665fd',
      strokeWidthPt: 3,
    });
    const item2SameColorDiffWidthLayer = makeAnn({
      id: 'a2',
      layerId: 'layer-b',
      color: '#2665FD',
      strokeWidthPt: 8,
    });

    const mixedRes = resolvePropertyBarState({
      selectedAnnotations: [item1, item2SameColorDiffWidthLayer],
      activeLayerId: 'layer-c',
      strokeColor: '#22c55e',
      strokeWidthPt: 1.5,
    });
    expect(mixedRes).toEqual({
      isSelectionMode: true,
      selectedCount: 2,
      layerId: null,
      color: '#2665fd',
      strokeWidthPt: null,
    });

    const allMixed = resolvePropertyBarState({
      selectedAnnotations: [
        item1,
        makeAnn({
          id: 'a3',
          layerId: 'layer-b',
          color: '#ef4444',
          strokeWidthPt: 5,
        }),
      ],
      activeLayerId: 'layer-a',
      strokeColor: '#2665fd',
      strokeWidthPt: 3,
    });
    expect(allMixed).toEqual({
      isSelectionMode: true,
      selectedCount: 2,
      layerId: null,
      color: null,
      strokeWidthPt: null,
    });
  });

  it('builds batch property update pairs only for annotations whose patched property changes', () => {
    const list = [
      makeAnn({ id: 'a1', color: '#2665fd', strokeWidthPt: 3 }),
      makeAnn({ id: 'a2', color: '#ef4444', strokeWidthPt: 5 }),
      makeAnn({ id: 'a3', color: '#22c55e', strokeWidthPt: 8 }),
    ];

    const pairs = buildAnnotationPropertyUpdatePairs(list, ['a1', 'a2'], {
      color: '#ef4444',
    });
    expect(pairs).toHaveLength(1);
    expect(pairs[0].before.id).toBe('a1');
    expect(pairs[0].after.color).toBe('#ef4444');

    const widthPairs = buildAnnotationPropertyUpdatePairs(list, ['a1', 'a2'], {
      strokeWidthPt: 8,
    });
    expect(widthPairs).toHaveLength(2);
    expect(widthPairs.every((p) => p.after.strokeWidthPt === 8)).toBe(true);
  });
});
