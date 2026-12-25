import type { AnnotationRecord, Vec2 } from '../types/models';

export type HistoryCommand =
  | { type: 'add'; annotation: AnnotationRecord }
  | { type: 'batch_add'; annotations: AnnotationRecord[] }
  | { type: 'delete'; annotation: AnnotationRecord }
  | { type: 'batch_delete'; annotations: AnnotationRecord[] }
  | { type: 'update'; before: AnnotationRecord; after: AnnotationRecord }
  | { type: 'batch_update'; pairs: Array<{ before: AnnotationRecord; after: AnnotationRecord }> }
  | { type: 'replace'; removed: AnnotationRecord; added: AnnotationRecord[] };

/** Remove a single annotation cleanly; returns null if it was already deleted. */
export function applyWholeObjectErase(
  items: AnnotationRecord[],
  annotationId: string
): { next: AnnotationRecord[]; removed: AnnotationRecord } | null {
  const target = items.find((a) => a.id === annotationId);
  if (!target) return null;
  return {
    next: items.filter((a) => a.id !== annotationId),
    removed: target,
  };
}

/**
 * Replace an erased stroke with its surviving split segments.
 * Returns null if `removedId` is already absent so repeated rapid events cannot duplicate segments.
 */
export function applyPathEraseSplit(
  items: AnnotationRecord[],
  removedId: string,
  survivingPolylines: Vec2[][],
  createId: () => string = () => crypto.randomUUID()
): { next: AnnotationRecord[]; removed: AnnotationRecord; added: AnnotationRecord[] } | null {
  const target = items.find((a) => a.id === removedId);
  if (!target) return null;
  const added: AnnotationRecord[] = survivingPolylines
    .filter((pts) => pts.length >= 2)
    .map((pts) => ({
      ...target,
      id: createId(),
      points: pts,
    }));
  return {
    next: [...items.filter((a) => a.id !== removedId), ...added],
    removed: target,
    added,
  };
}

export function applyHistoryUndo(
  items: AnnotationRecord[],
  cmd: HistoryCommand
): AnnotationRecord[] {
  switch (cmd.type) {
    case 'add':
      return items.filter((item) => item.id !== cmd.annotation.id);
    case 'batch_add': {
      const ids = new Set(cmd.annotations.map((a) => a.id));
      return items.filter((item) => !ids.has(item.id));
    }
    case 'delete':
      return [...items, cmd.annotation].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    case 'batch_delete':
      return [...items, ...cmd.annotations].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    case 'update':
      return items.map((item) => (item.id === cmd.before.id ? cmd.before : item));
    case 'batch_update': {
      const beforeMap = new Map(cmd.pairs.map((p) => [p.before.id, p.before]));
      return items.map((item) => beforeMap.get(item.id) ?? item);
    }
    case 'replace': {
      const addedIds = new Set(cmd.added.map((a) => a.id));
      return [...items.filter((i) => !addedIds.has(i.id)), cmd.removed].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    }
  }
}

export function applyHistoryRedo(
  items: AnnotationRecord[],
  cmd: HistoryCommand
): AnnotationRecord[] {
  switch (cmd.type) {
    case 'add':
      return [...items, cmd.annotation].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    case 'batch_add':
      return [...items, ...cmd.annotations].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    case 'delete':
      return items.filter((item) => item.id !== cmd.annotation.id);
    case 'batch_delete': {
      const ids = new Set(cmd.annotations.map((a) => a.id));
      return items.filter((item) => !ids.has(item.id));
    }
    case 'update':
      return items.map((item) => (item.id === cmd.after.id ? cmd.after : item));
    case 'batch_update': {
      const afterMap = new Map(cmd.pairs.map((p) => [p.after.id, p.after]));
      return items.map((item) => afterMap.get(item.id) ?? item);
    }
    case 'replace':
      return [
        ...items.filter((item) => item.id !== cmd.removed.id),
        ...cmd.added,
      ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}
