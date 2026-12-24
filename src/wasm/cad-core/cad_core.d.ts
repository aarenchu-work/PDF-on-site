/* tslint:disable */
/* eslint-disable */

export function cad_core_version(): string;

export function wasm_compute_fit_viewport(page_width_pt: number, page_height_pt: number, container_width: number, container_height: number, padding_px: number): any;

export function wasm_compute_one_point_alignment(src_val: any, dst_val: any): any;

export function wasm_compute_two_point_alignment(src_a_val: any, src_b_val: any, dst_a_val: any, dst_b_val: any, allow_rotation: boolean): any;

export function wasm_erase_polyline_path(points_val: any, target_val: any, radius_pt: number): any;

export function wasm_find_hit_stroke(candidates_val: any, target_val: any, extra_tolerance_pt: number): string | undefined;

export function wasm_generate_revision_cloud(a_val: any, b_val: any, arc_radius_pt: number): any;

export function wasm_measure_distance_mm(a_val: any, b_val: any, mm_per_pdf_point: number): number;

export function wasm_pdf_to_screen(vp_val: any, pt_val: any): any;

export function wasm_preset_mm_per_pt(ratio_denominator: number): number;

export function wasm_project_onto_ruler_edge(ruler_val: any, edge_sign: number, pt_val: any): any;

export function wasm_ruler_contains_point(ruler_val: any, pt_val: any, margin_pt: number): boolean;

export function wasm_screen_to_pdf(vp_val: any, pt_val: any): any;

export function wasm_simplify_polyline_rdp(points_val: any, epsilon: number): any;

export function wasm_snap_ortho_45(anchor_val: any, target_val: any): any;

export function wasm_snap_ruler_angle(angle_rad: number, tolerance_deg: number): any;

export function wasm_snap_to_ruler_edge(ruler_val: any, pt_val: any, snap_margin_pt: number): any;

export function wasm_solve_multi_point_calibration(segments_val: any): any;

export function wasm_solve_two_point_calibration(segment_val: any): any;

export function wasm_transform_points(points_val: any, tf_val: any): any;

export function wasm_validate_version_dag(nodes_val: any): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly cad_core_version: () => [number, number];
    readonly wasm_compute_fit_viewport: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasm_compute_one_point_alignment: (a: any, b: any) => [number, number, number];
    readonly wasm_compute_two_point_alignment: (a: any, b: any, c: any, d: any, e: number) => [number, number, number];
    readonly wasm_erase_polyline_path: (a: any, b: any, c: number) => [number, number, number];
    readonly wasm_find_hit_stroke: (a: any, b: any, c: number) => [number, number, number, number];
    readonly wasm_generate_revision_cloud: (a: any, b: any, c: number) => [number, number, number];
    readonly wasm_measure_distance_mm: (a: any, b: any, c: number) => [number, number, number];
    readonly wasm_pdf_to_screen: (a: any, b: any) => [number, number, number];
    readonly wasm_preset_mm_per_pt: (a: number) => [number, number, number];
    readonly wasm_project_onto_ruler_edge: (a: any, b: number, c: any) => [number, number, number];
    readonly wasm_ruler_contains_point: (a: any, b: any, c: number) => [number, number, number];
    readonly wasm_screen_to_pdf: (a: any, b: any) => [number, number, number];
    readonly wasm_simplify_polyline_rdp: (a: any, b: number) => [number, number, number];
    readonly wasm_snap_ortho_45: (a: any, b: any) => [number, number, number];
    readonly wasm_snap_ruler_angle: (a: number, b: number) => [number, number, number];
    readonly wasm_snap_to_ruler_edge: (a: any, b: any, c: number) => [number, number, number];
    readonly wasm_solve_multi_point_calibration: (a: any) => [number, number, number];
    readonly wasm_solve_two_point_calibration: (a: any) => [number, number, number];
    readonly wasm_transform_points: (a: any, b: any) => [number, number, number];
    readonly wasm_validate_version_dag: (a: any) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
