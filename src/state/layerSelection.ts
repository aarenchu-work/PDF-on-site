import type {
  AnnotationRecord,
  CheckMarkStyle,
  Language,
  LayerRecord,
} from '../types/models';

const MEASURE_LAYER_NAMES = ['測量標註', 'Measurements'];
const COUNT_LAYER_NAMES = ['點數統計', 'Count Markers'];

const CHECKMARK_STYLE_LABELS: Record<
  CheckMarkStyle,
  { 'zh-TW': string; en: string }
> = {
  check: { 'zh-TW': '剔', en: 'Check' },
  cross: { 'zh-TW': '叉', en: 'Cross' },
  circle: { 'zh-TW': '圈', en: 'Circle' },
  triangle: { 'zh-TW': '三角形', en: 'Triangle' },
};

const COLOR_LABELS: Record<string, { 'zh-TW': string; en: string }> = {
  '#2665fd': { 'zh-TW': '藍色', en: 'Blue' },
  '#ef4444': { 'zh-TW': '紅色', en: 'Red' },
  '#facc15': { 'zh-TW': '黃色', en: 'Yellow' },
  '#22c55e': { 'zh-TW': '綠色', en: 'Green' },
  '#f8fafc': { 'zh-TW': '白色', en: 'White' },
  '#0f172a': { 'zh-TW': '黑色', en: 'Black' },
};

export function getCheckmarkLayerName(
  style: CheckMarkStyle,
  color: string,
  lang: Language,
  separator = ' | '
): string {
  const normColor = color.toLowerCase();
  const styleText = CHECKMARK_STYLE_LABELS[style][lang];
  const colorText = COLOR_LABELS[normColor]?.[lang] ?? normColor.toUpperCase();
  return lang === 'en'
    ? `Check${separator}${styleText}${separator}${colorText}`
    : `標記${separator}${styleText}${separator}${colorText}`;
}

export function getCheckmarkLayerCandidateNames(
  style: CheckMarkStyle,
  color: string
): string[] {
  return [
    getCheckmarkLayerName(style, color, 'zh-TW'),
    getCheckmarkLayerName(style, color, 'en'),
    getCheckmarkLayerName(style, color, 'zh-TW', ' · '),
    getCheckmarkLayerName(style, color, 'en', ' · '),
  ];
}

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

/**
 * Resolves or auto-creates a dedicated document-scoped layer keyed by
 * (markStyle, color) so only Check Marks with both the same color AND same
 * symbol style share a layer.
 */
export function resolveOrPlanCheckmarkLayer(params: {
  style: CheckMarkStyle;
  color: string;
  layers: LayerRecord[];
  allProjectAnnotations: AnnotationRecord[];
  projectId: string;
  lang: Language;
  createId?: () => string;
}): ToolLayerResolution {
  const {
    style,
    color,
    layers,
    allProjectAnnotations,
    projectId,
    lang,
    createId = () => crypto.randomUUID(),
  } = params;

  const normColor = color.toLowerCase();
  const docLayers = layers.filter((l) => l.scope === 'document');
  const candidateNames = getCheckmarkLayerCandidateNames(style, color);

  const pickPreferred = (candidates: LayerRecord[]): LayerRecord | undefined =>
    candidates.find((l) => l.visible && !l.locked) ?? candidates[0];

  // 1. Match canonical name for (style, color) — reuses even if empty
  const namedMatches = docLayers.filter((l) => candidateNames.includes(l.name));
  const bestNamed = pickPreferred(namedMatches);
  if (bestNamed) {
    return { kind: 'existing', layerId: bestNamed.id };
  }

  // 2. Match a renamed document-scoped layer whose checkmarks are purely this (style, color)
  const checkmarksByLayer = new Map<string, Set<string>>();
  for (const ann of allProjectAnnotations) {
    if (ann.kind !== 'checkmark') continue;
    const key = `${ann.checkMarkStyle ?? 'check'}|${ann.color.toLowerCase()}`;
    const set = checkmarksByLayer.get(ann.layerId) ?? new Set<string>();
    set.add(key);
    checkmarksByLayer.set(ann.layerId, set);
  }
  const targetKey = `${style}|${normColor}`;
  const homogeneousLayerMatches = docLayers.filter((l) => {
    const keys = checkmarksByLayer.get(l.id);
    return keys !== undefined && keys.size === 1 && keys.has(targetKey);
  });
  const bestHomogeneous = pickPreferred(homogeneousLayerMatches);
  if (bestHomogeneous) {
    return { kind: 'existing', layerId: bestHomogeneous.id };
  }

  // 3. Otherwise create a dedicated document-scoped layer for this (style, color)
  const maxOrder = layers.reduce((m, l) => Math.max(m, l.order), -1);
  return {
    kind: 'create',
    layer: {
      id: createId(),
      projectId,
      name: getCheckmarkLayerName(style, color, lang),
      scope: 'document',
      visible: true,
      locked: false,
      opacity: 1,
      order: maxOrder + 1,
      createdAt: new Date().toISOString(),
    },
  };
}

/**
 * Computes the next sequential numeric layer name ("1", "2", "3", ...).
 * Starts at "2" when any initial layer already exists, advancing beyond the
 * highest existing positive integer name while avoiding collisions.
 */
export function getNextSequentialLayerName(layers: LayerRecord[]): string {
  const existingNames = new Set(layers.map((l) => l.name.trim()));
  let maxNum = layers.length === 0 ? 0 : 1;
  for (const layer of layers) {
    const trimmed = layer.name.trim();
    if (/^[1-9]\d*$/.test(trimmed)) {
      maxNum = Math.max(maxNum, Number(trimmed));
    }
  }
  let candidate = maxNum + 1;
  while (existingNames.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}
