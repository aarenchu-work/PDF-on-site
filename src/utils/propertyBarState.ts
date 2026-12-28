import type { AnnotationRecord } from '../types/models';

export interface PropertyBarResolvedState {
  isSelectionMode: boolean;
  selectedCount: number;
  /** Layer ID shared by all selected items (or activeLayerId when idle); null if mixed. */
  layerId: string | null;
  /** Lowercase hex color shared by all selected items (or strokeColor when idle); null if mixed. */
  color: string | null;
  /** Stroke width shared by all selected items (or strokeWidthPt when idle); null if mixed. */
  strokeWidthPt: number | null;
}

/**
 * Resolves the AutoCAD-style Property Bar values.
 * When annotations are selected, returns their common property or null when mixed (blank).
 * When nothing is selected, reflects the current active drawing properties.
 */
export function resolvePropertyBarState(params: {
  selectedAnnotations: AnnotationRecord[];
  activeLayerId: string;
  strokeColor: string;
  strokeWidthPt: number;
}): PropertyBarResolvedState {
  const { selectedAnnotations, activeLayerId, strokeColor, strokeWidthPt } = params;

  if (selectedAnnotations.length === 0) {
    return {
      isSelectionMode: false,
      selectedCount: 0,
      layerId: activeLayerId || null,
      color: strokeColor.toLowerCase(),
      strokeWidthPt,
    };
  }

  const layerIds = new Set(selectedAnnotations.map((a) => a.layerId));
  const colors = new Set(selectedAnnotations.map((a) => a.color.toLowerCase()));
  const widths = new Set(selectedAnnotations.map((a) => a.strokeWidthPt));

  return {
    isSelectionMode: true,
    selectedCount: selectedAnnotations.length,
    layerId: layerIds.size === 1 ? Array.from(layerIds)[0] : null,
    color: colors.size === 1 ? Array.from(colors)[0] : null,
    strokeWidthPt: widths.size === 1 ? Array.from(widths)[0] : null,
  };
}

export interface AnnotationUpdatePair {
  before: AnnotationRecord;
  after: AnnotationRecord;
}

export function buildAnnotationPropertyUpdatePairs(
  annotations: AnnotationRecord[],
  selectedIds: string[],
  patch: Partial<Pick<AnnotationRecord, 'layerId' | 'color' | 'strokeWidthPt'>>
): AnnotationUpdatePair[] {
  if (selectedIds.length === 0) return [];
  const idSet = new Set(selectedIds);
  const pairs: AnnotationUpdatePair[] = [];

  for (const ann of annotations) {
    if (!idSet.has(ann.id)) continue;
    const nextLayerId = patch.layerId ?? ann.layerId;
    const nextColor = patch.color ?? ann.color;
    const nextWidth = patch.strokeWidthPt ?? ann.strokeWidthPt;

    if (
      nextLayerId === ann.layerId &&
      nextColor.toLowerCase() === ann.color.toLowerCase() &&
      nextWidth === ann.strokeWidthPt
    ) {
      continue;
    }

    pairs.push({
      before: ann,
      after: {
        ...ann,
        layerId: nextLayerId,
        color: nextColor,
        strokeWidthPt: nextWidth,
      },
    });
  }

  return pairs;
}
