use crate::geometry::Vec2;

/// Generates scalloped architectural Revision Cloud polyline points around a bounding box.
pub fn generate_revision_cloud(a: Vec2, b: Vec2, arc_radius_pt: f64) -> Vec<Vec2> {
    let min_x = a.x.min(b.x);
    let max_x = a.x.max(b.x);
    let min_y = a.y.min(b.y);
    let max_y = a.y.max(b.y);
    let w = max_x - min_x;
    let h = max_y - min_y;

    if w < 2.0 || h < 2.0 {
        return vec![a, b];
    }

    let r = arc_radius_pt.clamp(6.0, (w.min(h) * 0.45).max(6.0));
    let chord = r * 1.6;
    let mut out = Vec::new();

    let mut append_edge = |start: Vec2, end: Vec2| {
        let dx = end.x - start.x;
        let dy = end.y - start.y;
        let len = (dx * dx + dy * dy).sqrt();
        if len < 1e-4 {
            return;
        }
        let lobes = (len / chord).round().max(1.0) as usize;
        let ux = dx / len;
        let uy = dy / len;
        // Outward normal for clockwise edge traversal in Y-down coordinates
        let nx = uy;
        let ny = -ux;
        let step_len = len / lobes as f64;
        let bulge = step_len * 0.38;

        for i in 0..lobes {
            let t0 = i as f64 * step_len;
            let t1 = (i + 1) as f64 * step_len;
            let samples = 6;
            for s in 0..samples {
                let frac = s as f64 / samples as f64;
                let along = t0 + (t1 - t0) * frac;
                let arc_h = (frac * std::f64::consts::PI).sin() * bulge;
                out.push(Vec2 {
                    x: start.x + ux * along + nx * arc_h,
                    y: start.y + uy * along + ny * arc_h,
                });
            }
        }
    };

    let tl = Vec2 { x: min_x, y: min_y };
    let tr = Vec2 { x: max_x, y: min_y };
    let br = Vec2 { x: max_x, y: max_y };
    let bl = Vec2 { x: min_x, y: max_y };

    append_edge(tl, tr);
    append_edge(tr, br);
    append_edge(br, bl);
    append_edge(bl, tl);

    if let Some(first) = out.first().copied() {
        out.push(first);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn revision_cloud_closes_loop_with_scallops() {
        let pts = generate_revision_cloud(Vec2 { x: 10.0, y: 10.0 }, Vec2 { x: 110.0, y: 90.0 }, 12.0);
        assert!(pts.len() > 24);
        let first = pts.first().unwrap();
        let last = pts.last().unwrap();
        assert!((first.x - last.x).abs() < 1e-6);
        assert!((first.y - last.y).abs() < 1e-6);
    }
}
