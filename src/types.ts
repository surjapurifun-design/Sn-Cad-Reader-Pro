export type FileCategory = 'cad2d' | 'cad3d' | 'pdf' | 'image' | 'office' | 'archive' | 'other';

export type SupportStatus = 'full' | 'partial' | 'requires-sdk' | 'unsupported';

export type UnitType = 'mm' | 'cm' | 'm' | 'km' | 'in' | 'ft' | 'yd';

export type MeasurementToolType =
  | 'distance'
  | 'continuous'
  | 'horizontal'
  | 'vertical'
  | 'area'
  | 'perimeter'
  | 'radius'
  | 'diameter'
  | 'angle'
  | 'arc-length'
  | 'polygon-area'
  | 'rectangle-area'
  | 'coord-x'
  | 'coord-y'
  | 'coord-z'
  | 'point-to-point'
  | 'multi-point'
  | 'height'
  | 'slope'
  | 'lateral-area';

export type SnapMode = 'endpoint' | 'midpoint' | 'center' | 'intersection' | 'perpendicular' | 'nearest';

export type AnnotationToolType =
  | 'text'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'cloud'
  | 'marker'
  | 'freehand';

export interface DocumentItem {
  id: string;
  name: string;
  extension: string;
  category: FileCategory;
  size: number;
  lastOpened: string;
  modifiedAt: string;
  favorite: boolean;
  pinned: boolean;
  shortcutName?: string;
  collection?: string;
  isSample?: boolean;
  supportStatus: SupportStatus;
  /** Optional raw text content (for DXF, SVG, TXT, OBJ, STL ascii) */
  textContent?: string;
  /** Optional data URL or object URL for binary files (PDF, PNG, GLB, STL) */
  dataUrl?: string;
  /** Optional in-memory bytes for instant offline PDF rendering without blob fetch */
  rawBytes?: ArrayBuffer;
  /** Optional identifier for built-in procedural 3D assembly */
  sample3DType?: 'gearbox' | 'villa' | 'flange';
  /** Optional metadata */
  pageCount?: number;
  dimensions?: string;
  notes?: string;
}

export interface DxfEntity {
  id: string;
  type: 'LINE' | 'CIRCLE' | 'ARC' | 'LWPOLYLINE' | 'TEXT' | 'RECTANGLE' | 'POINT';
  layer: string;
  color: string;
  lineWeight?: number;
  // LINE
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  // CIRCLE / ARC / POINT
  cx?: number;
  cy?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  // LWPOLYLINE
  points?: Array<{ x: number; y: number }>;
  closed?: boolean;
  // TEXT
  text?: string;
  height?: number;
}

export interface DxfLayer {
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  entityCount: number;
}

export interface ParsedDxf {
  entities: DxfEntity[];
  layers: DxfLayer[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  entityCounts: Record<string, number>;
  units: UnitType;
}

export interface MeasurementRecord {
  id: string;
  tool: MeasurementToolType;
  label: string;
  value: number;
  unit: string;
  points: Array<{ x: number; y: number; z?: number }>;
  timestamp: string;
}

export interface AnnotationRecord {
  id: string;
  tool: AnnotationToolType;
  color: string;
  text?: string;
  points: Array<{ x: number; y: number }>;
  layer: string;
  createdAt: string;
}

export interface ConversionRecord {
  id: string;
  sourceName: string;
  sourceFormat: string;
  targetFormat: string;
  sourceSize: number;
  outputSize: number;
  status: 'completed' | 'failed';
  createdAt: string;
  note?: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  accentColor: 'sky' | 'amber' | 'emerald';
  drawingBg: '#030712' | '#0f172a' | '#1e293b' | '#ffffff';
  defaultUnit: UnitType;
  drawingScale: number; // real-world units per drawing unit
  decimalPlaces: number;
  snapEnabled: boolean;
  snapModes: SnapMode[];
  showGrid: boolean;
  showCrosshair: boolean;
  language: 'English' | 'Hinglish';
  lateralHeight: number;
}

export const UNIT_FACTORS_FROM_MM: Record<UnitType, number> = {
  mm: 1,
  cm: 0.1,
  m: 0.001,
  km: 0.000001,
  in: 1 / 25.4,
  ft: 1 / 304.8,
  yd: 1 / 914.4,
};

export const APP_ICON_PATH = '/assets/aistudio/file_000000001fa082118d5233c1c518d93c_68d557be.png';
