import { jsPDF } from 'jspdf';
import { AnnotationRecord, DxfEntity, MeasurementRecord, ParsedDxf } from '../types';

export interface CadToPdfOptions {
  paperSize: 'auto' | 'a4' | 'a3' | 'a2';
  orientation: 'landscape' | 'portrait';
  colorMode: 'original' | 'bw';
  background: 'white' | 'black';
  includeMeasurements: boolean;
  includeAnnotations: boolean;
  visibleLayers?: Set<string>;
  calibrationScale?: number;
  title?: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [15, 23, 42];
}

function resolvePdfRgb(
  entityColor: string,
  colorMode: 'original' | 'bw',
  background: 'white' | 'black'
): [number, number, number] {
  if (colorMode === 'bw') {
    return background === 'white' ? [15, 23, 42] : [248, 250, 252];
  }
  const [r, g, b] = hexToRgb(entityColor || '#e2e8f0');
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  if (background === 'white' && luminance > 205) {
    return [15, 23, 42]; // Crisp dark line for white CAD lines on white paper
  }
  if (background === 'black' && luminance < 45) {
    return [241, 245, 249]; // Crisp light line for dark CAD lines on black sheet
  }
  return [r, g, b];
}

/**
 * Generates a 100% genuine, razor-sharp VECTOR PDF directly from parsed DWG/DXF
 * geometry, visible layers, saved measurements, and annotations using jsPDF.
 */
export function exportCadToVectorPdf(
  parsed: ParsedDxf,
  options: CadToPdfOptions,
  measurements: MeasurementRecord[] = [],
  annotations: AnnotationRecord[] = []
): Blob {
  const {
    paperSize = 'a3',
    orientation = 'landscape',
    colorMode = 'original',
    background = 'white',
    includeMeasurements = true,
    includeAnnotations = true,
    visibleLayers,
    title = 'CAD Drawing',
  } = options;

  const entities = visibleLayers
    ? parsed.entities.filter((e) => visibleLayers.has(e.layer))
    : parsed.entities;

  // Compute tight bounds across visible entities
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x?: number, y?: number) => {
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const e of entities) {
    if (e.type === 'LINE') {
      expand(e.x1, e.y1);
      expand(e.x2, e.y2);
    } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
      const r = e.radius || 0;
      expand((e.cx || 0) - r, (e.cy || 0) - r);
      expand((e.cx || 0) + r, (e.cy || 0) + r);
    } else if (e.type === 'LWPOLYLINE' && e.points) {
      for (const pt of e.points) expand(pt.x, pt.y);
    } else if (e.type === 'TEXT') {
      expand(e.x1, e.y1);
    } else if (e.type === 'POINT') {
      expand(e.cx, e.cy);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = parsed.bounds.minX;
    minY = parsed.bounds.minY;
    maxX = parsed.bounds.maxX;
    maxY = parsed.bounds.maxY;
  }

  const drawW = Math.max(1e-3, maxX - minX);
  const drawH = Math.max(1e-3, maxY - minY);

  const chosenOrientation: 'landscape' | 'portrait' =
    paperSize === 'auto' ? (drawW >= drawH ? 'landscape' : 'portrait') : orientation;
  const format = paperSize === 'auto' ? 'a3' : paperSize;

  const pdf = new jsPDF({
    orientation: chosenOrientation,
    unit: 'mm',
    format,
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  // Fill sheet background
  if (background === 'black') {
    pdf.setFillColor(0, 0, 0);
    pdf.rect(0, 0, pageW, pageH, 'F');
  } else {
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, pageW, pageH, 'F');
  }

  // Page border & subtle title footer
  const margin = 10;
  const footerH = 8;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - footerH;
  const fitScale = Math.min(availW / drawW, availH / drawH);
  const offsetX = margin + (availW - drawW * fitScale) / 2;
  const offsetY = margin + (availH - drawH * fitScale) / 2;

  const tx = (wx: number) => offsetX + (wx - minX) * fitScale;
  const ty = (wy: number) => offsetY + (maxY - wy) * fitScale;

  // Draw subtle architectural sheet frame
  pdf.setDrawColor(background === 'black' ? 55 : 210);
  pdf.setLineWidth(0.2);
  pdf.rect(margin - 3, margin - 3, pageW - (margin - 3) * 2, pageH - (margin - 3) * 2, 'S');

  // Render CAD Entities as True Vector Paths
  pdf.setLineCap('round');
  pdf.setLineJoin('round');

  for (const e of entities) {
    const [r, g, b] = resolvePdfRgb(e.color, colorMode, background);
    pdf.setDrawColor(r, g, b);
    pdf.setTextColor(r, g, b);
    pdf.setFillColor(r, g, b);
    pdf.setLineWidth(Math.max(0.14, Math.min(0.65, (e.lineWeight || 0.25) * 0.85)));

    if (e.type === 'LINE' && e.x1 !== undefined && e.y1 !== undefined && e.x2 !== undefined && e.y2 !== undefined) {
      pdf.line(tx(e.x1), ty(e.y1), tx(e.x2), ty(e.y2));
    } else if (e.type === 'CIRCLE' && e.cx !== undefined && e.cy !== undefined && e.radius) {
      const rr = Math.max(0.15, e.radius * fitScale);
      pdf.circle(tx(e.cx), ty(e.cy), rr, 'S');
    } else if (e.type === 'ARC' && e.cx !== undefined && e.cy !== undefined && e.radius) {
      const startDeg = e.startAngle ?? 0;
      let endDeg = e.endAngle ?? 90;
      while (endDeg <= startDeg) endDeg += 360;
      const sweep = endDeg - startDeg;
      const steps = Math.max(8, Math.min(48, Math.ceil(sweep / 8)));
      let prevX = e.cx + e.radius * Math.cos((startDeg * Math.PI) / 180);
      let prevY = e.cy + e.radius * Math.sin((startDeg * Math.PI) / 180);
      for (let i = 1; i <= steps; i++) {
        const deg = startDeg + (sweep * i) / steps;
        const nx = e.cx + e.radius * Math.cos((deg * Math.PI) / 180);
        const ny = e.cy + e.radius * Math.sin((deg * Math.PI) / 180);
        pdf.line(tx(prevX), ty(prevY), tx(nx), ty(ny));
        prevX = nx;
        prevY = ny;
      }
    } else if (e.type === 'LWPOLYLINE' && e.points && e.points.length >= 2) {
      for (let i = 0; i < e.points.length - 1; i++) {
        pdf.line(tx(e.points[i].x), ty(e.points[i].y), tx(e.points[i + 1].x), ty(e.points[i + 1].y));
      }
      if (e.closed && e.points.length >= 3) {
        const last = e.points[e.points.length - 1];
        const first = e.points[0];
        pdf.line(tx(last.x), ty(last.y), tx(first.x), ty(first.y));
      }
    } else if (e.type === 'TEXT' && e.text && e.x1 !== undefined && e.y1 !== undefined) {
      const fontMm = Math.max(1.6, Math.min(8.5, (e.height || 2.5) * fitScale));
      const fontPt = fontMm * 2.83465;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(fontPt);
      pdf.text(e.text, tx(e.x1), ty(e.y1));
    } else if (e.type === 'POINT' && e.cx !== undefined && e.cy !== undefined) {
      pdf.circle(tx(e.cx), ty(e.cy), 0.35, 'F');
    }
  }

  // Render Annotations if enabled
  if (includeAnnotations && annotations.length > 0) {
    for (const a of annotations) {
      const [r, g, b] = resolvePdfRgb(a.color, colorMode, background);
      pdf.setDrawColor(r, g, b);
      pdf.setTextColor(r, g, b);
      pdf.setLineWidth(0.45);
      const pts = a.points;
      if (pts.length === 0) continue;
      if ((a.tool === 'freehand' || a.tool === 'line' || a.tool === 'arrow') && pts.length >= 2) {
        for (let i = 0; i < pts.length - 1; i++) {
          pdf.line(tx(pts[i].x), ty(pts[i].y), tx(pts[i + 1].x), ty(pts[i + 1].y));
        }
      } else if (a.tool === 'rect' && pts.length >= 2) {
        const x1 = tx(pts[0].x);
        const y1 = ty(pts[0].y);
        const x2 = tx(pts[1].x);
        const y2 = ty(pts[1].y);
        pdf.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), 'S');
      } else if (a.tool === 'circle' && pts.length >= 2) {
        const rMm = Math.hypot(tx(pts[1].x) - tx(pts[0].x), ty(pts[1].y) - ty(pts[0].y));
        pdf.circle(tx(pts[0].x), ty(pts[0].y), Math.max(0.3, rMm), 'S');
      } else if (a.tool === 'text' && a.text) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.text(a.text, tx(pts[0].x), ty(pts[0].y));
      }
    }
  }

  // Render Saved Measurements as Crisp Vector Dimensions
  if (includeMeasurements && measurements.length > 0) {
    for (const m of measurements) {
      if (!m.points || m.points.length === 0) continue;
      const [r, g, b] = resolvePdfRgb(m.color || '#df530d', colorMode, background);
      pdf.setDrawColor(r, g, b);
      pdf.setTextColor(r, g, b);
      pdf.setFillColor(r, g, b);
      pdf.setLineWidth(0.4);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);

      if (m.points.length === 2 && m.tool !== 'coord-x') {
        const p1 = m.points[0];
        const p2 = m.points[1];
        const x1 = tx(p1.x);
        const y1 = ty(p1.y);
        const x2 = tx(p2.x);
        const y2 = ty(p2.y);

        // Apply optional dimOffset perpendicular to segment
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const offMm = (m.dimOffset || 0) * fitScale;
        const d1x = x1 + nx * offMm;
        const d1y = y1 - ny * offMm;
        const d2x = x2 + nx * offMm;
        const d2y = y2 - ny * offMm;

        if (Math.abs(offMm) > 0.4) {
          pdf.setLineDashPattern([1, 1], 0);
          pdf.line(x1, y1, d1x, d1y);
          pdf.line(x2, y2, d2x, d2y);
          pdf.setLineDashPattern([], 0);
        }
        pdf.line(d1x, d1y, d2x, d2y);
        pdf.circle(d1x, d1y, 0.55, 'F');
        pdf.circle(d2x, d2y, 0.55, 'F');
        pdf.text(m.formatted, (d1x + d2x) / 2, (d1y + d2y) / 2 - 1.5, { align: 'center' });
      } else if (m.points.length >= 3) {
        for (let i = 0; i < m.points.length; i++) {
          const a = m.points[i];
          const c = m.points[(i + 1) % m.points.length];
          if (i < m.points.length - 1 || m.kind === 'area') {
            pdf.line(tx(a.x), ty(a.y), tx(c.x), ty(c.y));
          }
        }
        const cx = m.points.reduce((s, p) => s + tx(p.x), 0) / m.points.length;
        const cy = m.points.reduce((s, p) => s + ty(p.y), 0) / m.points.length;
        pdf.text(m.formatted, cx, cy, { align: 'center' });
      } else if (m.points.length === 1) {
        const sx = tx(m.points[0].x);
        const sy = ty(m.points[0].y);
        pdf.circle(sx, sy, 0.7, 'F');
        pdf.text(m.formatted, sx + 2, sy - 2);
      }
    }
  }

  // Title Block Footer
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(background === 'black' ? 160 : 90);
  pdf.text(
    `${title}  |  Vector CAD PDF  |  Entities: ${entities.length}  |  Unit: ${parsed.units || 'mm'}`,
    margin,
    pageH - 4.5
  );
  pdf.text(`SN CAD Reader Pro`, pageW - margin, pageH - 4.5, { align: 'right' });

  return pdf.output('blob');
}

function hexToAci(hex: string): number {
  const [r, g, b] = hexToRgb(hex || '#e2e8f0');
  if (r > 200 && g < 80 && b < 80) return 1; // Red
  if (r > 200 && g > 190 && b < 90) return 2; // Yellow
  if (r < 110 && g > 180 && b < 110) return 3; // Green
  if (r < 90 && g > 170 && b > 190) return 4; // Cyan
  if (r < 100 && g < 130 && b > 190) return 5; // Blue
  if (r > 180 && g < 110 && b > 160) return 6; // Magenta
  if (r > 210 && g > 100 && b < 70) return 30; // Orange
  return 7; // Default White/Black
}

/**
 * Serializes any ParsedDxf (with optional scale calibration baked into real mm coordinates
 * + saved measurements written on a dedicated SN_MEASUREMENTS layer!) into a clean,
 * AutoCAD-compliant ASCII DXF file ($INSUNITS = 4 mm).
 */
export function buildCalibratedDxf(
  parsed: ParsedDxf,
  scaleFactor = 1,
  measurements: MeasurementRecord[] = [],
  includeMeasurementsLayer = true
): string {
  const s = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const fmt = (n: number) => (Number.isFinite(n) ? (n * s).toFixed(4) : '0.0000');

  const layerNames = new Set<string>(['0']);
  for (const l of parsed.layers) layerNames.add(l.name || '0');
  for (const e of parsed.entities) layerNames.add(e.layer || '0');
  if (includeMeasurementsLayer && measurements.length > 0) {
    layerNames.add('SN_MEASUREMENTS');
  }

  const out: string[] = [];
  const push = (code: number | string, val: string | number) => {
    out.push(String(code), String(val));
  };

  // HEADER section with exact millimeter $INSUNITS = 4 and extents
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, 'AC1015');
  push(9, '$INSUNITS');
  push(70, 4); // Millimeters
  push(9, '$MEASUREMENT');
  push(70, 1); // Metric
  push(9, '$EXTMIN');
  push(10, fmt(parsed.bounds.minX));
  push(20, fmt(parsed.bounds.minY));
  push(30, '0.0000');
  push(9, '$EXTMAX');
  push(10, fmt(parsed.bounds.maxX));
  push(20, fmt(parsed.bounds.maxY));
  push(30, '0.0000');
  push(0, 'ENDSEC');

  // TABLES -> LAYER table
  push(0, 'SECTION');
  push(2, 'TABLES');
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, layerNames.size);
  for (const name of layerNames) {
    const lObj = parsed.layers.find((l) => l.name === name);
    const aci = name === 'SN_MEASUREMENTS' ? 30 : hexToAci(lObj?.color || '#e2e8f0');
    push(0, 'LAYER');
    push(2, name);
    push(70, 0);
    push(62, aci);
    push(6, 'CONTINUOUS');
  }
  push(0, 'ENDTAB');
  push(0, 'ENDSEC');

  // ENTITIES section
  push(0, 'SECTION');
  push(2, 'ENTITIES');

  const writeEntity = (e: DxfEntity) => {
    const layer = e.layer || '0';
    const aci = hexToAci(e.color);

    if (e.type === 'LINE' && e.x1 !== undefined && e.y1 !== undefined && e.x2 !== undefined && e.y2 !== undefined) {
      push(0, 'LINE');
      push(8, layer);
      push(62, aci);
      push(10, fmt(e.x1));
      push(20, fmt(e.y1));
      push(30, '0.0');
      push(11, fmt(e.x2));
      push(21, fmt(e.y2));
      push(31, '0.0');
    } else if (e.type === 'CIRCLE' && e.cx !== undefined && e.cy !== undefined && e.radius) {
      push(0, 'CIRCLE');
      push(8, layer);
      push(62, aci);
      push(10, fmt(e.cx));
      push(20, fmt(e.cy));
      push(30, '0.0');
      push(40, fmt(e.radius));
    } else if (e.type === 'ARC' && e.cx !== undefined && e.cy !== undefined && e.radius) {
      push(0, 'ARC');
      push(8, layer);
      push(62, aci);
      push(10, fmt(e.cx));
      push(20, fmt(e.cy));
      push(30, '0.0');
      push(40, fmt(e.radius));
      push(50, (e.startAngle ?? 0).toFixed(3));
      push(51, (e.endAngle ?? 90).toFixed(3));
    } else if (e.type === 'LWPOLYLINE' && e.points && e.points.length >= 2) {
      push(0, 'LWPOLYLINE');
      push(8, layer);
      push(62, aci);
      push(90, e.points.length);
      push(70, e.closed ? 1 : 0);
      for (const pt of e.points) {
        push(10, fmt(pt.x));
        push(20, fmt(pt.y));
      }
    } else if (e.type === 'TEXT' && e.text && e.x1 !== undefined && e.y1 !== undefined) {
      push(0, 'TEXT');
      push(8, layer);
      push(62, aci);
      push(10, fmt(e.x1));
      push(20, fmt(e.y1));
      push(30, '0.0');
      push(40, Math.max(1.5, (e.height || 2.5) * s).toFixed(3));
      push(1, e.text.replace(/[\r\n]+/g, ' '));
    } else if (e.type === 'POINT' && e.cx !== undefined && e.cy !== undefined) {
      push(0, 'POINT');
      push(8, layer);
      push(62, aci);
      push(10, fmt(e.cx));
      push(20, fmt(e.cy));
      push(30, '0.0');
    }
  };

  for (const e of parsed.entities) {
    writeEntity(e);
  }

  // Bake saved measurements into SN_MEASUREMENTS layer
  if (includeMeasurementsLayer && measurements.length > 0) {
    const extSpan = Math.max(parsed.bounds.maxX - parsed.bounds.minX, parsed.bounds.maxY - parsed.bounds.minY, 100);
    const labelH = Math.max(2.5, (extSpan * s) / 85);
    for (const m of measurements) {
      if (!m.points || m.points.length < 2) continue;
      const aci = hexToAci(m.color || '#df530d');
      const p1 = m.points[0];
      const p2 = m.points[1];
      push(0, 'LINE');
      push(8, 'SN_MEASUREMENTS');
      push(62, aci);
      push(10, fmt(p1.x));
      push(20, fmt(p1.y));
      push(30, '0.0');
      push(11, fmt(p2.x));
      push(21, fmt(p2.y));
      push(31, '0.0');

      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      push(0, 'TEXT');
      push(8, 'SN_MEASUREMENTS');
      push(62, aci);
      push(10, fmt(mx));
      push(20, fmt(my));
      push(30, '0.0');
      push(40, labelH.toFixed(3));
      push(1, m.formatted);
    }
  }

  push(0, 'ENDSEC');
  push(0, 'EOF');
  return out.join('\n');
}
