import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import {
  initSync,
  cad_core_version,
  wasm_compute_fit_viewport,
  wasm_solve_multi_point_calibration,
  wasm_preset_mm_per_pt,
  wasm_ruler_contains_point,
  wasm_snap_to_ruler_edge,
  wasm_project_onto_ruler_edge,
  wasm_snap_ruler_angle,
  wasm_find_hit_stroke,
  wasm_erase_polyline_path,
  wasm_simplify_polyline_rdp,
  wasm_generate_revision_cloud,
  wasm_compute_two_point_alignment,
  wasm_transform_points,
  wasm_validate_version_dag,
} from '../cad-core/cad_core.js';

describe('cad-core compiled WASM integration', () => {
  beforeAll(() => {
    const wasmBytes = fs.readFileSync(
      path.resolve('src/wasm/cad-core/cad_core_bg.wasm')
    );
    initSync({ module: wasmBytes });
  });

  it('exports crate version and preset scale ratio', () => {
    expect(cad_core_version()).toBe('0.1.0');
    const mmPerPt100 = wasm_preset_mm_per_pt(100);
    expect(mmPerPt100).toBeCloseTo((25.4 / 72) * 100, 6);
  });

  it('solves 6-point (3-line) calibration inside WASM accurately', () => {
    const exact100 = (25.4 / 72) * 100;
    const result = wasm_solve_multi_point_calibration([
      {
        start: { x: 0, y: 0 },
        end: { x: 200, y: 0 },
        realLength: (200 * exact100) / 1000,
        unit: 'm',
      },
      {
        start: { x: 50, y: 50 },
        end: { x: 50, y: 350 },
        realLength: 300 * exact100 + 10,
        unit: 'mm',
      },
      {
        start: { x: 10, y: 20 },
        end: { x: 410, y: 20 },
        realLength: 400 * exact100 - 8,
        unit: 'mm',
      },
    ]);

    expect(result.equivalentRatio).toBeCloseTo(100, 1);
    expect(result.quality).toBe('excellent');
    expect(result.segments).toHaveLength(3);
  });

  it('computes centered fit viewport via WASM', () => {
    const vp = wasm_compute_fit_viewport(842, 595, 1000, 800, 20);
    expect(vp.zoom).toBeCloseTo(960 / 842, 4);
    expect(vp.offset_x).toBeCloseTo(20, 4);
  });

  it('snaps strokes onto ruler edge and snaps 45-deg angles in WASM', () => {
    const ruler = {
      center: { x: 300, y: 200 },
      angleRad: 0,
      lengthPt: 400,
      halfWidthPt: 25,
    };

    expect(wasm_ruler_contains_point(ruler, { x: 320, y: 210 }, 2)).toBe(true);
    expect(wasm_ruler_contains_point(ruler, { x: 320, y: 260 }, 2)).toBe(false);

    const snap = wasm_snap_to_ruler_edge(ruler, { x: 340, y: 229 }, 10);
    expect(snap.snapped).toBe(true);
    expect(snap.edgeSign).toBe(1);
    expect(snap.point.y).toBeCloseTo(225, 6);

    const proj = wasm_project_onto_ruler_edge(ruler, 1, { x: 450, y: 280 });
    expect(proj.x).toBeCloseTo(450, 6);
    expect(proj.y).toBeCloseTo(225, 6);

    const angleRes = wasm_snap_ruler_angle((44.1 * Math.PI) / 180, 2.5);
    expect(angleRes.snapped).toBe(true);
    expect(angleRes.snappedDeg).toBeCloseTo(45, 6);
  });

  it('finds topmost stroke hit and simplifies polylines via WASM', () => {
    const hitId = wasm_find_hit_stroke(
      [
        {
          id: 'bottom',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
          halfStrokePt: 2,
        },
        {
          id: 'top',
          points: [
            { x: 50, y: -30 },
            { x: 50, y: 30 },
          ],
          halfStrokePt: 2,
        },
      ],
      { x: 51, y: 1 },
      4
    );
    expect(hitId).toBe('top');

    const simplified = wasm_simplify_polyline_rdp(
      [
        { x: 0, y: 0 },
        { x: 50, y: 0.05 },
        { x: 100, y: 0 },
        { x: 100, y: 80 },
      ],
      0.5
    );
    expect(simplified).toHaveLength(3);

    const split = wasm_erase_polyline_path(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      { x: 50, y: 0 },
      10
    );
    expect(split).toHaveLength(2);
    expect(split[0][1].x).toBeCloseTo(40, 5);
    expect(split[1][0].x).toBeCloseTo(60, 5);
  });

  it('generates revision clouds, solves 2-point sheet alignment, and validates version DAG', () => {
    const cloud = wasm_generate_revision_cloud({ x: 20, y: 20 }, { x: 140, y: 100 }, 12);
    expect(cloud.length).toBeGreaterThan(20);

    const tf = wasm_compute_two_point_alignment(
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 120, y: 130 },
      { x: 520, y: 130 },
      false
    );
    expect(tf.scale).toBeCloseTo(2, 5);
    const mapped = wasm_transform_points([{ x: 300, y: 100 }], tf);
    expect(mapped[0].x).toBeCloseTo(520, 5);
    expect(mapped[0].y).toBeCloseTo(130, 5);

    const dag = wasm_validate_version_dag([
      { id: 'v0', parentId: null, timestamp: '2026-12-22T09:00:00Z' },
      { id: 'v1', parentId: 'v0', timestamp: '2026-12-22T10:00:00Z' },
      { id: 'v2', parentId: 'v0', timestamp: '2026-12-22T11:00:00Z' },
    ]);
    expect(dag.valid).toBe(true);
    expect(dag.nodeCount).toBe(3);
  });
});
