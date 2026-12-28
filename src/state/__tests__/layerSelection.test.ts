import { describe, it, expect } from 'vitest';
import {
  getCheckmarkLayerName,
  getNextSequentialLayerName,
  resolveOrPlanCheckmarkLayer,
} from '../layerSelection';
import type { AnnotationRecord, LayerRecord } from '../../types/models';

function makeLayer(overrides: Partial<LayerRecord>): LayerRecord {
  return {
    id: 'layer-default',
    projectId: 'p1',
    name: '現場標注',
    scope: 'document',
    visible: true,
    locked: false,
    opacity: 1,
    order: 0,
    createdAt: '2026-12-28T10:00:00.000Z',
    ...overrides,
  };
}

function makeCheckmark(overrides: Partial<AnnotationRecord>): AnnotationRecord {
  return {
    id: 'm1',
    projectId: 'p1',
    pageNumber: 1,
    layerId: 'layer-check-blue',
    kind: 'checkmark',
    points: [{ x: 100, y: 120 }],
    color: '#2665fd',
    strokeWidthPt: 3,
    opacity: 1,
    checkMarkStyle: 'check',
    createdAt: '2026-12-28T10:00:00.000Z',
    dateKey: '2026-12-28',
    period: 'AM',
    periodManuallySet: false,
    ...overrides,
  };
}

describe('resolveOrPlanCheckmarkLayer', () => {
  it('auto-creates distinct layers per (style, color) and reuses exact matches', () => {
    const baseLayers: LayerRecord[] = [makeLayer({ id: 'base', order: 0 })];

    const blueCheckRes = resolveOrPlanCheckmarkLayer({
      style: 'check',
      color: '#2665fd',
      layers: baseLayers,
      allProjectAnnotations: [],
      projectId: 'p1',
      lang: 'zh-TW',
      createId: () => 'layer-check-blue',
    });
    expect(blueCheckRes.kind).toBe('create');
    if (blueCheckRes.kind !== 'create') return;
    expect(blueCheckRes.layer.name).toBe('標記 | 剔 | 藍色');
    expect(blueCheckRes.layer.scope).toBe('document');

    const withBlueCheck = [...baseLayers, blueCheckRes.layer];

    // Same color + different style (cross) creates a separate layer
    const blueCrossRes = resolveOrPlanCheckmarkLayer({
      style: 'cross',
      color: '#2665fd',
      layers: withBlueCheck,
      allProjectAnnotations: [],
      projectId: 'p1',
      lang: 'zh-TW',
      createId: () => 'layer-cross-blue',
    });
    expect(blueCrossRes.kind).toBe('create');
    if (blueCrossRes.kind === 'create') {
      expect(blueCrossRes.layer.name).toBe('標記 | 叉 | 藍色');
    }

    // Same style + different color (red) creates a separate layer
    const redCheckRes = resolveOrPlanCheckmarkLayer({
      style: 'check',
      color: '#ef4444',
      layers: withBlueCheck,
      allProjectAnnotations: [],
      projectId: 'p1',
      lang: 'zh-TW',
      createId: () => 'layer-check-red',
    });
    expect(redCheckRes.kind).toBe('create');
    if (redCheckRes.kind === 'create') {
      expect(redCheckRes.layer.name).toBe('標記 | 剔 | 紅色');
    }

    // Same style + same color reuses the existing layer even if language switched to English
    const reuseRes = resolveOrPlanCheckmarkLayer({
      style: 'check',
      color: '#2665fd',
      layers: withBlueCheck,
      allProjectAnnotations: [],
      projectId: 'p1',
      lang: 'en',
    });
    expect(reuseRes).toEqual({
      kind: 'existing',
      layerId: 'layer-check-blue',
    });
  });

  it('reuses a renamed layer if all checkmarks on it share the same (style, color)', () => {
    const customLayers: LayerRecord[] = [
      makeLayer({ id: 'renamed-layer', name: 'Electrical Sign-off', order: 1 }),
    ];
    const anns = [
      makeCheckmark({
        id: 'c1',
        layerId: 'renamed-layer',
        checkMarkStyle: 'triangle',
        color: '#22c55e',
      }),
    ];

    const reuseRes = resolveOrPlanCheckmarkLayer({
      style: 'triangle',
      color: '#22c55e',
      layers: customLayers,
      allProjectAnnotations: anns,
      projectId: 'p1',
      lang: 'zh-TW',
    });
    expect(reuseRes).toEqual({ kind: 'existing', layerId: 'renamed-layer' });

    expect(getCheckmarkLayerName('triangle', '#22c55e', 'zh-TW')).toBe(
      '標記 | 三角形 | 綠色'
    );
  });

  it('generates sequential layer names "1", "2", "3", ... skipping existing numbers', () => {
    expect(getNextSequentialLayerName([])).toBe('1');
    expect(getNextSequentialLayerName([makeLayer({ name: '1' })])).toBe('2');
    expect(getNextSequentialLayerName([makeLayer({ name: '現場標註' })])).toBe('2');
    expect(
      getNextSequentialLayerName([
        makeLayer({ id: 'l1', name: '1' }),
        makeLayer({ id: 'l2', name: '2' }),
        makeLayer({ id: 'l4', name: '4' }),
      ])
    ).toBe('5');
  });
});
