import { Dwg_File_Type, LibreDwg, type DwgDatabase, type DwgEntity, type LibreDwgEx } from '@mlightcad/libredwg-web';
import { DxfEntity, DxfLayer, ParsedDxf, insunitsToDrawingUnit } from '../types';

let libreDwgPromise: Promise<LibreDwgEx> | null = null;

async function getLibreDwg(): Promise<LibreDwgEx> {
  if (!libreDwgPromise) {
    libreDwgPromise = LibreDwg.create('/wasm').catch((err) => {
      libreDwgPromise = null;
      throw err;
    });
  }
  return libreDwgPromise;
}

const ACI_COLORS: Record<number, string> = {
  1: '#ef4444',
  2: '#facc15',
  3: '#22c55e',
  4: '#06b6d4',
  5: '#3b82f6',
  6: '#d946ef',
  7: '#e2e8f0',
  8: '#94a3b8',
  9: '#cbd5e1',
  10: '#f87171',
  30: '#f97316',
  40: '#f59e0b',
  50: '#eab308',
  90: '#4ade80',
  130: '#2dd4bf',
  140: '#38bdf8',
  150: '#60a5fa',
  210: '#c084fc',
  250: '#64748b',
};

function resolveColor(colorIndex: number | undefined, layerColor: string): string {
  if (colorIndex === undefined || colorIndex === 0 || colorIndex === 256) {
    return layerColor;
  }
  const abs = Math.abs(colorIndex);
  if (abs === 7) return '#e2e8f0';
  return ACI_COLORS[abs] || layerColor;
}

function cleanCadText(raw: string): string {
  return raw
    .replace(/\\P/g, ' ')
    .replace(/\\~|/g, '')
    .replace(/\{\\[^;]+;/g, '')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

interface Matrix2D {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rotRad: number;
}

function applyPoint(x: number, y: number, m: Matrix2D): { x: number; y: number } {
  const rx = x * m.sx;
  const ry = y * m.sy;
  const c = Math.cos(m.rotRad);
  const s = Math.sin(m.rotRad);
  return {
    x: m.tx + rx * c - ry * s,
    y: m.ty + rx * s + ry * c,
  };
}

function composeMatrix(parent: Matrix2D, child: Matrix2D): Matrix2D {
  const origin = applyPoint(child.tx, child.ty, parent);
  return {
    tx: origin.x,
    ty: origin.y,
    sx: parent.sx * child.sx,
    sy: parent.sy * child.sy,
    rotRad: parent.rotRad + child.rotRad,
  };
}

function expandBulgeSegment(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  bulge: number
): Array<{ x: number; y: number }> {
  if (!bulge || Math.abs(bulge) < 1e-4) return [p2];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return [p2];
  const theta = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const sagitta = (bulge * chord) / 2;
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const d = radius - Math.abs(sagitta);
  const sign = bulge > 0 ? 1 : -1;
  const cx = mx + nx * d * sign;
  const cy = my + ny * d * sign;

  const startAng = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(20, Math.ceil(Math.abs(theta) / 0.25)));
  const out: Array<{ x: number; y: number }> = [];
  for (let s = 1; s <= steps; s++) {
    const ang = startAng + (theta * s) / steps;
    out.push({ x: cx + radius * Math.cos(ang), y: cy + radius * Math.sin(ang) });
  }
  return out;
}

function dwgDbToParsedDxf(db: DwgDatabase): ParsedDxf {
  const layerColors = new Map<string, string>();
  const layerEntries = db.tables?.LAYER?.entries || [];
  for (const l of layerEntries) {
    const name = l.name || '0';
    const cIdx = (l as unknown as { colorIndex?: number; color?: number }).colorIndex ?? (l as unknown as { color?: number }).color;
    layerColors.set(name, ACI_COLORS[Math.abs(cIdx || 7)] || '#38bdf8');
  }

  const blockMap = new Map<string, { baseX: number; baseY: number; entities: DwgEntity[] }>();
  const blockEntries = db.tables?.BLOCK_RECORD?.entries || [];
  for (const b of blockEntries) {
    if (b.name && Array.isArray(b.entities)) {
      blockMap.set(b.name, {
        baseX: b.basePoint?.x || 0,
        baseY: b.basePoint?.y || 0,
        entities: b.entities,
      });
    }
  }

  const entities: DxfEntity[] = [];
  const layerMap = new Map<string, DxfLayer>();
  const entityCounts: Record<string, number> = {};
  let idCounter = 1;

  const pushEnt = (ent: DxfEntity) => {
    entities.push(ent);
    entityCounts[ent.type] = (entityCounts[ent.type] || 0) + 1;
    const existing = layerMap.get(ent.layer);
    if (existing) {
      existing.entityCount += 1;
    } else {
      layerMap.set(ent.layer, {
        name: ent.layer,
        color: ent.color,
        visible: true,
        locked: false,
        entityCount: 1,
      });
    }
  };

  const MAX_ENTITIES = 60000;

  const processEntities = (list: DwgEntity[], m: Matrix2D, depth: number, inheritedLayer?: string) => {
    if (!Array.isArray(list) || depth > 5 || entities.length > MAX_ENTITIES) return;

    for (const raw of list) {
      if (entities.length > MAX_ENTITIES) break;
      if (!raw || typeof raw !== 'object') continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const e = raw as any;
      const type = String(e.type || '').toUpperCase();
      const rawLayer = typeof e.layer === 'string' && e.layer ? e.layer : '0';
      const layer = rawLayer === '0' && inheritedLayer ? inheritedLayer : rawLayer;
      const layerCol = layerColors.get(layer) || '#38bdf8';
      const color = resolveColor(e.colorIndex, layerCol);

      if (type === 'LINE') {
        if (e.startPoint && e.endPoint) {
          const p1 = applyPoint(e.startPoint.x || 0, e.startPoint.y || 0, m);
          const p2 = applyPoint(e.endPoint.x || 0, e.endPoint.y || 0, m);
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'LINE',
            layer,
            color,
            x1: p1.x,
            y1: p1.y,
            x2: p2.x,
            y2: p2.y,
          });
        }
      } else if (type === 'CIRCLE') {
        if (e.center && Number.isFinite(e.radius)) {
          const c = applyPoint(e.center.x || 0, e.center.y || 0, m);
          const scale = (Math.abs(m.sx) + Math.abs(m.sy)) / 2;
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'CIRCLE',
            layer,
            color,
            cx: c.x,
            cy: c.y,
            radius: Math.abs(e.radius) * scale,
          });
        }
      } else if (type === 'ARC') {
        if (e.center && Number.isFinite(e.radius)) {
          const c = applyPoint(e.center.x || 0, e.center.y || 0, m);
          const scale = (Math.abs(m.sx) + Math.abs(m.sy)) / 2;
          const rotDeg = (m.rotRad * 180) / Math.PI;
          const sDeg = ((e.startAngle || 0) * 180) / Math.PI + rotDeg;
          const eDeg = ((e.endAngle || 0) * 180) / Math.PI + rotDeg;
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'ARC',
            layer,
            color,
            cx: c.x,
            cy: c.y,
            radius: Math.abs(e.radius) * scale,
            startAngle: sDeg,
            endAngle: eDeg,
          });
        }
      } else if (type === 'LWPOLYLINE' || type === 'POLYLINE2D' || type === 'POLYLINE3D' || type === 'POLYLINE') {
        const verts = Array.isArray(e.vertices) ? e.vertices : [];
        if (verts.length >= 2) {
          const closed = Boolean((e.flag || 0) & 1) || Boolean(e.closed);
          const pts: Array<{ x: number; y: number }> = [];
          for (let k = 0; k < verts.length; k++) {
            const v = verts[k];
            const vx = v?.x ?? v?.point?.x ?? 0;
            const vy = v?.y ?? v?.point?.y ?? 0;
            const p1 = applyPoint(vx, vy, m);
            if (k === 0) pts.push(p1);
            const nextIdx = k + 1 < verts.length ? k + 1 : closed ? 0 : -1;
            if (nextIdx !== -1) {
              const nv = verts[nextIdx];
              const p2 = applyPoint(nv?.x ?? nv?.point?.x ?? 0, nv?.y ?? nv?.point?.y ?? 0, m);
              const bulge = typeof v?.bulge === 'number' ? v.bulge : 0;
              if (Math.abs(bulge) > 1e-4) {
                pts.push(...expandBulgeSegment(p1, p2, bulge));
              } else if (nextIdx !== 0) {
                pts.push(p2);
              }
            }
          }
          if (pts.length >= 2) {
            pushEnt({
              id: `dwg-${idCounter++}`,
              type: 'LWPOLYLINE',
              layer,
              color,
              points: pts,
              closed,
            });
          }
        }
      } else if (type === 'ELLIPSE') {
        const cx = e.center?.x || 0;
        const cy = e.center?.y || 0;
        const mx = e.majorAxisEndPoint?.x ?? 10;
        const my = e.majorAxisEndPoint?.y ?? 0;
        const ratio = Math.max(0.05, Math.abs(e.axisRatio ?? 0.5));
        const startP = e.startAngle ?? 0;
        const endP = e.endAngle ?? Math.PI * 2;
        const majLen = Math.hypot(mx, my);
        const majAng = Math.atan2(my, mx);
        const pts: Array<{ x: number; y: number }> = [];
        const steps = 32;
        for (let s = 0; s <= steps; s++) {
          const t = startP + ((endP - startP) * s) / steps;
          const lx = majLen * Math.cos(t);
          const ly = majLen * ratio * Math.sin(t);
          const wx = cx + lx * Math.cos(majAng) - ly * Math.sin(majAng);
          const wy = cy + lx * Math.sin(majAng) + ly * Math.cos(majAng);
          pts.push(applyPoint(wx, wy, m));
        }
        pushEnt({
          id: `dwg-${idCounter++}`,
          type: 'LWPOLYLINE',
          layer,
          color,
          points: pts,
          closed: Math.abs(endP - startP) >= Math.PI * 1.99,
        });
      } else if (type === 'SPLINE') {
        const rawPts = (Array.isArray(e.fitPoints) && e.fitPoints.length >= 2 ? e.fitPoints : e.controlPoints) || [];
        if (rawPts.length >= 2) {
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'LWPOLYLINE',
            layer,
            color,
            points: rawPts.map((pt: { x?: number; y?: number }) => applyPoint(pt.x || 0, pt.y || 0, m)),
            closed: Boolean((e.flag || 0) & 1),
          });
        }
      } else if (type === 'SOLID' || type === '3DFACE' || type === 'TRACE') {
        const corners = [e.corner1, e.corner2, e.corner3, e.corner4].filter(Boolean);
        if (corners.length >= 3) {
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'LWPOLYLINE',
            layer,
            color,
            points: corners.map((pt: { x?: number; y?: number }) => applyPoint(pt.x || 0, pt.y || 0, m)),
            closed: true,
          });
        }
      } else if (type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB' || type === 'ATTDEF') {
        const pos = e.insertionPoint || e.startPoint || e.endPoint;
        const txt = cleanCadText(String(e.text || ''));
        if (pos && txt) {
          const p = applyPoint(pos.x || 0, pos.y || 0, m);
          const scale = (Math.abs(m.sx) + Math.abs(m.sy)) / 2;
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'TEXT',
            layer,
            color,
            x1: p.x,
            y1: p.y,
            text: txt,
            height: Math.abs((e.textHeight || 2.5) * scale),
          });
        }
      } else if (type === 'POINT') {
        const pos = e.position || e.point;
        if (pos) {
          const p = applyPoint(pos.x || 0, pos.y || 0, m);
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'POINT',
            layer,
            color,
            cx: p.x,
            cy: p.y,
          });
        }
      } else if (type === 'LEADER') {
        const verts = Array.isArray(e.vertices) ? e.vertices : [];
        if (verts.length >= 2) {
          pushEnt({
            id: `dwg-${idCounter++}`,
            type: 'LWPOLYLINE',
            layer,
            color,
            points: verts.map((pt: { x?: number; y?: number }) => applyPoint(pt.x || 0, pt.y || 0, m)),
            closed: false,
          });
        }
      } else if (type === 'INSERT' && typeof e.name === 'string') {
        const blk = blockMap.get(e.name);
        if (blk && blk.entities.length > 0) {
          const ix = e.insertionPoint?.x || 0;
          const iy = e.insertionPoint?.y || 0;
          const sx = Number.isFinite(e.xScale) && e.xScale !== 0 ? e.xScale : 1;
          const sy = Number.isFinite(e.yScale) && e.yScale !== 0 ? e.yScale : 1;
          const rotRad = typeof e.rotation === 'number' ? e.rotation : 0;
          const bx = blk.baseX * sx;
          const by = blk.baseY * sy;
          const c = Math.cos(rotRad);
          const s = Math.sin(rotRad);
          const childM: Matrix2D = {
            tx: ix - (bx * c - by * s),
            ty: iy - (bx * s + by * c),
            sx,
            sy,
            rotRad,
          };
          processEntities(blk.entities, composeMatrix(m, childM), depth + 1, layer);
        }
        if (Array.isArray(e.attribs) && e.attribs.length > 0) {
          processEntities(e.attribs, m, depth + 1, layer);
        }
      } else if (type === 'DIMENSION' && typeof e.name === 'string') {
        const blk = blockMap.get(e.name);
        if (blk && blk.entities.length > 0) {
          processEntities(blk.entities, m, depth + 1, layer);
        }
      }
    }
  };

  processEntities(db.entities || [], { tx: 0, ty: 0, sx: 1, sy: 1, rotRad: 0 }, 0);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const e of entities) {
    if (e.type === 'LINE') {
      expand(e.x1!, e.y1!);
      expand(e.x2!, e.y2!);
    } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
      const r = e.radius || 0;
      expand(e.cx! - r, e.cy! - r);
      expand(e.cx! + r, e.cy! + r);
    } else if (e.type === 'LWPOLYLINE' && e.points) {
      for (const pt of e.points) expand(pt.x, pt.y);
    } else if (e.type === 'TEXT') {
      expand(e.x1!, e.y1!);
    } else if (e.type === 'POINT') {
      expand(e.cx!, e.cy!);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  const insunitsCode = db.header?.INSUNITS;
  const lunitsCode = db.header?.LUNITS;
  const drawingUnit = insunitsToDrawingUnit(insunitsCode, lunitsCode);
  const layouts = (db.objects?.LAYOUT || [])
    .map((l) => l.layoutName)
    .filter((n): n is string => typeof n === 'string' && n.length > 0);

  return {
    entities,
    layers: Array.from(layerMap.values()),
    bounds: { minX, minY, maxX, maxY },
    entityCounts,
    units: drawingUnit === 'raw' ? 'mm' : drawingUnit,
    drawingUnit,
    insunitsCode,
    lunitsCode,
    layouts: layouts.length > 0 ? layouts : ['Model', 'Layout1'],
    acadVersion: db.header?.ACADVER,
  };
}

/**
 * Parses a real binary AutoCAD .DWG file offline via WebAssembly LibreDWG.
 */
export async function parseDwgBuffer(arrayBuffer: ArrayBuffer): Promise<ParsedDxf> {
  const libredwg = await getLibreDwg();
  const copy = arrayBuffer.slice(0);
  const dwgPtr = libredwg.dwg_read_data(copy, Dwg_File_Type.DWG);
  if (dwgPtr === undefined || dwgPtr === 0) {
    throw new Error('DWG file could not be decoded by LibreDWG. File may be encrypted or corrupted.');
  }
  try {
    const db = libredwg.convert(dwgPtr);
    return dwgDbToParsedDxf(db);
  } finally {
    libredwg.dwg_free(dwgPtr);
  }
}

/**
 * Converts a real binary .DWG ArrayBuffer directly into an ASCII .DXF string offline.
 */
export async function convertDwgToDxf(arrayBuffer: ArrayBuffer): Promise<string | null> {
  const libredwg = await getLibreDwg();
  const bytes = libredwg.dwg_write_dxf(arrayBuffer.slice(0));
  if (!bytes) return null;
  return new TextDecoder('utf-8').decode(bytes);
}
