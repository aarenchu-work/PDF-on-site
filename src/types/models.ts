export type Language = 'zh-TW' | 'en';

export type LengthUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export type TimePeriod = 'AM' | 'PM';

export type LayerScopeMode = 'document' | 'per-page';

export interface Vec2 {
  x: number;
  y: number;
}

export interface ViewportState {
  offset_x: number;
  offset_y: number;
  zoom: number;
}

export interface OcgLayerInfo {
  id: string;
  name: string;
  visible: boolean;
  defaultVisible: boolean;
}

export interface CalibrationSegment {
  start: Vec2;
  end: Vec2;
  realLength: number;
  unit: LengthUnit;
}

export interface CalibrationResult {
  mode: 'six-point' | 'two-point' | 'preset';
  mmPerPdfPoint: number;
  equivalentRatio: number;
  displayUnit: LengthUnit;
  maxDeviationPercent?: number;
  rmsDeviationPercent?: number;
  xyAnisotropyPercent?: number;
  quality?: 'excellent' | 'acceptable' | 'warning';
  presetRatioDenominator?: number;
  segments?: CalibrationSegment[];
  updatedAt: string;
}

export interface PageConfigRecord {
  id: string; // `${projectId}:${pageNumber}`
  projectId: string;
  pageNumber: number;
  calibration: CalibrationResult | null;
  ocgVisibility: Record<string, boolean>;
  baseOpacity: number; // 0.2 .. 1.0
}

export interface LayerRecord {
  id: string;
  projectId: string;
  name: string;
  scope: 'document' | number; // 'document' or specific 1-based pageNumber
  visible: boolean;
  locked: boolean;
  opacity: number; // 0 .. 1
  order: number;
  createdAt: string;
}

export type CountMarkerShape = 'circle' | 'square' | 'triangle' | 'cross';

export interface CountGroupRecord {
  id: string;
  projectId: string;
  name: string;
  color: string;
  markerShape: CountMarkerShape;
  nextNumber: number;
  createdAt: string;
}

export interface VersionNodeRecord {
  id: string;
  projectId: string;
  parentId: string | null;
  timestamp: string;
  label: string;
  note: string;
  kind: 'root' | 'milestone' | 'auto';
  annotationCount: number;
}

export interface VersionSnapshotPayload {
  layers: LayerRecord[];
  pageConfigs: PageConfigRecord[];
  annotations: AnnotationRecord[];
  countGroups: CountGroupRecord[];
}

export interface VersionSnapshotRecord {
  nodeId: string;
  projectId: string;
  payload: VersionSnapshotPayload;
}

export interface ProjectRecord {
  id: string;
  name: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  lastOpenedPage: number;
  layerScopeMode: LayerScopeMode;
  activeVersionNodeId: string;
  createdAt: string;
  updatedAt: string;
}

export type ActiveTool =
  | 'select'
  | 'pan'
  | 'pen'
  | 'eraser'
  | 'measure'
  | 'count'
  | 'checkmark'
  | 'text'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'cloud';

export type EraserMode = 'object' | 'path';

export type MeasureMode = 'temporary' | 'permanent';

export type OrthoSnapDeg = 0 | 15 | 45;

export interface AnnotationTimestampMeta {
  createdAt: string;
  dateKey: string; // YYYY-MM-DD (local date)
  period: TimePeriod;
  periodManuallySet: boolean;
}

export type AnnotationKind =
  | 'stroke'
  | 'highlight'
  | 'measurement'
  | 'count'
  | 'checkmark'
  | 'text'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'cloud';

export type CheckMarkStyle = 'check' | 'cross' | 'circle' | 'triangle';

export interface AnnotationRecord extends AnnotationTimestampMeta {
  id: string;
  projectId: string;
  pageNumber: number;
  layerId: string;
  kind: AnnotationKind;
  points: Vec2[]; // PDF point space
  color: string;
  strokeWidthPt: number;
  opacity: number;
  rotationRad?: number;
  isStraightRulerLine?: boolean;
  // Measurement metadata
  measureUnitOverride?: LengthUnit;
  // Count metadata
  countGroupId?: string;
  countNumber?: number;
  // Check Mark metadata
  checkMarkStyle?: CheckMarkStyle;
  checkMarkScale?: number;
  // Text / Callout metadata
  text?: string;
  fontSizePt?: number;
  textBgEnabled?: boolean;
}

export interface VirtualRulerState {
  visible: boolean;
  center: Vec2; // PDF point space
  angleRad: number;
  snappedDeg: number | null;
  angleSnapEnabled: boolean;
}

export interface TimeHighlightFilter {
  selectedDateKey: string | null;
  selectedPeriod: TimePeriod | null; // null = day granularity (default)
  useAmPmPrecision: boolean;
  mode: 'highlight' | 'isolate';
  newAnnotationPeriodOverride: 'auto' | TimePeriod;
}

export interface SimilarityTransform2D {
  scale: number;
  rotationRad: number;
  tx: number;
  ty: number;
}
