import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  EyeOff,
  Grid3X3,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  Pin,
  Redo2,
  RotateCw,
  Ruler,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  Crosshair,
  Pencil,
  Loader2,
  X,
} from 'lucide-react';
import {
  AnnotationRecord,
  AnnotationToolType,
  AppSettings,
  DocumentItem,
  DxfLayer,
  MeasurementRecord,
  MeasurementToolType,
  ParsedDxf,
  UNIT_FACTORS_FROM_MM,
  UnitType,
} from '../types';
import { dxfToSvg, parseDxf } from '../utils/dxfParser';
import { convertDwgToDxf, parseDwgBuffer } from '../utils/dwgParser';

interface Cad2DViewerProps {
  doc: DocumentItem;
  settings: AppSettings;
  onBack: () => void;
  onTogglePin: (doc: DocumentItem) => void;
  onExportSuccess: (targetFormat: string, bytes: number) => void;
}

const MEASUREMENT_TOOLS: Array<{ id: MeasurementToolType; label: string }> = [
  { id: 'distance', label: 'Distance' },
  { id: 'continuous', label: 'Continuous' },
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'vertical', label: 'Vertical' },
  { id: 'area', label: 'Area' },
  { id: 'perimeter', label: 'Perimeter' },
  { id: 'radius', label: 'Radius' },
  { id: 'diameter', label: 'Diameter' },
  { id: 'angle', label: 'Angle' },
  { id: 'arc-length', label: 'Arc Length' },
  { id: 'polygon-area', label: 'Polygon Area' },
  { id: 'rectangle-area', label: 'Rect Area' },
  { id: 'coord-x', label: 'Coord X' },
  { id: 'coord-y', label: 'Coord Y' },
  { id: 'coord-z', label: 'Coord Z' },
  { id: 'point-to-point', label: 'Pt-to-Pt' },
  { id: 'multi-point', label: 'Multi-Pt' },
  { id: 'height', label: 'Height' },
  { id: 'slope', label: 'Slope %' },
  { id: 'lateral-area', label: 'Lateral Area' },
];

const ANNOTATION_TOOLS: Array<{ id: AnnotationToolType; label: string }> = [
  { id: 'text', label: 'Text' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'rect', label: 'Rect' },
  { id: 'circle', label: 'Circle' },
  { id: 'cloud', label: 'Rev Cloud' },
  { id: 'marker', label: 'Marker' },
  { id: 'freehand', label: 'Freehand' },
];

function computePolygonArea(pts: Array<{ x: number; y: number }>): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(sum / 2);
}

function computePerimeter(pts: Array<{ x: number; y: number }>, closed = false): number {
  if (pts.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  if (closed && pts.length > 2) {
    total += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  }
  return total;
}

export const Cad2DViewer: React.FC<Cad2DViewerProps> = ({
  doc,
  settings,
  onBack,
  onTogglePin,
  onExportSuccess,
}) => {
  const isSvg = doc.extension.toLowerCase() === 'svg';
  const isDwg = doc.extension.toLowerCase() === 'dwg';

  const dxfParsed = useMemo(() => {
    if (isSvg || isDwg || !doc.textContent) return null;
    return parseDxf(doc.textContent);
  }, [doc.textContent, isSvg, isDwg]);

  const [dwgParsed, setDwgParsed] = useState<(ParsedDxf & { isBinary?: boolean }) | null>(null);
  const [dwgLoading, setDwgLoading] = useState(false);
  const [dwgError, setDwgError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDwg) {
      setDwgParsed(null);
      setDwgLoading(false);
      setDwgError(null);
      return;
    }

    let cancelled = false;
    setDwgLoading(true);
    setDwgError(null);
    setDwgParsed(null);

    (async () => {
      try {
        let buf: ArrayBuffer;
        if (doc.rawBytes && doc.rawBytes.byteLength > 0) {
          buf = doc.rawBytes;
        } else if (doc.dataUrl) {
          const res = await fetch(doc.dataUrl);
          buf = await res.arrayBuffer();
        } else {
          throw new Error('DWG file bytes unavailable.');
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

  const parsed = isDwg ? dwgParsed : dxfParsed;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const [layers, setLayers] = useState<DxfLayer[]>(() => parsed?.layers || []);
  const [spaceMode, setSpaceMode] = useState<'model' | 'paper'>('model');
  const [unit, setUnit] = useState<UnitType>(settings.defaultUnit);
  const [scale, setScale] = useState<number>(settings.drawingScale);
  const [lateralHeight, setLateralHeight] = useState<number>(settings.lateralHeight || 3000);
  const [showGrid, setShowGrid] = useState<boolean>(settings.showGrid);
  const [showCrosshair, setShowCrosshair] = useState<boolean>(settings.showCrosshair);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(settings.snapEnabled);
  const [fullscreen, setFullscreen] = useState(false);

  const [activeMode, setActiveMode] = useState<'pan' | 'measure' | 'annotate'>('pan');
  const [measureTool, setMeasureTool] = useState<MeasurementToolType>('distance');
  const [annotateTool, setAnnotateTool] = useState<AnnotationToolType>('text');
  const [sideTab, setSideTab] = useState<'layers' | 'measurements' | 'properties' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [snapPoint, setSnapPoint] = useState<{ x: number; y: number; kind: string } | null>(null);
  const [activePoints, setActivePoints] = useState<Array<{ x: number; y: number }>>([]);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>([]);
  const [undoStack, setUndoStack] = useState<AnnotationRecord[][]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationRecord[][]>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      setViewportSize({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (parsed) {
      setLayers(parsed.layers);
      if (viewportSize.w > 0 && viewportSize.h > 0) {
        const bw = Math.max(1, parsed.bounds.maxX - parsed.bounds.minX);
        const bh = Math.max(1, parsed.bounds.maxY - parsed.bounds.minY);
        const nextZoom = Math.min((viewportSize.w * 0.82) / bw, (viewportSize.h * 0.82) / bh);
        setZoom(nextZoom || 1);
        setPan({ x: 0, y: 0 });
        setRotation(0);
      }
    }
  }, [parsed, viewportSize.w, viewportSize.h]);

  const fitToScreen = () => {
    if (!parsed || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const bw = Math.max(1, parsed.bounds.maxX - parsed.bounds.minX);
    const bh = Math.max(1, parsed.bounds.maxY - parsed.bounds.minY);
    const pad = 0.8;
    const nextZoom = Math.min((rect.width * pad) / bw, (rect.height * pad) / bh);
    setZoom(nextZoom || 1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
  };

  const center = useMemo(() => {
    if (!parsed) return { x: 0, y: 0 };
    return {
      x: (parsed.bounds.minX + parsed.bounds.maxX) / 2,
      y: (parsed.bounds.minY + parsed.bounds.maxY) / 2,
    };
  }, [parsed]);

  const worldToScreen = (wx: number, wy: number, width: number, height: number) => {
    const dx = (wx - center.x) * zoom;
    const dy = -(wy - center.y) * zoom;
    const rad = (rotation * Math.PI) / 180;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    return { x: width / 2 + pan.x + rx, y: height / 2 + pan.y + ry };
  };

  const screenToWorld = (sx: number, sy: number, width: number, height: number) => {
    const rx = sx - width / 2 - pan.x;
    const ry = sy - height / 2 - pan.y;
    const rad = (-rotation * Math.PI) / 180;
    const dx = rx * Math.cos(rad) - ry * Math.sin(rad);
    const dy = rx * Math.sin(rad) + ry * Math.cos(rad);
    return {
      x: dx / zoom + center.x,
      y: -dy / zoom + center.y,
    };
  };

  const findSnapPoint = (wx: number, wy: number): { x: number; y: number; kind: string } | null => {
    if (!snapEnabled || !parsed) return null;
    const threshold = 18 / zoom;
    let best: { x: number; y: number; kind: string; dist: number } | null = null;

    const consider = (x: number, y: number, kind: string) => {
      const dist = Math.hypot(x - wx, y - wy);
      if (dist < threshold && (!best || dist < best.dist)) {
        best = { x, y, kind, dist };
      }
    };

    const visibleLayers = new Set(layers.filter((l) => l.visible).map((l) => l.name));
    for (const e of parsed.entities) {
      if (!visibleLayers.has(e.layer)) continue;
      if (e.type === 'LINE') {
        consider(e.x1!, e.y1!, 'END');
        consider(e.x2!, e.y2!, 'END');
        consider((e.x1! + e.x2!) / 2, (e.y1! + e.y2!) / 2, 'MID');
      } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
        consider(e.cx!, e.cy!, 'CEN');
      } else if (e.type === 'LWPOLYLINE' && e.points) {
        for (const p of e.points) consider(p.x, p.y, 'END');
      }
    }
    if (!best) return null;
    const found = best as { x: number; y: number; kind: string; dist: number };
    return { x: found.x, y: found.y, kind: found.kind };
  };

  // Draw canvas
  useEffect(() => {
    if (isSvg || !parsed || !canvasRef.current || !containerRef.current) return;
    const canvas = canvasRef.current;
    const rect = containerRef.current.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;

    // Background
    ctx.fillStyle = spaceMode === 'paper' ? '#0f172a' : settings.drawingBg;
    ctx.fillRect(0, 0, w, h);

    if (spaceMode === 'paper') {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.fillText(`PAPER LAYOUT · ${doc.name} · SCALE 1:${Math.round(1 / scale) || 1}`, 38, h - 36);
    }

    // Grid
    if (showGrid) {
      const gridStep = Math.max(20, 60);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = (w / 2 + pan.x) % gridStep; gx < w; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = (h / 2 + pan.y) % gridStep; gy < h; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
    }

    const visibleLayers = new Set(layers.filter((l) => l.visible).map((l) => l.name));
    const q = searchQuery.trim().toLowerCase();

    // Render DXF entities
    for (const e of parsed.entities) {
      if (!visibleLayers.has(e.layer)) continue;
      const isHighlighted = q.length > 0 && e.type === 'TEXT' && (e.text || '').toLowerCase().includes(q);
      ctx.strokeStyle = isHighlighted ? '#facc15' : e.color;
      ctx.fillStyle = isHighlighted ? '#facc15' : e.color;
      ctx.lineWidth = isHighlighted ? 2.5 : e.layer === 'WALLS' ? 2 : 1.3;

      if (e.type === 'LINE') {
        const p1 = worldToScreen(e.x1!, e.y1!, w, h);
        const p2 = worldToScreen(e.x2!, e.y2!, w, h);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      } else if (e.type === 'CIRCLE') {
        const c = worldToScreen(e.cx!, e.cy!, w, h);
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(1, (e.radius || 0) * zoom), 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.type === 'ARC') {
        const c = worldToScreen(e.cx!, e.cy!, w, h);
        const sa = (-(e.endAngle || 0) * Math.PI) / 180;
        const ea = (-(e.startAngle || 0) * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(1, (e.radius || 0) * zoom), sa, ea);
        ctx.stroke();
      } else if (e.type === 'LWPOLYLINE' && e.points && e.points.length >= 2) {
        ctx.beginPath();
        const first = worldToScreen(e.points[0].x, e.points[0].y, w, h);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < e.points.length; i++) {
          const p = worldToScreen(e.points[i].x, e.points[i].y, w, h);
          ctx.lineTo(p.x, p.y);
        }
        if (e.closed) ctx.closePath();
        ctx.stroke();
      } else if (e.type === 'TEXT') {
        const p = worldToScreen(e.x1!, e.y1!, w, h);
        const fontSize = Math.max(10, Math.min(24, (e.height || 2.5) * zoom));
        ctx.font = `${isHighlighted ? '600 ' : ''}${fontSize}px JetBrains Mono, monospace`;
        ctx.fillText(e.text || '', p.x, p.y);
      } else if (e.type === 'POINT') {
        const p = worldToScreen(e.cx!, e.cy!, w, h);
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
    }

    // Render saved annotations
    for (const ann of annotations) {
      if (ann.points.length === 0) continue;
      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineWidth = 2;
      if (ann.tool === 'text' || ann.tool === 'marker') {
        const p = worldToScreen(ann.points[0].x, ann.points[0].y, w, h);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        if (ann.text) {
          ctx.font = '12px Plus Jakarta Sans, sans-serif';
          ctx.fillText(ann.text, p.x + 8, p.y + 4);
        }
      } else if (ann.points.length >= 2) {
        const p1 = worldToScreen(ann.points[0].x, ann.points[0].y, w, h);
        const p2 = worldToScreen(ann.points[ann.points.length - 1].x, ann.points[ann.points.length - 1].y, w, h);
        if (ann.tool === 'rect' || ann.tool === 'cloud') {
          ctx.setLineDash(ann.tool === 'cloud' ? [6, 4] : []);
          ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
          ctx.setLineDash([]);
        } else if (ann.tool === 'circle') {
          const r = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          ctx.beginPath();
          ctx.arc(p1.x, p1.y, r, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          for (let i = 1; i < ann.points.length; i++) {
            const pk = worldToScreen(ann.points[i].x, ann.points[i].y, w, h);
            ctx.lineTo(pk.x, pk.y);
          }
          ctx.stroke();
        }
      }
    }

    // Active measurement / annotation rubberband
    if (activePoints.length > 0) {
      ctx.strokeStyle = activeMode === 'measure' ? '#f59e0b' : '#38bdf8';
      ctx.fillStyle = activeMode === 'measure' ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      const s0 = worldToScreen(activePoints[0].x, activePoints[0].y, w, h);
      ctx.moveTo(s0.x, s0.y);
      for (let i = 1; i < activePoints.length; i++) {
        const si = worldToScreen(activePoints[i].x, activePoints[i].y, w, h);
        ctx.lineTo(si.x, si.y);
      }
      const sc = worldToScreen(cursorWorld.x, cursorWorld.y, w, h);
      ctx.lineTo(sc.x, sc.y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const ap of activePoints) {
        const sa = worldToScreen(ap.x, ap.y, w, h);
        ctx.beginPath();
        ctx.arc(sa.x, sa.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Snap indicator
    if (snapPoint) {
      const sp = worldToScreen(snapPoint.x, snapPoint.y, w, h);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12);
      ctx.fillStyle = '#22c55e';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(snapPoint.kind, sp.x + 9, sp.y - 6);
    }

    // Crosshair
    if (showCrosshair) {
      const sc = worldToScreen(cursorWorld.x, cursorWorld.y, w, h);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, sc.y);
      ctx.lineTo(w, sc.y);
      ctx.moveTo(sc.x, 0);
      ctx.lineTo(sc.x, h);
      ctx.stroke();
    }
  }, [
    parsed,
    isSvg,
    layers,
    zoom,
    pan,
    rotation,
    showGrid,
    showCrosshair,
    cursorWorld,
    snapPoint,
    activePoints,
    activeMode,
    annotations,
    spaceMode,
    searchQuery,
    settings.drawingBg,
    viewportSize,
  ]);

  const convertLength = (rawMm: number) => rawMm * scale * UNIT_FACTORS_FROM_MM[unit];
  const convertArea = (rawMm2: number) => {
    const f = scale * UNIT_FACTORS_FROM_MM[unit];
    return rawMm2 * f * f;
  };

  const commitMeasurement = (pts: Array<{ x: number; y: number }>) => {
    let val = 0;
    let outUnit = unit;
    if (measureTool === 'coord-x') {
      val = convertLength(pts[0].x);
    } else if (measureTool === 'coord-y') {
      val = convertLength(pts[0].y);
    } else if (measureTool === 'coord-z') {
      val = 0;
    } else if (measureTool === 'horizontal' && pts.length >= 2) {
      val = convertLength(Math.abs(pts[1].x - pts[0].x));
    } else if (measureTool === 'vertical' || measureTool === 'height') {
      val = pts.length >= 2 ? convertLength(Math.abs(pts[1].y - pts[0].y)) : 0;
    } else if (measureTool === 'slope' && pts.length >= 2) {
      const dx = Math.abs(pts[1].x - pts[0].x);
      const dy = Math.abs(pts[1].y - pts[0].y);
      val = dx === 0 ? 0 : (dy / dx) * 100;
      outUnit = '%' as UnitType;
    } else if (measureTool === 'angle' && pts.length >= 3) {
      const a = Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x);
      const b = Math.atan2(pts[2].y - pts[1].y, pts[2].x - pts[1].x);
      let deg = Math.abs(((b - a) * 180) / Math.PI);
      if (deg > 180) deg = 360 - deg;
      val = deg;
      outUnit = '°' as UnitType;
    } else if (measureTool === 'diameter' && pts.length >= 2) {
      val = convertLength(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) * 2);
    } else if (measureTool === 'area' || measureTool === 'polygon-area') {
      val = convertArea(computePolygonArea(pts));
      outUnit = `${unit}²` as UnitType;
    } else if (measureTool === 'rectangle-area' && pts.length >= 2) {
      val = convertArea(Math.abs(pts[1].x - pts[0].x) * Math.abs(pts[1].y - pts[0].y));
      outUnit = `${unit}²` as UnitType;
    } else if (measureTool === 'perimeter') {
      val = convertLength(computePerimeter(pts, pts.length > 2));
    } else if (measureTool === 'lateral-area') {
      const perim = computePerimeter(pts, pts.length > 2);
      val = convertArea(perim * lateralHeight);
      outUnit = `${unit}²` as UnitType;
    } else {
      val = convertLength(computePerimeter(pts, false));
    }

    const record: MeasurementRecord = {
      id: `m-${Date.now()}`,
      tool: measureTool,
      label: MEASUREMENT_TOOLS.find((t) => t.id === measureTool)?.label || measureTool,
      value: Number(val.toFixed(settings.decimalPlaces)),
      unit: outUnit,
      points: pts,
      timestamp: new Date().toLocaleTimeString(),
    };
    setMeasurements((prev) => [record, ...prev]);
    setSideTab('measurements');
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!containerRef.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      pinchStartDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartZoomRef.current = zoom;
      setIsDragging(false);
      return;
    }

    const rect = containerRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const rawW = screenToWorld(sx, sy, rect.width, rect.height);
    const snap = findSnapPoint(rawW.x, rawW.y);
    const pt = snap ? { x: snap.x, y: snap.y } : rawW;

    if (activeMode === 'pan') {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    if (activeMode === 'measure') {
      const next = [...activePoints, pt];
      if (measureTool === 'coord-x' || measureTool === 'coord-y' || measureTool === 'coord-z') {
        commitMeasurement([pt]);
        setActivePoints([]);
      } else if (measureTool === 'angle' && next.length === 3) {
        commitMeasurement(next);
        setActivePoints([]);
      } else if (
        !['area', 'polygon-area', 'perimeter', 'continuous', 'multi-point', 'lateral-area'].includes(measureTool) &&
        next.length === 2
      ) {
        commitMeasurement(next);
        setActivePoints([]);
      } else {
        setActivePoints(next);
      }
      return;
    }

    if (activeMode === 'annotate') {
      if (annotateTool === 'text' || annotateTool === 'marker') {
        const ann: AnnotationRecord = {
          id: `ann-${Date.now()}`,
          tool: annotateTool,
          color: annotateTool === 'marker' ? '#ef4444' : '#38bdf8',
          text: annotateTool === 'text' ? `Note ${annotations.length + 1}` : `M${annotations.length + 1}`,
          points: [pt],
          layer: 'ANNOTATIONS',
          createdAt: new Date().toLocaleTimeString(),
        };
        setUndoStack((s) => [...s, annotations]);
        setRedoStack([]);
        setAnnotations((prev) => [...prev, ann]);
      } else {
        const next = [...activePoints, pt];
        if (next.length >= 2) {
          const ann: AnnotationRecord = {
            id: `ann-${Date.now()}`,
            tool: annotateTool,
            color: annotateTool === 'cloud' ? '#f59e0b' : '#38bdf8',
            points: next,
            layer: 'ANNOTATIONS',
            createdAt: new Date().toLocaleTimeString(),
          };
          setUndoStack((s) => [...s, annotations]);
          setRedoStack([]);
          setAnnotations((prev) => [...prev, ann]);
          setActivePoints([]);
        } else {
          setActivePoints(next);
        }
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!containerRef.current) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartDistRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / Math.max(1, pinchStartDistRef.current);
      setZoom(Math.max(0.0005, Math.min(200, pinchStartZoomRef.current * ratio)));
      return;
    }

    const rect = containerRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const rawW = screenToWorld(sx, sy, rect.width, rect.height);
    const snap = findSnapPoint(rawW.x, rawW.y);
    setSnapPoint(snap);
    setCursorWorld(snap ? { x: snap.x, y: snap.y } : rawW);

    if (isDragging && activeMode === 'pan') {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartDistRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      setIsDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom((z) => Math.max(0.0005, Math.min(200, z * factor)));
  };

  const exportDxfFromDwg = async () => {
    try {
      let buf: ArrayBuffer | null = doc.rawBytes || null;
      if (!buf && doc.dataUrl) {
        buf = await (await fetch(doc.dataUrl)).arrayBuffer();
      }
      if (!buf) return;
      const dxfStr = await convertDwgToDxf(buf);
      if (!dxfStr) return;
      const blob = new Blob([dxfStr], { type: 'application/dxf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name.replace(/\.dwg$/i, '') + '.dxf';
      a.click();
      URL.revokeObjectURL(url);
      onExportSuccess('DXF', blob.size);
    } catch {
      // ignore export failure
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, annotations]);
    setAnnotations(prev);
    setUndoStack((s) => s.slice(0, -1));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, annotations]);
    setAnnotations(next);
    setRedoStack((r) => r.slice(0, -1));
  };

  const exportSvg = () => {
    if (!parsed) return;
    const svg = dxfToSvg(parsed);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.dxf$/i, '') + '.svg';
    a.click();
    URL.revokeObjectURL(url);
    onExportSuccess('SVG', blob.size);
  };

  const exportPng = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.(dxf|svg)$/i, '') + '.png';
    a.click();
    onExportSuccess('PNG', Math.round(url.length * 0.75));
  };

  const exportMeasurementsCsv = () => {
    const header = 'Tool,Value,Unit,Timestamp\n';
    const rows = measurements.map((m) => `"${m.label}",${m.value},"${m.unit}","${m.timestamp}"`).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name}_measurements.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`flex flex-col bg-[#050a14] text-slate-100 ${fullscreen ? 'fixed inset-0 z-50' : 'h-full'}`}>
      {/* Top Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#081020] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{doc.name}</div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              {doc.extension.toUpperCase()} · {parsed ? `${parsed.entities.length} entities · ${layers.length} layers` : 'Vector SVG'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!isSvg && (
            <div className="hidden sm:flex items-center rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              <button
                onClick={() => setSpaceMode('model')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${spaceMode === 'model' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                Model
              </button>
              <button
                onClick={() => setSpaceMode('paper')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${spaceMode === 'paper' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                Paper
              </button>
            </div>
          )}

          <button
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo annotation"
            className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo annotation"
            className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            onClick={() => onTogglePin(doc)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              doc.pinned
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Pin className="h-3.5 w-3.5" /> {doc.pinned ? 'Pinned' : 'Add to Home Screen'}
          </button>
          {isDwg && (
            <button
              onClick={exportDxfFromDwg}
              className="hidden sm:flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> DXF
            </button>
          )}
          {!isSvg && (
            <button
              onClick={exportSvg}
              className="hidden md:flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> SVG
            </button>
          )}
          <button
            onClick={exportPng}
            className="flex items-center gap-1 rounded-lg border border-sky-500/60 bg-sky-600/20 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-600/30 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" /> PNG
          </button>
          <button
            onClick={() => setFullscreen((f) => !f)}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
            title="Toggle full screen"
          >
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Main CAD Area */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Canvas */}
        <div ref={containerRef} className="relative flex-1 min-w-0 overflow-hidden">
          {isSvg ? (
            <div className="flex h-full w-full items-center justify-center overflow-auto bg-[#030712] p-6">
              <div
                style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: 'center' }}
                className="transition-transform duration-100"
                dangerouslySetInnerHTML={{ __html: doc.textContent || '' }}
              />
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onWheel={handleWheel}
              className={`block h-full w-full touch-none ${
                activeMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
            />
          )}

          {dwgLoading && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#050a14]/90 p-6">
              <div className="flex flex-col items-center gap-2.5 text-center">
                <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
                <div className="text-sm font-semibold text-white">Decoding AutoCAD DWG...</div>
                <div className="text-xs text-slate-400">Offline LibreDWG WebAssembly Engine</div>
              </div>
            </div>
          )}

          {dwgError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#050a14]/95 p-6">
              <div className="max-w-md rounded-2xl border border-red-500/40 bg-[#0b1424] p-5 text-center space-y-2">
                <div className="text-sm font-bold text-red-300">DWG Decode Error</div>
                <p className="text-xs text-slate-300 leading-relaxed">{dwgError}</p>
              </div>
            </div>
          )}

          {!isSvg && !dwgLoading && !dwgError && parsed && (parsed.isBinary || parsed.entities.length === 0) && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#050a14]/90 p-6">
              <div className="max-w-md rounded-2xl border border-amber-500/40 bg-[#0b1424] p-5 text-center space-y-2">
                <div className="text-sm font-bold text-amber-300">
                  {parsed.isBinary ? 'Binary DXF Detected' : 'No Renderable 2D Entities Found'}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {parsed.isBinary
                    ? 'Ye Binary DXF file hai. Offline web viewer ASCII DXF ko render karta hai — please AutoCAD/LibreCAD me ASCII DXF format me save karke open karein.'
                    : 'Is drawing me koi standard 2D LINE/ARC/CIRCLE/POLYLINE/BLOCK entity nahi mili ya drawing empty hai.'}
                </p>
              </div>
            </div>
          )}

          {/* Top-left Coordinate Readout */}
          {!isSvg && (
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-3 rounded-lg border border-slate-800 bg-[#050a14]/90 px-3 py-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
              <span>X: {convertLength(cursorWorld.x).toFixed(settings.decimalPlaces)}</span>
              <span>Y: {convertLength(cursorWorld.y).toFixed(settings.decimalPlaces)}</span>
              <span className="text-sky-400">{unit}</span>
              {snapPoint && <span className="text-emerald-400">SNAP: {snapPoint.kind}</span>}
            </div>
          )}

          {/* Active Multi-Point Finish Button */}
          {activePoints.length >= 2 && activeMode === 'measure' && (
            <div className="absolute left-1/2 top-3 -translate-x-1/2 flex items-center gap-2 rounded-lg border border-amber-500/60 bg-[#081020] px-3 py-1.5 text-xs">
              <span className="text-amber-300">{activePoints.length} pts selected</span>
              <button
                onClick={() => {
                  commitMeasurement(activePoints);
                  setActivePoints([]);
                }}
                className="rounded bg-amber-500 px-2 py-0.5 font-semibold text-slate-950"
              >
                Finish
              </button>
              <button onClick={() => setActivePoints([])} className="text-slate-400 hover:text-white">
                Cancel
              </button>
            </div>
          )}

          {/* Floating Measurement/Annotation Tool Sub-bar */}
          {activeMode === 'measure' && (
            <div className="absolute left-3 right-3 bottom-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-[#081020]/95 p-2">
              {MEASUREMENT_TOOLS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setMeasureTool(t.id);
                    setActivePoints([]);
                  }}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                    measureTool === t.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-2 pl-2">
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as UnitType)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                >
                  {['mm', 'cm', 'm', 'km', 'in', 'ft', 'yd'].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                {measureTool === 'lateral-area' && (
                  <label className="flex items-center gap-1 text-[11px] text-slate-300">
                    H:
                    <input
                      type="number"
                      value={lateralHeight}
                      onChange={(e) => setLateralHeight(Number(e.target.value) || 0)}
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-white"
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          {activeMode === 'annotate' && (
            <div className="absolute left-3 right-3 bottom-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-[#081020]/95 p-2">
              {ANNOTATION_TOOLS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setAnnotateTool(t.id);
                    setActivePoints([]);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    annotateTool === t.id
                      ? 'bg-sky-600 text-white'
                      : 'border border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <button
                onClick={() => setAnnotations([])}
                className="ml-auto flex items-center gap-1 rounded-md border border-red-900/60 px-2 py-1 text-[11px] text-red-400 hover:bg-red-950/50"
              >
                <Trash2 className="h-3 w-3" /> Clear
              </button>
            </div>
          )}
        </div>

        {/* Side Panel (responsive slide-over on mobile, docked on desktop) */}
        {sideTab && (
          <aside className="absolute right-0 top-0 bottom-0 z-30 flex w-72 max-w-[85vw] flex-col border-l border-slate-800/80 bg-[#081020] shadow-2xl lg:static lg:shadow-none">
            <div className="flex items-center border-b border-slate-800/80">
              {(['layers', 'measurements', 'properties'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setSideTab(tab)}
                  className={`flex-1 py-2.5 text-xs font-semibold capitalize ${
                    sideTab === tab
                      ? 'border-b-2 border-sky-500 text-sky-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
              <button
                onClick={() => setSideTab(null)}
                className="px-2 py-2 text-slate-400 hover:text-white lg:hidden"
                aria-label="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {sideTab === 'layers' && (
                <>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Highlight drawing text..."
                      className="w-full rounded-lg border border-slate-800 bg-[#050a14] py-1.5 pl-8 pr-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  {layers.length === 0 ? (
                    <p className="text-xs text-slate-500">Single vector SVG layer active.</p>
                  ) : (
                    layers.map((layer) => (
                      <button
                        key={layer.name}
                        onClick={() =>
                          setLayers((prev) =>
                            prev.map((l) => (l.name === layer.name ? { ...l, visible: !l.visible } : l))
                          )
                        }
                        className="flex w-full items-center justify-between rounded-lg border border-slate-800/80 bg-[#0b1424] px-3 py-2 text-left hover:border-slate-700"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-3 w-3 rounded-sm shrink-0" style={{ backgroundColor: layer.color }} />
                          <span className="truncate text-xs font-medium text-slate-200">{layer.name}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                          <span className="tabular-nums">{layer.entityCount}</span>
                          {layer.visible ? <Eye className="h-3.5 w-3.5 text-sky-400" /> : <EyeOff className="h-3.5 w-3.5 text-slate-600" />}
                        </div>
                      </button>
                    ))
                  )}
                </>
              )}

              {sideTab === 'measurements' && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Saved Results ({measurements.length})</span>
                    {measurements.length > 0 && (
                      <button onClick={exportMeasurementsCsv} className="text-[11px] text-sky-400 hover:underline">
                        Export CSV
                      </button>
                    )}
                  </div>
                  {measurements.length === 0 ? (
                    <p className="text-xs text-slate-500">Select Measure tool below and click points on the drawing.</p>
                  ) : (
                    measurements.map((m) => (
                      <div key={m.id} className="rounded-lg border border-slate-800 bg-[#0b1424] p-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{m.label}</span>
                          <span>{m.timestamp}</span>
                        </div>
                        <div className="mt-1 font-mono text-sm font-semibold text-amber-400 tabular-nums">
                          {m.value} {m.unit}
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}

              {sideTab === 'properties' && (
                <div className="space-y-3 text-xs">
                  <div className="flex justify-between border-b border-slate-800 pb-2">
                    <span className="text-slate-400">File Name</span>
                    <span className="font-medium text-white truncate max-w-[140px]">{doc.name}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800 pb-2">
                    <span className="text-slate-400">Scale Calibration</span>
                    <input
                      type="number"
                      step="0.1"
                      value={scale}
                      onChange={(e) => setScale(Math.max(0.001, Number(e.target.value) || 1))}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right text-white"
                    />
                  </div>
                  <div className="flex justify-between border-b border-slate-800 pb-2">
                    <span className="text-slate-400">Dimensions</span>
                    <span className="font-mono text-slate-200">{doc.dimensions || 'Auto'}</span>
                  </div>
                  {parsed && (
                    <div className="space-y-1.5">
                      <div className="text-slate-400">Entity Breakdown</div>
                      {Object.entries(parsed.entityCounts).map(([k, v]) => (
                        <div key={k} className="flex justify-between text-[11px]">
                          <span className="text-slate-300">{k}</span>
                          <span className="font-mono text-sky-400 tabular-nums">{v}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Engineering Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#081020] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              setActiveMode('pan');
              setActivePoints([]);
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              activeMode === 'pan' ? 'border-sky-500 bg-sky-600/20 text-sky-300' : 'border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Move className="h-3.5 w-3.5" /> Pan
          </button>
          <button
            onClick={() => {
              setActiveMode('measure');
              setActivePoints([]);
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              activeMode === 'measure' ? 'border-amber-500 bg-amber-500/20 text-amber-300' : 'border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" /> Measure
          </button>
          <button
            onClick={() => {
              setActiveMode('annotate');
              setActivePoints([]);
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              activeMode === 'annotate' ? 'border-sky-500 bg-sky-600/20 text-sky-300' : 'border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Pencil className="h-3.5 w-3.5" /> Annotate
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={() => setZoom((z) => z * 1.25)} className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800" title="Zoom in">
            <ZoomIn className="h-4 w-4" />
          </button>
          <button onClick={() => setZoom((z) => z * 0.8)} className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800" title="Zoom out">
            <ZoomOut className="h-4 w-4" />
          </button>
          <button onClick={() => setRotation((r) => (r + 90) % 360)} className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800" title="Rotate 90°">
            <RotateCw className="h-4 w-4" />
          </button>
          <button onClick={() => setShowGrid((g) => !g)} className={`rounded-lg border p-1.5 ${showGrid ? 'border-sky-500/60 text-sky-400' : 'border-slate-800 text-slate-400'}`} title="Toggle grid">
            <Grid3X3 className="h-4 w-4" />
          </button>
          <button onClick={() => setShowCrosshair((c) => !c)} className={`rounded-lg border p-1.5 ${showCrosshair ? 'border-sky-500/60 text-sky-400' : 'border-slate-800 text-slate-400'}`} title="Toggle crosshair">
            <Crosshair className="h-4 w-4" />
          </button>
          <button onClick={() => setSnapEnabled((s) => !s)} className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${snapEnabled ? 'border-emerald-500/60 text-emerald-400' : 'border-slate-800 text-slate-400'}`} title="Object snap">
            <Sparkles className="h-3 w-3" /> Snap
          </button>
          <button onClick={fitToScreen} className="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800">
            Fit
          </button>
          <button
            onClick={() => setSideTab((t) => (t ? null : 'layers'))}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${sideTab ? 'border-sky-500/60 text-sky-400' : 'border-slate-800 text-slate-300'}`}
          >
            <Layers className="h-3.5 w-3.5" /> Layers
          </button>
        </div>
      </div>
    </div>
  );
};
