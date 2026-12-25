import { describe, it, expect } from 'vitest';
import {
  createTimestampMeta,
  evaluateAnnotationTimeVisual,
  summarizeAnnotationTimes,
} from '../../utils/timeUtils';
import {
  applyHistoryRedo,
  applyHistoryUndo,
  applyPathEraseSplit,
  applyWholeObjectErase,
} from '../../state/history';
import { findHitStroke } from '../../wasm/cadCoreBridge';
import { parsePageRangeInput } from '../../utils/pageRanges';
import { resolveOrPlanToolLayer } from '../../state/layerSelection';
import type { AnnotationRecord, LayerRecord, TimeHighlightFilter } from '../../types/models';

function makeAnn(overrides: Partial<AnnotationRecord>): AnnotationRecord {
  return {
    id: 'a1',
    projectId: 'p1',
    pageNumber: 1,
    layerId: 'l1',
    kind: 'stroke',
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ],
    color: '#2665fd',
    strokeWidthPt: 3,
    opacity: 1,
    createdAt: '2026-12-22T09:30:00.000Z',
    dateKey: '2026-12-22',
    period: 'AM',
    periodManuallySet: false,
    ...overrides,
  };
}

describe('time attribute & time highlight utilities', () => {
  it('assigns local dateKey and AM/PM automatically or manually', () => {
    const morning = createTimestampMeta('auto', new Date(2026, 11, 22, 9, 15));
    expect(morning.dateKey).toBe('2026-12-22');
    expect(morning.period).toBe('AM');
    expect(morning.periodManuallySet).toBe(false);

    const forcedPm = createTimestampMeta('PM', new Date(2026, 11, 22, 9, 15));
    expect(forcedPm.period).toBe('PM');
    expect(forcedPm.periodManuallySet).toBe(true);
  });

  it('highlights by day by default and respects AM/PM toggle & isolate mode', () => {
    const amToday = makeAnn({ id: '1', dateKey: '2026-12-22', period: 'AM' });
    const pmToday = makeAnn({ id: '2', dateKey: '2026-12-22', period: 'PM' });
    const yesterday = makeAnn({ id: '3', dateKey: '2026-12-21', period: 'PM' });

    const dayFilter: TimeHighlightFilter = {
      selectedDateKey: '2026-12-22',
      selectedPeriod: null,
      useAmPmPrecision: false,
      mode: 'highlight',
      newAnnotationPeriodOverride: 'auto',
    };

    expect(evaluateAnnotationTimeVisual(amToday, dayFilter)).toBe('highlighted');
    expect(evaluateAnnotationTimeVisual(pmToday, dayFilter)).toBe('highlighted');
    expect(evaluateAnnotationTimeVisual(yesterday, dayFilter)).toBe('dimmed');

    const amIsolateFilter: TimeHighlightFilter = {
      selectedDateKey: '2026-12-22',
      selectedPeriod: 'AM',
      useAmPmPrecision: true,
      mode: 'isolate',
      newAnnotationPeriodOverride: 'auto',
    };

    expect(evaluateAnnotationTimeVisual(amToday, amIsolateFilter)).toBe('highlighted');
    expect(evaluateAnnotationTimeVisual(pmToday, amIsolateFilter)).toBe('hidden');
    expect(evaluateAnnotationTimeVisual(yesterday, amIsolateFilter)).toBe('hidden');
  });

  it('summarizes time buckets by day or AM/PM', () => {
    const items = [
      makeAnn({ dateKey: '2026-12-22', period: 'AM' }),
      makeAnn({ dateKey: '2026-12-22', period: 'PM' }),
      makeAnn({ dateKey: '2026-12-21', period: 'PM' }),
    ];

    const byDay = summarizeAnnotationTimes(items, false);
    expect(byDay).toHaveLength(2);
    expect(byDay[0]).toMatchObject({ dateKey: '2026-12-22', period: null, count: 2 });

    const byAmPm = summarizeAnnotationTimes(items, true);
    expect(byAmPm).toHaveLength(3);
  });
});

describe('command history undo/redo', () => {
  it('reverts and reapplies add, update, and delete commands cleanly', () => {
    const a1 = makeAnn({ id: 'a1', period: 'AM' });
    const a1Updated = makeAnn({ id: 'a1', period: 'PM', periodManuallySet: true });

    let state: AnnotationRecord[] = [];
    state = applyHistoryRedo(state, { type: 'add', annotation: a1 });
    expect(state).toHaveLength(1);

    state = applyHistoryRedo(state, { type: 'update', before: a1, after: a1Updated });
    expect(state[0].period).toBe('PM');

    state = applyHistoryUndo(state, { type: 'update', before: a1, after: a1Updated });
    expect(state[0].period).toBe('AM');

    state = applyHistoryUndo(state, { type: 'add', annotation: a1 });
    expect(state).toHaveLength(0);
  });

  it('parses page range strings cleanly', () => {
    expect(parsePageRangeInput('1-4', 6)).toEqual([1, 2, 3, 4]);
    expect(parsePageRangeInput('1, 3, 5-8', 6)).toEqual([1, 3, 5, 6]);
    expect(parsePageRangeInput('all', 3)).toEqual([1, 2, 3]);
  });

  it('prevents duplicate segments on rapid path-eraser splits and allows whole-object erase on remaining parts', () => {
    const original = makeAnn({
      id: 'line-1',
      isStraightRulerLine: true,
      points: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
      ],
    });
    const splitParts = [
      [
        { x: 0, y: 0 },
        { x: 90, y: 0 },
      ],
      [
        { x: 110, y: 0 },
        { x: 200, y: 0 },
      ],
    ];

    let seq = 0;
    const firstSplit = applyPathEraseSplit([original], 'line-1', splitParts, () => `seg-${++seq}`);
    expect(firstSplit).not.toBeNull();
    expect(firstSplit!.added).toHaveLength(2);
    expect(firstSplit!.next).toHaveLength(2);

    // Rapid duplicate pointermove on the same removedId before React commits must be ignored
    const duplicateSplit = applyPathEraseSplit(
      firstSplit!.next,
      'line-1',
      splitParts,
      () => `seg-${++seq}`
    );
    expect(duplicateSplit).toBeNull();

    // Whole-object hit testing and erasing on both surviving segments must remove them cleanly
    const candidates = firstSplit!.next.map((a) => ({
      id: a.id,
      points: a.points,
      halfStrokePt: a.strokeWidthPt * 0.5,
    }));
    const leftHit = findHitStroke(candidates, { x: 40, y: 0 }, 10);
    expect(leftHit).toBe('seg-1');
    const afterLeftErase = applyWholeObjectErase(firstSplit!.next, leftHit!);
    expect(afterLeftErase).not.toBeNull();
    expect(afterLeftErase!.next.map((a) => a.id)).toEqual(['seg-2']);

    // Duplicate whole-object erase on already deleted ID is a no-op
    expect(applyWholeObjectErase(afterLeftErase!.next, leftHit!)).toBeNull();

    const rightHit = findHitStroke(
      afterLeftErase!.next.map((a) => ({
        id: a.id,
        points: a.points,
        halfStrokePt: a.strokeWidthPt * 0.5,
      })),
      { x: 160, y: 0 },
      10
    );
    expect(rightHit).toBe('seg-2');
    const afterRightErase = applyWholeObjectErase(afterLeftErase!.next, rightHit!);
    expect(afterRightErase!.next).toHaveLength(0);
  });

  it('creates dedicated layers for measurement/count and reuses existing layers containing them', () => {
    const baseLayer: LayerRecord = {
      id: 'layer-default',
      projectId: 'p1',
      name: '現場標註',
      scope: 'document',
      visible: true,
      locked: false,
      opacity: 1,
      order: 0,
      createdAt: '2026-12-22T09:00:00.000Z',
    };

    const createMeasure = resolveOrPlanToolLayer({
      toolKind: 'measurement',
      layers: [baseLayer],
      pageAnnotations: [],
      allProjectAnnotations: [],
      currentPage: 1,
      projectId: 'p1',
      lang: 'zh-TW',
      createId: () => 'layer-measure',
    });
    expect(createMeasure).toMatchObject({
      kind: 'create',
      layer: { id: 'layer-measure', name: '測量標註' },
    });

    const createCount = resolveOrPlanToolLayer({
      toolKind: 'count',
      layers: [baseLayer],
      pageAnnotations: [],
      allProjectAnnotations: [],
      currentPage: 1,
      projectId: 'p1',
      lang: 'zh-TW',
      createId: () => 'layer-count',
    });
    expect(createCount).toMatchObject({
      kind: 'create',
      layer: { id: 'layer-count', name: '點數統計' },
    });

    const customLayer: LayerRecord = { ...baseLayer, id: 'layer-elec', name: '機電點數', order: 1 };
    const existingCountAnn = makeAnn({ id: 'c1', layerId: 'layer-elec', kind: 'count' });
    const reuseByContent = resolveOrPlanToolLayer({
      toolKind: 'count',
      layers: [baseLayer, customLayer],
      pageAnnotations: [existingCountAnn],
      allProjectAnnotations: [existingCountAnn],
      currentPage: 1,
      projectId: 'p1',
      lang: 'zh-TW',
    });
    expect(reuseByContent).toEqual({ kind: 'existing', layerId: 'layer-elec' });

    if (createMeasure?.kind !== 'create') throw new Error('expected create');
    const reuseEmptyDedicated = resolveOrPlanToolLayer({
      toolKind: 'measurement',
      layers: [baseLayer, createMeasure.layer],
      pageAnnotations: [],
      allProjectAnnotations: [],
      currentPage: 1,
      projectId: 'p1',
      lang: 'zh-TW',
    });
    expect(reuseEmptyDedicated).toEqual({ kind: 'existing', layerId: 'layer-measure' });
  });
});
