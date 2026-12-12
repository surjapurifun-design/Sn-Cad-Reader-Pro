import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronsUp,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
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

interface Cad2DViewerProps {
  doc: DocumentItem;
  settings: AppSettings;
  onBack: () => void;
  onAddToHomeScreen: (doc: DocumentItem) => void;
  onExportSuccess: (targetFormat: string, bytes: number) => void;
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

const MARKUP_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#ffffff'];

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
    const unitLabel = drawingUnit === 'raw' ? 'u' : drawingUnit;
    return {
      value: scaled,
      unit: unitLabel,
      formatted: `${scaled.toFixed(decimals)} ${unitLabel}`,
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
  return {
    value: val,
    unit: displayUnit,
    formatted: `${val.toFixed(decimals)} ${displayUnit}`,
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
  borderColor = '#fbbf24',
  textColor = '#fef3c7'
) {
  ctx.save();
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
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

export const Cad2DViewer: React.FC<Cad2DViewerProps> = ({
  doc,
  settings,
  onBack,
  onAddToHomeScreen,
  onExportSuccess,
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
  const [bgColor, setBgColor] = useState<AppSettings['drawingBg']>(settings.drawingBg);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Active mode & trays (exact 7-tool bottom bar)
  const [mode, setMode] = useState<ViewerMode>('pan');
  const [activeTray, setActiveTray] = useState<BottomTray>('none');
  const [measureTool, setMeasureTool] = useState<MeasurementToolType>('distance');
  const [annotateTool, setAnnotateTool] = useState<AnnotationToolType>('freehand');
  const [markupColor, setMarkupColor] = useState('#ef4444');

  // Accurate unit & calibration state
  const [drawingUnit, setDrawingUnit] = useState<DrawingUnitType>(parsed.drawingUnit);
  const [displayUnit, setDisplayUnit] = useState<DisplayUnitType>(
    parsed.lunitsCode === 4 ? 'ft-in' : 'same'
  );
  const [calibrationScale, setCalibrationScale] = useState<number>(settings.drawingScale || 1);
  const [decimals, setDecimals] = useState<number>(settings.decimalPlaces ?? 2);
  const [wallHeight, setWallHeight] = useState<number>(settings.lateralHeight || 3000);

  // Calibrate modal state
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [calibrateInput, setCalibrateInput] = useState('');
  const [calibrateUnit, setCalibrateUnit] = useState<UnitType>('m');

  // Visibility & snap preferences
  const [showGrid, setShowGrid] = useState(settings.showGrid);
  const [showCrosshair, setShowCrosshair] = useState(settings.showCrosshair);
  const [showMeasurements, setShowMeasurements] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [showPhotos, setShowPhotos] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(settings.snapEnabled);
  const [snapModes, setSnapModes] = useState<SnapMode[]>(settings.snapModes);

  // Measurements, Annotations, Undo/Redo, Photos
  const [activePoints, setActivePoints] = useState<Array<{ x: number; y: number }>>([]);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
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

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    moved: false,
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
    window.setTimeout(() => setViewerNotice(null), 2600);
  }, []);

  // Sync layers & detected units when parsed changes
  useEffect(() => {
    setLayers(parsed.layers);
    setDrawingUnit(parsed.drawingUnit);
    setDisplayUnit(parsed.lunitsCode === 4 ? 'ft-in' : 'same');
    setCalibrationScale(1);
    setActiveLayout(parsed.layouts?.[0] || 'Model');
    setMeasurements([]);
    setActivePoints([]);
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
            formatted: `X: ${fx.formatted}, Y: ${fy.formatted}`,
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
          formatted: res.formatted,
          label: m.tool === 'distance' ? `Distance${extra}` : m.label,
        };
      }
      if (m.kind === 'area') {
        const res = formatAreaMeasurement(m.rawValue, drawingUnit, displayUnit, calibrationScale, decimals);
        return { ...m, value: res.value, unit: res.unit, formatted: res.formatted };
      }
      if (m.kind === 'angle') {
        return { ...m, value: m.rawValue, unit: '°', formatted: `${m.rawValue.toFixed(decimals)}°` };
      }
      // slope
      const deg = (Math.atan(m.rawValue / 100) * 180) / Math.PI;
      return {
        ...m,
        value: m.rawValue,
        unit: '%',
        formatted: `${m.rawValue.toFixed(decimals)}% (${deg.toFixed(1)}°)`,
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

  // High-precision Object Snapping (Endpoint, Midpoint, Center, Nearest on segment)
  const findSnapPoint = useCallback(
    (worldPt: { x: number; y: number }): { x: number; y: number; type: string } | null => {
      if (!snapEnabled || parsed.entities.length === 0) return null;
      const thresholdWorld = 24 / scale; // generous 24px touch snap radius
      let best: { x: number; y: number; type: string; dist: number; priority: number } | null = null;

      const wantEnd = snapModes.includes('endpoint');
      const wantMid = snapModes.includes('midpoint');
      const wantCen = snapModes.includes('center');
      const wantNear = snapModes.includes('nearest');

      const consider = (x: number, y: number, type: string, priority: number) => {
        const d = Math.hypot(worldPt.x - x, worldPt.y - y);
        if (d < thresholdWorld) {
          // Prefer exact endpoint/center/midpoint over generic nearest
          if (
            !best ||
            priority < best.priority ||
            (priority === best.priority && d < best.dist)
          ) {
            best = { x, y, type, dist: d, priority };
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
          if (wantNear) {
            const np = closestPointOnSegment(worldPt.x, worldPt.y, e.x1, e.y1, e.x2, e.y2);
            consider(np.x, np.y, 'NEAR', 3);
          }
        } else if ((e.type === 'CIRCLE' || e.type === 'ARC') && e.cx !== undefined && e.cy !== undefined) {
          if (wantCen) {
            consider(e.cx, e.cy, 'CEN', 1);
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
              if (wantNear) {
                const np = closestPointOnSegment(worldPt.x, worldPt.y, p1.x, p1.y, p2.x, p2.y);
                consider(np.x, np.y, 'NEAR', 3);
              }
            }
          }
        } else if (e.type === 'POINT' && e.cx !== undefined && e.cy !== undefined) {
          if (wantEnd) consider(e.cx, e.cy, 'NODE', 1);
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

  // Record a completed measurement
  const pushMeasurement = useCallback(
    (
      tool: MeasurementToolType,
      label: string,
      rawValue: number,
      kind: MeasurementRecord['kind'],
      pts: Array<{ x: number; y: number }>,
      extra?: { dxRaw?: number; dyRaw?: number }
    ) => {
      const rec: MeasurementRecord = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool,
        label,
        rawValue,
        kind,
        value: rawValue,
        formatted: `${rawValue.toFixed(decimals)}`,
        unit: drawingUnit === 'raw' ? 'u' : drawingUnit,
        points: pts,
        dxRaw: extra?.dxRaw,
        dyRaw: extra?.dyRaw,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMeasurements((prev) => [rec, ...prev]);
    },
    [decimals, drawingUnit]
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
      pushMeasurement(measureTool, 'Area', areaRaw, 'area', [...activePoints]);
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
      pushMeasurement(
        measureTool,
        measureTool === 'perimeter' ? 'Perimeter' : 'Total Length',
        total,
        'linear',
        [...activePoints]
      );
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
      pushMeasurement('lateral-area', `Wall Area (H=${wallHeight})`, perim * wallHeight, 'area', [
        ...activePoints,
      ]);
      setActivePoints([]);
    }
  }, [activePoints, measureTool, pushMeasurement, showNotice, wallHeight]);

  // Handle single click/tap in Measure mode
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
            pushMeasurement('radius', 'Radius', hit.radius, 'linear', [{ x: hit.cx, y: hit.cy }, edgePt]);
            showNotice('Circle/Arc radius detected!');
            return;
          }
          if (measureTool === 'diameter') {
            pushMeasurement(
              'diameter',
              'Diameter',
              hit.radius * 2,
              'linear',
              [
                { x: hit.cx - hit.radius, y: hit.cy },
                { x: hit.cx + hit.radius, y: hit.cy },
              ]
            );
            showNotice('Circle/Arc diameter detected!');
            return;
          }
          if (measureTool === 'arc-length') {
            let sweepDeg = 360;
            if (hit.type === 'ARC' && hit.startAngle !== undefined && hit.endAngle !== undefined) {
              sweepDeg = (hit.endAngle - hit.startAngle + 360) % 360;
              if (sweepDeg <= 0) sweepDeg = 360;
            }
            const arcLen = hit.radius * ((sweepDeg * Math.PI) / 180);
            pushMeasurement('arc-length', `Arc (${sweepDeg.toFixed(1)}°)`, arcLen, 'linear', [
              { x: hit.cx, y: hit.cy },
              edgePt,
            ]);
            showNotice('Arc length detected!');
            return;
          }
        }
      }

      const pt = snappedPoint ? { x: snappedPoint.x, y: snappedPoint.y } : worldPt;

      // Single-point coordinate tool
      if (measureTool === 'coord-x' || measureTool === 'coord-y' || measureTool === 'coord-z') {
        pushMeasurement('coord-x', 'Coordinates', pt.x, 'linear', [pt], { dxRaw: pt.x, dyRaw: pt.y });
        return;
      }

      const nextPts = [...activePoints, pt];

      // 2-point tools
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
          setActivePoints(nextPts);
          return;
        }
        const [a, b] = nextPts;
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        const dist = Math.hypot(dx, dy);

        if (measureTool === 'distance' || measureTool === 'point-to-point') {
          pushMeasurement('distance', 'Distance', dist, 'linear', [a, b], { dxRaw: dx, dyRaw: dy });
        } else if (measureTool === 'horizontal') {
          pushMeasurement('horizontal', 'Horizontal ΔX', dx, 'linear', [a, { x: b.x, y: a.y }]);
        } else if (measureTool === 'vertical' || measureTool === 'height') {
          pushMeasurement(
            measureTool,
            measureTool === 'height' ? 'Height ΔY' : 'Vertical ΔY',
            dy,
            'linear',
            [a, { x: a.x, y: b.y }]
          );
        } else if (measureTool === 'radius') {
          pushMeasurement('radius', 'Radius', dist, 'linear', [a, b]);
        } else if (measureTool === 'diameter') {
          pushMeasurement('diameter', 'Diameter', dist, 'linear', [a, b]);
        } else if (measureTool === 'rectangle-area') {
          const rectPts = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
          pushMeasurement('rectangle-area', 'Rect Area', dx * dy, 'area', rectPts);
        } else if (measureTool === 'slope') {
          const slopePct = dx > 1e-6 ? (dy / dx) * 100 : 999.9;
          pushMeasurement('slope', 'Slope', slopePct, 'slope', [a, b]);
        }
        setActivePoints([]);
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
          pushMeasurement('angle', 'Angle', deg, 'angle', [a, b, c]);
        } else {
          // center a, start b, end c
          const r = Math.hypot(b.x - a.x, b.y - a.y);
          const a1 = Math.atan2(b.y - a.y, b.x - a.x);
          const a2 = Math.atan2(c.y - a.y, c.x - a.x);
          let diff = Math.abs(a2 - a1);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          pushMeasurement('arc-length', 'Arc Length', r * diff, 'linear', [a, b, c]);
        }
        setActivePoints([]);
        return;
      }

      // Continuous chain: push segment measurement on every new tap too!
      if (measureTool === 'continuous' && nextPts.length >= 2) {
        const pPrev = nextPts[nextPts.length - 2];
        const pCurr = nextPts[nextPts.length - 1];
        const seg = Math.hypot(pCurr.x - pPrev.x, pCurr.y - pPrev.y);
        pushMeasurement('distance', `Chain #${nextPts.length - 1}`, seg, 'linear', [pPrev, pCurr]);
      }

      // If Area tool and user taps back near first point (>= 3 pts), auto-close!
      if ((measureTool === 'area' || measureTool === 'polygon-area') && activePoints.length >= 3) {
        const first = activePoints[0];
        const dScreen = Math.hypot(
          worldToScreen(first.x, first.y).x - worldToScreen(pt.x, pt.y).x,
          worldToScreen(first.x, first.y).y - worldToScreen(pt.x, pt.y).y
        );
        if (dScreen < 22) {
          const areaRaw = polygonArea(activePoints);
          pushMeasurement(measureTool, 'Area', areaRaw, 'area', [...activePoints]);
          setActivePoints([]);
          return;
        }
      }

      setActivePoints(nextPts);
    },
    [
      activePoints,
      measureTool,
      snappedPoint,
      findNearestCircleOrArc,
      pushMeasurement,
      showNotice,
      worldToScreen,
    ]
  );

  // Apply 1-Tap Scale Calibration based on latest linear measurement
  const latestLinearMeasurement = useMemo(
    () => measurements.find((m) => m.kind === 'linear' && m.tool !== 'coord-x' && m.rawValue > 1e-9),
    [measurements]
  );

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
    // Set drawingUnit to targetUnit if raw, else convert target real length to drawingUnit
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
      const col = isLightBg && e.color === '#e2e8f0' ? '#0f172a' : e.color;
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

    // 5. Persistent Completed Measurements (rendered in screen space so text labels stay horizontal & crisp!)
    if (showMeasurements) {
      for (const m of formattedMeasurements) {
        if (!m.points || m.points.length === 0) continue;
        const sPts = m.points.map((p) => worldToScreen(p.x, p.y));

        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.fillStyle = '#fbbf24';
        ctx.lineWidth = 2;

        if (m.kind === 'area' && sPts.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
          ctx.fill();
          ctx.stroke();
          const c = polygonCentroid(sPts);
          drawBadge(ctx, c.x, c.y, m.formatted);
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
          drawBadge(ctx, sPts[1].x, sPts[1].y - 26, m.formatted);
        } else if (sPts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          ctx.stroke();
          // Endpoints dots
          for (const sp of sPts) {
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = '#fbbf24';
            ctx.fill();
          }
          const mid =
            sPts.length === 2
              ? { x: (sPts[0].x + sPts[1].x) / 2, y: (sPts[0].y + sPts[1].y) / 2 }
              : sPts[Math.floor(sPts.length / 2)];
          drawBadge(ctx, mid.x, mid.y - 14, m.formatted);
        } else {
          // Single point coordinate
          ctx.beginPath();
          ctx.arc(sPts[0].x, sPts[0].y, 5, 0, Math.PI * 2);
          ctx.fill();
          drawBadge(ctx, sPts[0].x, sPts[0].y - 18, m.formatted);
        }
        ctx.restore();
      }
    }

    // 6. Active in-progress measurement rubberband
    if (mode === 'measure' && activePoints.length > 0) {
      const sPts = activePoints.map((p) => worldToScreen(p.x, p.y));
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(sPts[0].x, sPts[0].y);
      for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
      const previewWorld = snappedPoint || cursorWorld;
      if (previewWorld) {
        const ps = worldToScreen(previewWorld.x, previewWorld.y);
        if (measureTool === 'rectangle-area' && sPts.length === 1) {
          ctx.strokeRect(
            Math.min(sPts[0].x, ps.x),
            Math.min(sPts[0].y, ps.y),
            Math.abs(ps.x - sPts[0].x),
            Math.abs(ps.y - sPts[0].y)
          );
        } else {
          ctx.lineTo(ps.x, ps.y);
          ctx.stroke();
        }
        // Live length badge
        const lastW = activePoints[activePoints.length - 1];
        const liveDist = Math.hypot(previewWorld.x - lastW.x, previewWorld.y - lastW.y);
        const liveFmt = formatLinearMeasurement(liveDist, drawingUnit, displayUnit, calibrationScale, decimals);
        const midX = (sPts[sPts.length - 1].x + ps.x) / 2;
        const midY = (sPts[sPts.length - 1].y + ps.y) / 2;
        drawBadge(ctx, midX, midY - 14, liveFmt.formatted, 'rgba(3, 105, 161, 0.92)', '#38bdf8', '#ffffff');
      } else {
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const sp of sPts) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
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
    if (snappedPoint && (mode === 'measure' || mode === 'annotate')) {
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
      const sp = worldToScreen(cursorWorld.x, cursorWorld.y);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sp.x, 0);
      ctx.lineTo(sp.x, h);
      ctx.moveTo(0, sp.y);
      ctx.lineTo(w, sp.y);
      ctx.stroke();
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
    activePoints,
    annotations,
    draftAnnotation,
    photoMarkers,
    cursorWorld,
    snappedPoint,
    mode,
    measureTool,
    drawingUnit,
    displayUnit,
    calibrationScale,
    decimals,
    highlightedEntityId,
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

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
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
      dragRef.current.active = false;
      setDraftAnnotation(null);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current.active) {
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
      setScale(nextScale);
      setOffset({
        x: newMidX - ((pinchRef.current.midX - pinchRef.current.startOffsetX) * nextScale) / pinchRef.current.startScale,
        y: newMidY - ((pinchRef.current.midY - pinchRef.current.startOffsetY) * nextScale) / pinchRef.current.startScale,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchRef.current.active = false;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (pinchRef.current.active || !e.isPrimary) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // Clicking an existing photo pin opens photo preview
    if (mode !== 'annotate' && !pendingPhotoDataUrl) {
      const hitPhoto = findPhotoMarkerAtScreen(sx, sy);
      if (hitPhoto) {
        setViewingPhoto(hitPhoto);
        return;
      }
    }

    const worldPt = screenToWorld(sx, sy);
    const snap = findSnapPoint(worldPt);
    setSnappedPoint(snap);
    const pt = snap ? { x: snap.x, y: snap.y } : worldPt;

    // Place photo pin mode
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

    // Pan & Measure allow smooth drag-panning; Measure drops a point on clean tap (<10px movement)
    if (mode === 'pan' || mode === 'measure') {
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origOffsetX: offset.x,
        origOffsetY: offset.y,
        moved: false,
      };
      return;
    }

    // Draw / Annotate mode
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
    if (pinchRef.current.active || !e.isPrimary) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy);
    setCursorWorld(worldPt);
    if (mode === 'measure' || mode === 'annotate') {
      setSnappedPoint(findSnapPoint(worldPt));
    } else {
      setSnappedPoint(null);
    }

    if (dragRef.current.active && (mode === 'pan' || mode === 'measure')) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 8) {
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

    if (mode === 'annotate' && draftAnnotation) {
      const pt = snappedPoint ? { x: snappedPoint.x, y: snappedPoint.y } : worldPt;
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
    if (pinchRef.current.active) return;
    const wasDragging = dragRef.current.active;
    const didMove = dragRef.current.moved;
    dragRef.current.active = false;

    if (mode === 'measure' && wasDragging && !didMove) {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const worldPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        handleMeasureTap(worldPt);
      }
      return;
    }

    if (mode === 'annotate' && draftAnnotation) {
      setAnnotations((prev) => [...prev, draftAnnotation]);
      setRedoStack([]);
      setDraftAnnotation(null);
    }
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
    } else if (doc.textContent) {
      const blob = new Blob([doc.textContent], { type: 'application/dxf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name;
      a.click();
      URL.revokeObjectURL(url);
      onExportSuccess('DXF', blob.size);
    }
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
    setActiveTray((prev) => (prev === tray ? 'none' : tray));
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
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`h-full w-full block touch-none ${
              mode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
          />
        )}

        {/* Active Tool Floating HUD Bar (Measure / Draw / Photo placement) */}
        {mode !== 'pan' && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-sky-500/45 bg-[#081020]/95 px-3 py-1.5 text-[11px] shadow-xl max-w-[94vw]">
            {mode === 'measure' && (
              <>
                <span className="font-bold text-amber-300">{activeMeasureDef?.label}:</span>
                <span className="text-slate-300 hidden sm:inline">{activeMeasureDef?.hint}</span>
                {activePoints.length > 0 && (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-sky-300">
                    {activePoints.length} pt{activePoints.length > 1 ? 's' : ''}
                  </span>
                )}
                {needsFinishBtn && (
                  <button
                    onClick={finishMultiPointMeasure}
                    className="rounded-md bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-500"
                  >
                    Finish
                  </button>
                )}
                {activePoints.length > 0 && (
                  <button
                    onClick={() => setActivePoints((p) => p.slice(0, -1))}
                    className="rounded-md border border-slate-700 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
                  >
                    Undo Pt
                  </button>
                )}
                <button
                  onClick={() => {
                    if (latestLinearMeasurement) {
                      setCalibrateOpen(true);
                    } else {
                      showNotice('Pehle kisi known line ko measure karein, phir Calibrate dabayein');
                    }
                  }}
                  className="flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300 hover:bg-amber-500/25"
                  title="Calibrate scale from known distance"
                >
                  <Scale className="h-3 w-3" /> Calibrate
                </button>
              </>
            )}

            {mode === 'annotate' && (
              <>
                <span className="font-bold text-sky-300">Draw: {annotateTool.toUpperCase()}</span>
                <span className="inline-block h-3 w-3 rounded-full border border-white/50" style={{ background: markupColor }} />
              </>
            )}

            {mode === 'photo' && (
              <span className="font-semibold text-sky-300">
                Tap on CAD drawing to place your Photo Pin
              </span>
            )}

            <button
              onClick={() => {
                setMode('pan');
                setActivePoints([]);
                setPendingPhotoDataUrl(null);
              }}
              className="flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 font-semibold text-white hover:bg-slate-700"
            >
              <Move className="h-3 w-3" /> Done
            </button>
          </div>
        )}

        {/* Latest Measurement Floating Chip (visible right after measuring) */}
        {formattedMeasurements.length > 0 && activeTray === 'none' && (
          <div className="absolute top-14 right-2.5 z-10 rounded-xl border border-amber-500/40 bg-[#081020]/95 px-3 py-2 text-right shadow-lg">
            <div className="text-[10px] text-slate-400">{formattedMeasurements[0].label}</div>
            <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">
              {formattedMeasurements[0].formatted}
            </div>
          </div>
        )}

        {/* Quick Floating Zoom + Fit controls on right side */}
        <div className="absolute right-2.5 bottom-3 z-10 flex flex-col gap-1.5">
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
      </div>

      {/* Expandable Pop-up Trays directly above the 7-Tool Bottom Bar */}
      {activeTray !== 'none' && (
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

          {/* MEASURE TRAY */}
          {activeTray === 'measure' && (
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">Precision CAD Measure</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      if (latestLinearMeasurement) {
                        setCalibrateOpen(true);
                      } else {
                        showNotice('Measure any known line first, then tap Calibrate');
                      }
                    }}
                    className="flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300"
                  >
                    <Scale className="h-3.5 w-3.5" /> Calibrate Scale
                  </button>
                  <button
                    onClick={handleExportMeasurementsCsv}
                    className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> CSV
                  </button>
                  <button
                    onClick={() => {
                      setMeasurements([]);
                      setActivePoints([]);
                    }}
                    className="rounded-lg border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                  >
                    Clear
                  </button>
                  <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Unit & Display Selectors (Fixes wrong DWG measurement scale!) */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-[#070d19] p-2.5">
                <label className="space-y-1">
                  <span className="text-[10px] font-medium text-slate-400">
                    Drawing File Unit {parsed.insunitsCode !== undefined ? `($INSUNITS=${parsed.insunitsCode})` : ''}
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

              {/* Measure Tool Grid */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {MEASURE_TOOLS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setMeasureTool(t.id);
                      setMode('measure');
                      setActivePoints([]);
                      setActiveTray('none');
                      showNotice(t.hint);
                    }}
                    className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors ${
                      mode === 'measure' && measureTool === t.id
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-800 bg-[#070d19] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Wall height input when lateral-area selected */}
              {measureTool === 'lateral-area' && (
                <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#070d19] px-3 py-2 text-xs">
                  <span className="text-slate-300">Wall Height (drawing units)</span>
                  <input
                    type="number"
                    value={wallHeight}
                    onChange={(e) => setWallHeight(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1 text-right text-white"
                  />
                </div>
              )}

              {/* Saved Measurements List */}
              {formattedMeasurements.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Measurements ({formattedMeasurements.length})
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {formattedMeasurements.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#070d19] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate text-slate-300">{m.label}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-amber-300 tabular-nums">{m.formatted}</span>
                          <button
                            onClick={() => setMeasurements((prev) => prev.filter((x) => x.id !== m.id))}
                            className="text-slate-500 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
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

              {/* Export & Shortcut Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  onClick={handleExportPng}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-sky-400" /> Export PNG
                </button>
                <button
                  onClick={handleExportSvg}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-violet-400" /> Export SVG
                </button>
                <button
                  onClick={handleExportDxf}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#070d19] py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" /> Export DXF
                </button>
                <button
                  onClick={() => {
                    setActiveTray('none');
                    onAddToHomeScreen(doc);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-600/20 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-600/30"
                >
                  <Home className="h-3.5 w-3.5" /> Home Shortcut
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

          {/* SETTINGS TRAY */}
          {activeTray === 'settings' && (
            <div className="mx-auto max-w-3xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">CAD Viewer Settings</span>
                <button onClick={() => setActiveTray('none')} className="p-1 text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  <span className="text-[11px] text-slate-400">Drawing Unit</span>
                  <select
                    value={drawingUnit}
                    onChange={(e) => setDrawingUnit(e.target.value as DrawingUnitType)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-2.5 py-1.5 text-xs text-white"
                  >
                    {DRAWING_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[11px] text-slate-400">Display Unit</span>
                  <select
                    value={displayUnit}
                    onChange={(e) => setDisplayUnit(e.target.value as DisplayUnitType)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-2.5 py-1.5 text-xs text-white"
                  >
                    {DISPLAY_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[11px] text-slate-400">Scale Multiplier</span>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      step="any"
                      value={calibrationScale}
                      onChange={(e) => setCalibrationScale(Math.max(0.0001, Number(e.target.value) || 1))}
                      className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      onClick={() => setCalibrationScale(1)}
                      className="rounded-xl border border-slate-700 px-2 text-[11px] text-slate-300"
                    >
                      1×
                    </button>
                  </div>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[11px] text-slate-400">Decimal Places</span>
                  <select
                    value={decimals}
                    onChange={(e) => setDecimals(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-[#070d19] px-2.5 py-1.5 text-xs text-white"
                  >
                    {[0, 1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} decimals
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 pt-1">
                {([
                  ['Grid', showGrid, () => setShowGrid((v) => !v)],
                  ['Crosshair', showCrosshair, () => setShowCrosshair((v) => !v)],
                  ['Measures', showMeasurements, () => setShowMeasurements((v) => !v)],
                  ['Markups', showAnnotations, () => setShowAnnotations((v) => !v)],
                  ['Photos', showPhotos, () => setShowPhotos((v) => !v)],
                ] as Array<[string, boolean, () => void]>).map(([lbl, on, toggle]) => (
                  <button
                    key={lbl}
                    onClick={toggle}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[11px] font-medium ${
                      on
                        ? 'border-sky-500/60 bg-sky-600/20 text-sky-200'
                        : 'border-slate-800 bg-[#070d19] text-slate-500'
                    }`}
                  >
                    {on && <Check className="h-3 w-3 text-sky-400" />}
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* EXACT 7-TOOL BOTTOM CAD TOOLBAR (matching user's uploaded screenshot) */}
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
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-100 hover:bg-white/5'
                }`}
              >
                <div className="h-3 flex items-center justify-center">
                  {item.expandable && (
                    <ChevronsUp
                      className={`h-3 w-3 ${item.active ? 'text-sky-300' : 'text-sky-500'}`}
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
