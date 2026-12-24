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

/// Erases the portion of a polyline inside a circle `(target, radius_pt)` by splitting segments
/// at exact circle-segment intersection points. Returns 0, 1, or more surviving polylines.
pub fn erase_polyline_path(points: &[Vec2], target: Vec2, radius_pt: f64) -> Vec<Vec<Vec2>> {
    if points.is_empty() || radius_pt <= 0.0 {
        return if points.len() >= 2 { vec![points.to_vec()] } else { vec![] };
    }
    if points.len() == 1 {
        let d = ((points[0].x - target.x).powi(2) + (points[0].y - target.y).powi(2)).sqrt();
        return if d > radius_pt { vec![points.to_vec()] } else { vec![] };
    }

    let r_sq = radius_pt * radius_pt;
    let mut result: Vec<Vec<Vec2>> = Vec::new();
    let mut current: Vec<Vec2> = Vec::new();

    let push_point = |buf: &mut Vec<Vec2>, pt: Vec2| {
        if let Some(last) = buf.last() {
            if (last.x - pt.x).abs() < 1e-6 && (last.y - pt.y).abs() < 1e-6 {
                return;
            }
        }
        buf.push(pt);
    };

    let flush_current = |res: &mut Vec<Vec<Vec2>>, cur: &mut Vec<Vec2>| {
        if cur.len() >= 2 {
            res.push(std::mem::take(cur));
        } else {
            cur.clear();
        }
    };

    for pair in points.windows(2) {
        let a = pair[0];
        let b = pair[1];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let fx = a.x - target.x;
        let fy = a.y - target.y;

        let a_coef = dx * dx + dy * dy;
        if a_coef < 1e-12 {
            if fx * fx + fy * fy > r_sq {
                push_point(&mut current, a);
            } else {
                flush_current(&mut result, &mut current);
            }
            continue;
        }

        let b_coef = 2.0 * (fx * dx + fy * dy);
        let c_coef = fx * fx + fy * fy - r_sq;
        let disc = b_coef * b_coef - 4.0 * a_coef * c_coef;

        if disc <= 0.0 {
            push_point(&mut current, a);
            push_point(&mut current, b);
            continue;
        }

        let sqrt_disc = disc.sqrt();
        let t1 = (-b_coef - sqrt_disc) / (2.0 * a_coef);
        let t2 = (-b_coef + sqrt_disc) / (2.0 * a_coef);
        let u0 = t1.max(0.0);
        let u1 = t2.min(1.0);

        if u0 >= u1 {
            // Segment lies completely outside circle on [0, 1]
            push_point(&mut current, a);
            push_point(&mut current, b);
            continue;
        }

        // Left surviving part [0, u0]
        if u0 > 1e-6 {
            let enter = Vec2 {
                x: a.x + u0 * dx,
                y: a.y + u0 * dy,
            };
            push_point(&mut current, a);
            push_point(&mut current, enter);
        }

        // Break at erased interval [u0, u1]
        flush_current(&mut result, &mut current);

        // Right surviving part [u1, 1]
        if u1 < 1.0 - 1e-6 {
            let exit = Vec2 {
                x: a.x + u1 * dx,
                y: a.y + u1 * dy,
            };
            push_point(&mut current, exit);
            push_point(&mut current, b);
        }
    }

    flush_current(&mut result, &mut current);
    result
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

    #[test]
    fn path_eraser_splits_straight_line_at_circle_boundary() {
        let line = vec![Vec2 { x: 0.0, y: 0.0 }, Vec2 { x: 100.0, y: 0.0 }];
        let parts = erase_polyline_path(&line, Vec2 { x: 50.0, y: 0.0 }, 10.0);
        assert_eq!(parts.len(), 2);
        assert!((parts[0][0].x - 0.0).abs() < 1e-6);
        assert!((parts[0][1].x - 40.0).abs() < 1e-6);
        assert!((parts[1][0].x - 60.0).abs() < 1e-6);
        assert!((parts[1][1].x - 100.0).abs() < 1e-6);
    }
}
