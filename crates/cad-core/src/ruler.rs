use serde::{Deserialize, Serialize};
use crate::geometry::Vec2;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RulerSpec {
    pub center: Vec2,
    pub angle_rad: f64,
    pub length_pt: f64,
    pub half_width_pt: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RulerSnapResult {
    pub snapped: bool,
    /// +1 for positive normal edge, -1 for negative normal edge, 0 if unsnapped
    pub edge_sign: i8,
    pub point: Vec2,
    pub along_pt: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AngleSnapResult {
    pub angle_rad: f64,
    pub snapped: bool,
    pub snapped_deg: f64,
}

fn basis_vectors(angle_rad: f64) -> (Vec2, Vec2) {
    let c = angle_rad.cos();
    let s = angle_rad.sin();
    // tangent u, normal n (90 deg CCW)
    (Vec2 { x: c, y: s }, Vec2 { x: -s, y: c })
}

/// Checks if a PDF-space point lies inside (or within `margin_pt` of) the virtual ruler body.
pub fn ruler_contains_point(ruler: &RulerSpec, pt: Vec2, margin_pt: f64) -> bool {
    let (u, n) = basis_vectors(ruler.angle_rad);
    let dx = pt.x - ruler.center.x;
    let dy = pt.y - ruler.center.y;
    let along = dx * u.x + dy * u.y;
    let perp = dx * n.x + dy * n.y;

    along.abs() <= ruler.length_pt * 0.5 + margin_pt
        && perp.abs() <= ruler.half_width_pt + margin_pt
}

/// Checks if `pt` is close enough to either long edge of the ruler to snap onto it.
pub fn snap_to_ruler_edge(
    ruler: &RulerSpec,
    pt: Vec2,
    snap_margin_pt: f64,
) -> RulerSnapResult {
    let (u, n) = basis_vectors(ruler.angle_rad);
    let dx = pt.x - ruler.center.x;
    let dy = pt.y - ruler.center.y;
    let along = dx * u.x + dy * u.y;
    let perp = dx * n.x + dy * n.y;

    if along.abs() > ruler.length_pt * 0.5 + snap_margin_pt {
        return RulerSnapResult {
            snapped: false,
            edge_sign: 0,
            point: pt,
            along_pt: along,
        };
    }

    let dist_pos = (perp - ruler.half_width_pt).abs();
    let dist_neg = (perp + ruler.half_width_pt).abs();

    if dist_pos <= snap_margin_pt && dist_pos <= dist_neg {
        RulerSnapResult {
            snapped: true,
            edge_sign: 1,
            point: Vec2 {
                x: ruler.center.x + along * u.x + ruler.half_width_pt * n.x,
                y: ruler.center.y + along * u.y + ruler.half_width_pt * n.y,
            },
            along_pt: along,
        }
    } else if dist_neg <= snap_margin_pt {
        RulerSnapResult {
            snapped: true,
            edge_sign: -1,
            point: Vec2 {
                x: ruler.center.x + along * u.x - ruler.half_width_pt * n.x,
                y: ruler.center.y + along * u.y - ruler.half_width_pt * n.y,
            },
            along_pt: along,
        }
    } else {
        RulerSnapResult {
            snapped: false,
            edge_sign: 0,
            point: pt,
            along_pt: along,
        }
    }
}

/// Projects any point strictly onto a locked ruler edge (+1 or -1) during an active straight-line draw.
pub fn project_onto_ruler_edge(ruler: &RulerSpec, edge_sign: i8, pt: Vec2) -> Vec2 {
    let (u, n) = basis_vectors(ruler.angle_rad);
    let dx = pt.x - ruler.center.x;
    let dy = pt.y - ruler.center.y;
    let along = dx * u.x + dy * u.y;
    let sign = if edge_sign >= 0 { 1.0 } else { -1.0 };
    Vec2 {
        x: ruler.center.x + along * u.x + sign * ruler.half_width_pt * n.x,
        y: ruler.center.y + along * u.y + sign * ruler.half_width_pt * n.y,
    }
}

/// Micro-snaps ruler angle toward 45-degree increments when within `tolerance_deg`.
pub fn snap_ruler_angle(angle_rad: f64, tolerance_deg: f64) -> AngleSnapResult {
    let deg = angle_rad.to_degrees();
    let wrapped = ((deg + 180.0).rem_euclid(360.0)) - 180.0;
    let nearest_45 = (wrapped / 45.0).round() * 45.0;

    if (wrapped - nearest_45).abs() <= tolerance_deg {
        let normalized_deg = if (nearest_45 - (-180.0)).abs() < 1e-6 {
            180.0
        } else {
            nearest_45
        };
        AngleSnapResult {
            angle_rad: normalized_deg.to_radians(),
            snapped: true,
            snapped_deg: normalized_deg,
        }
    } else {
        AngleSnapResult {
            angle_rad: wrapped.to_radians(),
            snapped: false,
            snapped_deg: wrapped,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edge_snap_projects_onto_horizontal_ruler() {
        let ruler = RulerSpec {
            center: Vec2 { x: 200.0, y: 100.0 },
            angle_rad: 0.0,
            length_pt: 300.0,
            half_width_pt: 20.0,
        };
        let near_top = Vec2 { x: 245.0, y: 124.0 };
        let res = snap_to_ruler_edge(&ruler, near_top, 10.0);
        assert!(res.snapped);
        assert_eq!(res.edge_sign, 1);
        assert!((res.point.x - 245.0).abs() < 1e-9);
        assert!((res.point.y - 120.0).abs() < 1e-9);
    }

    #[test]
    fn ruler_hit_test_respects_rotation() {
        let ruler = RulerSpec {
            center: Vec2 { x: 100.0, y: 100.0 },
            angle_rad: std::f64::consts::FRAC_PI_2, // vertical
            length_pt: 200.0,
            half_width_pt: 15.0,
        };
        assert!(ruler_contains_point(&ruler, Vec2 { x: 105.0, y: 180.0 }, 2.0));
        assert!(!ruler_contains_point(&ruler, Vec2 { x: 140.0, y: 100.0 }, 2.0));
    }

    #[test]
    fn angle_snap_locks_near_45_and_90() {
        let res = snap_ruler_angle(88.5_f64.to_radians(), 2.5);
        assert!(res.snapped);
        assert!((res.snapped_deg - 90.0).abs() < 1e-9);

        let free = snap_ruler_angle(31.2_f64.to_radians(), 2.5);
        assert!(!free.snapped);
    }
}
