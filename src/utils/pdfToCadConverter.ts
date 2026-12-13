import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DxfEntity, DxfLayer, ParsedDxf } from '../types';
import { buildCalibratedDxf } from './cadPdfConverter';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';

export interface PdfToCadResult {
  parsed: ParsedDxf;
  dxfText: string;
  pageNumber: number;
  totalPages: number;
  vectorLineCount: number;
  textCount: number;
  usedRasterFallback: boolean;
  pageWidthMm: number;
  pageHeightMm: number;
}

type Matrix6 = [number, number, number, number, number, number];

function multiplyMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(x: number, y: number, m: Matrix6): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const norm = (v: number) => {
    const scaled = v <= 1 ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, scaled)).toString(16).padStart(2, '0');
  };
  const hex = `#${norm(r)}${norm(g)}${norm(b)}`;
  // Convert pure black PDF ink to readable CAD white/slate on dark model space
  if (hex === '#000000' || hex === '#010101') return '#e2e8f0';
  return hex;
}

function sampleCubicBezier(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  steps = 8
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * Fallback straight-line vectorizer for scanned/raster PDFs that contain embedded
 * images instead of vector PDF paths. Extracts clean horizontal & vertical wall runs
 * so the user can still snap and measure accurately.
 */
async function traceRasterPdfPage(
  page: pdfjsLib.PDFPageProxy,
  ptToMm: number,
  scaleMultiplier: number
): Promise<DxfEntity[]> {
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = document.createElement('canvas');
  const maxDim = 1400;
  const downscale = Math.min(1, maxDim / Math.max(viewport.width, viewport.height, 1));
  const effViewport = page.getViewport({ scale: 1.5 * downscale });
  canvas.width = Math.max(1, Math.floor(effViewport.width));
  canvas.height = Math.max(1, Math.floor(effViewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: effViewport, canvas }).promise;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = imgData;
  const isDark = (px: number, py: number) => {
    const idx = (py * width + px) * 4;
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    return lum < 165;
  };

  const baseVp = page.getViewport({ scale: 1 });
  const pxToCadX = (px: number) => (px / width) * baseVp.width * ptToMm * scaleMultiplier;
  const pxToCadY = (py: number) => ((height - py) / height) * baseVp.height * ptToMm * scaleMultiplier;

  const entities: DxfEntity[] = [];
  let eid = 1;
  const minRun = Math.max(10, Math.floor(Math.min(width, height) * 0.014));
  const step = 2;

  // Trace horizontal structural lines
  for (let y = 2; y < height - 2; y += step) {
    let runStart = -1;
    for (let x = 0; x < width; x++) {
      if (isDark(x, y)) {
        if (runStart === -1) runStart = x;
      } else {
        if (runStart !== -1 && x - runStart >= minRun) {
          entities.push({
            id: `pdf-r-h-${eid++}`,
            type: 'LINE',
            layer: 'PDF_TRACED_WALLS',
            color: '#e2e8f0',
            x1: pxToCadX(runStart),
            y1: pxToCadY(y),
            x2: pxToCadX(x - 1),
            y2: pxToCadY(y),
          });
        }
        runStart = -1;
      }
    }
    if (entities.length > 14000) break;
  }

  // Trace vertical structural lines
  for (let x = 2; x < width - 2; x += step) {
    let runStart = -1;
    for (let y = 0; y < height; y++) {
      if (isDark(x, y)) {
        if (runStart === -1) runStart = y;
      } else {
        if (runStart !== -1 && y - runStart >= minRun) {
          entities.push({
            id: `pdf-r-v-${eid++}`,
            type: 'LINE',
            layer: 'PDF_TRACED_WALLS',
            color: '#e2e8f0',
            x1: pxToCadX(x),
            y1: pxToCadY(runStart),
            x2: pxToCadX(x),
            y2: pxToCadY(y - 1),
          });
        }
        runStart = -1;
      }
    }
    if (entities.length > 26000) break;
  }

  return entities;
}

/**
 * Extracts real vector paths (lines, rectangles, polylines, curves) and real text
 * labels from a PDF page into a 100% measurable, AutoCAD-compatible CAD model (mm).
 *
 * @param pdfSource - ArrayBuffer or URL/dataUrl of the PDF file
 * @param pageNumber - 1-based PDF page index
 * @param scaleRatio - Drawing print scale multiplier (e.g. 1 for 1:1 paper mm, 100 for 1:100 architectural plan)
 */
export async function convertPdfPageToCad(
  pdfSource: ArrayBuffer | string,
  pageNumber = 1,
  scaleRatio = 100
): Promise<PdfToCadResult> {
  let bytes: Uint8Array;
  if (typeof pdfSource === 'string') {
    const res = await fetch(pdfSource);
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    bytes = new Uint8Array(pdfSource.slice(0));
  }

  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
    const page = await pdf.getPage(safePage);
    const viewport = page.getViewport({ scale: 1 });

    // 1 PDF point = 1/72 inch = 25.4 / 72 mm ≈ 0.35277778 mm
    const PT_TO_MM = 25.4 / 72;
    const scaleMul = Number.isFinite(scaleRatio) && scaleRatio > 0 ? scaleRatio : 1;
    const factor = PT_TO_MM * scaleMul;

    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS as Record<string, number>;

    const entities: DxfEntity[] = [];
    let eid = 1;
    const MAX_ENTITIES = 55000;

    let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
    const stateStack: Array<{ ctm: Matrix6; strokeColor: string; fillColor: string; lineWidth: number }> = [];
    let strokeColor = '#e2e8f0';
    let fillColor = '#38bdf8';
    let lineWidth = 1;

    // Pending path buffer (in PDF user space, transformed on commit)
    let subpaths: Array<{ pts: Array<{ x: number; y: number }>; closed: boolean; hasCurve: boolean }> = [];
    let currentPts: Array<{ x: number; y: number }> = [];
    let currentHasCurve = false;

    const flushSubpath = (closed: boolean) => {
      if (currentPts.length >= 2) {
        subpaths.push({ pts: currentPts, closed, hasCurve: currentHasCurve });
      }
      currentPts = [];
      currentHasCurve = false;
    };

    const commitPath = (color: string) => {
      flushSubpath(false);
      for (const sp of subpaths) {
        if (entities.length >= MAX_ENTITIES) break;
        const pts = sp.pts;
        if (pts.length === 2 && !sp.closed) {
          const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (d > 1e-4) {
            entities.push({
              id: `pdf-l-${eid++}`,
              type: 'LINE',
              layer: sp.hasCurve ? 'PDF_CURVES' : 'PDF_GEOMETRY',
              color,
              lineWeight: lineWidth,
              x1: pts[0].x,
              y1: pts[0].y,
              x2: pts[1].x,
              y2: pts[1].y,
            });
          }
        } else if (pts.length >= 2) {
          entities.push({
            id: `pdf-p-${eid++}`,
            type: 'LWPOLYLINE',
            layer: sp.hasCurve ? 'PDF_CURVES' : 'PDF_GEOMETRY',
            color,
            lineWeight: lineWidth,
            points: pts,
            closed: sp.closed,
          });
        }
      }
      subpaths = [];
    };

    const toCad = (x: number, y: number) => {
      const p = applyMat(x, y, ctm);
      return { x: p.x * factor, y: p.y * factor };
    };

    const handlePathOp = (op: number, args: number[], idxRef: { i: number }) => {
      if (op === OPS.moveTo) {
        flushSubpath(false);
        const x = args[idxRef.i++];
        const y = args[idxRef.i++];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          currentPts = [toCad(x, y)];
        }
      } else if (op === OPS.lineTo) {
        const x = args[idxRef.i++];
        const y = args[idxRef.i++];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          currentPts.push(toCad(x, y));
        }
      } else if (op === OPS.curveTo) {
        const x1 = args[idxRef.i++];
        const y1 = args[idxRef.i++];
        const x2 = args[idxRef.i++];
        const y2 = args[idxRef.i++];
        const x3 = args[idxRef.i++];
        const y3 = args[idxRef.i++];
        const p0 = currentPts[currentPts.length - 1] || toCad(x1, y1);
        const sampled = sampleCubicBezier(p0, toCad(x1, y1), toCad(x2, y2), toCad(x3, y3), 8);
        currentPts.push(...sampled);
        currentHasCurve = true;
      } else if (op === OPS.curveTo2) {
        const x2 = args[idxRef.i++];
        const y2 = args[idxRef.i++];
        const x3 = args[idxRef.i++];
        const y3 = args[idxRef.i++];
        const p0 = currentPts[currentPts.length - 1] || toCad(x2, y2);
        const sampled = sampleCubicBezier(p0, p0, toCad(x2, y2), toCad(x3, y3), 8);
        currentPts.push(...sampled);
        currentHasCurve = true;
      } else if (op === OPS.curveTo3) {
        const x1 = args[idxRef.i++];
        const y1 = args[idxRef.i++];
        const x3 = args[idxRef.i++];
        const y3 = args[idxRef.i++];
        const p0 = currentPts[currentPts.length - 1] || toCad(x1, y1);
        const p3 = toCad(x3, y3);
        const sampled = sampleCubicBezier(p0, toCad(x1, y1), p3, p3, 8);
        currentPts.push(...sampled);
        currentHasCurve = true;
      } else if (op === OPS.closePath) {
        flushSubpath(true);
      } else if (op === OPS.rectangle) {
        flushSubpath(false);
        const rx = args[idxRef.i++];
        const ry = args[idxRef.i++];
        const rw = args[idxRef.i++];
        const rh = args[idxRef.i++];
        if (Number.isFinite(rx) && Number.isFinite(ry) && Number.isFinite(rw) && Number.isFinite(rh)) {
          // Skip giant full-page background clip/fill rects
          const isPageFrame =
            Math.abs(rw) > viewport.width * 0.98 && Math.abs(rh) > viewport.height * 0.98;
          if (!isPageFrame && (Math.abs(rw) > 0.05 || Math.abs(rh) > 0.05)) {
            subpaths.push({
              pts: [
                toCad(rx, ry),
                toCad(rx + rw, ry),
                toCad(rx + rw, ry + rh),
                toCad(rx, ry + rh),
              ],
              closed: true,
              hasCurve: false,
            });
          }
        }
      }
    };

    const fnArray = opList.fnArray;
    const argsArray = opList.argsArray;

    for (let i = 0; i < fnArray.length; i++) {
      if (entities.length >= MAX_ENTITIES) break;
      const fn = fnArray[i];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const args = argsArray[i] as any;

      if (fn === OPS.save) {
        stateStack.push({ ctm: [...ctm] as Matrix6, strokeColor, fillColor, lineWidth });
      } else if (fn === OPS.restore) {
        const prev = stateStack.pop();
        if (prev) {
          ctm = prev.ctm;
          strokeColor = prev.strokeColor;
          fillColor = prev.fillColor;
          lineWidth = prev.lineWidth;
        }
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrix(ctm, [args[0], args[1], args[2], args[3], args[4], args[5]]);
      } else if (fn === OPS.setLineWidth && args && typeof args[0] === 'number') {
        lineWidth = Math.max(0.2, Math.min(3, args[0]));
      } else if (fn === OPS.setStrokeRGBColor && args) {
        strokeColor = rgbToHex(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0);
      } else if (fn === OPS.setStrokeGray && args) {
        const g = args[0] ?? 0;
        strokeColor = rgbToHex(g, g, g);
      } else if (fn === OPS.setStrokeCMYKColor && args) {
        const [c, m, y, k] = args;
        strokeColor = rgbToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
      } else if (fn === OPS.setFillRGBColor && args) {
        fillColor = rgbToHex(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0);
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        // pdfjs-dist v6+ packs [op, opsListOrTyped, coordsOrMinMax] OR [opsArray, coordsArray]
        if (typeof args[0] === 'number' && Array.isArray(args[1])) {
          // pdfjs v5/v6 combined constructPath: args = [paintOp, [coordsArray], minMax]
          const paintOp = args[0];
          const pathBuf = args[1][0] as ArrayLike<number> | undefined;
          if (pathBuf && pathBuf.length > 0) {
            const arr = Array.from(pathBuf);
            const idxRef = { i: 0 };
            while (idxRef.i < arr.length) {
              const subOp = arr[idxRef.i++];
              handlePathOp(subOp, arr, idxRef);
            }
          }
          if (
            paintOp === OPS.stroke ||
            paintOp === OPS.closeStroke ||
            paintOp === OPS.fillStroke ||
            paintOp === OPS.eoFillStroke ||
            paintOp === OPS.closeFillStroke ||
            paintOp === OPS.closeEOFillStroke
          ) {
            commitPath(strokeColor);
          } else if (paintOp === OPS.fill || paintOp === OPS.eoFill) {
            commitPath(fillColor);
          } else {
            subpaths = [];
            currentPts = [];
          }
        } else if (Array.isArray(args[0]) && args[1]) {
          // pdfjs v3/v4 format: args = [opsArray, coordsArray]
          const ops = args[0] as number[];
          const coords = Array.from(args[1] as ArrayLike<number>);
          const idxRef = { i: 0 };
          for (const op of ops) {
            handlePathOp(op, coords, idxRef);
          }
        }
      } else if (
        fn === OPS.moveTo ||
        fn === OPS.lineTo ||
        fn === OPS.curveTo ||
        fn === OPS.curveTo2 ||
        fn === OPS.curveTo3 ||
        fn === OPS.closePath ||
        fn === OPS.rectangle
      ) {
        const arr = Array.isArray(args) ? args : [];
        handlePathOp(fn, arr, { i: 0 });
      } else if (
        fn === OPS.stroke ||
        fn === OPS.closeStroke ||
        fn === OPS.fillStroke ||
        fn === OPS.eoFillStroke ||
        fn === OPS.closeFillStroke ||
        fn === OPS.closeEOFillStroke
      ) {
        commitPath(strokeColor);
      } else if (fn === OPS.fill || fn === OPS.eoFill) {
        // Keep thin/structural filled strokes (many AutoCAD PDFs draw walls as thin filled polygons)
        commitPath(fillColor);
      } else if (fn === OPS.endPath) {
        subpaths = [];
        currentPts = [];
      }
    }

    const vectorLineCount = entities.length;
    let usedRasterFallback = false;

    // Extract Text Labels from PDF (room names, dimensions, grid bubbles!)
    let textCount = 0;
    try {
      const textContent = await page.getTextContent();
      for (const item of textContent.items) {
        if ('str' in item && item.str.trim().length > 0 && Array.isArray(item.transform)) {
          const tx = item.transform[4] * factor;
          const ty = item.transform[5] * factor;
          const fontH = Math.max(1.8, Math.hypot(item.transform[2], item.transform[3]) * factor);
          entities.push({
            id: `pdf-t-${eid++}`,
            type: 'TEXT',
            layer: 'PDF_TEXT',
            color: '#facc15',
            x1: tx,
            y1: ty,
            text: item.str.trim(),
            height: fontH,
          });
          textCount++;
        }
      }
    } catch {
      // ignore non-fatal text extraction issues
    }

    // If PDF was a scanned raster image (almost no vector paths), trace structural lines automatically
    if (vectorLineCount < 15) {
      const traced = await traceRasterPdfPage(page, PT_TO_MM, scaleMul);
      if (traced.length > 0) {
        entities.push(...traced);
        usedRasterFallback = true;
      }
    }

    // Build layers, entityCounts, and bounds
    const layerMap = new Map<string, DxfLayer>();
    const entityCounts: Record<string, number> = {};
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
      entityCounts[e.type] = (entityCounts[e.type] || 0) + 1;
      const l = layerMap.get(e.layer);
      if (l) {
        l.entityCount += 1;
      } else {
        layerMap.set(e.layer, {
          name: e.layer,
          color: e.color,
          visible: true,
          locked: false,
          entityCount: 1,
        });
      }
      if (e.type === 'LINE') {
        expand(e.x1, e.y1);
        expand(e.x2, e.y2);
      } else if (e.type === 'LWPOLYLINE' && e.points) {
        for (const p of e.points) expand(p.x, p.y);
      } else if (e.type === 'TEXT') {
        expand(e.x1, e.y1);
      }
    }

    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = viewport.width * factor;
      maxY = viewport.height * factor;
    }

    const parsed: ParsedDxf = {
      entities,
      layers: Array.from(layerMap.values()),
      bounds: { minX, minY, maxX, maxY },
      entityCounts,
      units: 'mm',
      drawingUnit: 'mm',
      insunitsCode: 4,
      layouts: [`PDF Page ${safePage}`],
      acadVersion: 'AC1015 (PDF Vector Import)',
    };

    const dxfText = buildCalibratedDxf(parsed, 1, [], false);

    return {
      parsed,
      dxfText,
      pageNumber: safePage,
      totalPages: pdf.numPages,
      vectorLineCount: usedRasterFallback ? entities.length - textCount : vectorLineCount,
      textCount,
      usedRasterFallback,
      pageWidthMm: viewport.width * factor,
      pageHeightMm: viewport.height * factor,
    };
  } finally {
    void pdf.cleanup();
  }
}
