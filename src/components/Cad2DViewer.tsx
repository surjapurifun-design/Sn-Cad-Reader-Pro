import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Camera,
  Check,
  ChevronsUp,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  Scale,
  Search,
  Settings as SettingsIcon,
  Trash2,
  Undo2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AnnotationRecord,
  AnnotationToolType,
  AppSettings,
  DisplayUnitType,
  DocumentItem,
  DrawingUnitType,
  DxfEntity,
  DxfLayer,
  MeasurementRecord,
  MeasurementToolType,
  ParsedDxf,
  PhotoMarkerRecord,
  SnapMode,
  UNIT_FACTORS_FROM_MM,
  UNIT_TO_MM,
  UnitType,
} from '../types';
import { dxfToSvg, parseDxf } from '../utils/dxfParser';
import { convertDwgToDxf, parseDwgBuffer } from '../utils/dwgParser';
import { buildCalibratedDxf, exportCadToVectorPdf } from '../utils/cadPdfConverter';
import { PdfToCadModal } from './PdfToCadModal';

interface Cad2DViewerProps {
  doc: DocumentItem;
  settings: AppSettings;
  pdfDocuments?: DocumentItem[];
  onBack: () => void;
  onAddToHomeScreen: (doc: DocumentItem) => void;
  onExportSuccess: (targetFormat: string, bytes: number) => void;
  onOpenConvertedCad?: (fileName: string, dxfText: string) => void;
}

type ViewerMode = 'pan' | 'measure' | 'annotate' | 'photo';
type BottomTray = 'none' | 'draw' | 'measure' | 'photo' | 'layer' | 'layout' | 'toolbox' | 'settings';

const MEASURE_TOOLS: Array<{ id: MeasurementToolType; label: string; hint: string }> = [
  { id: 'distance', label: 'Distance', hint: 'Tap 2 points to measure exact length' },
  { id: 'continuous', label: 'Continuous', hint: 'Tap multiple points in chain (Finish to stop)' },
  { id: 'horizontal', label: 'Horizontal', hint: 'Tap 2 points for ΔX horizontal distance' },
  { id: 'vertical', label: 'Vertical', hint: 'Tap 2 points for ΔY vertical distance' },
  { id: 'area', label: 'Area', hint: 'Tap 3+ corners, then tap Finish to compute area' },
  { id: 'perimeter', label: 'Perimeter', hint: 'Tap 2+ points, then tap Finish for perimeter' },
  { id: 'rectangle-area', label: 'Rect Area', hint: 'Tap 2 opposite corners for W × H & Area' },
  { id: 'radius', label: 'Radius', hint: 'Tap any Circle/Arc (or 2 pts center→edge)' },
  { id: 'diameter', label: 'Diameter', hint: 'Tap any Circle/Arc (or 2 pts across)' },
  { id: 'angle', label: 'Angle', hint: 'Tap 3 points: Point A → Vertex → Point B' },
  { id: 'arc-length', label: 'Arc Len', hint: 'Tap any Arc (or 3 pts center→start→end)' },
  { id: 'coord-x', label: 'Coord X/Y', hint: 'Tap any point to read exact X, Y coordinates' },
  { id: 'slope', label: 'Slope %', hint: 'Tap 2 points to calculate slope % and angle' },
  { id: 'height', label: 'Height', hint: 'Tap 2 points for vertical elevation difference' },
  { id: 'lateral-area', label: 'Wall Area', hint: 'Tap wall line points → Perimeter × Wall Height' },
];

const DRAW_TOOLS: Array<{ id: AnnotationToolType; label: string }> = [
  { id: 'freehand', label: 'Freehand' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'circle', label: 'Circle' },
  { id: 'cloud', label: 'Rev Cloud' },
  { id: 'text', label: 'Text Note' },
  { id: 'marker', label: 'Pin Marker' },
];

// Exact 8 Comment Colors matching the uploaded CAD Color Setting screenshot (2 rows x 4 cols)
const COMMENT_COLORS = [
  '#c81e11', // Red
  '#76c828', // Lime Green
  '#df530d', // Orange (Default)
  '#ffffff', // White
  '#5e8ec4', // Steel Blue
  '#c41276', // Magenta
  '#e79a27', // Amber Gold
  '#154cc8', // Royal Blue
];
const MARKUP_COLORS = COMMENT_COLORS;
const MEASURE_COLORS = COMMENT_COLORS;

const DRAWING_UNITS: Array<{ value: DrawingUnitType; label: string }> = [
  { value: 'raw', label: 'Auto / Drawing Units' },
  { value: 'mm', label: 'Millimeters (mm)' },
  { value: 'cm', label: 'Centimeters (cm)' },
  { value: 'm', label: 'Meters (m)' },
  { value: 'in', label: 'Inches (in)' },
  { value: 'ft', label: 'Feet (ft)' },
  { value: 'yd', label: 'Yards (yd)' },
];

const DISPLAY_UNITS: Array<{ value: DisplayUnitType; label: string }> = [
  { value: 'same', label: 'Same as Drawing' },
  { value: 'ft-in', label: `Feet & Inches (ft'-in")` },
  { value: 'mm', label: 'mm' },
  { value: 'cm', label: 'cm' },
  { value: 'm', label: 'm' },
  { value: 'in', label: 'in' },
  { value: 'ft', label: 'ft' },
  { value: 'yd', label: 'yd' },
];

function formatFeetInches(totalInches: number, decimals: number): string {
  const sign = totalInches < 0 ? '-' : '';
  const absIn = Math.abs(totalInches);
  let feet = Math.floor(absIn / 12);
  let inches = absIn - feet * 12;
  const prec = Math.min(2, Math.max(0, decimals));
  const roundedIn = Number(inches.toFixed(prec));
  if (roundedIn >= 12) {
    feet += 1;
    inches = 0;
  } else {
    inches = roundedIn;
  }
  const inStr = prec === 0 ? `${Math.round(inches)}` : inches.toFixed(prec).replace(/\.0+$/, '');
  return `${sign}${feet}'-${inStr}"`;
}

function formatLinearMeasurement(
  rawDist: number,
  drawingUnit: DrawingUnitType,
  displayUnit: DisplayUnitType,
  calScale: number,
  decimals: number
): { value: number; unit: string; formatted: string } {
  const scaled = rawDist * calScale;
  if (displayUnit === 'same' || drawingUnit === 'raw') {
    const unitLabel = drawingUnit === 'raw' ? 'mm' : drawingUnit;
    const prec = unitLabel === 'mm' ? Math.min(decimals, 1) : decimals;
    const numStr = prec === 0 ? `${Math.round(scaled)}` : scaled.toFixed(prec).replace(/\.0+$/, '');
    return {
      value: scaled,
      unit: unitLabel,
      formatted: `${numStr} ${unitLabel}`,
    };
  }
  const mmVal = scaled * UNIT_TO_MM[drawingUnit];
  if (displayUnit === 'ft-in') {
    const totalInches = mmVal / 25.4;
    return {
      value: totalInches / 12,
      unit: 'ft-in',
      formatted: formatFeetInches(totalInches, decimals),
    };
  }
  const val = mmVal * UNIT_FACTORS_FROM_MM[displayUnit];
  const prec = displayUnit === 'mm' ? Math.min(decimals, 1) : decimals;
  const numStr = prec === 0 ? `${Math.round(val)}` : val.toFixed(prec).replace(/\.0+$/, '');
  return {
    value: val,
    unit: displayUnit,
    formatted: `${numStr} ${displayUnit}`,
  };
}

function formatAreaMeasurement(
  rawArea: number,
  drawingUnit: DrawingUnitType,
  displayUnit: DisplayUnitType,
  calScale: number,
  decimals: number
): { value: number; unit: string; formatted: string } {
  const scaledArea = rawArea * calScale * calScale;
  if (displayUnit === 'same' || drawingUnit === 'raw') {
    const unitLabel = drawingUnit === 'raw' ? 'u²' : `${drawingUnit}²`;
    return {
      value: scaledArea,
      unit: unitLabel,
      formatted: `${scaledArea.toFixed(decimals)} ${unitLabel}`,
    };
  }
  const mm2 = scaledArea * UNIT_TO_MM[drawingUnit] * UNIT_TO_MM[drawingUnit];
  const targetUnit: UnitType = displayUnit === 'ft-in' ? 'ft' : displayUnit;
  const f = UNIT_FACTORS_FROM_MM[targetUnit];
  const val = mm2 * f * f;
  return {
    value: val,
    unit: `${targetUnit}²`,
    formatted: `${val.toFixed(decimals)} ${targetUnit}²`,
  };
}

function closestPointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return { x: x1, y: y1 };
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return { x: x1 + t * dx, y: y1 + t * dy };
}

function segmentIntersection(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number
): { x: number; y: number } | null {
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02) {
    return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
  }
  return null;
}

function perpendicularFootOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number } | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return null;
  const t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0 || t > 1) return null;
  return { x: x1 + t * dx, y: y1 + t * dy };
}

function computeDimGeometry(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  dimOffsetWorld: number,
  tool: MeasurementToolType
): {
  d1: { x: number; y: number };
  d2: { x: number; y: number };
  mid: { x: number; y: number };
  nx: number;
  ny: number;
} {
  if (tool === 'horizontal') {
    const baseY = p1.y + dimOffsetWorld;
    const d1 = { x: p1.x, y: baseY };
    const d2 = { x: p2.x, y: baseY };
    return { d1, d2, mid: { x: (d1.x + d2.x) / 2, y: baseY }, nx: 0, ny: 1 };
  }
  if (tool === 'vertical' || tool === 'height') {
    const baseX = p1.x + dimOffsetWorld;
    const d1 = { x: baseX, y: p1.y };
    const d2 = { x: baseX, y: p2.y };
    return { d1, d2, mid: { x: baseX, y: (d1.y + d2.y) / 2 }, nx: 1, ny: 0 };
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const d1 = { x: p1.x + nx * dimOffsetWorld, y: p1.y + ny * dimOffsetWorld };
  const d2 = { x: p2.x + nx * dimOffsetWorld, y: p2.y + ny * dimOffsetWorld };
  return { d1, d2, mid: { x: (d1.x + d2.x) / 2, y: (d1.y + d2.y) / 2 }, nx, ny };
}

function drawCadArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number,
  size = 10
) {
  const ang = Math.atan2(tipY - fromY, tipX - fromX);
  ctx.beginPath();
  ctx.moveTo(tipX - size * Math.cos(ang - 0.36), tipY - size * Math.sin(ang - 0.36));
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(ang + 0.36), tipY - size * Math.sin(ang + 0.36));
  ctx.stroke();
}

function drawWhiteAdjustBox(ctx: CanvasRenderingContext2D, x: number, y: number, active = false) {
  ctx.save();
  const s = active ? 16 : 13;
  ctx.fillStyle = active ? 'rgba(56, 189, 248, 0.35)' : 'rgba(255, 255, 255, 0.16)';
  ctx.strokeStyle = active ? '#38bdf8' : '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.fillRect(x - s / 2, y - s / 2, s, s);
  ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  ctx.beginPath();
  ctx.arc(x, y, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

function polygonArea(pts: Array<{ x: number; y: number }>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(sum) / 2;
}

function polygonCentroid(pts: Array<{ x: number; y: number }>): { x: number; y: number } {
  if (pts.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / pts.length, y: sy / pts.length };
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bgColor = 'rgba(8, 16, 32, 0.92)',
  borderColor = '#f87171',
  textColor = '#fecaca'
) {
  ctx.save();
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metrics = ctx.measureText(text);
  const padX = 7;
  const boxW = metrics.width + padX * 2;
  const boxH = 22;
  const bx = x - boxW / 2;
  const by = y - boxH / 2;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function loadSavedMeasurements(docId: string): MeasurementRecord[] {
  try {
    const raw = localStorage.getItem(`sn_cad_measures_${docId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MeasurementRecord[]) : [];
  } catch {
    return [];
  }
}

function loadSavedScale(docId: string, fallback = 1): number {
  try {
    const raw = localStorage.getItem(`sn_cad_scale_${docId}`);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

export const Cad2DViewer: React.FC<Cad2DViewerProps> = ({
  doc,
  settings,
  pdfDocuments = [],
  onBack,
  onAddToHomeScreen,
  onExportSuccess,
  onOpenConvertedCad,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const isSvg = doc.extension.toLowerCase() === 'svg';
  const isDwg = doc.extension.toLowerCase() === 'dwg';

  const [dwgParsed, setDwgParsed] = useState<ParsedDxf | null>(null);
  const [dwgLoading, setDwgLoading] = useState(false);
  const [dwgError, setDwgError] = useState<string | null>(null);

  // Decode binary DWG offline via LibreDWG WASM
  useEffect(() => {
    if (!isDwg) {
      setDwgParsed(null);
      setDwgError(null);
      setDwgLoading(false);
      return;
    }
    let cancelled = false;
    setDwgLoading(true);
    setDwgError(null);

    (async () => {
      try {
        let buf: ArrayBuffer | undefined = doc.rawBytes;
        if (!buf && doc.dataUrl) {
          const res = await fetch(doc.dataUrl);
          buf = await res.arrayBuffer();
        }
        if (!buf) {
          throw new Error('DWG file data is missing. Please re-import the file.');
        }
        const result = await parseDwgBuffer(buf);
        if (!cancelled) {
          setDwgParsed(result);
          setDwgLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setDwgError(err instanceof Error ? err.message : 'Failed to parse DWG drawing.');
          setDwgLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [doc, isDwg]);

  const parsed: ParsedDxf = useMemo(() => {
    if (isDwg) {
      return (
        dwgParsed || {
          entities: [],
          layers: [],
          bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
          entityCounts: {},
          units: 'mm',
          drawingUnit: 'raw',
          layouts: ['Model', 'Layout1'],
        }
      );
    }
    if (isSvg || !doc.textContent) {
      return {
        entities: [],
        layers: [],
        bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
        entityCounts: {},
        units: 'mm',
        drawingUnit: 'mm',
        layouts: ['Model'],
      };
    }
    return parseDxf(doc.textContent);
  }, [doc.textContent, isSvg, isDwg, dwgParsed]);

  // Layers & layout state
  const [layers, setLayers] = useState<DxfLayer[]>(parsed.layers);
  const [layerSearch, setLayerSearch] = useState('');
  const [activeLayout, setActiveLayout] = useState('Model');

  // Viewport transform
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotationDeg, setRotationDeg] = useState(0);
  const [bgColor, setBgColor] = useState<AppSettings['drawingBg']>(() => {
    try {
      const saved = localStorage.getItem('sn_cad_bg_color') as AppSettings['drawingBg'] | null;
      return saved || '#000000';
    } catch {
      return settings.drawingBg || '#000000';
    }
  });
  const [drawingColorMode, setDrawingColorMode] = useState<'original' | 'bw'>(() => {
    try {
      const saved = localStorage.getItem('sn_cad_drawing_color_mode');
      return saved === 'bw' ? 'bw' : 'original';
    } catch {
      return 'original';
    }
  });
  const [settingsTab, setSettingsTab] = useState<'color' | 'display'>('color');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Active mode & trays (exact 7-tool bottom bar)
  const [mode, setMode] = useState<ViewerMode>('pan');
  const [activeTray, setActiveTray] = useState<BottomTray>('none');
  const [measureTool, setMeasureTool] = useState<MeasurementToolType>('distance');
  const [annotateTool, setAnnotateTool] = useState<AnnotationToolType>('freehand');
  const [markupColor, setMarkupColor] = useState('#df530d');

  // Accurate unit & calibration state (mm default for architectural CAD plans)
  const [drawingUnit, setDrawingUnit] = useState<DrawingUnitType>(
    parsed.drawingUnit === 'raw' ? 'mm' : parsed.drawingUnit
  );
  const [displayUnit, setDisplayUnit] = useState<DisplayUnitType>(
    parsed.lunitsCode === 4 ? 'ft-in' : 'same'
  );
  const [calibrationScale, setCalibrationScale] = useState<number>(() =>
    loadSavedScale(doc.id, settings.drawingScale || 1)
  );
  const [decimals, setDecimals] = useState<number>(0);
  const [wallHeight, setWallHeight] = useState<number>(settings.lateralHeight || 3000);

  // Calibrate & DWG<->PDF Converter Modal state
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [calibrateInput, setCalibrateInput] = useState('');
  const [calibrateUnit, setCalibrateUnit] = useState<UnitType>('mm');
  const [editMeasureVal, setEditMeasureVal] = useState('');
  const [dwgToPdfOpen, setDwgToPdfOpen] = useState(false);
  const [pdfPaper, setPdfPaper] = useState<'auto' | 'a4' | 'a3' | 'a2'>('a3');
  const [pdfOrient, setPdfOrient] = useState<'landscape' | 'portrait'>('landscape');
  const [pdfBg, setPdfBg] = useState<'white' | 'black'>('white');
  const [pdfColorMode, setPdfColorMode] = useState<'original' | 'bw'>('original');
  const [pdfIncludeMeasures, setPdfIncludeMeasures] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfToCadOpen, setPdfToCadOpen] = useState(false);

  // Visibility & snap preferences
  const [showGrid, setShowGrid] = useState(settings.showGrid);
  const [showCrosshair, setShowCrosshair] = useState(settings.showCrosshair);
  const [showMeasurements, setShowMeasurements] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [showPhotos, setShowPhotos] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapOnlyLock, setSnapOnlyLock] = useState(true);
  const [snapModes, setSnapModes] = useState<SnapMode[]>(
    settings.snapModes.length > 0 ? settings.snapModes : ['endpoint', 'midpoint', 'center', 'intersection', 'perpendicular', 'nearest']
  );

  // Measurements (persisted per drawing until manually deleted!), Annotations, Undo/Redo, Photos
  const [activePoints, setActivePoints] = useState<Array<{ x: number; y: number }>>([]);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>(() => loadSavedMeasurements(doc.id));
  const [defaultMeasureColor, setDefaultMeasureColor] = useState<string>(() => {
    try {
      return localStorage.getItem('sn_cad_comment_color') || '#df530d';
    } catch {
      return '#df530d';
    }
  });
  const [selectedMeasureId, setSelectedMeasureId] = useState<string | null>(null);
  const [editColorPopoverOpen, setEditColorPopoverOpen] = useState<boolean>(false);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationRecord[]>([]);
  const [draftAnnotation, setDraftAnnotation] = useState<AnnotationRecord | null>(null);
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');

  const [photoMarkers, setPhotoMarkers] = useState<PhotoMarkerRecord[]>([]);
  const [pendingPhotoDataUrl, setPendingPhotoDataUrl] = useState<string | null>(null);
  const [pendingPhotoCaption, setPendingPhotoCaption] = useState('');
  const [viewingPhoto, setViewingPhoto] = useState<PhotoMarkerRecord | null>(null);

  // Search text inside drawing
  const [textQuery, setTextQuery] = useState('');
  const [highlightedEntityId, setHighlightedEntityId] = useState<string | null>(null);

  // Cursor / snap / status toast
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [snappedPoint, setSnappedPoint] = useState<{ x: number; y: number; type: string } | null>(null);
  const [viewerNotice, setViewerNotice] = useState<string | null>(null);
  /** False = 1-finger pans freely + clean tap places snapped point; True = 1-finger slide aims Loupe */
  const [loupeAimMode, setLoupeAimMode] = useState(false);
  const [loupeScreen, setLoupeScreen] = useState<{ sx: number; sy: number } | null>(null);
  const [activeDimHandle, setActiveDimHandle] = useState<'p1' | 'p2' | 'offset' | null>(null);
  const [showMeasureList, setShowMeasureList] = useState(false);
  const [showScaleSheet, setShowScaleSheet] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startScreenX: number;
    startScreenY: number;
    origOffsetX: number;
    origOffsetY: number;
    moved: boolean;
    cancelledByPinch: boolean;
    downAt: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startScreenX: 0,
    startScreenY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    moved: false,
    cancelledByPinch: false,
    downAt: 0,
  });

  const handleDragRef = useRef<{
    active: boolean;
    measureId: string | null;
    handle: 'p1' | 'p2' | 'offset' | null;
  }>({
    active: false,
    measureId: null,
    handle: null,
  });

  const loupeDragRef = useRef<{
    active: boolean;
    cancelledByPinch: boolean;
  }>({
    active: false,
    cancelledByPinch: false,
  });

  const activePointersRef = useRef<Set<number>>(new Set());
  const pinchGuardRef = useRef<{
    multiTouchSeen: boolean;
    cooldownUntil: number;
  }>({
    multiTouchSeen: false,
    cooldownUntil: 0,
  });

  const pinchRef = useRef<{
    active: boolean;
    dist: number;
    midX: number;
    midY: number;
    startScale: number;
    startOffsetX: number;
    startOffsetY: number;
  }>({
    active: false,
    dist: 0,
    midX: 0,
    midY: 0,
    startScale: 1,
    startOffsetX: 0,
    startOffsetY: 0,
  });

  const showNotice = useCallback((msg: string) => {
    setViewerNotice(msg);
    window.setTimeout(() => setViewerNotice(null), 2400);
  }, []);

  // Load persisted measurements & calibration scale whenever switching to a different document
  useEffect(() => {
    setMeasurements(loadSavedMeasurements(doc.id));
    setCalibrationScale(loadSavedScale(doc.id, 1));
    setSelectedMeasureId(null);
    setEditColorPopoverOpen(false);
    setActivePoints([]);
  }, [doc.id]);

  // Persist measurements, calibration scale & color preferences automatically!
  useEffect(() => {
    try {
      localStorage.setItem(`sn_cad_measures_${doc.id}`, JSON.stringify(measurements));
    } catch {
      // ignore storage quota errors
    }
  }, [doc.id, measurements]);

  useEffect(() => {
    try {
      localStorage.setItem(`sn_cad_scale_${doc.id}`, String(calibrationScale));
    } catch {
      // ignore
    }
  }, [doc.id, calibrationScale]);

  useEffect(() => {
    try {
      localStorage.setItem('sn_cad_bg_color', bgColor);
      localStorage.setItem('sn_cad_drawing_color_mode', drawingColorMode);
      localStorage.setItem('sn_cad_comment_color', defaultMeasureColor);
    } catch {
      // ignore
    }
  }, [bgColor, drawingColorMode, defaultMeasureColor]);

  // Sync layers & detected units when parsed changes (WITHOUT wiping saved measurements or scale!)
  useEffect(() => {
    setLayers(parsed.layers);
    setDrawingUnit(parsed.drawingUnit === 'raw' ? 'mm' : parsed.drawingUnit);
    setDisplayUnit(parsed.lunitsCode === 4 ? 'ft-in' : 'same');
    setActiveLayout(parsed.layouts?.[0] || 'Model');
    setActivePoints([]);
    setActiveDimHandle(null);
  }, [parsed]);

  // Re-format all saved measurements dynamically whenever unit / calibration / decimals change!
  const formattedMeasurements = useMemo(() => {
    return measurements.map((m) => {
      if (m.kind === 'linear') {
        const res = formatLinearMeasurement(m.rawValue, drawingUnit, displayUnit, calibrationScale, decimals);
        let extra = '';
        if (m.tool === 'coord-x' && m.dxRaw !== undefined && m.dyRaw !== undefined) {
          const fx = formatLinearMeasurement(m.dxRaw, drawingUnit, displayUnit, calibrationScale, decimals);
          const fy = formatLinearMeasurement(m.dyRaw, drawingUnit, displayUnit, calibrationScale, decimals);
          return {
            ...m,
            value: fx.value,
            unit: fx.unit,
            formatted: m.customFormatted || `X: ${fx.formatted}, Y: ${fy.formatted}`,
          };
        }
        if (m.tool === 'distance' && m.dxRaw !== undefined && m.dyRaw !== undefined) {
          const fdx = formatLinearMeasurement(m.dxRaw, drawingUnit, displayUnit, calibrationScale, decimals);
          const fdy = formatLinearMeasurement(m.dyRaw, drawingUnit, displayUnit, calibrationScale, decimals);
          extra = ` (ΔX ${fdx.formatted}, ΔY ${fdy.formatted})`;
        }
        return {
          ...m,
          value: res.value,
          unit: res.unit,
          formatted: m.customFormatted || res.formatted,
          label: m.tool === 'distance' ? `Distance${extra}` : m.label,
        };
      }
      if (m.kind === 'area') {
        const res = formatAreaMeasurement(m.rawValue, drawingUnit, displayUnit, calibrationScale, decimals);
        return { ...m, value: res.value, unit: res.unit, formatted: m.customFormatted || res.formatted };
      }
      if (m.kind === 'angle') {
        return { ...m, value: m.rawValue, unit: '°', formatted: m.customFormatted || `${m.rawValue.toFixed(decimals)}°` };
      }
      // slope
      const deg = (Math.atan(m.rawValue / 100) * 180) / Math.PI;
      return {
        ...m,
        value: m.rawValue,
        unit: '%',
        formatted: m.customFormatted || `${m.rawValue.toFixed(decimals)}% (${deg.toFixed(1)}°)`,
      };
    });
  }, [measurements, drawingUnit, displayUnit, calibrationScale, decimals]);

  const visibleLayerSet = useMemo(() => {
    const s = new Set<string>();
    layers.forEach((l) => {
      if (l.visible) s.add(l.name);
    });
    return s;
  }, [layers]);

  const textSearchResults = useMemo(() => {
    const q = textQuery.trim().toLowerCase();
    if (!q) return [];
    return parsed.entities
      .filter((e) => e.type === 'TEXT' && e.text && e.text.toLowerCase().includes(q))
      .slice(0, 40);
  }, [parsed.entities, textQuery]);

  // Fit drawing to canvas
  const fitToScreen = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 500;
    const { minX, minY, maxX, maxY } = parsed.bounds;
    const drawW = Math.max(1e-3, maxX - minX);
    const drawH = Math.max(1e-3, maxY - minY);
    const nextScale = Math.min((w * 0.84) / drawW, (h * 0.84) / drawH);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    setScale(nextScale);
    setOffset({
      x: w / 2 - midX * nextScale,
      y: h / 2 + midY * nextScale,
    });
    setRotationDeg(0);
  }, [parsed.bounds]);

  useEffect(() => {
    fitToScreen();
    const onResize = () => fitToScreen();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitToScreen]);

  // Coordinate transforms (with rotation around canvas center)
  const worldToScreen = useCallback(
    (wx: number, wy: number) => {
      const canvas = canvasRef.current;
      const w = canvas ? canvas.getBoundingClientRect().width : 800;
      const h = canvas ? canvas.getBoundingClientRect().height : 500;
      const ux = wx * scale + offset.x;
      const uy = -wy * scale + offset.y;
      if (rotationDeg === 0) return { x: ux, y: uy };
      const rad = (rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = ux - w / 2;
      const dy = uy - h / 2;
      return {
        x: w / 2 + dx * cos - dy * sin,
        y: h / 2 + dx * sin + dy * cos,
      };
    },
    [scale, offset, rotationDeg]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number) => {
      const canvas = canvasRef.current;
      const w = canvas ? canvas.getBoundingClientRect().width : 800;
      const h = canvas ? canvas.getBoundingClientRect().height : 500;
      let ux = sx;
      let uy = sy;
      if (rotationDeg !== 0) {
        const rad = (-rotationDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const dx = sx - w / 2;
        const dy = sy - h / 2;
        ux = w / 2 + dx * cos - dy * sin;
        uy = h / 2 + dx * sin + dy * cos;
      }
      return {
        x: (ux - offset.x) / scale,
        y: -(uy - offset.y) / scale,
      };
    },
    [scale, offset, rotationDeg]
  );

  // Ultra-Accurate Magnetic Object Snapping (END, INT wall-corner intersections, PERP, CEN, MID, NEAR)
  const findSnapPoint = useCallback(
    (
      worldPt: { x: number; y: number },
      refOrigin?: { x: number; y: number }
    ): { x: number; y: number; type: string } | null => {
      if (!snapEnabled || parsed.entities.length === 0) return null;
      const thresholdWorld = 42 / scale; // Generous 42px touch snap radius so corners lock effortlessly
      let best: { x: number; y: number; type: string; dist: number; priority: number } | null = null;

      const wantEnd = snapModes.includes('endpoint');
      const wantMid = snapModes.includes('midpoint');
      const wantCen = snapModes.includes('center');
      const wantNear = snapModes.includes('nearest');

      const consider = (x: number, y: number, type: string, priority: number) => {
        const d = Math.hypot(worldPt.x - x, worldPt.y - y);
        if (d < thresholdWorld) {
          if (
            !best ||
            priority < best.priority ||
            (priority === best.priority && d < best.dist)
          ) {
            best = { x, y, type, dist: d, priority };
          }
        }
      };

      const nearbySegs: Array<{ seg: [number, number, number, number]; dist: number }> = [];
      const pad = thresholdWorld * 1.35;

      const trackSegment = (x1: number, y1: number, x2: number, y2: number) => {
        const minX = Math.min(x1, x2) - pad;
        const maxX = Math.max(x1, x2) + pad;
        const minY = Math.min(y1, y2) - pad;
        const maxY = Math.max(y1, y2) + pad;
        if (worldPt.x >= minX && worldPt.x <= maxX && worldPt.y >= minY && worldPt.y <= maxY) {
          const np = closestPointOnSegment(worldPt.x, worldPt.y, x1, y1, x2, y2);
          const segDist = Math.hypot(worldPt.x - np.x, worldPt.y - np.y);
          if (segDist <= pad) {
            nearbySegs.push({ seg: [x1, y1, x2, y2], dist: segDist });
          }
          if (refOrigin) {
            const pf = perpendicularFootOnSegment(refOrigin.x, refOrigin.y, x1, y1, x2, y2);
            if (pf) consider(pf.x, pf.y, 'PERP', 2);
          }
          if (wantNear) {
            consider(np.x, np.y, 'NEAR', 3);
          }
        }
      };

      for (const e of parsed.entities) {
        if (!visibleLayerSet.has(e.layer)) continue;

        if (e.type === 'LINE' && e.x1 !== undefined && e.y1 !== undefined && e.x2 !== undefined && e.y2 !== undefined) {
          if (wantEnd) {
            consider(e.x1, e.y1, 'END', 1);
            consider(e.x2, e.y2, 'END', 1);
          }
          if (wantMid) {
            consider((e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2, 'MID', 2);
          }
          trackSegment(e.x1, e.y1, e.x2, e.y2);
        } else if ((e.type === 'CIRCLE' || e.type === 'ARC') && e.cx !== undefined && e.cy !== undefined) {
          if (wantCen) {
            consider(e.cx, e.cy, 'CEN', 2);
          }
          if (wantEnd && e.radius) {
            if (e.type === 'CIRCLE') {
              consider(e.cx + e.radius, e.cy, 'QUAD', 2);
              consider(e.cx - e.radius, e.cy, 'QUAD', 2);
              consider(e.cx, e.cy + e.radius, 'QUAD', 2);
              consider(e.cx, e.cy - e.radius, 'QUAD', 2);
            } else if (e.startAngle !== undefined && e.endAngle !== undefined) {
              const sRad = (e.startAngle * Math.PI) / 180;
              const eRad = (e.endAngle * Math.PI) / 180;
              consider(e.cx + e.radius * Math.cos(sRad), e.cy + e.radius * Math.sin(sRad), 'END', 1);
              consider(e.cx + e.radius * Math.cos(eRad), e.cy + e.radius * Math.sin(eRad), 'END', 1);
            }
          }
          if (wantNear && e.radius) {
            const distFromCenter = Math.hypot(worldPt.x - e.cx, worldPt.y - e.cy);
            if (distFromCenter > 1e-6 && Math.abs(distFromCenter - e.radius) < thresholdWorld) {
              const ang = Math.atan2(worldPt.y - e.cy, worldPt.x - e.cx);
              consider(e.cx + e.radius * Math.cos(ang), e.cy + e.radius * Math.sin(ang), 'NEAR', 3);
            }
          }
        } else if (e.type === 'LWPOLYLINE' && e.points && e.points.length >= 2) {
          const pts = e.points;
          for (let i = 0; i < pts.length; i++) {
            const p1 = pts[i];
            if (wantEnd) consider(p1.x, p1.y, 'END', 1);
            const nextIdx = i + 1 < pts.length ? i + 1 : e.closed ? 0 : -1;
            if (nextIdx !== -1) {
              const p2 = pts[nextIdx];
              if (wantMid) consider((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, 'MID', 2);
              trackSegment(p1.x, p1.y, p2.x, p2.y);
            }
          }
        } else if (e.type === 'POINT' && e.cx !== undefined && e.cy !== undefined) {
          if (wantEnd) consider(e.cx, e.cy, 'NODE', 1);
        }
      }

      // Wall-corner Line-Line Intersection (INT) snapping — sorted by proximity, up to 120 segments!
      if (wantEnd && nearbySegs.length >= 2) {
        nearbySegs.sort((a, b) => a.dist - b.dist);
        const cap = Math.min(nearbySegs.length, 120);
        for (let i = 0; i < cap; i++) {
          const a = nearbySegs[i].seg;
          for (let j = i + 1; j < cap; j++) {
            const b = nearbySegs[j].seg;
            const hit = segmentIntersection(a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3]);
            if (hit) consider(hit.x, hit.y, 'INT', 1);
          }
        }
      }

      if (!best) return null;
      const found = best as { x: number; y: number; type: string; dist: number; priority: number };
      return { x: found.x, y: found.y, type: found.type };
    },
    [parsed.entities, visibleLayerSet, snapEnabled, snapModes, scale]
  );

  // Find a Circle or Arc under tap for 1-tap Radius / Diameter / Arc-Length
  const findNearestCircleOrArc = useCallback(
    (worldPt: { x: number; y: number }): DxfEntity | null => {
      const thresholdWorld = 24 / scale;
      let bestEnt: DxfEntity | null = null;
      let bestDist = Infinity;
      for (const e of parsed.entities) {
        if (!visibleLayerSet.has(e.layer)) continue;
        if ((e.type === 'CIRCLE' || e.type === 'ARC') && e.cx !== undefined && e.cy !== undefined && e.radius) {
          const dCenter = Math.hypot(worldPt.x - e.cx, worldPt.y - e.cy);
          const dEdge = Math.abs(dCenter - e.radius);
          const d = Math.min(dCenter, dEdge);
          if (d < thresholdWorld && d < bestDist) {
            bestDist = d;
            bestEnt = e;
          }
        }
      }
      return bestEnt;
    },
    [parsed.entities, visibleLayerSet, scale]
  );

  // Hit-test photo marker pins
  const findPhotoMarkerAtScreen = useCallback(
    (sx: number, sy: number): PhotoMarkerRecord | null => {
      if (!showPhotos) return null;
      for (let i = photoMarkers.length - 1; i >= 0; i--) {
        const pm = photoMarkers[i];
        const sp = worldToScreen(pm.x, pm.y);
        if (Math.hypot(sp.x - sx, sp.y - sy) <= 22) {
          return pm;
        }
      }
      return null;
    },
    [photoMarkers, showPhotos, worldToScreen]
  );

  // Center & zoom to a searched TEXT entity
  const focusEntity = (ent: DxfEntity) => {
    const canvas = canvasRef.current;
    if (!canvas || ent.x1 === undefined || ent.y1 === undefined) return;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 500;
    const targetScale = Math.max(scale, (Math.min(w, h) * 0.08) / Math.max(1, ent.height || 10));
    setScale(targetScale);
    setOffset({
      x: w / 2 - ent.x1 * targetScale,
      y: h / 2 + ent.y1 * targetScale,
    });
    setHighlightedEntityId(ent.id);
    setActiveTray('none');
    showNotice(`Focused "${ent.text}"`);
  };

  // Hit-test ANY saved measurement on canvas (linear, area, angle, coord) so tapping selects it for Edit / Color / Move / Delete!
  const findMeasurementAtScreen = useCallback(
    (sx: number, sy: number): MeasurementRecord | null => {
      if (!showMeasurements) return null;
      for (const m of measurements) {
        if (!m.points || m.points.length === 0) continue;
        if (m.points.length === 2 && m.tool !== 'coord-x') {
          const geom = computeDimGeometry(m.points[0], m.points[1], m.dimOffset || 0, m.tool);
          const s1 = worldToScreen(geom.d1.x, geom.d1.y);
          const s2 = worldToScreen(geom.d2.x, geom.d2.y);
          const sMid = worldToScreen(geom.mid.x, geom.mid.y);
          if (Math.hypot(sx - sMid.x, sy - sMid.y) <= 30) return m;
          const closest = closestPointOnSegment(sx, sy, s1.x, s1.y, s2.x, s2.y);
          if (Math.hypot(sx - closest.x, sy - closest.y) <= 18) return m;
        } else if (m.kind === 'area' && m.points.length >= 3) {
          const sPts = m.points.map((p) => worldToScreen(p.x, p.y));
          const c = polygonCentroid(sPts);
          if (Math.hypot(sx - c.x, sy - c.y) <= 34) return m;
        } else if (m.kind === 'angle' && m.points.length === 3) {
          const v = worldToScreen(m.points[1].x, m.points[1].y);
          if (Math.hypot(sx - v.x, sy - v.y) <= 34) return m;
        } else {
          const sp = worldToScreen(m.points[0].x, m.points[0].y);
          if (Math.hypot(sx - sp.x, sy - sp.y) <= 28) return m;
        }
      }
      return null;
    },
    [measurements, showMeasurements, worldToScreen]
  );

  // Record a completed measurement permanently (returns its new ID so it can be auto-selected!)
  const pushMeasurement = useCallback(
    (
      tool: MeasurementToolType,
      label: string,
      rawValue: number,
      kind: MeasurementRecord['kind'],
      pts: Array<{ x: number; y: number }>,
      extra?: { dxRaw?: number; dyRaw?: number; dimOffset?: number; color?: string }
    ): string => {
      const id = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const rec: MeasurementRecord = {
        id,
        tool,
        label,
        rawValue,
        kind,
        value: rawValue,
        formatted: `${Math.round(rawValue)}`,
        unit: drawingUnit === 'raw' ? 'mm' : drawingUnit,
        points: pts,
        dimOffset: extra?.dimOffset ?? 0,
        color: extra?.color || defaultMeasureColor,
        dxRaw: extra?.dxRaw,
        dyRaw: extra?.dyRaw,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMeasurements((prev) => [rec, ...prev]);
      return id;
    },
    [drawingUnit, defaultMeasureColor]
  );

  // Live-update a saved linear measurement's endpoints or perpendicular offset (when dragging white □ handles or line!)
  const updateSavedLinearMeasurement = useCallback(
    (
      id: string,
      updater: (m: MeasurementRecord) => { p1: { x: number; y: number }; p2: { x: number; y: number }; dimOffset: number }
    ) => {
      setMeasurements((prev) =>
        prev.map((m) => {
          if (m.id !== id || m.points.length !== 2) return m;
          const next = updater(m);
          const dx = Math.abs(next.p2.x - next.p1.x);
          const dy = Math.abs(next.p2.y - next.p1.y);
          const dist = Math.hypot(dx, dy);
          let rawValue = dist;
          if (m.tool === 'horizontal') rawValue = dx;
          else if (m.tool === 'vertical' || m.tool === 'height') rawValue = dy;
          else if (m.tool === 'slope') rawValue = dx > 1e-6 ? (dy / dx) * 100 : 999.9;
          return {
            ...m,
            points: [next.p1, next.p2],
            dimOffset: next.dimOffset,
            rawValue,
            value: rawValue,
            customFormatted: undefined, // live recalculation whenever endpoints are dragged!
            dxRaw: m.tool === 'distance' || m.tool === 'point-to-point' ? dx : m.dxRaw,
            dyRaw: m.tool === 'distance' || m.tool === 'point-to-point' ? dy : m.dyRaw,
          };
        })
      );
    },
    []
  );

  // Finish multi-point measurements (Area, Perimeter, Continuous, Wall Area)
  const finishMultiPointMeasure = useCallback(() => {
    if (activePoints.length < 2) {
      setActivePoints([]);
      return;
    }
    if (measureTool === 'area' || measureTool === 'polygon-area') {
      if (activePoints.length < 3) {
        showNotice('Tap at least 3 points for Area');
        return;
      }
      const areaRaw = polygonArea(activePoints);
      const id = pushMeasurement(measureTool, 'Area', areaRaw, 'area', [...activePoints]);
      setSelectedMeasureId(id);
      setActivePoints([]);
      return;
    }
    if (measureTool === 'perimeter' || measureTool === 'continuous' || measureTool === 'multi-point') {
      let total = 0;
      for (let i = 1; i < activePoints.length; i++) {
        total += Math.hypot(
          activePoints[i].x - activePoints[i - 1].x,
          activePoints[i].y - activePoints[i - 1].y
        );
      }
      const id = pushMeasurement(
        measureTool,
        measureTool === 'perimeter' ? 'Perimeter' : 'Total Length',
        total,
        'linear',
        [...activePoints]
      );
      setSelectedMeasureId(id);
      setActivePoints([]);
      return;
    }
    if (measureTool === 'lateral-area') {
      let perim = 0;
      for (let i = 1; i < activePoints.length; i++) {
        perim += Math.hypot(
          activePoints[i].x - activePoints[i - 1].x,
          activePoints[i].y - activePoints[i - 1].y
        );
      }
      const id = pushMeasurement('lateral-area', `Wall Area (H=${wallHeight})`, perim * wallHeight, 'area', [
        ...activePoints,
      ]);
      setSelectedMeasureId(id);
      setActivePoints([]);
    }
  }, [activePoints, measureTool, pushMeasurement, showNotice, wallHeight]);

  // Handle clean tap (or loupe release) in Measure mode — instant exact corner snap + instant permanent save!
  const handleMeasureTap = useCallback(
    (worldPt: { x: number; y: number }) => {
      // 1-tap Circle/Arc direct math detection for Radius / Diameter / Arc Length
      if (
        activePoints.length === 0 &&
        (measureTool === 'radius' || measureTool === 'diameter' || measureTool === 'arc-length')
      ) {
        const hit = findNearestCircleOrArc(worldPt);
        if (hit && hit.cx !== undefined && hit.cy !== undefined && hit.radius) {
          const edgePt = { x: hit.cx + hit.radius, y: hit.cy };
          if (measureTool === 'radius') {
            const id = pushMeasurement('radius', 'Radius', hit.radius, 'linear', [{ x: hit.cx, y: hit.cy }, edgePt]);
            setSelectedMeasureId(id);
            showNotice('Circle/Arc radius saved!');
            return;
          }
          if (measureTool === 'diameter') {
            const id = pushMeasurement(
              'diameter',
              'Diameter',
              hit.radius * 2,
              'linear',
              [
                { x: hit.cx - hit.radius, y: hit.cy },
                { x: hit.cx + hit.radius, y: hit.cy },
              ]
            );
            setSelectedMeasureId(id);
            showNotice('Circle/Arc diameter saved!');
            return;
          }
          if (measureTool === 'arc-length') {
            let sweepDeg = 360;
            if (hit.type === 'ARC' && hit.startAngle !== undefined && hit.endAngle !== undefined) {
              sweepDeg = (hit.endAngle - hit.startAngle + 360) % 360;
              if (sweepDeg <= 0) sweepDeg = 360;
            }
            const arcLen = hit.radius * ((sweepDeg * Math.PI) / 180);
            const id = pushMeasurement('arc-length', `Arc (${sweepDeg.toFixed(1)}°)`, arcLen, 'linear', [
              { x: hit.cx, y: hit.cy },
              edgePt,
            ]);
            setSelectedMeasureId(id);
            showNotice('Arc length saved!');
            return;
          }
        }
      }

      // Compute FRESH synchronous magnetic snap right at exact tap coordinate (uses P1 for PERP 90° snapping!)
      const refOrigin = activePoints.length > 0 ? activePoints[activePoints.length - 1] : undefined;
      const freshSnap = findSnapPoint(worldPt, refOrigin);
      setSnappedPoint(freshSnap);

      // Snap-Lock Mode: when ON & drawing has geometry, only accept exact snapped corners/lines so points NEVER miss!
      if (snapEnabled && snapOnlyLock && parsed.entities.length > 0 && !freshSnap) {
        showNotice('Satik corner ya line ke paas tap karein (Snap Lock ON)');
        return;
      }

      const pt = freshSnap ? { x: freshSnap.x, y: freshSnap.y } : worldPt;

      // Single-point coordinate tool
      if (measureTool === 'coord-x' || measureTool === 'coord-y' || measureTool === 'coord-z') {
        const id = pushMeasurement('coord-x', 'Coordinates', pt.x, 'linear', [pt], { dxRaw: pt.x, dyRaw: pt.y });
        setSelectedMeasureId(id);
        return;
      }

      const nextPts = [...activePoints, pt];

      // 2-point tools -> 1st tap locks Start Point, 2nd tap IMMEDIATELY SAVES permanently & selects with white □ + red ✎ / × buttons!
      if (
        [
          'distance',
          'point-to-point',
          'horizontal',
          'vertical',
          'height',
          'radius',
          'diameter',
          'rectangle-area',
          'slope',
        ].includes(measureTool)
      ) {
        if (nextPts.length < 2) {
          setSelectedMeasureId(null);
          setEditColorPopoverOpen(false);
          setActivePoints(nextPts);
          if (freshSnap) {
            showNotice(`Point 1 locked (${freshSnap.type}) — ab 2nd corner par tap karein`);
          }
          return;
        }
        const [a, b] = nextPts;
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        const dist = Math.hypot(dx, dy);

        let newId = '';
        if (measureTool === 'rectangle-area') {
          const rectPts = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
          newId = pushMeasurement('rectangle-area', 'Rect Area', dx * dy, 'area', rectPts);
        } else if (measureTool === 'distance' || measureTool === 'point-to-point') {
          newId = pushMeasurement('distance', 'Distance', dist, 'linear', [a, b], {
            dxRaw: dx,
            dyRaw: dy,
            dimOffset: 0,
          });
        } else if (measureTool === 'horizontal') {
          newId = pushMeasurement('horizontal', 'Horizontal ΔX', dx, 'linear', [a, b], { dimOffset: 0 });
        } else if (measureTool === 'vertical' || measureTool === 'height') {
          newId = pushMeasurement(
            measureTool,
            measureTool === 'height' ? 'Height ΔY' : 'Vertical ΔY',
            dy,
            'linear',
            [a, b],
            { dimOffset: 0 }
          );
        } else if (measureTool === 'radius') {
          newId = pushMeasurement('radius', 'Radius', dist, 'linear', [a, b], { dimOffset: 0 });
        } else if (measureTool === 'diameter') {
          newId = pushMeasurement('diameter', 'Diameter', dist, 'linear', [a, b], { dimOffset: 0 });
        } else if (measureTool === 'slope') {
          const slopePct = dx > 1e-6 ? (dy / dx) * 100 : 999.9;
          newId = pushMeasurement('slope', 'Slope', slopePct, 'slope', [a, b], { dimOffset: 0 });
        }
        setActivePoints([]);
        setSelectedMeasureId(newId);
        setEditColorPopoverOpen(false);
        return;
      }

      // 3-point tools (Angle & Arc Length fallback)
      if (measureTool === 'angle' || measureTool === 'arc-length') {
        if (nextPts.length < 3) {
          setActivePoints(nextPts);
          return;
        }
        const [a, b, c] = nextPts;
        if (measureTool === 'angle') {
          const v1x = a.x - b.x;
          const v1y = a.y - b.y;
          const v2x = c.x - b.x;
          const v2y = c.y - b.y;
          const denom = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
          const cosAng = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / denom));
          const deg = (Math.acos(cosAng) * 180) / Math.PI;
          const id = pushMeasurement('angle', 'Angle', deg, 'angle', [a, b, c]);
          setSelectedMeasureId(id);
        } else {
          const r = Math.hypot(b.x - a.x, b.y - a.y);
          const a1 = Math.atan2(b.y - a.y, b.x - a.x);
          const a2 = Math.atan2(c.y - a.y, c.x - a.x);
          let diff = Math.abs(a2 - a1);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          const id = pushMeasurement('arc-length', 'Arc Length', r * diff, 'linear', [a, b, c]);
          setSelectedMeasureId(id);
        }
        setActivePoints([]);
        return;
      }

      // Continuous chain: save every segment permanently!
      if (measureTool === 'continuous' && nextPts.length >= 2) {
        const pPrev = nextPts[nextPts.length - 2];
        const pCurr = nextPts[nextPts.length - 1];
        const seg = Math.hypot(pCurr.x - pPrev.x, pCurr.y - pPrev.y);
        const id = pushMeasurement('distance', `Chain #${nextPts.length - 1}`, seg, 'linear', [pPrev, pCurr]);
        setSelectedMeasureId(id);
      }

      // If Area tool and user taps back near first point (>= 3 pts), auto-close!
      if ((measureTool === 'area' || measureTool === 'polygon-area') && activePoints.length >= 3) {
        const first = activePoints[0];
        const dScreen = Math.hypot(
          worldToScreen(first.x, first.y).x - worldToScreen(pt.x, pt.y).x,
          worldToScreen(first.x, first.y).y - worldToScreen(pt.x, pt.y).y
        );
        if (dScreen < 26) {
          const areaRaw = polygonArea(activePoints);
          const id = pushMeasurement(measureTool, 'Area', areaRaw, 'area', [...activePoints]);
          setSelectedMeasureId(id);
          setActivePoints([]);
          return;
        }
      }

      setActivePoints(nextPts);
    },
    [
      activePoints,
      measureTool,
      findSnapPoint,
      findNearestCircleOrArc,
      pushMeasurement,
      showNotice,
      worldToScreen,
      snapEnabled,
      snapOnlyLock,
      parsed.entities.length,
    ]
  );

  const selectedMeasure = useMemo(
    () => formattedMeasurements.find((m) => m.id === selectedMeasureId) || null,
    [formattedMeasurements, selectedMeasureId]
  );

  // Apply 1-Tap Scale Calibration based on selected measurement OR latest linear measurement
  const latestLinearMeasurement = useMemo(() => {
    if (selectedMeasure && selectedMeasure.kind === 'linear' && selectedMeasure.tool !== 'coord-x' && selectedMeasure.rawValue > 1e-9) {
      return selectedMeasure;
    }
    return measurements.find((m) => m.kind === 'linear' && m.tool !== 'coord-x' && m.rawValue > 1e-9);
  }, [selectedMeasure, measurements]);

  const handleApplyCalibration = () => {
    const knownVal = parseFloat(calibrateInput);
    if (!Number.isFinite(knownVal) || knownVal <= 0) {
      showNotice('Enter a valid positive real-world length');
      return;
    }
    if (!latestLinearMeasurement) {
      showNotice('Measure any known line first, then tap Calibrate');
      return;
    }
    const targetUnit: UnitType = calibrateUnit;
    let targetInDrawingUnit = knownVal;
    if (drawingUnit === 'raw') {
      setDrawingUnit(targetUnit);
      setDisplayUnit('same');
      targetInDrawingUnit = knownVal;
    } else {
      const mmVal = knownVal * UNIT_TO_MM[targetUnit];
      targetInDrawingUnit = mmVal * UNIT_FACTORS_FROM_MM[drawingUnit];
    }
    const newScale = targetInDrawingUnit / latestLinearMeasurement.rawValue;
    setCalibrationScale(newScale);
    setCalibrateOpen(false);
    setCalibrateInput('');
    showNotice(`Scale calibrated! Factor: ${newScale.toFixed(4)}x`);
  };

  // Canvas Render Loop
  useEffect(() => {
    if (isSvg) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 500;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);

    // 2. Grid
    if (showGrid) {
      const isPaper = bgColor === '#ffffff';
      ctx.strokeStyle = isPaper ? 'rgba(15, 23, 42, 0.08)' : 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      const step = 48;
      ctx.beginPath();
      for (let gx = ((offset.x % step) + step) % step; gx < w; gx += step) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
      }
      for (let gy = ((offset.y % step) + step) % step; gy < h; gy += step) {
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
      }
      ctx.stroke();
    }

    // 3. CAD Entities (transformed with rotation)
    ctx.save();
    if (rotationDeg !== 0) {
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
    }

    const isLightBg = bgColor === '#ffffff';
    const sx = (x: number) => x * scale + offset.x;
    const sy = (y: number) => -y * scale + offset.y;

    for (const e of parsed.entities) {
      if (!visibleLayerSet.has(e.layer)) continue;
      let col = e.color;
      if (drawingColorMode === 'bw') {
        col = isLightBg ? '#0f172a' : '#f8fafc';
      } else if (isLightBg && (e.color === '#e2e8f0' || e.color === '#ffffff')) {
        col = '#0f172a';
      }
      const isHighlighted = highlightedEntityId === e.id;
      ctx.strokeStyle = isHighlighted ? '#fbbf24' : col;
      ctx.fillStyle = isHighlighted ? '#fbbf24' : col;
      ctx.lineWidth = isHighlighted ? 3 : 1.35;

      if (e.type === 'LINE') {
        ctx.beginPath();
        ctx.moveTo(sx(e.x1!), sy(e.y1!));
        ctx.lineTo(sx(e.x2!), sy(e.y2!));
        ctx.stroke();
      } else if (e.type === 'CIRCLE') {
        ctx.beginPath();
        ctx.arc(sx(e.cx!), sy(e.cy!), Math.max(0.5, (e.radius || 0) * scale), 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.type === 'ARC') {
        const sRad = -((e.startAngle || 0) * Math.PI) / 180;
        const eRad = -((e.endAngle || 90) * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(sx(e.cx!), sy(e.cy!), Math.max(0.5, (e.radius || 0) * scale), sRad, eRad, true);
        ctx.stroke();
      } else if (e.type === 'LWPOLYLINE' && e.points && e.points.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(sx(e.points[0].x), sy(e.points[0].y));
        for (let i = 1; i < e.points.length; i++) {
          ctx.lineTo(sx(e.points[i].x), sy(e.points[i].y));
        }
        if (e.closed) ctx.closePath();
        ctx.stroke();
      } else if (e.type === 'TEXT' && e.text) {
        const px = Math.max(8, Math.min(28, (e.height || 3) * scale));
        if (px >= 4) {
          ctx.font = `${isHighlighted ? '700' : '500'} ${px}px ui-monospace, SFMono-Regular, monospace`;
          const tx = sx(e.x1!);
          const ty = sy(e.y1!);
          if (isHighlighted) {
            const tw = ctx.measureText(e.text).width;
            ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
            ctx.fillRect(tx - 4, ty - px - 2, tw + 8, px + 8);
            ctx.fillStyle = '#fbbf24';
          }
          ctx.fillText(e.text, tx, ty);
        }
      } else if (e.type === 'POINT') {
        ctx.beginPath();
        ctx.arc(sx(e.cx!), sy(e.cy!), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Annotations (Draw markups)
    if (showAnnotations) {
      const renderAnnotation = (a: AnnotationRecord) => {
        ctx.strokeStyle = a.color;
        ctx.fillStyle = a.color;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const pts = a.points;
        if (pts.length === 0) return;

        if (a.tool === 'freehand' && pts.length > 1) {
          ctx.beginPath();
          ctx.moveTo(sx(pts[0].x), sy(pts[0].y));
          for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i].x), sy(pts[i].y));
          ctx.stroke();
        } else if ((a.tool === 'line' || a.tool === 'arrow') && pts.length >= 2) {
          const x1 = sx(pts[0].x);
          const y1 = sy(pts[0].y);
          const x2 = sx(pts[1].x);
          const y2 = sy(pts[1].y);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          if (a.tool === 'arrow') {
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const hl = 12;
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - hl * Math.cos(ang - 0.45), y2 - hl * Math.sin(ang - 0.45));
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - hl * Math.cos(ang + 0.45), y2 - hl * Math.sin(ang + 0.45));
            ctx.stroke();
          }
        } else if (a.tool === 'rect' && pts.length >= 2) {
          const x1 = sx(pts[0].x);
          const y1 = sy(pts[0].y);
          const x2 = sx(pts[1].x);
          const y2 = sy(pts[1].y);
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        } else if (a.tool === 'circle' && pts.length >= 2) {
          const x1 = sx(pts[0].x);
          const y1 = sy(pts[0].y);
          const x2 = sx(pts[1].x);
          const y2 = sy(pts[1].y);
          const r = Math.hypot(x2 - x1, y2 - y1);
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.PI * 2);
          ctx.stroke();
        } else if (a.tool === 'cloud' && pts.length >= 2) {
          // Real scalloped revision cloud around bounding rectangle
          const minSx = Math.min(sx(pts[0].x), sx(pts[1].x));
          const maxSx = Math.max(sx(pts[0].x), sx(pts[1].x));
          const minSy = Math.min(sy(pts[0].y), sy(pts[1].y));
          const maxSy = Math.max(sy(pts[0].y), sy(pts[1].y));
          const rw = Math.max(20, maxSx - minSx);
          const rh = Math.max(20, maxSy - minSy);
          const arcStep = 16;
          const edges: Array<[number, number, number, number]> = [
            [minSx, minSy, minSx + rw, minSy],
            [minSx + rw, minSy, minSx + rw, minSy + rh],
            [minSx + rw, minSy + rh, minSx, minSy + rh],
            [minSx, minSy + rh, minSx, minSy],
          ];
          ctx.beginPath();
          for (const [ex1, ey1, ex2, ey2] of edges) {
            const len = Math.hypot(ex2 - ex1, ey2 - ey1);
            const segs = Math.max(2, Math.round(len / arcStep));
            for (let k = 0; k < segs; k++) {
              const t0 = k / segs;
              const t1 = (k + 1) / segs;
              const ax1 = ex1 + (ex2 - ex1) * t0;
              const ay1 = ey1 + (ey2 - ey1) * t0;
              const ax2 = ex1 + (ex2 - ex1) * t1;
              const ay2 = ey1 + (ey2 - ey1) * t1;
              const mx = (ax1 + ax2) / 2;
              const my = (ay1 + ay2) / 2;
              const r = Math.hypot(ax2 - ax1, ay2 - ay1) / 2;
              const ang = Math.atan2(ay2 - ay1, ax2 - ax1);
              ctx.arc(mx, my, r, ang + Math.PI, ang, false);
            }
          }
          ctx.stroke();
        } else if (a.tool === 'text' && a.text) {
          ctx.font = 'bold 14px sans-serif';
          ctx.fillText(a.text, sx(pts[0].x), sy(pts[0].y));
        } else if (a.tool === 'marker') {
          const mx = sx(pts[0].x);
          const my = sy(pts[0].y);
          ctx.beginPath();
          ctx.arc(mx, my, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#050a14';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      };

      annotations.forEach(renderAnnotation);
      if (draftAnnotation) renderAnnotation(draftAnnotation);
    }

    ctx.restore(); // end rotated world transform

    // 5. Persistent Completed Measurements (with custom per-line color & draggable □ white boxes when selected!)
    if (showMeasurements) {
      for (const m of formattedMeasurements) {
        if (!m.points || m.points.length === 0) continue;
        const sPts = m.points.map((p) => worldToScreen(p.x, p.y));
        const isSelected = selectedMeasureId === m.id;
        const dimColor = m.color || '#f97316';

        ctx.save();
        ctx.strokeStyle = dimColor;
        ctx.fillStyle = dimColor;
        ctx.lineWidth = isSelected ? 2.4 : 1.9;

        if (m.kind === 'area' && sPts.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          ctx.closePath();
          ctx.fillStyle = `${dimColor}28`;
          ctx.fill();
          ctx.stroke();
          const c = polygonCentroid(sPts);
          drawBadge(ctx, c.x, c.y, m.formatted, 'rgba(8, 16, 32, 0.92)', dimColor, isSelected ? '#ffffff' : dimColor);
        } else if (m.kind === 'angle' && sPts.length === 3) {
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          ctx.lineTo(sPts[1].x, sPts[1].y);
          ctx.lineTo(sPts[2].x, sPts[2].y);
          ctx.stroke();
          const a1 = Math.atan2(sPts[0].y - sPts[1].y, sPts[0].x - sPts[1].x);
          const a2 = Math.atan2(sPts[2].y - sPts[1].y, sPts[2].x - sPts[1].x);
          ctx.beginPath();
          ctx.arc(sPts[1].x, sPts[1].y, 26, a1, a2, false);
          ctx.stroke();
          drawBadge(ctx, sPts[1].x, sPts[1].y - 26, m.formatted, 'rgba(8, 16, 32, 0.92)', dimColor, isSelected ? '#ffffff' : dimColor);
        } else if (m.points.length === 2) {
          const geom = computeDimGeometry(m.points[0], m.points[1], m.dimOffset || 0, m.tool);
          const sp1 = sPts[0];
          const sp2 = sPts[1];
          const sd1 = worldToScreen(geom.d1.x, geom.d1.y);
          const sd2 = worldToScreen(geom.d2.x, geom.d2.y);
          const smid = worldToScreen(geom.mid.x, geom.mid.y);

          // Dotted white (when selected) or subtle witness/extension lines when offset
          if (isSelected || Math.hypot(sd1.x - sp1.x, sd1.y - sp1.y) > 2 || Math.hypot(sd2.x - sp2.x, sd2.y - sp2.y) > 2) {
            ctx.save();
            ctx.strokeStyle = isSelected ? 'rgba(255, 255, 255, 0.85)' : `${dimColor}99`;
            ctx.lineWidth = 1.15;
            if (isSelected) ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(sp1.x, sp1.y);
            ctx.lineTo(sd1.x, sd1.y);
            ctx.moveTo(sp2.x, sp2.y);
            ctx.lineTo(sd2.x, sd2.y);
            ctx.stroke();
            ctx.restore();
          }

          // Main CAD dimension line with arrowheads <---->
          ctx.beginPath();
          ctx.moveTo(sd1.x, sd1.y);
          ctx.lineTo(sd2.x, sd2.y);
          ctx.stroke();

          if (Math.hypot(sd2.x - sd1.x, sd2.y - sd1.y) > 16) {
            drawCadArrowhead(ctx, sd1.x, sd1.y, sd2.x, sd2.y, 10);
            drawCadArrowhead(ctx, sd2.x, sd2.y, sd1.x, sd1.y, 10);
          }

          // Crisp bold value label right above dimension line (matches screenshot "1826"!)
          ctx.save();
          ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.lineWidth = 4;
          ctx.strokeStyle = bgColor === '#ffffff' ? 'rgba(255,255,255,0.92)' : 'rgba(3,7,18,0.92)';
          ctx.strokeText(m.formatted, smid.x, smid.y - 6);
          ctx.fillStyle = dimColor;
          ctx.fillText(m.formatted, smid.x, smid.y - 6);
          ctx.restore();

          // When selected: draw the 3 draggable white □ boxes (P1, P2, and Midpoint Offset — exact screenshot!)
          if (isSelected) {
            drawWhiteAdjustBox(ctx, sp1.x, sp1.y, activeDimHandle === 'p1');
            drawWhiteAdjustBox(ctx, sp2.x, sp2.y, activeDimHandle === 'p2');
            drawWhiteAdjustBox(ctx, smid.x, smid.y, activeDimHandle === 'offset');
          }
        } else if (sPts.length > 2) {
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          ctx.stroke();
          for (const sp of sPts) {
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
          const mid = sPts[Math.floor(sPts.length / 2)];
          drawBadge(ctx, mid.x, mid.y - 14, m.formatted, 'rgba(8, 16, 32, 0.92)', dimColor, dimColor);
        } else {
          ctx.beginPath();
          ctx.arc(sPts[0].x, sPts[0].y, 5, 0, Math.PI * 2);
          ctx.fill();
          drawBadge(ctx, sPts[0].x, sPts[0].y - 18, m.formatted, 'rgba(8, 16, 32, 0.92)', dimColor, dimColor);
        }
        ctx.restore();
      }
    }

    // 6. Active in-progress Start Point (white dot with coral-red ring) & multi-point rubberband
    if (mode === 'measure' && activePoints.length > 0) {
      const sPts = activePoints.map((p) => worldToScreen(p.x, p.y));
      ctx.save();
      ctx.strokeStyle = '#f87171';
      ctx.fillStyle = '#f87171';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);

      // Only draw live rubberband when cursor is actively moving on mouse or in loupeAimMode
      const showLivePreview = cursorWorld && (loupeScreen !== null || !('ontouchstart' in window));
      const previewWorld = showLivePreview ? snappedPoint || cursorWorld : null;

      if (previewWorld) {
        const lastW = activePoints[activePoints.length - 1];
        const lastS = sPts[sPts.length - 1];
        const dxRaw = Math.abs(previewWorld.x - lastW.x);
        const dyRaw = Math.abs(previewWorld.y - lastW.y);

        let endWorld = previewWorld;
        let badgeText = '';
        if (measureTool === 'horizontal') {
          endWorld = { x: previewWorld.x, y: lastW.y };
          badgeText = formatLinearMeasurement(dxRaw, drawingUnit, displayUnit, calibrationScale, decimals).formatted;
        } else if (measureTool === 'vertical' || measureTool === 'height') {
          endWorld = { x: lastW.x, y: previewWorld.y };
          badgeText = formatLinearMeasurement(dyRaw, drawingUnit, displayUnit, calibrationScale, decimals).formatted;
        } else if (measureTool === 'rectangle-area') {
          badgeText = formatAreaMeasurement(dxRaw * dyRaw, drawingUnit, displayUnit, calibrationScale, decimals).formatted;
        } else if (measureTool === 'slope') {
          const pct = dxRaw > 1e-6 ? (dyRaw / dxRaw) * 100 : 999.9;
          badgeText = `${pct.toFixed(decimals)}%`;
        } else {
          badgeText = formatLinearMeasurement(
            Math.hypot(dxRaw, dyRaw),
            drawingUnit,
            displayUnit,
            calibrationScale,
            decimals
          ).formatted;
        }

        const ps = worldToScreen(endWorld.x, endWorld.y);
        ctx.beginPath();
        if (measureTool === 'rectangle-area' && sPts.length === 1) {
          ctx.strokeRect(
            Math.min(sPts[0].x, ps.x),
            Math.min(sPts[0].y, ps.y),
            Math.abs(ps.x - sPts[0].x),
            Math.abs(ps.y - sPts[0].y)
          );
        } else {
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          ctx.lineTo(ps.x, ps.y);
          ctx.stroke();
        }
        const midX = (lastS.x + ps.x) / 2;
        const midY = (lastS.y + ps.y) / 2;
        drawBadge(ctx, midX, midY - 16, badgeText, 'rgba(15, 23, 42, 0.92)', '#f87171', '#ffffff');
      } else if (sPts.length > 1) {
        ctx.beginPath();
        ctx.moveTo(sPts[0].x, sPts[0].y);
        for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
        ctx.stroke();
      }

      // Crisp white circle with coral-red ring (exact start-point marker from video 00:15!)
      ctx.setLineDash([]);
      sPts.forEach((sp) => {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      });
      ctx.restore();
    }

    // 7. Photo Marker Pins
    if (showPhotos) {
      for (const pm of photoMarkers) {
        const sp = worldToScreen(pm.x, pm.y);
        ctx.save();
        ctx.fillStyle = '#0284c7';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Minimal camera icon inside pin
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sp.x - 6, sp.y - 4, 12, 8);
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
        if (pm.caption) {
          drawBadge(ctx, sp.x, sp.y - 22, pm.caption.slice(0, 18), 'rgba(2, 132, 199, 0.92)', '#7dd3fc', '#ffffff');
        }
        ctx.restore();
      }
    }

    // 8. Object Snap Indicator
    if (snappedPoint && (mode === 'measure' || mode === 'annotate' || activeDimHandle === 'p1' || activeDimHandle === 'p2')) {
      const sp = worldToScreen(snappedPoint.x, snappedPoint.y);
      ctx.save();
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      if (snappedPoint.type === 'CEN') {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12);
      }
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(snappedPoint.type, sp.x + 10, sp.y - 8);
      ctx.restore();
    }

    // 9. Crosshair
    if (showCrosshair && cursorWorld && (mode === 'measure' || mode === 'annotate')) {
      const target = snappedPoint || cursorWorld;
      const sp = worldToScreen(target.x, target.y);
      ctx.save();
      ctx.strokeStyle = snappedPoint ? 'rgba(34, 197, 94, 0.55)' : 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sp.x, 0);
      ctx.lineTo(sp.x, h);
      ctx.moveTo(0, sp.y);
      ctx.lineTo(w, sp.y);
      ctx.stroke();
      ctx.restore();
    }

    // 10. Precision 2.5x Circular Magnifier Loupe when dragging white handle OR in Loupe Aim mode
    if ((mode === 'measure' || selectedMeasureId) && loupeScreen) {
      const target = snappedPoint ? worldToScreen(snappedPoint.x, snappedPoint.y) : { x: loupeScreen.sx, y: loupeScreen.sy };
      const radius = 50;
      const zoomFactor = 2.4;
      const lx = Math.max(radius + 10, Math.min(w - radius - 10, loupeScreen.sx));
      const ly = loupeScreen.sy > radius * 2 + 40 ? loupeScreen.sy - 96 : Math.min(h - radius - 10, loupeScreen.sy + 96);

      const srcHalf = (radius / zoomFactor) * dpr;
      const srcCenterX = target.x * dpr;
      const srcCenterY = target.y * dpr;
      const srcX = Math.max(0, Math.min(canvas.width - srcHalf * 2, srcCenterX - srcHalf));
      const srcY = Math.max(0, Math.min(canvas.height - srcHalf * 2, srcCenterY - srcHalf));

      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, radius, 0, Math.PI * 2);
      ctx.fillStyle = bgColor;
      ctx.fill();
      ctx.clip();

      if (srcHalf * 2 > 2 && canvas.width > srcHalf * 2 && canvas.height > srcHalf * 2) {
        ctx.drawImage(
          canvas,
          srcX,
          srcY,
          srcHalf * 2,
          srcHalf * 2,
          lx - radius,
          ly - radius,
          radius * 2,
          radius * 2
        );
      }

      // Precision reticle inside loupe
      ctx.strokeStyle = snappedPoint ? '#22c55e' : '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lx - radius, ly);
      ctx.lineTo(lx - 7, ly);
      ctx.moveTo(lx + 7, ly);
      ctx.lineTo(lx + radius, ly);
      ctx.moveTo(lx, ly - radius);
      ctx.lineTo(lx, ly - 7);
      ctx.moveTo(lx, ly + 7);
      ctx.lineTo(lx, ly + radius);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Loupe outer ring + snap label
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, radius, 0, Math.PI * 2);
      ctx.strokeStyle = snappedPoint ? '#22c55e' : '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      if (snappedPoint) {
        drawBadge(ctx, lx, ly + radius - 4, snappedPoint.type, 'rgba(20, 83, 45, 0.95)', '#22c55e', '#bbf7d0');
      }
      ctx.restore();
    }

    ctx.restore();
  }, [
    isSvg,
    parsed.entities,
    visibleLayerSet,
    scale,
    offset,
    rotationDeg,
    bgColor,
    showGrid,
    showCrosshair,
    showMeasurements,
    showAnnotations,
    showPhotos,
    formattedMeasurements,
    selectedMeasureId,
    activeDimHandle,
    activePoints,
    annotations,
    draftAnnotation,
    photoMarkers,
    cursorWorld,
    snappedPoint,
    loupeScreen,
    mode,
    measureTool,
    drawingUnit,
    displayUnit,
    calibrationScale,
    decimals,
    highlightedEntityId,
    drawingColorMode,
    worldToScreen,
  ]);

  // Pointer & Touch Events (1-finger tap/drag + 2-finger pinch zoom/pan in ALL modes!)
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const nextScale = Math.max(0.0005, Math.min(5000, scale * factor));
    setOffset({
      x: mx - ((mx - offset.x) * nextScale) / scale,
      y: my - ((my - offset.y) * nextScale) / scale,
    });
    setScale(nextScale);
  };

  const cancelSingleFingerGesturesForPinch = () => {
    pinchGuardRef.current.multiTouchSeen = true;
    pinchGuardRef.current.cooldownUntil = performance.now() + 360;
    dragRef.current.active = false;
    dragRef.current.cancelledByPinch = true;
    handleDragRef.current.active = false;
    handleDragRef.current.measureId = null;
    handleDragRef.current.handle = null;
    loupeDragRef.current.active = false;
    loupeDragRef.current.cancelledByPinch = true;
    setActiveDimHandle(null);
    setLoupeScreen(null);
    setDraftAnnotation(null);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      pinchRef.current = {
        active: true,
        dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1,
        midX: (t1.clientX + t2.clientX) / 2 - rect.left,
        midY: (t1.clientY + t2.clientY) / 2 - rect.top,
        startScale: scale,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
      };
      // Strictly cancel all 1-finger actions so 2-finger pinch NEVER triggers a tap/click!
      cancelSingleFingerGesturesForPinch();
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length >= 2 && pinchRef.current.active) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const newDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
      const newMidX = (t1.clientX + t2.clientX) / 2 - rect.left;
      const newMidY = (t1.clientY + t2.clientY) / 2 - rect.top;
      const ratio = newDist / pinchRef.current.dist;
      const nextScale = Math.max(0.0005, Math.min(5000, pinchRef.current.startScale * ratio));
      pinchGuardRef.current.cooldownUntil = performance.now() + 340;
      setScale(nextScale);
      setOffset({
        x:
          newMidX -
          ((pinchRef.current.midX - pinchRef.current.startOffsetX) * nextScale) /
            pinchRef.current.startScale,
        y:
          newMidY -
          ((pinchRef.current.midY - pinchRef.current.startOffsetY) * nextScale) /
            pinchRef.current.startScale,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2 && pinchRef.current.active) {
      pinchRef.current.active = false;
      pinchGuardRef.current.cooldownUntil = performance.now() + 300;
    }
    if (e.touches.length === 0) {
      pinchGuardRef.current.multiTouchSeen = false;
      dragRef.current.cancelledByPinch = false;
      loupeDragRef.current.cancelledByPinch = false;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size >= 2 || pinchRef.current.active || pinchGuardRef.current.multiTouchSeen) {
      cancelSingleFingerGesturesForPinch();
      return;
    }
    if (!e.isPrimary) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // 1. If a saved linear dimension is currently selected, hit-test its 3 white □ boxes & dimension line!
    if (selectedMeasure && selectedMeasure.points.length === 2 && selectedMeasure.tool !== 'coord-x') {
      const p1 = selectedMeasure.points[0];
      const p2 = selectedMeasure.points[1];
      const geom = computeDimGeometry(p1, p2, selectedMeasure.dimOffset || 0, selectedMeasure.tool);
      const s1 = worldToScreen(p1.x, p1.y);
      const s2 = worldToScreen(p2.x, p2.y);
      const sd1 = worldToScreen(geom.d1.x, geom.d1.y);
      const sd2 = worldToScreen(geom.d2.x, geom.d2.y);
      const sMid = worldToScreen(geom.mid.x, geom.mid.y);

      const dP1 = Math.hypot(sx - s1.x, sy - s1.y);
      const dP2 = Math.hypot(sx - s2.x, sy - s2.y);
      const dMid = Math.hypot(sx - sMid.x, sy - sMid.y);
      const closestOnDim = closestPointOnSegment(sx, sy, sd1.x, sd1.y, sd2.x, sd2.y);
      const dDimLine = Math.hypot(sx - closestOnDim.x, sy - closestOnDim.y);

      if (dP1 <= 30 || dP2 <= 30 || dMid <= 32 || dDimLine <= 20) {
        let hit: 'p1' | 'p2' | 'offset';
        if (dP1 <= 30 && dP1 <= dP2 && dP1 <= dMid) {
          hit = 'p1';
        } else if (dP2 <= 30 && dP2 <= dMid) {
          hit = 'p2';
        } else {
          hit = 'offset';
        }
        handleDragRef.current = { active: true, measureId: selectedMeasure.id, handle: hit };
        setActiveDimHandle(hit);
        setEditColorPopoverOpen(false);
        if (hit === 'p1' || hit === 'p2') {
          setLoupeScreen({ sx, sy });
        }
        return;
      }
    }

    // 2. Clicking an existing photo pin opens photo preview
    if (mode !== 'annotate' && mode !== 'measure' && !pendingPhotoDataUrl) {
      const hitPhoto = findPhotoMarkerAtScreen(sx, sy);
      if (hitPhoto) {
        setViewingPhoto(hitPhoto);
        return;
      }
    }

    const worldPt = screenToWorld(sx, sy);
    const refOrigin = activePoints.length > 0 ? activePoints[activePoints.length - 1] : undefined;
    const snap = findSnapPoint(worldPt, refOrigin);
    setCursorWorld(worldPt);
    setSnappedPoint(snap);
    const pt = snap ? { x: snap.x, y: snap.y } : worldPt;

    // 3. Place photo pin mode
    if (mode === 'photo' && pendingPhotoDataUrl) {
      const newMarker: PhotoMarkerRecord = {
        id: `pm-${Date.now()}`,
        x: pt.x,
        y: pt.y,
        dataUrl: pendingPhotoDataUrl,
        caption: pendingPhotoCaption.trim() || `Site Photo #${photoMarkers.length + 1}`,
        createdAt: new Date().toLocaleTimeString(),
      };
      setPhotoMarkers((prev) => [...prev, newMarker]);
      setPendingPhotoDataUrl(null);
      setPendingPhotoCaption('');
      setMode('pan');
      showNotice('Photo pin placed on drawing!');
      return;
    }

    // 4. Optional Loupe Aim mode inside Measure: 1-finger slide aims Loupe, release places point
    if (mode === 'measure' && loupeAimMode) {
      loupeDragRef.current = { active: true, cancelledByPinch: false };
      setLoupeScreen({ sx, sy });
      return;
    }

    // 5. Default Pan OR Measure mode:
    // 1-finger drag (>16px) pans smoothly; clean tap uses exact landing coordinate (no thumb lift drift)!
    if (mode === 'pan' || mode === 'measure') {
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        startScreenX: sx,
        startScreenY: sy,
        origOffsetX: offset.x,
        origOffsetY: offset.y,
        moved: false,
        cancelledByPinch: false,
        downAt: performance.now(),
      };
      return;
    }

    // 6. Draw / Annotate mode
    if (mode === 'annotate') {
      if (annotateTool === 'text') {
        setPendingTextPos(pt);
        setPendingTextValue('');
        return;
      }
      if (annotateTool === 'marker') {
        const rec: AnnotationRecord = {
          id: `ann-${Date.now()}`,
          tool: 'marker',
          color: markupColor,
          points: [pt],
          layer: 'ANNOTATIONS',
          createdAt: new Date().toLocaleTimeString(),
        };
        setAnnotations((prev) => [...prev, rec]);
        setRedoStack([]);
        return;
      }
      setDraftAnnotation({
        id: `ann-${Date.now()}`,
        tool: annotateTool,
        color: markupColor,
        points: [pt, pt],
        layer: 'ANNOTATIONS',
        createdAt: new Date().toLocaleTimeString(),
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pinchRef.current.active || activePointersRef.current.size >= 2 || !e.isPrimary) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy);
    setCursorWorld(worldPt);

    // 1. Dragging one of the 3 white □ handles (or dimension line) of the selected saved measurement!
    if (handleDragRef.current.active && handleDragRef.current.handle && handleDragRef.current.measureId) {
      const hType = handleDragRef.current.handle;
      const targetId = handleDragRef.current.measureId;
      if (hType === 'p1' || hType === 'p2') {
        const currentRec = measurements.find((x) => x.id === targetId);
        const otherPt =
          currentRec && currentRec.points.length === 2
            ? hType === 'p1'
              ? currentRec.points[1]
              : currentRec.points[0]
            : undefined;
        const freshSnap = findSnapPoint(worldPt, otherPt);
        setSnappedPoint(freshSnap);
        const snappedOrRaw = freshSnap ? { x: freshSnap.x, y: freshSnap.y } : worldPt;
        updateSavedLinearMeasurement(targetId, (m) => ({
          p1: hType === 'p1' ? snappedOrRaw : m.points[0],
          p2: hType === 'p2' ? snappedOrRaw : m.points[1],
          dimOffset: m.dimOffset || 0,
        }));
        setLoupeScreen({ sx, sy });
      } else if (hType === 'offset') {
        updateSavedLinearMeasurement(targetId, (m) => {
          const geom = computeDimGeometry(m.points[0], m.points[1], 0, m.tool);
          const vx = worldPt.x - geom.mid.x;
          const vy = worldPt.y - geom.mid.y;
          const projOffset = vx * geom.nx + vy * geom.ny;
          return { p1: m.points[0], p2: m.points[1], dimOffset: projOffset };
        });
      }
      return;
    }

    // 2. Loupe Aim mode 1-finger slide
    if (loupeDragRef.current.active && mode === 'measure') {
      const refOrigin = activePoints.length > 0 ? activePoints[activePoints.length - 1] : undefined;
      const freshSnap = findSnapPoint(worldPt, refOrigin);
      setSnappedPoint(freshSnap);
      setLoupeScreen({ sx, sy });
      return;
    }

    // 3. Hover snap preview on desktop mouse
    const refOrigin = activePoints.length > 0 ? activePoints[activePoints.length - 1] : undefined;
    const freshSnap = mode === 'measure' || mode === 'annotate' ? findSnapPoint(worldPt, refOrigin) : null;
    setSnappedPoint(freshSnap);

    // 4. 1-finger panning (16px hysteresis so normal mobile thumb taps NEVER turn into accidental drags!)
    if (dragRef.current.active && (mode === 'pan' || mode === 'measure')) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 16) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setOffset({
          x: dragRef.current.origOffsetX + dx,
          y: dragRef.current.origOffsetY + dy,
        });
      }
      return;
    }

    // 5. Draw / Annotate drag
    if (mode === 'annotate' && draftAnnotation) {
      const pt = freshSnap ? { x: freshSnap.x, y: freshSnap.y } : worldPt;
      setDraftAnnotation((prev) => {
        if (!prev) return null;
        if (prev.tool === 'freehand') {
          return { ...prev, points: [...prev.points, pt] };
        }
        return { ...prev, points: [prev.points[0], pt] };
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);

    const isPinchBlocked =
      pinchRef.current.active ||
      pinchGuardRef.current.multiTouchSeen ||
      performance.now() < pinchGuardRef.current.cooldownUntil;

    // 1. Finish handle drag
    if (handleDragRef.current.active) {
      handleDragRef.current.active = false;
      handleDragRef.current.measureId = null;
      handleDragRef.current.handle = null;
      setActiveDimHandle(null);
      setLoupeScreen(null);
      return;
    }

    // 2. Finish Loupe Aim slide -> place snapped point
    if (loupeDragRef.current.active) {
      const cancelled = loupeDragRef.current.cancelledByPinch || isPinchBlocked;
      loupeDragRef.current.active = false;
      loupeDragRef.current.cancelledByPinch = false;
      setLoupeScreen(null);
      if (!cancelled) {
        const canvas = canvasRef.current;
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          const worldPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
          handleMeasureTap(worldPt);
        }
      }
      return;
    }

    // 3. Finish 1-finger pan or clean tap!
    if (dragRef.current.active) {
      const wasMoved = dragRef.current.moved;
      const wasCancelledByPinch = dragRef.current.cancelledByPinch || isPinchBlocked;
      const tapSX = dragRef.current.startScreenX;
      const tapSY = dragRef.current.startScreenY;
      dragRef.current.active = false;
      dragRef.current.moved = false;
      dragRef.current.cancelledByPinch = false;

      if (!wasMoved && !wasCancelledByPinch && e.isPrimary) {
        // When no mid-measurement point is waiting, tapping ANY saved dimension line selects it for Edit / Color / Move / Delete!
        if (activePoints.length === 0) {
          const hitSaved = findMeasurementAtScreen(tapSX, tapSY);
          if (hitSaved) {
            setSelectedMeasureId(hitSaved.id);
            setEditColorPopoverOpen(false);
            return;
          }
        }

        // Clean Tap in Pan mode outside saved dimensions -> deselect
        if (mode === 'pan') {
          setSelectedMeasureId(null);
          setEditColorPopoverOpen(false);
          return;
        }

        // Clean Tap in Measure mode -> uses exact pointerdown coordinate (zero thumb lift drift!)
        if (mode === 'measure') {
          const worldPt = screenToWorld(tapSX, tapSY);
          handleMeasureTap(worldPt);
        }
      }
      return;
    }

    // 4. Finish Draw / Annotate
    if (mode === 'annotate' && draftAnnotation) {
      if (!isPinchBlocked) {
        setAnnotations((prev) => [...prev, draftAnnotation]);
        setRedoStack([]);
      }
      setDraftAnnotation(null);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    dragRef.current.active = false;
    handleDragRef.current.active = false;
    handleDragRef.current.measureId = null;
    handleDragRef.current.handle = null;
    loupeDragRef.current.active = false;
    setActiveDimHandle(null);
    setLoupeScreen(null);
    setDraftAnnotation(null);
  };

  // Undo / Redo for annotations
  const handleUndo = () => {
    if (annotations.length === 0) return;
    const last = annotations[annotations.length - 1];
    setAnnotations((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [last, ...prev]);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const [first, ...rest] = redoStack;
    setAnnotations((prev) => [...prev, first]);
    setRedoStack(rest);
  };

  // Photo input handler
  const handlePhotoPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingPhotoDataUrl(reader.result);
        setMode('photo');
        setActiveTray('none');
        showNotice('Tap anywhere on drawing to place photo pin');
      }
    };
    reader.readAsDataURL(file);
  };

  // Exports
  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.[^.]+$/, '') + '.png';
    a.click();
    onExportSuccess('PNG', Math.round(url.length * 0.75));
  };

  const handleExportSvg = () => {
    const svg = isSvg && doc.textContent ? doc.textContent : dxfToSvg(parsed);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.[^.]+$/, '') + '.svg';
    a.click();
    URL.revokeObjectURL(url);
    onExportSuccess('SVG', blob.size);
  };

  const handleExportDxf = async () => {
    // If drawing was calibrated OR has saved measurements, export a calibrated AutoCAD DXF with exact mm coords!
    if (calibrationScale !== 1 || measurements.length > 0 || !isDwg) {
      const dxfText = buildCalibratedDxf(parsed, calibrationScale, formattedMeasurements, true);
      const blob = new Blob([dxfText], { type: 'application/dxf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        doc.name.replace(/\.[^.]+$/, '') +
        (calibrationScale !== 1 ? '_calibrated.dxf' : '.dxf');
      a.click();
      URL.revokeObjectURL(url);
      onExportSuccess('DXF', blob.size);
      showNotice(
        calibrationScale !== 1
          ? 'Calibrated mm DXF saved (with measurements)!'
          : 'DXF exported with saved measurements!'
      );
      return;
    }
    if (isDwg) {
      try {
        let buf: ArrayBuffer | undefined = doc.rawBytes;
        if (!buf && doc.dataUrl) {
          const res = await fetch(doc.dataUrl);
          buf = await res.arrayBuffer();
        }
        if (!buf) return;
        const dxfStr = await convertDwgToDxf(buf);
        if (!dxfStr) {
          showNotice('Could not export DXF from this DWG');
          return;
        }
        const blob = new Blob([dxfStr], { type: 'application/dxf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.name.replace(/\.[^.]+$/, '') + '.dxf';
        a.click();
        URL.revokeObjectURL(url);
        onExportSuccess('DXF', blob.size);
      } catch {
        showNotice('DXF export failed');
      }
    }
  };

  const handleExportVectorPdf = async () => {
    setExportingPdf(true);
    try {
      const pdfBlob = exportCadToVectorPdf(
        parsed,
        {
          paperSize: pdfPaper,
          orientation: pdfOrient,
          colorMode: pdfColorMode,
          background: pdfBg,
          includeMeasurements: pdfIncludeMeasures,
          includeAnnotations: showAnnotations,
          visibleLayers: visibleLayerSet,
          calibrationScale,
          title: doc.name,
        },
        formattedMeasurements,
        annotations
      );
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name.replace(/\.[^.]+$/, '') + '.pdf';
      a.click();
      URL.revokeObjectURL(url);
      onExportSuccess('PDF', pdfBlob.size);
      setDwgToPdfOpen(false);
      showNotice('Real Vector PDF saved successfully!');
    } catch {
      showNotice('Vector PDF export failed');
    } finally {
      setExportingPdf(false);
    }
  };

  const applySelectedMeasureFixScale = () => {
    if (!selectedMeasure) return;
    const knownVal = parseFloat(editMeasureVal);
    if (!Number.isFinite(knownVal) || knownVal <= 0) {
      showNotice('Sahi positive number enter karein (e.g. 1826)');
      return;
    }
    if (selectedMeasure.rawValue <= 1e-9) return;
    const newScale = knownVal / selectedMeasure.rawValue;
    setCalibrationScale(newScale);
    setMeasurements((prev) =>
      prev.map((m) => (m.id === selectedMeasure.id ? { ...m, customFormatted: undefined } : m))
    );
    setEditColorPopoverOpen(false);
    showNotice(`Scale fixed (${newScale.toFixed(4)}×) & saved for entire drawing!`);
  };

  const saveSelectedMeasureCustomValue = () => {
    if (!selectedMeasure) return;
    const cleaned = editMeasureVal.trim();
    if (!cleaned) return;
    const unitLabel = drawingUnit === 'raw' ? 'mm' : drawingUnit;
    const formattedText = /[a-zA-Z"'°%]/.test(cleaned) ? cleaned : `${cleaned} ${unitLabel}`;
    setMeasurements((prev) =>
      prev.map((m) => (m.id === selectedMeasure.id ? { ...m, customFormatted: formattedText } : m))
    );
    setEditColorPopoverOpen(false);
    showNotice(`Saved measurement: ${formattedText}`);
  };

  const handleExportMeasurementsCsv = () => {
    if (formattedMeasurements.length === 0) {
      showNotice('No measurements to export yet');
      return;
    }
    const rows = [
      ['Tool', 'Label', 'Formatted', 'Value', 'Unit', 'Time'].join(','),
      ...formattedMeasurements.map((m) =>
        [m.tool, `"${m.label}"`, `"${m.formatted}"`, m.value.toFixed(4), m.unit, m.timestamp].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.[^.]+$/, '') + '_measurements.csv';
    a.click();
    URL.revokeObjectURL(url);
    onExportSuccess('CSV', blob.size);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((f) => !f);
    }
  };

  const toggleTray = (tray: BottomTray) => {
    setActiveTray((prev) => {
      const next = prev === tray ? 'none' : tray;
      if (next === 'measure') {
        setMode('measure');
        setShowMeasureList(false);
        setShowScaleSheet(false);
      }
      return next;
    });
  };

  const toggleSnapMode = (sm: SnapMode) => {
    setSnapModes((prev) => (prev.includes(sm) ? prev.filter((x) => x !== sm) : [...prev, sm]));
  };

  const activeMeasureDef = MEASURE_TOOLS.find((t) => t.id === measureTool);
  const needsFinishBtn =
    mode === 'measure' &&
    ['area', 'polygon-area', 'perimeter', 'continuous', 'multi-point', 'lateral-area'].includes(measureTool) &&
    activePoints.length >= 2;

  const filteredLayers = useMemo(() => {
    const q = layerSearch.trim().toLowerCase();
    if (!q) return layers;
    return layers.filter((l) => l.name.toLowerCase().includes(q));
  }, [layers, layerSearch]);

  return (
    <div ref={containerRef} className="relative flex h-full flex-col bg-[#050a14] text-slate-100 select-none">
      {/* Hidden Photo Inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={handlePhotoPicked}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={handlePhotoPicked}
      />

      {/* Top Compact Engineering Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 bg-[#081020] px-2.5 py-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="min-w-0">
            <div className="truncate text-xs sm:text-sm font-semibold text-white">{doc.name}</div>
            <div className="text-[10px] text-slate-400 font-mono tabular-nums truncate">
              {doc.extension.toUpperCase()} · {parsed.entities.length} ent · Unit:{' '}
              <span className="text-sky-400">
                {displayUnit === 'same' ? (drawingUnit === 'raw' ? 'Auto' : drawingUnit) : displayUnit}
              </span>
              {calibrationScale !== 1 && (
                <span className="text-amber-400"> · Cal {calibrationScale.toFixed(2)}×</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {annotations.length > 0 && (
            <>
              <button
                onClick={handleUndo}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
                title="Undo Markup"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                title="Redo Markup"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            onClick={() => onAddToHomeScreen(doc)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              doc.pinned
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-sky-500/50 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30'
            }`}
            title="Add to Home Screen"
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Add to Home Screen</span>
            <span className="sm:hidden">Home</span>
          </button>
          <button
            onClick={toggleFullscreen}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
            title="Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Main CAD Canvas Stage */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {isDwg && dwgLoading ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#050a14] p-6 text-center">
            <Loader2 className="h-9 w-9 animate-spin text-sky-400" />
            <div className="text-sm font-semibold text-white">Decoding AutoCAD .DWG Drawing...</div>
            <div className="text-xs text-slate-400 max-w-xs">
              Reading binary geometry, blocks, layers &amp; units offline via LibreDWG WASM
            </div>
          </div>
        ) : isDwg && dwgError ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#050a14] p-6 text-center">
            <div className="max-w-md rounded-2xl border border-amber-500/40 bg-[#081020] p-5 space-y-2">
              <div className="text-sm font-semibold text-amber-300">Could Not Render DWG</div>
              <p className="text-xs text-slate-300 leading-relaxed">{dwgError}</p>
            </div>
          </div>
        ) : isSvg && doc.textContent ? (
          <div
            className="flex h-full w-full items-center justify-center overflow-auto p-6"
            style={{ backgroundColor: bgColor }}
            dangerouslySetInnerHTML={{ __html: doc.textContent }}
          />
        ) : (
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            className={`h-full w-full block touch-none ${
              mode === 'pan' || (mode === 'measure' && !loupeAimMode && !activeDimHandle)
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair'
            }`}
          />
        )}

        {/* Full-Width Top Instruction Banner (matches screenshot's exact endpoint adjustment hint!) */}
        {(mode !== 'pan' || selectedMeasure) && (
          <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between gap-2 border-b border-slate-700/80 bg-[#3a3b3e]/95 px-3 py-1.5 text-[11px] shadow-md">
            <div className="min-w-0 flex-1 truncate text-white">
              {selectedMeasure ? (
                <span>
                  Drag the white box on the dotted line to adjust the endpoint of size marking (
                  <strong className="text-orange-300">{selectedMeasure.formatted}</strong>)
                </span>
              ) : mode === 'measure' ? (
                <span>
                  <strong className="text-sky-300">{activeMeasureDef?.label} (mm):</strong>{' '}
                  {activePoints.length === 0
                    ? 'Tap 1st corner (exact Snap ON · 2 fingers = Zoom)'
                    : 'Tap 2nd corner to save dimension'}
                </span>
              ) : mode === 'annotate' ? (
                <span className="flex items-center gap-1.5">
                  <strong className="text-sky-300">Draw: {annotateTool.toUpperCase()}</strong>
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-white/50"
                    style={{ background: markupColor }}
                  />
                </span>
              ) : (
                <strong className="text-sky-300">Tap on CAD drawing to place your Photo Pin</strong>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {mode === 'measure' && needsFinishBtn && (
                <button
                  onClick={finishMultiPointMeasure}
                  className="rounded-md bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-500"
                >
                  Finish
                </button>
              )}
              {mode === 'measure' && activePoints.length > 0 && (
                <button
                  onClick={() => setActivePoints((p) => p.slice(0, -1))}
                  className="rounded-md border border-slate-600 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
                >
                  Undo Pt
                </button>
              )}
              <button
                onClick={() => {
                  setMode('pan');
                  setActiveTray((t) => (t === 'measure' ? 'none' : t));
                  setActivePoints([]);
                  setSelectedMeasureId(null);
                  setEditColorPopoverOpen(false);
                  setActiveDimHandle(null);
                  setLoupeAimMode(false);
                  setPendingPhotoDataUrl(null);
                  setLoupeScreen(null);
                }}
                className="rounded-md bg-slate-800 px-2 py-0.5 font-semibold text-white hover:bg-slate-700"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* EXACT SCREENSHOT FLOATING GLOSSY RED ✎ (EDIT MEASURE & COLOR) & × (DELETE) BUTTONS */}
        {selectedMeasure && (() => {
          const canvas = canvasRef.current;
          const cw = canvas?.clientWidth || 360;
          const ch = canvas?.clientHeight || 500;
          let anchorX = cw / 2;
          let anchorY = ch / 2;
          if (selectedMeasure.points.length === 2 && selectedMeasure.tool !== 'coord-x') {
            const geom = computeDimGeometry(
              selectedMeasure.points[0],
              selectedMeasure.points[1],
              selectedMeasure.dimOffset || 0,
              selectedMeasure.tool
            );
            const s1 = worldToScreen(geom.d1.x, geom.d1.y);
            const s2 = worldToScreen(geom.d2.x, geom.d2.y);
            anchorX = Math.max(s1.x, s2.x) + 12;
            anchorY = Math.min(s1.y, s2.y) - 54;
          } else if (selectedMeasure.points.length >= 3) {
            const sPts = selectedMeasure.points.map((p) => worldToScreen(p.x, p.y));
            const c = polygonCentroid(sPts);
            anchorX = c.x + 20;
            anchorY = c.y - 54;
          } else if (selectedMeasure.points.length === 1) {
            const sp = worldToScreen(selectedMeasure.points[0].x, selectedMeasure.points[0].y);
            anchorX = sp.x + 16;
            anchorY = sp.y - 54;
          }
          const leftPx = Math.max(10, Math.min(cw - (editColorPopoverOpen ? 268 : 118), anchorX));
          const topPx = Math.max(44, Math.min(ch - (editColorPopoverOpen ? 245 : 72), anchorY));

          return (
            <div
              className="absolute z-30 flex flex-col items-end gap-2"
              style={{ left: `${leftPx}px`, top: `${topPx}px` }}
            >
              {/* Two Glossy Red Circular Buttons (exact match to user's screenshot!) */}
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => {
                    const nextOpen = !editColorPopoverOpen;
                    setEditColorPopoverOpen(nextOpen);
                    if (nextOpen) {
                      setEditMeasureVal(String(Math.round(selectedMeasure.value)));
                    }
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-gradient-to-b from-red-500 via-red-600 to-red-900 text-white shadow-[0_4px_14px_rgba(220,38,38,0.65)] active:scale-95 transition-transform"
                  title="Edit measure value, fix scale & change color"
                >
                  <Pencil className="h-5 w-5" strokeWidth={2.4} />
                </button>
                <button
                  onClick={() => {
                    const delId = selectedMeasure.id;
                    setMeasurements((prev) => prev.filter((x) => x.id !== delId));
                    setSelectedMeasureId(null);
                    setEditColorPopoverOpen(false);
                    setActiveDimHandle(null);
                    showNotice('Measurement deleted');
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-gradient-to-b from-red-500 via-red-600 to-red-900 text-white shadow-[0_4px_14px_rgba(220,38,38,0.65)] active:scale-95 transition-transform"
                  title="Delete measurement"
                >
                  <X className="h-6 w-6" strokeWidth={3} />
                </button>
              </div>

              {/* Upgraded Edit Measure Value, 2-Point Fix Scale & Color Picker Popover */}
              {editColorPopoverOpen && (
                <div className="rounded-2xl border border-slate-600/90 bg-[#1c1d21]/98 p-3 shadow-2xl space-y-2.5 w-64">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-white">Edit Measure &amp; Color</span>
                    <span className="font-mono font-bold text-orange-300">{selectedMeasure.formatted}</span>
                  </div>

                  {/* Direct 2-Point Measure Edit & Save */}
                  {selectedMeasure.kind === 'linear' && selectedMeasure.tool !== 'coord-x' && (
                    <div className="space-y-1.5 rounded-xl border border-slate-700/80 bg-[#111215] p-2">
                      <div className="text-[10px] text-slate-300">
                        Dono white □ boxes ko exact corner par rakhein, phir sahi mm likhkar Save karein:
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="any"
                          value={editMeasureVal}
                          onChange={(e) => setEditMeasureVal(e.target.value)}
                          placeholder="e.g. 1826"
                          className="w-full rounded-lg border border-slate-600 bg-[#050a14] px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                        />
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {drawingUnit === 'raw' ? 'mm' : drawingUnit}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <button
                          onClick={applySelectedMeasureFixScale}
                          className="flex items-center justify-center gap-1 rounded-lg bg-amber-500 px-2 py-1.5 text-[10px] font-bold text-slate-950 hover:bg-amber-400"
                          title="Calibrate whole drawing scale using these 2 points"
                        >
                          <Scale className="h-3 w-3" /> Fix Scale &amp; Save
                        </button>
                        <button
                          onClick={saveSelectedMeasureCustomValue}
                          className="flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-sky-500"
                          title="Save edited value on this line only"
                        >
                          <Check className="h-3 w-3" /> Save Value
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Comment Color 2x4 Swatches */}
                  <div className="grid grid-cols-4 gap-2 place-items-center pt-0.5">
                    {COMMENT_COLORS.map((c) => {
                      const active = (selectedMeasure.color || '#df530d') === c;
                      return (
                        <button
                          key={c}
                          onClick={() => {
                            setDefaultMeasureColor(c);
                            setMarkupColor(c);
                            setMeasurements((prev) =>
                              prev.map((m) => (m.id === selectedMeasure.id ? { ...m, color: c } : m))
                            );
                          }}
                          className={`relative h-7 w-7 rounded-full transition-transform ${
                            active ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#1c1d21]' : 'border border-slate-600'
                          }`}
                          style={{ backgroundColor: c }}
                          title={`Set color ${c}`}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-700/80">
                    <button
                      onClick={() => {
                        setEditColorPopoverOpen(false);
                        setSelectedMeasureId(null);
                      }}
                      className="rounded-lg bg-slate-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-600"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Latest Measurement Floating Chip (visible when none selected & tray closed) */}
        {formattedMeasurements.length > 0 && !selectedMeasure && activeTray === 'none' && (
          <div className="absolute top-11 right-2.5 z-10 rounded-xl border border-orange-500/40 bg-[#081020]/95 px-3 py-1.5 text-right shadow-lg">
            <div className="text-[10px] text-slate-400">{formattedMeasurements[0].label}</div>
            <div className="font-mono text-sm font-bold text-orange-300 tabular-nums">
              {formattedMeasurements[0].formatted}
            </div>
          </div>
        )}

        {/* Quick Floating Zoom + Fit + Loupe Aim toggle on right side */}
        <div className="absolute right-2.5 bottom-3 z-10 flex flex-col gap-1.5">
          {mode === 'measure' && (
            <button
              onClick={() => {
                setLoupeAimMode((v) => !v);
                showNotice(!loupeAimMode ? 'Loupe Aim ON: 1-finger slides magnifier' : 'Tap Mode ON: 1-finger pans, tap places point');
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border shadow-md transition-colors ${
                loupeAimMode
                  ? 'border-sky-400 bg-sky-600 text-white'
                  : 'border-slate-700/90 bg-[#081020]/90 text-slate-200 hover:bg-slate-800'
              }`}
              title={loupeAimMode ? 'Switch back to Tap + Pan mode' : 'Turn on 1-Finger Loupe Aim'}
            >
              <Crosshair className="h-4 w-4" />
            </button>
          )}
          <button
            onClick={() => setScale((s) => Math.min(5000, s * 1.25))}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/90 bg-[#081020]/90 text-slate-200 hover:bg-slate-800 shadow-md"
            title="Zoom In"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            onClick={() => setScale((s) => Math.max(0.0005, s * 0.8))}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/90 bg-[#081020]/90 text-slate-200 hover:bg-slate-800 shadow-md"
            title="Zoom Out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            onClick={fitToScreen}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/90 bg-[#081020]/90 text-sky-300 hover:bg-slate-800 shadow-md text-[10px] font-bold"
            title="Fit to Screen"
          >
            FIT
          </button>
        </div>

        {/* Live Coordinates Pill (bottom-left) */}
        {cursorWorld && (
          <div className="pointer-events-none absolute bottom-3 left-2.5 z-10 rounded-lg border border-slate-800 bg-[#050a14]/90 px-2.5 py-1 font-mono text-[10px] text-slate-300 tabular-nums">
            X: {(cursorWorld.x * calibrationScale).toFixed(decimals)} · Y:{' '}
            {(cursorWorld.y * calibrationScale).toFixed(decimals)}
            {snappedPoint && <span className="ml-1.5 font-bold text-emerald-400">[{snappedPoint.type}]</span>}
          </div>
        )}

        {/* Notice Toast inside Viewer */}
        {viewerNotice && (
          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 rounded-lg border border-sky-500/40 bg-[#050a14]/95 px-3.5 py-1.5 text-xs font-medium text-sky-200 shadow-xl whitespace-nowrap">
            {viewerNotice}
          </div>
        )}

        {/* Inline Text Note Popover (replaces window.prompt) */}
        {pendingTextPos && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-xs rounded-2xl border border-slate-700 bg-[#081020] p-4 space-y-3 shadow-2xl">
              <div className="text-sm font-bold text-white">Add Text Annotation</div>
              <input
                autoFocus
                value={pendingTextValue}
                onChange={(e) => setPendingTextValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && pendingTextValue.trim()) {
                    setAnnotations((prev) => [
                      ...prev,
                      {
                        id: `ann-${Date.now()}`,
                        tool: 'text',
                        color: markupColor,
                        text: pendingTextValue.trim(),
                        points: [pendingTextPos],
                        layer: 'ANNOTATIONS',
                        createdAt: new Date().toLocaleTimeString(),
                      },
                    ]);
                    setRedoStack([]);
                    setPendingTextPos(null);
                  }
                }}
                placeholder="Type note (e.g. Check beam level)..."
                className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setPendingTextPos(null)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (!pendingTextValue.trim()) return;
                    setAnnotations((prev) => [
                      ...prev,
                      {
                        id: `ann-${Date.now()}`,
                        tool: 'text',
                        color: markupColor,
                        text: pendingTextValue.trim(),
                        points: [pendingTextPos],
                        layer: 'ANNOTATIONS',
                        createdAt: new Date().toLocaleTimeString(),
                      },
                    ]);
                    setRedoStack([]);
                    setPendingTextPos(null);
                  }}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Place Text
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 1-Tap Scale Calibration Modal */}
        {calibrateOpen && latestLinearMeasurement && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setCalibrateOpen(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-amber-500/40 bg-[#081020] p-4 space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                  <Scale className="h-4 w-4" /> Calibrate Measurement Scale
                </div>
                <button onClick={() => setCalibrateOpen(false)} className="text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Last measured raw geometry ={' '}
                <strong className="font-mono text-white">
                  {latestLinearMeasurement.rawValue.toFixed(3)}
                </strong>{' '}
                drawing units. Enter the real known length of this line (e.g. from dimension text on the drawing):
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  autoFocus
                  value={calibrateInput}
                  onChange={(e) => setCalibrateInput(e.target.value)}
                  placeholder="e.g. 10 or 3000"
                  className="flex-1 rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
                <select
                  value={calibrateUnit}
                  onChange={(e) => setCalibrateUnit(e.target.value as UnitType)}
                  className="rounded-xl border border-slate-700 bg-[#050a14] px-2.5 py-2 text-xs text-white"
                >
                  {(['mm', 'cm', 'm', 'in', 'ft', 'yd'] as UnitType[]).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  onClick={() => {
                    setCalibrationScale(1);
                    setCalibrateOpen(false);
                    showNotice('Scale reset to 1.0x');
                  }}
                  className="text-xs text-slate-400 hover:text-white underline"
                >
                  Reset to 1.0×
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={() => setCalibrateOpen(false)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleApplyCalibration}
                    className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    Apply Scale
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Site Photo Lightbox Modal */}
        {viewingPhoto && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
            onClick={() => setViewingPhoto(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#081020] overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                <div className="text-xs font-bold text-white truncate">{viewingPhoto.caption}</div>
                <button onClick={() => setViewingPhoto(null)} className="text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="bg-black flex items-center justify-center max-h-[55vh] overflow-hidden">
                <img
                  src={viewingPhoto.dataUrl}
                  alt={viewingPhoto.caption}
                  className="max-h-[55vh] w-auto object-contain"
                />
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-xs">
                <span className="font-mono text-[11px] text-slate-400">
                  Pin ({viewingPhoto.x.toFixed(1)}, {viewingPhoto.y.toFixed(1)}) · {viewingPhoto.createdAt}
                </span>
                <button
                  onClick={() => {
                    setPhotoMarkers((prev) => prev.filter((p) => p.id !== viewingPhoto.id));
                    setViewingPhoto(null);
                    showNotice('Photo pin deleted');
                  }}
                  className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-red-300 hover:bg-red-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          </div>
        )}
        {/* EXACT SCREENSHOT CENTERED SETTINGS MODAL (Color setting | Display & Precision) */}
        {activeTray === 'settings' && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
            onClick={() => setActiveTray('none')}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-neutral-600/80 bg-[#232426] text-neutral-100 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top Close × */}
              <div className="flex items-center justify-end px-3 pt-2.5 pb-1">
                <button
                  onClick={() => setActiveTray('none')}
                  className="rounded-lg p-1 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                  aria-label="Close Settings"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Segmented Tabs matching screenshot: [Color setting] [Display & Precision] */}
              <div className="px-4 pb-3">
                <div className="mx-auto flex max-w-[270px] overflow-hidden rounded-md border border-neutral-600 bg-[#36373b]">
                  <button
                    onClick={() => setSettingsTab('color')}
                    className={`flex-1 py-1.5 text-xs font-semibold transition-colors ${
                      settingsTab === 'color'
                        ? 'bg-[#1c8ef0] text-white'
                        : 'text-neutral-200 hover:text-white'
                    }`}
                  >
                    Color setting
                  </button>
                  <button
                    onClick={() => setSettingsTab('display')}
                    className={`flex-1 py-1.5 text-xs font-semibold transition-colors ${
                      settingsTab === 'display'
                        ? 'bg-[#1c8ef0] text-white'
                        : 'text-neutral-200 hover:text-white'
                    }`}
                  >
                    Display &amp; Precision
                  </button>
                </div>
              </div>

              <div className="max-h-[62dvh] overflow-y-auto px-5 pb-5">
                {settingsTab === 'color' ? (
                  <div className="space-y-5">
                    {/* Comment Color (exact 2x4 grid with double-ring active indicator) */}
                    <div>
                      <div className="border-b border-neutral-600/70 pb-2 text-sm font-medium text-neutral-100">
                        Comment Color
                      </div>
                      <div className="mt-4 grid grid-cols-4 gap-y-4 place-items-center">
                        {COMMENT_COLORS.map((hex) => {
                          const isSelected = defaultMeasureColor.toLowerCase() === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              onClick={() => {
                                setDefaultMeasureColor(hex);
                                setMarkupColor(hex);
                                if (selectedMeasureId) {
                                  setMeasurements((prev) =>
                                    prev.map((m) => (m.id === selectedMeasureId ? { ...m, color: hex } : m))
                                  );
                                }
                              }}
                              className="relative flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-95"
                              title={`Select comment color ${hex}`}
                            >
                              {isSelected && (
                                <span
                                  className="absolute inset-0 rounded-full border-2"
                                  style={{ borderColor: hex }}
                                />
                              )}
                              <span
                                className={`rounded-full ${isSelected ? 'h-7 w-7' : 'h-8 w-8'}`}
                                style={{ backgroundColor: hex }}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Background Color: Black | White */}
                    <div>
                      <div className="border-b border-neutral-600/70 pb-2 text-sm font-medium text-neutral-100">
                        Background Color
                      </div>
                      <div className="mt-3 flex items-center gap-7">
                        {(
                          [
                            ['#000000', 'Black'],
                            ['#ffffff', 'White'],
                          ] as Array<[AppSettings['drawingBg'], string]>
                        ).map(([hex, label]) => {
                          const active =
                            hex === '#000000' ? bgColor !== '#ffffff' : bgColor === '#ffffff';
                          return (
                            <button
                              key={hex}
                              onClick={() => setBgColor(hex)}
                              className="flex items-center gap-2.5 text-sm text-neutral-100"
                            >
                              <span
                                className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                                  active ? 'border-neutral-300' : 'border-neutral-500'
                                }`}
                              >
                                {active && <span className="h-2.5 w-2.5 rounded-full bg-[#1c8ef0]" />}
                              </span>
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Drawing Color: Original color | Black/White */}
                    <div>
                      <div className="border-b border-neutral-600/70 pb-2 text-sm font-medium text-neutral-100">
                        Drawing Color
                      </div>
                      <div className="mt-3 flex items-center gap-7">
                        {(
                          [
                            ['original', 'Original color'],
                            ['bw', 'Black/White'],
                          ] as Array<['original' | 'bw', string]>
                        ).map(([val, label]) => {
                          const active = drawingColorMode === val;
                          return (
                            <button
                              key={val}
                              onClick={() => setDrawingColorMode(val)}
                              className="flex items-center gap-2.5 text-sm text-neutral-100"
                            >
                              <span
                                className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                                  active ? 'border-neutral-300' : 'border-neutral-500'
                                }`}
                              >
                                {active && <span className="h-2.5 w-2.5 rounded-full bg-[#1c8ef0]" />}
                              </span>
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1 text-xs">
                        <span className="text-[11px] text-neutral-400">Drawing Unit</span>
                        <select
                          value={drawingUnit}
                          onChange={(e) => setDrawingUnit(e.target.value as DrawingUnitType)}
                          className="w-full rounded-lg border border-neutral-600 bg-[#17181a] px-2.5 py-1.5 text-xs text-white"
                        >
                          {DRAWING_UNITS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="text-[11px] text-neutral-400">Display Unit</span>
                        <select
                          value={displayUnit}
                          onChange={(e) => setDisplayUnit(e.target.value as DisplayUnitType)}
                          className="w-full rounded-lg border border-neutral-600 bg-[#17181a] px-2.5 py-1.5 text-xs text-white"
                        >
                          {DISPLAY_UNITS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="text-[11px] text-neutral-400">Scale Factor</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            step="any"
                            value={calibrationScale}
                            onChange={(e) => setCalibrationScale(Math.max(0.0001, Number(e.target.value) || 1))}
                            className="w-full rounded-lg border border-neutral-600 bg-[#17181a] px-2 py-1.5 text-xs text-white"
                          />
                          <button
                            onClick={() => setCalibrationScale(1)}
                            className="rounded-lg border border-neutral-600 px-2 text-[11px] text-neutral-200"
                          >
                            1×
                          </button>
                        </div>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="text-[11px] text-neutral-400">Precision</span>
                        <select
                          value={decimals}
                          onChange={(e) => setDecimals(Number(e.target.value))}
                          className="w-full rounded-lg border border-neutral-600 bg-[#17181a] px-2.5 py-1.5 text-xs text-white"
                        >
                          {[0, 1, 2, 3, 4].map((n) => (
                            <option key={n} value={n}>
                              {n} decimals
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      {([
                        ['Snap Lock', snapOnlyLock, () => setSnapOnlyLock((v) => !v)],
                        ['Grid', showGrid, () => setShowGrid((v) => !v)],
                        ['Crosshair', showCrosshair, () => setShowCrosshair((v) => !v)],
                        ['Measures', showMeasurements, () => setShowMeasurements((v) => !v)],
                        ['Markups', showAnnotations, () => setShowAnnotations((v) => !v)],
                        ['Photos', showPhotos, () => setShowPhotos((v) => !v)],
                      ] as Array<[string, boolean, () => void]>).map(([lbl, on, toggle]) => (
                        <button
                          key={lbl}
                          onClick={toggle}
                          className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium ${
                            on
                              ? 'border-[#1c8ef0] bg-[#1c8ef0]/20 text-sky-200'
                              : 'border-neutral-700 bg-[#17181a] text-neutral-400'
                          }`}
                        >
                          {on && <Check className="h-3 w-3 text-[#1c8ef0]" />}
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* REAL VECTOR DWG/DXF -> PDF EXPORT MODAL */}
        {dwgToPdfOpen && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
            onClick={() => setDwgToPdfOpen(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0b1322] p-4 space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <FileText className="h-4 w-4 text-red-400" /> DWG → Real Vector PDF
                </div>
                <button onClick={() => setDwgToPdfOpen(false)} className="text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Har line, arc, text aur saved measurement sharp vector format me PDF banega (zoom karne par blur nahi hoga).
              </p>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Paper Size</span>
                  <select
                    value={pdfPaper}
                    onChange={(e) => setPdfPaper(e.target.value as 'auto' | 'a4' | 'a3' | 'a2')}
                    className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto Fit (Best)</option>
                    <option value="a3">A3 Sheet</option>
                    <option value="a4">A4 Sheet</option>
                    <option value="a2">A2 Large Sheet</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Orientation</span>
                  <select
                    value={pdfOrient}
                    onChange={(e) => setPdfOrient(e.target.value as 'landscape' | 'portrait')}
                    className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-2.5 py-2 text-white"
                  >
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Sheet Background</span>
                  <select
                    value={pdfBg}
                    onChange={(e) => setPdfBg(e.target.value as 'white' | 'black')}
                    className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-2.5 py-2 text-white"
                  >
                    <option value="white">Paper White (Print)</option>
                    <option value="black">CAD Black</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Drawing Color</span>
                  <select
                    value={pdfColorMode}
                    onChange={(e) => setPdfColorMode(e.target.value as 'original' | 'bw')}
                    className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-2.5 py-2 text-white"
                  >
                    <option value="original">Original Color</option>
                    <option value="bw">Black &amp; White</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#050a14] px-3 py-2 text-xs text-slate-200">
                <span>Include Saved Measurements ({formattedMeasurements.length})</span>
                <input
                  type="checkbox"
                  checked={pdfIncludeMeasures}
                  onChange={(e) => setPdfIncludeMeasures(e.target.checked)}
                  className="h-4 w-4 accent-sky-500"
                />
              </label>

              <button
                onClick={handleExportVectorPdf}
                disabled={exportingPdf}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {exportingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {exportingPdf ? 'Generating Vector PDF...' : 'Convert & Save Real PDF'}
              </button>
            </div>
          </div>
        )}

        {/* REAL PDF -> CAD CONVERTER MODAL (directly accessible from CAD Toolbox!) */}
        {pdfToCadOpen && onOpenConvertedCad && (
          <PdfToCadModal
            availablePdfDocs={pdfDocuments}
            onClose={() => setPdfToCadOpen(false)}
            onOpenConvertedCad={onOpenConvertedCad}
          />
        )}
      </div>

      {/* Expandable Pop-up Trays directly above the 7-Tool Bottom Bar (Settings uses centered modal above!) */}
      {activeTray !== 'none' && activeTray !== 'settings' && (
        <div className="z-30 max-h-[46dvh] overflow-y-auto border-t border-slate-700/90 bg-[#0c1322] px-3.5 py-3 shadow-2xl">
          {/* DRAW TRAY */}
          {activeTray === 'draw' && (
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">Draw &amp; Markup Tools</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleUndo}
                    disabled={annotations.length === 0}
                    className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 disabled:opacity-40"
                  >
                    Redo
                  </button>
                  <button
                    onClick={() => {
                      setAnnotations([]);
                      setRedoStack([]);
                    }}
                    className="rounded-lg border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                  >
                    Clear All
                  </button>
                  <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {DRAW_TOOLS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setAnnotateTool(t.id);
                      setMode('annotate');
                      setActiveTray('none');
                      showNotice(`Draw: ${t.label} active`);
                    }}
                    className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors ${
                      mode === 'annotate' && annotateTool === t.id
                        ? 'border-sky-500 bg-sky-600/25 text-sky-200'
                        : 'border-slate-800 bg-[#070d19] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400">Markup Color</span>
                <div className="flex items-center gap-2">
                  {MARKUP_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setMarkupColor(c)}
                      className={`h-6 w-6 rounded-full border-2 ${
                        markupColor === c ? 'border-sky-400 scale-110' : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MEASURE TRAY — Compact Single-Row "Measuring tools" Bar with Snap Lock & Saved List */}
          {activeTray === 'measure' && (
            <div className="mx-auto max-w-3xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white">Measuring tools</span>
                  <button
                    onClick={() => {
                      setSnapOnlyLock((v) => !v);
                      showNotice(!snapOnlyLock ? 'Snap Lock ON: sirf exact corner/line par tap hoga' : 'Free Tap ON: kahi bhi tap kar sakte hain');
                    }}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                      snapOnlyLock
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#070d19] text-slate-400'
                    }`}
                    title="Lock taps strictly onto exact CAD corners & lines"
                  >
                    {snapOnlyLock ? 'Snap Lock: ON' : 'Snap: Free'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      setShowScaleSheet((v) => !v);
                      setShowMeasureList(false);
                    }}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      showScaleSheet
                        ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    }`}
                  >
                    <Scale className="h-3.5 w-3.5" /> mm / Scale
                  </button>
                  <button
                    onClick={() => {
                      setShowMeasureList((v) => !v);
                      setShowScaleSheet(false);
                    }}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      showMeasureList
                        ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                        : 'border-slate-700 text-slate-200'
                    }`}
                  >
                    List ({formattedMeasurements.length})
                  </button>
                  {measurements.length > 0 && (
                    <button
                      onClick={() => {
                        setMeasurements([]);
                        setActivePoints([]);
                        setSelectedMeasureId(null);
                        setEditColorPopoverOpen(false);
                      }}
                      className="rounded-lg border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    onClick={() => setActiveTray('none')}
                    className="p-1 text-slate-400 hover:text-white"
                    title="Hide bar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Compact Single Horizontally Scrollable Row */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {MEASURE_TOOLS.map((t) => {
                  const isActive = mode === 'measure' && measureTool === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => {
                        setMeasureTool(t.id);
                        setMode('measure');
                        setActivePoints([]);
                        setSelectedMeasureId(null);
                        setEditColorPopoverOpen(false);
                        setActiveDimHandle(null);
                      }}
                      className={`shrink-0 rounded-xl border px-3 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        isActive
                          ? 'border-sky-400 bg-sky-500/25 text-sky-200 shadow-sm'
                          : 'border-slate-800 bg-[#070d19] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Wall height input only when lateral-area selected */}
              {measureTool === 'lateral-area' && (
                <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#070d19] px-3 py-1.5 text-xs">
                  <span className="text-slate-300">Wall Height (drawing units)</span>
                  <input
                    type="number"
                    value={wallHeight}
                    onChange={(e) => setWallHeight(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1 text-right text-white"
                  />
                </div>
              )}

              {/* Collapsible Scale & Unit Settings */}
              {showScaleSheet && (
                <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070d19] p-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] font-medium text-slate-400">
                        Drawing Unit {parsed.insunitsCode !== undefined ? `($INSUNITS=${parsed.insunitsCode})` : ''}
                      </span>
                      <select
                        value={drawingUnit}
                        onChange={(e) => setDrawingUnit(e.target.value as DrawingUnitType)}
                        className="w-full rounded-lg border border-slate-700 bg-[#0b1424] px-2 py-1.5 text-xs text-white"
                      >
                        {DRAWING_UNITS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-medium text-slate-400">Display Result In</span>
                      <select
                        value={displayUnit}
                        onChange={(e) => setDisplayUnit(e.target.value as DisplayUnitType)}
                        className="w-full rounded-lg border border-slate-700 bg-[#0b1424] px-2 py-1.5 text-xs text-white"
                      >
                        {DISPLAY_UNITS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] text-slate-400">
                      Factor: <strong className="font-mono text-amber-300">{calibrationScale.toFixed(3)}×</strong>
                    </span>
                    <button
                      onClick={() => {
                        if (latestLinearMeasurement) {
                          setCalibrateOpen(true);
                        } else {
                          showNotice('Pehle kisi known line ko measure karein, phir Calibrate dabayein');
                        }
                      }}
                      className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                    >
                      <Scale className="h-3.5 w-3.5" /> Calibrate Known Length
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Saved Measurements List */}
              {showMeasureList && (
                <div className="space-y-1.5 rounded-xl border border-slate-800 bg-[#070d19] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Saved Measurements ({formattedMeasurements.length})
                    </span>
                    <button
                      onClick={handleExportMeasurementsCsv}
                      className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      <FileSpreadsheet className="h-3 w-3 text-emerald-400" /> Export CSV
                    </button>
                  </div>
                  {formattedMeasurements.length === 0 ? (
                    <div className="py-2 text-center text-[11px] text-slate-500">
                      No measurements saved yet. Tap 2 corners on drawing to measure.
                    </div>
                  ) : (
                    <div className="max-h-32 overflow-y-auto space-y-1">
                      {formattedMeasurements.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0b1322] px-2.5 py-1.5 text-xs"
                        >
                          <button
                            onClick={() => {
                              setSelectedMeasureId(m.id);
                              setEditColorPopoverOpen(false);
                              setShowMeasureList(false);
                            }}
                            className="flex items-center gap-2 truncate text-left text-slate-300 hover:text-sky-300"
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: m.color || '#f97316' }}
                            />
                            <span className="truncate">{m.label}</span>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className="font-mono font-bold tabular-nums"
                              style={{ color: m.color || '#f97316' }}
                            >
                              {m.formatted}
                            </span>
                            <button
                              onClick={() => {
                                setMeasurements((prev) => prev.filter((x) => x.id !== m.id));
                                if (selectedMeasureId === m.id) setSelectedMeasureId(null);
                              }}
                              className="text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PHOTO TRAY */}
          {activeTray === 'photo' && (
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">Attach Site Photo to Drawing</span>
                <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                value={pendingPhotoCaption}
                onChange={(e) => setPendingPhotoCaption(e.target.value)}
                placeholder="Optional photo label (e.g. Column C4 Crack)..."
                className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  <Camera className="h-4 w-4" /> Take Camera Photo
                </button>
                <button
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#070d19] py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  <ImageIcon className="h-4 w-4 text-sky-400" /> Pick from Gallery
                </button>
              </div>
              {photoMarkers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Placed Photo Pins ({photoMarkers.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {photoMarkers.map((pm) => (
                      <button
                        key={pm.id}
                        onClick={() => setViewingPhoto(pm)}
                        className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#070d19] p-1.5 text-left hover:border-sky-500/50"
                      >
                        <img
                          src={pm.dataUrl}
                          alt={pm.caption}
                          className="h-10 w-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">{pm.caption}</div>
                          <div className="text-[10px] text-slate-400">{pm.createdAt}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* LAYER TRAY */}
          {activeTray === 'layer' && (
            <div className="mx-auto max-w-3xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">Layers ({layers.length})</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setLayers((prev) => prev.map((l) => ({ ...l, visible: true })))}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-slate-800"
                  >
                    Show All
                  </button>
                  <button
                    onClick={() => setLayers((prev) => prev.map((l) => ({ ...l, visible: false })))}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Hide All
                  </button>
                  <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <input
                value={layerSearch}
                onChange={(e) => setLayerSearch(e.target.value)}
                placeholder="Filter layers..."
                className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-3 py-1.5 text-xs text-white focus:border-sky-500 focus:outline-none"
              />

              <div className="max-h-44 overflow-y-auto space-y-1">
                {filteredLayers.map((l) => (
                  <div
                    key={l.name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#070d19] px-2.5 py-2 text-xs"
                  >
                    <button
                      onClick={() =>
                        setLayers((prev) =>
                          prev.map((x) => (x.name === l.name ? { ...x, visible: !x.visible } : x))
                        )
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      {l.visible ? (
                        <Eye className="h-4 w-4 text-sky-400 shrink-0" />
                      ) : (
                        <EyeOff className="h-4 w-4 text-slate-600 shrink-0" />
                      )}
                      <span
                        className="h-3 w-3 rounded-sm shrink-0 border border-white/20"
                        style={{ backgroundColor: l.color }}
                      />
                      <span className={`truncate ${l.visible ? 'text-white font-medium' : 'text-slate-500 line-through'}`}>
                        {l.name}
                      </span>
                      <span className="text-[10px] text-slate-500 tabular-nums">({l.entityCount})</span>
                    </button>
                    <button
                      onClick={() =>
                        setLayers((prev) => prev.map((x) => ({ ...x, visible: x.name === l.name })))
                      }
                      className="rounded-md border border-slate-700 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-slate-800"
                    >
                      Isolate
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* LAYOUT TRAY */}
          {activeTray === 'layout' && (
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">Layout &amp; View Controls</span>
                <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(parsed.layouts && parsed.layouts.length > 0 ? parsed.layouts : ['Model', 'Layout1']).map((lay) => (
                  <button
                    key={lay}
                    onClick={() => {
                      setActiveLayout(lay);
                      fitToScreen();
                      showNotice(`Layout: ${lay}`);
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      activeLayout === lay
                        ? 'border-sky-500 bg-sky-600/25 text-sky-200'
                        : 'border-slate-800 bg-[#070d19] text-slate-300'
                    }`}
                  >
                    {lay}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2">
                <button
                  onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                  className="flex flex-col items-center gap-1 rounded-xl border border-slate-800 bg-[#070d19] py-2 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  <RotateCw className="h-4 w-4 text-sky-400" /> Rotate 90°
                </button>
                <button
                  onClick={() => setRotationDeg(0)}
                  className="flex flex-col items-center gap-1 rounded-xl border border-slate-800 bg-[#070d19] py-2 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  <RotateCcw className="h-4 w-4 text-sky-400" /> Reset Rot
                </button>
                <button
                  onClick={fitToScreen}
                  className="flex flex-col items-center gap-1 rounded-xl border border-slate-800 bg-[#070d19] py-2 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  <Maximize2 className="h-4 w-4 text-sky-400" /> Fit All
                </button>
                <button
                  onClick={toggleFullscreen}
                  className="flex flex-col items-center gap-1 rounded-xl border border-slate-800 bg-[#070d19] py-2 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  <LayoutGrid className="h-4 w-4 text-sky-400" /> Fullscreen
                </button>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400">Canvas Background</span>
                <div className="flex items-center gap-2">
                  {(
                    [
                      ['#030712', 'Black'],
                      ['#0f172a', 'Navy'],
                      ['#1e293b', 'Slate'],
                      ['#ffffff', 'White'],
                    ] as Array<[AppSettings['drawingBg'], string]>
                  ).map(([hex, lbl]) => (
                    <button
                      key={hex}
                      onClick={() => setBgColor(hex)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        bgColor === hex
                          ? 'border-sky-400 bg-sky-600/25 text-white'
                          : 'border-slate-700 bg-[#070d19] text-slate-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TOOLBOX TRAY */}
          {activeTray === 'toolbox' && (
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">CAD Toolbox</span>
                <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Search Text in Drawing */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-[#070d19] px-3 py-1.5">
                  <Search className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <input
                    value={textQuery}
                    onChange={(e) => setTextQuery(e.target.value)}
                    placeholder="Find text / room label inside drawing..."
                    className="flex-1 bg-transparent text-xs text-white focus:outline-none"
                  />
                  {textQuery && (
                    <button onClick={() => setTextQuery('')} className="text-[10px] text-slate-400">
                      Clear
                    </button>
                  )}
                </div>
                {textSearchResults.length > 0 && (
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {textSearchResults.map((ent) => (
                      <button
                        key={ent.id}
                        onClick={() => focusEntity(ent)}
                        className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-[#070d19] px-2.5 py-1.5 text-xs hover:border-sky-500/50"
                      >
                        <span className="truncate text-white">{ent.text}</span>
                        <span className="text-[10px] text-sky-400 shrink-0">Zoom to</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Object Snap Toggles */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                    <Crosshair className="h-3.5 w-3.5 text-emerald-400" /> Object Snapping (OSNAP)
                  </span>
                  <button
                    onClick={() => setSnapEnabled((s) => !s)}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      snapEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {snapEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['endpoint', 'midpoint', 'center', 'nearest'] as SnapMode[]).map((sm) => (
                    <button
                      key={sm}
                      onClick={() => toggleSnapMode(sm)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] capitalize ${
                        snapModes.includes(sm) && snapEnabled
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-800 bg-[#070d19] text-slate-500'
                      }`}
                    >
                      {sm}
                    </button>
                  ))}
                </div>
              </div>

              {/* REAL DWG <-> PDF CONVERTER & CALIBRATED SAVE PRO TOOLS */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-sky-300 flex items-center gap-1">
                  <ArrowRightLeft className="h-3.5 w-3.5" /> DWG ↔ PDF Converter &amp; Measure Fix Tools
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setActiveTray('none');
                      setDwgToPdfOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-red-500/50 bg-red-600/20 py-2.5 text-xs font-bold text-red-200 hover:bg-red-600/30"
                  >
                    <FileText className="h-4 w-4 text-red-400" /> DWG → PDF (Real)
                  </button>
                  <button
                    onClick={() => {
                      setActiveTray('none');
                      setPdfToCadOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-600/20 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-600/30"
                  >
                    <ArrowRightLeft className="h-4 w-4 text-emerald-400" /> PDF → CAD (mm)
                  </button>
                  <button
                    onClick={() => {
                      setActiveTray('none');
                      setMode('measure');
                      setMeasureTool('distance');
                      setActivePoints([]);
                      showNotice('Dono corners par tap karein → phir red ✎ se exact mm likhkar Fix Scale & Save karein!');
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Scale className="h-3.5 w-3.5 text-amber-400" /> 2-Pt Fix Measure
                  </button>
                  <button
                    onClick={() => {
                      setActiveTray('none');
                      onAddToHomeScreen(doc);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-600/20 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-600/30"
                  >
                    <Home className="h-3.5 w-3.5" /> Mobile Shortcut
                  </button>
                </div>
              </div>

              {/* Additional Exports */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={handleExportDxf}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" /> Save CAD .DXF
                </button>
                <button
                  onClick={handleExportSvg}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-violet-400" /> Export SVG
                </button>
                <button
                  onClick={handleExportPng}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-sky-400" /> Export PNG
                </button>
              </div>

              {/* Drawing Info */}
              <div className="rounded-xl border border-slate-800 bg-[#070d19] px-3 py-2 text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                <span>Entities: {parsed.entities.length}</span>
                <span>Layers: {layers.length}</span>
                {parsed.acadVersion && <span>Version: {parsed.acadVersion}</span>}
                <span>
                  Extent: {(parsed.bounds.maxX - parsed.bounds.minX).toFixed(1)} ×{' '}
                  {(parsed.bounds.maxY - parsed.bounds.minY).toFixed(1)}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* EXACT 7-TOOL BOTTOM CAD TOOLBAR (matching user's uploaded screenshot, with bright blue active pill!) */}
      <div className="shrink-0 z-30 border-t border-slate-700/80 bg-[#1a2029] px-1 pt-1.5 pb-2">
        <div className="mx-auto grid max-w-2xl grid-cols-7 items-end gap-0.5">
          {(
            [
              { id: 'draw' as BottomTray, label: 'Draw', icon: Pencil, expandable: true, active: activeTray === 'draw' || mode === 'annotate' },
              { id: 'measure' as BottomTray, label: 'Measure', icon: Ruler, expandable: true, active: activeTray === 'measure' || mode === 'measure' },
              { id: 'photo' as BottomTray, label: 'Photo', icon: Camera, expandable: false, active: activeTray === 'photo' || mode === 'photo' },
              { id: 'layer' as BottomTray, label: 'Layer', icon: Layers, expandable: true, active: activeTray === 'layer' },
              { id: 'layout' as BottomTray, label: 'Layout', icon: LayoutGrid, expandable: true, active: activeTray === 'layout' },
              { id: 'toolbox' as BottomTray, label: 'Toolbox', icon: Wrench, expandable: true, active: activeTray === 'toolbox' },
              { id: 'settings' as BottomTray, label: 'Settings', icon: SettingsIcon, expandable: false, active: activeTray === 'settings' },
            ]
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => toggleTray(item.id)}
                className={`flex flex-col items-center justify-end rounded-lg py-1 transition-colors ${
                  item.active
                    ? 'bg-[#1c8ef0] text-white shadow-sm'
                    : 'text-slate-100 hover:bg-white/5'
                }`}
              >
                <div className="h-3 flex items-center justify-center">
                  {item.expandable && (
                    <ChevronsUp
                      className={`h-3 w-3 ${item.active ? 'text-white' : 'text-sky-500'}`}
                    />
                  )}
                </div>
                <Icon className="h-5 w-5 my-0.5" strokeWidth={1.8} />
                <span className="text-[10px] sm:text-[11px] font-medium leading-tight tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
