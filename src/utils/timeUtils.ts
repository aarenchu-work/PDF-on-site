import type {
  AnnotationRecord,
  AnnotationTimestampMeta,
  TimeHighlightFilter,
  TimePeriod,
} from '../types/models';

export interface TimeBucketSummary {
  key: string;
  dateKey: string;
  period: TimePeriod | null;
  count: number;
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createTimestampMeta(
  periodOverride: 'auto' | TimePeriod = 'auto',
  now: Date = new Date()
): AnnotationTimestampMeta {
  const autoPeriod: TimePeriod = now.getHours() < 12 ? 'AM' : 'PM';
  return {
    createdAt: now.toISOString(),
    dateKey: formatLocalDateKey(now),
    period: periodOverride === 'auto' ? autoPeriod : periodOverride,
    periodManuallySet: periodOverride !== 'auto',
  };
}

export type TimeMatchVisual = 'normal' | 'highlighted' | 'dimmed' | 'hidden';

export function evaluateAnnotationTimeVisual(
  ann: Pick<AnnotationRecord, 'dateKey' | 'period'>,
  filter: TimeHighlightFilter
): TimeMatchVisual {
  if (!filter.selectedDateKey) return 'normal';

  const dateMatches = ann.dateKey === filter.selectedDateKey;
  const periodMatches =
    !filter.useAmPmPrecision ||
    filter.selectedPeriod === null ||
    ann.period === filter.selectedPeriod;

  if (dateMatches && periodMatches) {
    return 'highlighted';
  }

  return filter.mode === 'isolate' ? 'hidden' : 'dimmed';
}

export function summarizeAnnotationTimes(
  annotations: Pick<AnnotationRecord, 'dateKey' | 'period'>[],
  useAmPmPrecision: boolean
): TimeBucketSummary[] {
  const map = new Map<string, TimeBucketSummary>();

  for (const ann of annotations) {
    const period = useAmPmPrecision ? ann.period : null;
    const key = period ? `${ann.dateKey}:${period}` : ann.dateKey;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        key,
        dateKey: ann.dateKey,
        period,
        count: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const cmpDate = b.dateKey.localeCompare(a.dateKey);
    if (cmpDate !== 0) return cmpDate;
    if (a.period === b.period) return 0;
    return a.period === 'PM' ? -1 : 1;
  });
}
