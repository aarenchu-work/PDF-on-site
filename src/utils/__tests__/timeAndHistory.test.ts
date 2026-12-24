import { describe, it, expect } from 'vitest';
import {
  createTimestampMeta,
  evaluateAnnotationTimeVisual,
  summarizeAnnotationTimes,
} from '../../utils/timeUtils';
import { applyHistoryRedo, applyHistoryUndo } from '../../state/history';
import { parsePageRangeInput } from '../../utils/pageRanges';
import type { AnnotationRecord, TimeHighlightFilter } from '../../types/models';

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
});
