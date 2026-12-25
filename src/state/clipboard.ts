import type { AnnotationRecord } from '../types/models';

let clipboardItems: AnnotationRecord[] = [];

export function setAnnotationClipboard(items: AnnotationRecord[]) {
  clipboardItems = items.map((item) => ({
    ...item,
    points: item.points.map((p) => ({ ...p })),
  }));
}

export function getAnnotationClipboard(): AnnotationRecord[] {
  return clipboardItems;
}
