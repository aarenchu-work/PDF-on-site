use serde::{Deserialize, Serialize};
use crate::geometry::Vec2;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarityTransform2D {
    pub scale: f64,
    pub rotation_rad: f64,
    pub tx: f64,
    pub ty: f64,
}

impl SimilarityTransform2D {
    pub fn identity() -> Self {
        Self {
            scale: 1.0,
            rotation_rad: 0.0,
            tx: 0.0,
            ty: 0.0,
        }
    }

    pub fn apply(&self, pt: Vec2) -> Vec2 {
        let c = self.rotation_rad.cos() * self.scale;
        let s = self.rotation_rad.sin() * self.scale;
        Vec2 {
            x: c * pt.x - s * pt.y + self.tx,
            y: s * pt.x + c * pt.y + self.ty,
        }
    }
}

/// Computes translation from 1 source->destination reference pair.
pub fn compute_one_point_alignment(src: Vec2, dst: Vec2) -> SimilarityTransform2D {
    SimilarityTransform2D {
        scale: 1.0,
        rotation_rad: 0.0,
        tx: dst.x - src.x,
        ty: dst.y - src.y,
    }
}

/// Computes 2D similarity transform (uniform scale + rotation + translation)
/// mapping `(src_a, src_b)` onto `(dst_a, dst_b)`.
pub fn compute_two_point_alignment(
    src_a: Vec2,
    src_b: Vec2,
    dst_a: Vec2,
    dst_b: Vec2,
    allow_rotation: bool,
) -> Result<SimilarityTransform2D, String> {
    let sdx = src_b.x - src_a.x;
    let sdy = src_b.y - src_a.y;
    let slen = (sdx * sdx + sdy * sdy).sqrt();
    if slen < 1.0 {
        return Err("Source reference points are too close".into());
    }

    let ddx = dst_b.x - dst_a.x;
    let ddy = dst_b.y - dst_a.y;
    let dlen = (ddx * ddx + ddy * ddy).sqrt();
    if dlen < 1.0 {
        return Err("Destination reference points are too close".into());
    }

    let scale = dlen / slen;
    let rotation_rad = if allow_rotation {
        let src_angle = sdy.atan2(sdx);
        let dst_angle = ddy.atan2(ddx);
        let mut diff = dst_angle - src_angle;
        while diff > std::f64::consts::PI {
            diff -= std::f64::consts::TAU;
        }
        while diff < -std::f64::consts::PI {
            diff += std::f64::consts::TAU;
        }
        diff
    } else {
        0.0
    };

    let c = rotation_rad.cos() * scale;
    let s = rotation_rad.sin() * scale;
    let tx = dst_a.x - (c * src_a.x - s * src_a.y);
    let ty = dst_a.y - (s * src_a.x + c * src_a.y);

    Ok(SimilarityTransform2D {
        scale,
        rotation_rad,
        tx,
        ty,
    })
}

pub fn transform_points(points: &[Vec2], tf: &SimilarityTransform2D) -> Vec<Vec2> {
    points.iter().map(|p| tf.apply(*p)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_point_alignment_maps_shifted_scaled_rotated_sheet() {
        let src_a = Vec2 { x: 100.0, y: 100.0 };
        let src_b = Vec2 { x: 300.0, y: 100.0 };
        // Sheet shifted +50,+20, scaled 1.5x, rotated 90 degrees
        let dst_a = Vec2 { x: 150.0, y: 120.0 };
        let dst_b = Vec2 { x: 150.0, y: 420.0 };

        let tf = compute_two_point_alignment(src_a, src_b, dst_a, dst_b, true).unwrap();
        assert!((tf.scale - 1.5).abs() < 1e-6);

        let mapped_a = tf.apply(src_a);
        let mapped_b = tf.apply(src_b);
        assert!((mapped_a.x - dst_a.x).abs() < 1e-6);
        assert!((mapped_a.y - dst_a.y).abs() < 1e-6);
        assert!((mapped_b.x - dst_b.x).abs() < 1e-6);
        assert!((mapped_b.y - dst_b.y).abs() < 1e-6);
    }
}
