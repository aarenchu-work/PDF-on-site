import type { AnnotationRecord, Language, LayerRecord } from '../types/models';

const MEASURE_LAYER_NAMES = ['測量標註', 'Measurements'];
const COUNT_LAYER_NAMES = ['點數統計', 'Count Markers'];

export type ToolLayerResolution =
  | { kind: 'existing'; layerId: string }
  | { kind: 'create'; layer: LayerRecord };

/**
 * Resolves the target layer when enabling Measurement (permanent) or Count tools.
 * Reuses an existing layer that already stores annotations of that kind, otherwise
 * reuses an existing dedicated layer or creates a new one instead of defaulting to 現場標注.
 */
export function resolveOrPlanToolLayer(params: {
  toolKind: 'measurement' | 'count';
  layers: LayerRecord[];
  pageAnnotations: AnnotationRecord[];
  allProjectAnnotations: AnnotationRecord[];
  currentPage: number;
  projectId: string;
  lang: Language;
  createId?: () => string;
}): ToolLayerResolution | null {
  const {
    toolKind,
    layers,
    pageAnnotations,
    allProjectAnnotations,
    currentPage,
    projectId,
    lang,
    createId = () => crypto.randomUUID(),
  } = params;

  const scopedLayers = layers.filter(
    (l) => l.scope === 'document' || l.scope === currentPage
  );
  if (scopedLayers.length === 0) return null;

  const pickPreferred = (candidates: LayerRecord[]): LayerRecord | undefined =>
    candidates.find((l) => l.visible && !l.locked) ?? candidates[0];

  // 1. Prefer a scoped layer that already contains annotations of this kind on the current page
  const pageLayerIds = new Set(
    pageAnnotations.filter((a) => a.kind === toolKind).map((a) => a.layerId)
  );
  const pageMatched = scopedLayers.filter((l) => pageLayerIds.has(l.id));
  const bestPageMatch = pickPreferred(pageMatched);
  if (bestPageMatch) {
    return { kind: 'existing', layerId: bestPageMatch.id };
  }

  // 2. Otherwise check document-scoped layers that already contain annotations of this kind elsewhere
  const docLayerIds = new Set(
    allProjectAnnotations.filter((a) => a.kind === toolKind).map((a) => a.layerId)
  );
  const docMatched = scopedLayers.filter(
    (l) => l.scope === 'document' && docLayerIds.has(l.id)
  );
  const bestDocMatch = pickPreferred(docMatched);
  if (bestDocMatch) {
    return { kind: 'existing', layerId: bestDocMatch.id };
  }

  // 3. Reuse an existing dedicated layer by canonical name (avoids duplicates when empty)
  const canonicalNames = toolKind === 'measurement' ? MEASURE_LAYER_NAMES : COUNT_LAYER_NAMES;
  const namedMatched = scopedLayers.filter((l) => canonicalNames.includes(l.name));
  const bestNamedMatch = pickPreferred(namedMatched);
  if (bestNamedMatch) {
    return { kind: 'existing', layerId: bestNamedMatch.id };
  }

  // 4. Create a new dedicated document-scoped layer
  const maxOrder = layers.reduce((m, l) => Math.max(m, l.order), -1);
  const name =
    toolKind === 'measurement'
      ? lang === 'en'
        ? 'Measurements'
        : '測量標註'
      : lang === 'en'
        ? 'Count Markers'
        : '點數統計';

  return {
    kind: 'create',
    layer: {
      id: createId(),
      projectId,
      name,
      scope: 'document',
      visible: true,
      locked: false,
      opacity: 1,
      order: maxOrder + 1,
      createdAt: new Date().toISOString(),
    },
  };
}
