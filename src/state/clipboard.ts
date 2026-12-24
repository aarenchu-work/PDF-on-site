import type { AnnotationRecord } from '../types/models';

let clipboardItem: AnnotationRecord | null = null;

export function setAnnotationClipboard(item: AnnotationRecord | null) {
  clipboardItem = item ? { ...item, points: item.points.map((p) => ({ ...p })) } : null;
}

export function getAnnotationClipboard(): AnnotationRecord | null {
  return clipboardItem;
}
