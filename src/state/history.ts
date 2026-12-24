import type { AnnotationRecord } from '../types/models';

export type HistoryCommand =
  | { type: 'add'; annotation: AnnotationRecord }
  | { type: 'delete'; annotation: AnnotationRecord }
  | { type: 'update'; before: AnnotationRecord; after: AnnotationRecord };

export function applyHistoryUndo(
  items: AnnotationRecord[],
  cmd: HistoryCommand
): AnnotationRecord[] {
  switch (cmd.type) {
    case 'add':
      return items.filter((item) => item.id !== cmd.annotation.id);
    case 'delete':
      return [...items, cmd.annotation].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    case 'update':
      return items.map((item) => (item.id === cmd.before.id ? cmd.before : item));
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
    case 'delete':
      return items.filter((item) => item.id !== cmd.annotation.id);
    case 'update':
      return items.map((item) => (item.id === cmd.after.id ? cmd.after : item));
  }
}
