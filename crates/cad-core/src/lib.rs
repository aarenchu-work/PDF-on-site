pub mod alignment;
pub mod calibration;
pub mod geometry;
pub mod hittest;
pub mod ruler;
pub mod shapes;
pub mod version_tree;

use wasm_bindgen::prelude::*;
use alignment::{
    compute_one_point_alignment, compute_two_point_alignment, transform_points,
    SimilarityTransform2D,
};
use calibration::{
    mm_per_pt_from_preset_ratio, solve_multi_point, solve_two_point, CalibrationSegmentInput,
};
use geometry::{compute_fit_viewport, distance, snap_ortho_45, Vec2, ViewportState};
use hittest::{erase_polyline_path, find_hit_stroke, simplify_polyline_rdp, StrokeHitCandidate};
use ruler::{
    project_onto_ruler_edge, ruler_contains_point, snap_ruler_angle, snap_to_ruler_edge, RulerSpec,
};
use shapes::generate_revision_cloud;
use version_tree::{validate_version_dag, VersionDagNode};

#[wasm_bindgen]
pub fn cad_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[wasm_bindgen]
pub fn wasm_compute_fit_viewport(
    page_width_pt: f64,
    page_height_pt: f64,
    container_width: f64,
    container_height: f64,
    padding_px: f64,
) -> Result<JsValue, JsValue> {
    let vp = compute_fit_viewport(
        page_width_pt,
        page_height_pt,
        container_width,
        container_height,
        padding_px,
    );
    serde_wasm_bindgen::to_value(&vp).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_pdf_to_screen(vp_val: JsValue, pt_val: JsValue) -> Result<JsValue, JsValue> {
    let vp: ViewportState =
        serde_wasm_bindgen::from_value(vp_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pt: Vec2 =
        serde_wasm_bindgen::from_value(pt_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&vp.pdf_to_screen(pt)).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_screen_to_pdf(vp_val: JsValue, pt_val: JsValue) -> Result<JsValue, JsValue> {
    let vp: ViewportState =
        serde_wasm_bindgen::from_value(vp_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pt: Vec2 =
        serde_wasm_bindgen::from_value(pt_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&vp.screen_to_pdf(pt)).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_snap_ortho_45(anchor_val: JsValue, target_val: JsValue) -> Result<JsValue, JsValue> {
    let anchor: Vec2 = serde_wasm_bindgen::from_value(anchor_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let target: Vec2 = serde_wasm_bindgen::from_value(target_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&snap_ortho_45(anchor, target))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_measure_distance_mm(
    a_val: JsValue,
    b_val: JsValue,
    mm_per_pdf_point: f64,
) -> Result<f64, JsValue> {
    let a: Vec2 =
        serde_wasm_bindgen::from_value(a_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let b: Vec2 =
        serde_wasm_bindgen::from_value(b_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(distance(a, b) * mm_per_pdf_point)
}

#[wasm_bindgen]
pub fn wasm_solve_two_point_calibration(segment_val: JsValue) -> Result<JsValue, JsValue> {
    let seg: CalibrationSegmentInput = serde_wasm_bindgen::from_value(segment_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = solve_two_point(&seg).map_err(|e| JsValue::from_str(&e))?;
    serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_solve_multi_point_calibration(segments_val: JsValue) -> Result<JsValue, JsValue> {
    let segs: Vec<CalibrationSegmentInput> = serde_wasm_bindgen::from_value(segments_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = solve_multi_point(&segs).map_err(|e| JsValue::from_str(&e))?;
    serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_preset_mm_per_pt(ratio_denominator: f64) -> Result<f64, JsValue> {
    mm_per_pt_from_preset_ratio(ratio_denominator).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn wasm_ruler_contains_point(
    ruler_val: JsValue,
    pt_val: JsValue,
    margin_pt: f64,
) -> Result<bool, JsValue> {
    let ruler: RulerSpec =
        serde_wasm_bindgen::from_value(ruler_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pt: Vec2 =
        serde_wasm_bindgen::from_value(pt_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(ruler_contains_point(&ruler, pt, margin_pt))
}

#[wasm_bindgen]
pub fn wasm_snap_to_ruler_edge(
    ruler_val: JsValue,
    pt_val: JsValue,
    snap_margin_pt: f64,
) -> Result<JsValue, JsValue> {
    let ruler: RulerSpec =
        serde_wasm_bindgen::from_value(ruler_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pt: Vec2 =
        serde_wasm_bindgen::from_value(pt_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&snap_to_ruler_edge(&ruler, pt, snap_margin_pt))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_project_onto_ruler_edge(
    ruler_val: JsValue,
    edge_sign: i8,
    pt_val: JsValue,
) -> Result<JsValue, JsValue> {
    let ruler: RulerSpec =
        serde_wasm_bindgen::from_value(ruler_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pt: Vec2 =
        serde_wasm_bindgen::from_value(pt_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&project_onto_ruler_edge(&ruler, edge_sign, pt))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_snap_ruler_angle(angle_rad: f64, tolerance_deg: f64) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(&snap_ruler_angle(angle_rad, tolerance_deg))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_find_hit_stroke(
    candidates_val: JsValue,
    target_val: JsValue,
    extra_tolerance_pt: f64,
) -> Result<Option<String>, JsValue> {
    let candidates: Vec<StrokeHitCandidate> = serde_wasm_bindgen::from_value(candidates_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let target: Vec2 =
        serde_wasm_bindgen::from_value(target_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(find_hit_stroke(&candidates, target, extra_tolerance_pt))
}

#[wasm_bindgen]
pub fn wasm_simplify_polyline_rdp(points_val: JsValue, epsilon: f64) -> Result<JsValue, JsValue> {
    let points: Vec<Vec2> =
        serde_wasm_bindgen::from_value(points_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&simplify_polyline_rdp(&points, epsilon))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_generate_revision_cloud(
    a_val: JsValue,
    b_val: JsValue,
    arc_radius_pt: f64,
) -> Result<JsValue, JsValue> {
    let a: Vec2 =
        serde_wasm_bindgen::from_value(a_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let b: Vec2 =
        serde_wasm_bindgen::from_value(b_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&generate_revision_cloud(a, b, arc_radius_pt))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_compute_one_point_alignment(src_val: JsValue, dst_val: JsValue) -> Result<JsValue, JsValue> {
    let src: Vec2 =
        serde_wasm_bindgen::from_value(src_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let dst: Vec2 =
        serde_wasm_bindgen::from_value(dst_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&compute_one_point_alignment(src, dst))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_compute_two_point_alignment(
    src_a_val: JsValue,
    src_b_val: JsValue,
    dst_a_val: JsValue,
    dst_b_val: JsValue,
    allow_rotation: bool,
) -> Result<JsValue, JsValue> {
    let src_a: Vec2 = serde_wasm_bindgen::from_value(src_a_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let src_b: Vec2 = serde_wasm_bindgen::from_value(src_b_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let dst_a: Vec2 = serde_wasm_bindgen::from_value(dst_a_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let dst_b: Vec2 = serde_wasm_bindgen::from_value(dst_b_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let tf = compute_two_point_alignment(src_a, src_b, dst_a, dst_b, allow_rotation)
        .map_err(|e| JsValue::from_str(&e))?;
    serde_wasm_bindgen::to_value(&tf).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_transform_points(points_val: JsValue, tf_val: JsValue) -> Result<JsValue, JsValue> {
    let points: Vec<Vec2> = serde_wasm_bindgen::from_value(points_val)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    let tf: SimilarityTransform2D =
        serde_wasm_bindgen::from_value(tf_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&transform_points(&points, &tf))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_erase_polyline_path(
    points_val: JsValue,
    target_val: JsValue,
    radius_pt: f64,
) -> Result<JsValue, JsValue> {
    let points: Vec<Vec2> =
        serde_wasm_bindgen::from_value(points_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let target: Vec2 =
        serde_wasm_bindgen::from_value(target_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&erase_polyline_path(&points, target, radius_pt))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn wasm_validate_version_dag(nodes_val: JsValue) -> Result<JsValue, JsValue> {
    let nodes: Vec<VersionDagNode> =
        serde_wasm_bindgen::from_value(nodes_val).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_wasm_bindgen::to_value(&validate_version_dag(&nodes))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}
