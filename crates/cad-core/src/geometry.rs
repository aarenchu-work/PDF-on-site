use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct ViewportState {
    /// Screen X offset (CSS px) of PDF origin (0, 0)
    pub offset_x: f64,
    /// Screen Y offset (CSS px) of PDF origin (0, 0)
    pub offset_y: f64,
    /// Scale factor: CSS px per PDF point (1/72 inch)
    pub zoom: f64,
}

impl ViewportState {
    pub fn pdf_to_screen(&self, pt: Vec2) -> Vec2 {
        Vec2 {
            x: pt.x * self.zoom + self.offset_x,
            y: pt.y * self.zoom + self.offset_y,
        }
    }

    pub fn screen_to_pdf(&self, pt: Vec2) -> Vec2 {
        let safe_zoom = if self.zoom.abs() < 1e-6 { 1.0 } else { self.zoom };
        Vec2 {
            x: (pt.x - self.offset_x) / safe_zoom,
            y: (pt.y - self.offset_y) / safe_zoom,
        }
    }
}

pub fn distance(a: Vec2, b: Vec2) -> f64 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    (dx * dx + dy * dy).sqrt()
}

/// Computes a centered fit-to-screen viewport for a PDF page inside a container.
pub fn compute_fit_viewport(
    page_width_pt: f64,
    page_height_pt: f64,
    container_width: f64,
    container_height: f64,
    padding_px: f64,
) -> ViewportState {
    let avail_w = (container_width - padding_px * 2.0).max(64.0);
    let avail_h = (container_height - padding_px * 2.0).max(64.0);
    let safe_page_w = page_width_pt.max(1.0);
    let safe_page_h = page_height_pt.max(1.0);

    let zoom = (avail_w / safe_page_w)
        .min(avail_h / safe_page_h)
        .clamp(0.05, 16.0);

    let rendered_w = safe_page_w * zoom;
    let rendered_h = safe_page_h * zoom;

    ViewportState {
        offset_x: (container_width - rendered_w) * 0.5,
        offset_y: (container_height - rendered_h) * 0.5,
        zoom,
    }
}

/// Snaps endpoint relative to anchor onto nearest 45-degree increment (0, 45, 90, ...).
pub fn snap_ortho_45(anchor: Vec2, target: Vec2) -> Vec2 {
    let dx = target.x - anchor.x;
    let dy = target.y - anchor.y;
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-6 {
        return target;
    }
    let angle = dy.atan2(dx);
    let step = std::f64::consts::FRAC_PI_4;
    let snapped_angle = (angle / step).round() * step;
    Vec2 {
        x: anchor.x + len * snapped_angle.cos(),
        y: anchor.y + len * snapped_angle.sin(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_screen_pdf_transform() {
        let vp = ViewportState {
            offset_x: 120.5,
            offset_y: -45.25,
            zoom: 2.5,
        };
        let original = Vec2 { x: 420.0, y: 595.0 };
        let screen = vp.pdf_to_screen(original);
        let back = vp.screen_to_pdf(screen);
        assert!((back.x - original.x).abs() < 1e-9);
        assert!((back.y - original.y).abs() < 1e-9);
    }

    #[test]
    fn ortho_snap_locks_to_45_degrees() {
        let a = Vec2 { x: 10.0, y: 10.0 };
        let b = Vec2 { x: 110.0, y: 15.0 };
        let snapped = snap_ortho_45(a, b);
        assert!((snapped.y - 10.0).abs() < 1e-6);
        assert!(snapped.x > 109.0);
    }
}
