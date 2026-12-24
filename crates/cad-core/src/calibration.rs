use serde::{Deserialize, Serialize};
use crate::geometry::{distance, Vec2};

/// 1 PDF point = 1/72 inch = 25.4 / 72 mm
pub const MM_PER_PDF_POINT: f64 = 25.4 / 72.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LengthUnit {
    Mm,
    Cm,
    M,
    In,
    Ft,
}

impl LengthUnit {
    pub fn to_mm(self, value: f64) -> f64 {
        match self {
            LengthUnit::Mm => value,
            LengthUnit::Cm => value * 10.0,
            LengthUnit::M => value * 1000.0,
            LengthUnit::In => value * 25.4,
            LengthUnit::Ft => value * 304.8,
        }
    }

    pub fn from_mm(self, mm: f64) -> f64 {
        match self {
            LengthUnit::Mm => mm,
            LengthUnit::Cm => mm / 10.0,
            LengthUnit::M => mm / 1000.0,
            LengthUnit::In => mm / 25.4,
            LengthUnit::Ft => mm / 304.8,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationSegmentInput {
    pub start: Vec2,
    pub end: Vec2,
    pub real_length: f64,
    pub unit: LengthUnit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentResidual {
    pub index: usize,
    pub pdf_length_pt: f64,
    pub input_length_mm: f64,
    pub fitted_length_mm: f64,
    pub individual_mm_per_pt: f64,
    pub deviation_percent: f64,
    pub is_horizontal_dominant: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CalibrationQuality {
    Excellent,
    Acceptable,
    Warning,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiPointCalibrationResult {
    /// Optimal least-squares scale in real millimeters per PDF point
    pub mm_per_pdf_point: f64,
    /// Equivalent architectural ratio N in "1:N" relative to physical PDF paper size
    pub equivalent_ratio: f64,
    /// Maximum relative deviation across all segments (%)
    pub max_deviation_percent: f64,
    /// RMS relative error (%)
    pub rms_deviation_percent: f64,
    /// Optional aspect distortion (%) between horizontal-dominant and vertical-dominant segments
    pub xy_anisotropy_percent: Option<f64>,
    pub quality: CalibrationQuality,
    pub segments: Vec<SegmentResidual>,
}

/// Computes optimal scale from 2 points (1 line segment).
pub fn solve_two_point(seg: &CalibrationSegmentInput) -> Result<MultiPointCalibrationResult, String> {
    solve_multi_point(std::slice::from_ref(seg))
}

/// Computes optimal least-squares scale from N segments (recommended: 3 separate lines / 6 points).
/// Minimizes sum_i (s * L_i - D_i)^2 => s_hat = sum(L_i * D_i) / sum(L_i^2).
pub fn solve_multi_point(
    segments: &[CalibrationSegmentInput],
) -> Result<MultiPointCalibrationResult, String> {
    if segments.is_empty() {
        return Err("At least one calibration line segment is required".into());
    }

    let mut sum_ld = 0.0_f64;
    let mut sum_ll = 0.0_f64;

    struct RawSeg {
        pdf_len: f64,
        real_mm: f64,
        horiz: bool,
    }

    let mut raw = Vec::with_capacity(segments.len());
    for (idx, seg) in segments.iter().enumerate() {
        let pdf_len = distance(seg.start, seg.end);
        if !pdf_len.is_finite() || pdf_len < 1.0 {
            return Err(format!("Segment {} is too short (< 1 pt)", idx + 1));
        }
        let real_mm = seg.unit.to_mm(seg.real_length);
        if !real_mm.is_finite() || real_mm <= 0.0 {
            return Err(format!("Segment {} real length must be positive", idx + 1));
        }

        let dx = (seg.end.x - seg.start.x).abs();
        let dy = (seg.end.y - seg.start.y).abs();
        sum_ld += pdf_len * real_mm;
        sum_ll += pdf_len * pdf_len;

        raw.push(RawSeg {
            pdf_len,
            real_mm,
            horiz: dx >= dy,
        });
    }

    let mm_per_pt = sum_ld / sum_ll;
    if !mm_per_pt.is_finite() || mm_per_pt <= 0.0 {
        return Err("Calculated scale is invalid".into());
    }

    let mut max_dev = 0.0_f64;
    let mut sum_sq_dev = 0.0_f64;
    let mut horiz_scales = Vec::new();
    let mut vert_scales = Vec::new();
    let mut residuals = Vec::with_capacity(raw.len());

    for (idx, item) in raw.iter().enumerate() {
        let individual = item.real_mm / item.pdf_len;
        let fitted = mm_per_pt * item.pdf_len;
        let dev_pct = ((individual - mm_per_pt).abs() / mm_per_pt) * 100.0;
        if dev_pct > max_dev {
            max_dev = dev_pct;
        }
        sum_sq_dev += dev_pct * dev_pct;

        if item.horiz {
            horiz_scales.push(individual);
        } else {
            vert_scales.push(individual);
        }

        residuals.push(SegmentResidual {
            index: idx,
            pdf_length_pt: item.pdf_len,
            input_length_mm: item.real_mm,
            fitted_length_mm: fitted,
            individual_mm_per_pt: individual,
            deviation_percent: dev_pct,
            is_horizontal_dominant: item.horiz,
        });
    }

    let rms_dev = (sum_sq_dev / raw.len() as f64).sqrt();
    let xy_anisotropy_percent = if !horiz_scales.is_empty() && !vert_scales.is_empty() {
        let h_avg = horiz_scales.iter().sum::<f64>() / horiz_scales.len() as f64;
        let v_avg = vert_scales.iter().sum::<f64>() / vert_scales.len() as f64;
        let mid = (h_avg + v_avg) * 0.5;
        Some(((h_avg - v_avg).abs() / mid) * 100.0)
    } else {
        None
    };

    let quality = if max_dev <= 1.0 {
        CalibrationQuality::Excellent
    } else if max_dev <= 2.5 {
        CalibrationQuality::Acceptable
    } else {
        CalibrationQuality::Warning
    };

    Ok(MultiPointCalibrationResult {
        mm_per_pdf_point: mm_per_pt,
        equivalent_ratio: mm_per_pt / MM_PER_PDF_POINT,
        max_deviation_percent: max_dev,
        rms_deviation_percent: rms_dev,
        xy_anisotropy_percent,
        quality,
        segments: residuals,
    })
}

/// Computes `mm_per_pdf_point` directly from an architectural ratio like `100.0` for `1:100`.
pub fn mm_per_pt_from_preset_ratio(ratio_denominator: f64) -> Result<f64, String> {
    if !ratio_denominator.is_finite() || ratio_denominator <= 0.0 {
        return Err("Scale denominator must be positive".into());
    }
    Ok(MM_PER_PDF_POINT * ratio_denominator)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn six_point_calibration_recovers_1_to_100_scale_with_noise() {
        // At 1:100, 1 PDF pt = (25.4/72) * 100 = 35.277777... mm
        let exact = MM_PER_PDF_POINT * 100.0;
        let segments = vec![
            CalibrationSegmentInput {
                start: Vec2 { x: 0.0, y: 0.0 },
                end: Vec2 { x: 200.0, y: 0.0 },
                real_length: (200.0 * exact) / 1000.0, // in meters
                unit: LengthUnit::M,
            },
            CalibrationSegmentInput {
                start: Vec2 { x: 50.0, y: 100.0 },
                end: Vec2 { x: 50.0, y: 400.0 }, // 300 pt vertical
                real_length: 300.0 * exact + 15.0, // +15mm human click jitter
                unit: LengthUnit::Mm,
            },
            CalibrationSegmentInput {
                start: Vec2 { x: 10.0, y: 20.0 },
                end: Vec2 { x: 410.0, y: 20.0 }, // 400 pt horizontal
                real_length: 400.0 * exact - 10.0,
                unit: LengthUnit::Mm,
            },
        ];

        let res = solve_multi_point(&segments).expect("should solve");
        assert!((res.equivalent_ratio - 100.0).abs() < 0.15);
        assert_eq!(res.quality, CalibrationQuality::Excellent);
        assert!(res.xy_anisotropy_percent.is_some());
    }

    #[test]
    fn six_point_calibration_flags_bad_outlier_segment() {
        let exact = MM_PER_PDF_POINT * 50.0;
        let segments = vec![
            CalibrationSegmentInput {
                start: Vec2 { x: 0.0, y: 0.0 },
                end: Vec2 { x: 100.0, y: 0.0 },
                real_length: 100.0 * exact,
                unit: LengthUnit::Mm,
            },
            CalibrationSegmentInput {
                start: Vec2 { x: 0.0, y: 50.0 },
                end: Vec2 { x: 100.0, y: 50.0 },
                real_length: 100.0 * exact,
                unit: LengthUnit::Mm,
            },
            CalibrationSegmentInput {
                start: Vec2 { x: 0.0, y: 100.0 },
                end: Vec2 { x: 100.0, y: 100.0 },
                real_length: 100.0 * exact * 1.25, // 25% typo
                unit: LengthUnit::Mm,
            },
        ];

        let res = solve_multi_point(&segments).expect("should solve");
        assert_eq!(res.quality, CalibrationQuality::Warning);
        assert!(res.max_deviation_percent > 2.5);
    }
}
