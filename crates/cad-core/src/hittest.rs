use serde::{Deserialize, Serialize};
use crate::geometry::Vec2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrokeHitCandidate {
    pub id: String,
    pub points: Vec<Vec2>,
    pub half_stroke_pt: f64,
}

pub fn point_to_segment_distance(p: Vec2, a: Vec2, b: Vec2) -> f64 {
    let abx = b.x - a.x;
    let aby = b.y - a.y;
    let len_sq = abx * abx + aby * aby;
    if len_sq < 1e-12 {
        return ((p.x - a.x).powi(2) + (p.y - a.y).powi(2)).sqrt();
    }
    let t = (((p.x - a.x) * abx + (p.y - a.y) * aby) / len_sq).clamp(0.0, 1.0);
    let proj_x = a.x + t * abx;
    let proj_y = a.y + t * aby;
    ((p.x - proj_x).powi(2) + (p.y - proj_y).powi(2)).sqrt()
}

pub fn hit_test_polyline(points: &[Vec2], target: Vec2, tolerance_pt: f64) -> bool {
    if points.is_empty() {
        return false;
    }
    if points.len() == 1 {
        return point_to_segment_distance(target, points[0], points[0]) <= tolerance_pt;
    }

    // Fast AABB reject
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for p in points {
        if p.x < min_x { min_x = p.x; }
        if p.y < min_y { min_y = p.y; }
        if p.x > max_x { max_x = p.x; }
        if p.y > max_y { max_y = p.y; }
    }
    if target.x < min_x - tolerance_pt
        || target.x > max_x + tolerance_pt
        || target.y < min_y - tolerance_pt
        || target.y > max_y + tolerance_pt
    {
        return false;
    }

    for pair in points.windows(2) {
        if point_to_segment_distance(target, pair[0], pair[1]) <= tolerance_pt {
            return true;
        }
    }
    false
}

/// Returns the topmost matching stroke ID (iterating in reverse paint order).
pub fn find_hit_stroke(
    candidates: &[StrokeHitCandidate],
    target: Vec2,
    extra_tolerance_pt: f64,
) -> Option<String> {
    for candidate in candidates.iter().rev() {
        let tol = candidate.half_stroke_pt.max(0.5) + extra_tolerance_pt;
        if hit_test_polyline(&candidate.points, target, tol) {
            return Some(candidate.id.clone());
        }
    }
    None
}

/// Ramer-Douglas-Peucker polyline simplification to keep stored freehand strokes compact.
pub fn simplify_polyline_rdp(points: &[Vec2], epsilon: f64) -> Vec<Vec2> {
    if points.len() <= 2 || epsilon <= 0.0 {
        return points.to_vec();
    }

    let mut max_dist = 0.0;
    let mut max_idx = 0;
    let first = points[0];
    let last = points[points.len() - 1];

    for (idx, p) in points.iter().enumerate().skip(1).take(points.len() - 2) {
        let d = point_to_segment_distance(*p, first, last);
        if d > max_dist {
            max_dist = d;
            max_idx = idx;
        }
    }

    if max_dist > epsilon {
        let mut left = simplify_polyline_rdp(&points[..=max_idx], epsilon);
        let right = simplify_polyline_rdp(&points[max_idx..], epsilon);
        left.pop();
        left.extend(right);
        left
    } else {
        vec![first, last]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hit_test_picks_topmost_matching_stroke() {
        let candidates = vec![
            StrokeHitCandidate {
                id: "s1".into(),
                points: vec![Vec2 { x: 0.0, y: 0.0 }, Vec2 { x: 100.0, y: 0.0 }],
                half_stroke_pt: 2.0,
            },
            StrokeHitCandidate {
                id: "s2".into(),
                points: vec![Vec2 { x: 50.0, y: -20.0 }, Vec2 { x: 50.0, y: 20.0 }],
                half_stroke_pt: 2.0,
            },
        ];
        let hit = find_hit_stroke(&candidates, Vec2 { x: 50.5, y: 0.5 }, 4.0);
        assert_eq!(hit.as_deref(), Some("s2"));
    }

    #[test]
    fn rdp_preserves_corners_and_reduces_colinear_points() {
        let pts = vec![
            Vec2 { x: 0.0, y: 0.0 },
            Vec2 { x: 25.0, y: 0.1 },
            Vec2 { x: 50.0, y: 0.0 },
            Vec2 { x: 50.0, y: 50.0 },
        ];
        let simplified = simplify_polyline_rdp(&pts, 0.5);
        assert_eq!(simplified.len(), 3);
        assert!((simplified[1].x - 50.0).abs() < 1e-9);
    }
}
