import { DxfEntity, DxfLayer, ParsedDxf, insunitsToDrawingUnit } from '../types';

const ACI_COLORS: Record<number, string> = {
  1: '#ef4444', // Red
  2: '#facc15', // Yellow
  3: '#22c55e', // Green
  4: '#06b6d4', // Cyan
  5: '#3b82f6', // Blue
  6: '#d946ef', // Magenta
  7: '#e2e8f0', // White/Light
  8: '#94a3b8', // Gray
  9: '#cbd5e1', // Light Gray
  30: '#f97316', // Orange
  40: '#f59e0b', // Amber
  140: '#38bdf8', // Sky
  150: '#60a5fa',
};

function getAciColor(code: number | undefined, fallback = '#38bdf8'): string {
  if (code === undefined) return fallback;
  return ACI_COLORS[Math.abs(code)] || fallback;
}

function getLayerFallbackColor(layer: string): string {
  const upper = layer.toUpperCase();
  if (upper.includes('DIM')) return '#f59e0b';
  if (upper.includes('GRID')) return '#475569';
  if (upper.includes('WALL')) return '#e2e8f0';
  if (upper.includes('FURN') || upper.includes('DOOR')) return '#22d3ee';
  if (upper.includes('TEXT') || upper.includes('ANNO')) return '#a78bfa';
  return '#38bdf8';
}

function parseSingleEntity(
  entityType: string,
  props: Array<{ code: number; value: string }>,
  idPrefix: string
): DxfEntity | null {
  const getVal = (code: number) => props.find((pr) => pr.code === code)?.value;
  const getNum = (code: number, def = 0) => {
    const v = getVal(code);
    const n = v !== undefined ? parseFloat(v) : def;
    return Number.isFinite(n) ? n : def;
  };

  const layer = getVal(8) || '0';
  const colorCode = getVal(62) ? parseInt(getVal(62)!, 10) : undefined;
  const color = getAciColor(colorCode, getLayerFallbackColor(layer));

  if (entityType === 'LINE' || entityType === 'XLINE' || entityType === 'RAY') {
    return {
      id: idPrefix,
      type: 'LINE',
      layer,
      color,
      x1: getNum(10),
      y1: getNum(20),
      x2: getNum(11),
      y2: getNum(21),
    };
  }

  if (entityType === 'CIRCLE') {
    return {
      id: idPrefix,
      type: 'CIRCLE',
      layer,
      color,
      cx: getNum(10),
      cy: getNum(20),
      radius: Math.abs(getNum(40, 10)),
    };
  }

  if (entityType === 'ARC') {
    return {
      id: idPrefix,
      type: 'ARC',
      layer,
      color,
      cx: getNum(10),
      cy: getNum(20),
      radius: Math.abs(getNum(40, 10)),
      startAngle: getNum(50, 0),
      endAngle: getNum(51, 90),
    };
  }

  if (entityType === 'ELLIPSE') {
    const cx = getNum(10);
    const cy = getNum(20);
    const mx = getNum(11, 10);
    const my = getNum(21, 0);
    const ratio = Math.max(0.05, Math.abs(getNum(40, 0.5)));
    const startP = getNum(41, 0);
    const endP = getNum(42, Math.PI * 2);
    const majLen = Math.hypot(mx, my);
    const majAng = Math.atan2(my, mx);
    const pts: Array<{ x: number; y: number }> = [];
    const steps = 36;
    for (let s = 0; s <= steps; s++) {
      const t = startP + ((endP - startP) * s) / steps;
      const lx = majLen * Math.cos(t);
      const ly = majLen * ratio * Math.sin(t);
      pts.push({
        x: cx + lx * Math.cos(majAng) - ly * Math.sin(majAng),
        y: cy + lx * Math.sin(majAng) + ly * Math.cos(majAng),
      });
    }
    return {
      id: idPrefix,
      type: 'LWPOLYLINE',
      layer,
      color,
      points: pts,
      closed: Math.abs(endP - startP) >= Math.PI * 1.99,
    };
  }

  if (entityType === 'LWPOLYLINE' || entityType === 'SPLINE' || entityType === 'LEADER') {
    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k < props.length; k++) {
      if (props[k].code === 10 || props[k].code === 11) {
        const x = parseFloat(props[k].value);
        const yCode = props[k].code === 10 ? 20 : 21;
        // Find nearest following yCode
        let yVal: number | null = null;
        for (let m = k + 1; m < Math.min(props.length, k + 5); m++) {
          if (props[m].code === yCode) {
            yVal = parseFloat(props[m].value);
            break;
          }
        }
        if (Number.isFinite(x) && yVal !== null && Number.isFinite(yVal)) {
          pts.push({ x, y: yVal });
        }
      }
    }
    const flag = parseInt(getVal(70) || '0', 10);
    if (pts.length >= 2) {
      return {
        id: idPrefix,
        type: 'LWPOLYLINE',
        layer,
        color,
        points: pts,
        closed: entityType === 'LWPOLYLINE' && (flag & 1) === 1,
      };
    }
  }

  if (entityType === 'SOLID' || entityType === '3DFACE') {
    const pts: Array<{ x: number; y: number }> = [
      { x: getNum(10), y: getNum(20) },
      { x: getNum(11), y: getNum(21) },
      { x: getNum(12), y: getNum(22) },
    ];
    if (getVal(13) !== undefined && getVal(23) !== undefined) {
      pts.push({ x: getNum(13), y: getNum(23) });
    }
    return {
      id: idPrefix,
      type: 'LWPOLYLINE',
      layer,
      color,
      points: pts,
      closed: true,
    };
  }

  if (entityType === 'TEXT' || entityType === 'MTEXT' || entityType === 'ATTRIB' || entityType === 'ATTDEF') {
    const rawText = props
      .filter((p) => p.code === 1 || p.code === 3)
      .map((p) => p.value)
      .join('');
    const cleaned = rawText
      .replace(/\\P/g, ' ')
      .replace(/\{\\[^;]+;/g, '')
      .replace(/[{}]/g, '')
      .trim();
    if (!cleaned) return null;
    return {
      id: idPrefix,
      type: 'TEXT',
      layer,
      color,
      x1: getNum(10),
      y1: getNum(20),
      text: cleaned,
      height: Math.abs(getNum(40, 2.5)),
    };
  }

  if (entityType === 'POINT') {
    return {
      id: idPrefix,
      type: 'POINT',
      layer,
      color,
      cx: getNum(10),
      cy: getNum(20),
    };
  }

  return null;
}

function transformEntity(
  e: DxfEntity,
  dx: number,
  dy: number,
  sx: number,
  sy: number,
  rotDeg: number,
  newId: string,
  overrideLayer?: string
): DxfEntity {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tx = (x: number, y: number) => {
    const rx = x * sx;
    const ry = y * sy;
    return {
      x: dx + rx * cos - ry * sin,
      y: dy + rx * sin + ry * cos,
    };
  };

  const layer = e.layer === '0' && overrideLayer ? overrideLayer : e.layer;

  if (e.type === 'LINE') {
    const p1 = tx(e.x1!, e.y1!);
    const p2 = tx(e.x2!, e.y2!);
    return { ...e, id: newId, layer, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  }
  if (e.type === 'CIRCLE' || e.type === 'ARC') {
    const c = tx(e.cx!, e.cy!);
    const scaleAvg = (Math.abs(sx) + Math.abs(sy)) / 2;
    return {
      ...e,
      id: newId,
      layer,
      cx: c.x,
      cy: c.y,
      radius: (e.radius || 0) * scaleAvg,
      startAngle: e.startAngle !== undefined ? e.startAngle + rotDeg : undefined,
      endAngle: e.endAngle !== undefined ? e.endAngle + rotDeg : undefined,
    };
  }
  if (e.type === 'LWPOLYLINE' && e.points) {
    return {
      ...e,
      id: newId,
      layer,
      points: e.points.map((pt) => tx(pt.x, pt.y)),
    };
  }
  if (e.type === 'TEXT') {
    const p = tx(e.x1!, e.y1!);
    return { ...e, id: newId, layer, x1: p.x, y1: p.y };
  }
  if (e.type === 'POINT') {
    const c = tx(e.cx!, e.cy!);
    return { ...e, id: newId, layer, cx: c.x, cy: c.y };
  }
  return { ...e, id: newId, layer };
}

/**
 * Genuine ASCII DXF parser supporting LINE, CIRCLE, ARC, ELLIPSE, LWPOLYLINE,
 * legacy POLYLINE+VERTEX, SPLINE, SOLID, 3DFACE, TEXT, MTEXT, POINT, and BLOCKS/INSERT.
 */
export function parseDxf(dxfText: string): ParsedDxf {
  if (dxfText.startsWith('AutoCAD Binary DXF')) {
    return {
      entities: [],
      layers: [],
      bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      entityCounts: {},
      units: 'mm',
      drawingUnit: 'raw',
      isBinary: true,
    };
  }

  const rawLines = dxfText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<{ code: number; value: string }> = [];

  for (let i = 0; i < rawLines.length - 1; i += 2) {
    const codeStr = rawLines[i].trim();
    if (!codeStr) {
      i -= 1;
      continue;
    }
    const code = parseInt(codeStr, 10);
    const value = rawLines[i + 1].trim();
    if (!Number.isNaN(code)) {
      pairs.push({ code, value });
    }
  }

  let insunitsCode: number | undefined;
  let lunitsCode: number | undefined;
  for (let idx = 0; idx < pairs.length - 1; idx++) {
    if (pairs[idx].code === 9 && pairs[idx].value === '$INSUNITS') {
      const v = parseInt(pairs[idx + 1].value, 10);
      if (Number.isFinite(v)) insunitsCode = v;
    } else if (pairs[idx].code === 9 && pairs[idx].value === '$LUNITS') {
      const v = parseInt(pairs[idx + 1].value, 10);
      if (Number.isFinite(v)) lunitsCode = v;
    }
  }

  const blocks = new Map<string, DxfEntity[]>();
  const entities: DxfEntity[] = [];
  const layerMap = new Map<string, DxfLayer>();
  const entityCounts: Record<string, number> = {};

  let section: 'NONE' | 'BLOCKS' | 'ENTITIES' = 'NONE';
  let currentBlockName: string | null = null;
  let currentBlockEntities: DxfEntity[] = [];
  let i = 0;
  let idCounter = 1;

  const pushEntity = (ent: DxfEntity) => {
    entities.push(ent);
    entityCounts[ent.type] = (entityCounts[ent.type] || 0) + 1;
    const existingLayer = layerMap.get(ent.layer);
    if (existingLayer) {
      existingLayer.entityCount += 1;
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

  while (i < pairs.length) {
    const p = pairs[i];

    if (p.code === 0 && p.value.toUpperCase() === 'SECTION') {
      const next = pairs[i + 1];
      if (next && next.code === 2) {
        const secName = next.value.toUpperCase();
        if (secName === 'BLOCKS') section = 'BLOCKS';
        else if (secName === 'ENTITIES') section = 'ENTITIES';
        else section = 'NONE';
        i += 2;
        continue;
      }
    }

    if (p.code === 0 && p.value.toUpperCase() === 'ENDSEC') {
      section = 'NONE';
      currentBlockName = null;
      i++;
      continue;
    }

    if ((section === 'BLOCKS' || section === 'ENTITIES') && p.code === 0) {
      const entityType = p.value.toUpperCase();
      const props: Array<{ code: number; value: string }> = [];
      i++;
      while (i < pairs.length && pairs[i].code !== 0) {
        props.push(pairs[i]);
        i++;
      }

      if (section === 'BLOCKS') {
        if (entityType === 'BLOCK') {
          currentBlockName = props.find((pr) => pr.code === 2)?.value || null;
          currentBlockEntities = [];
          continue;
        }
        if (entityType === 'ENDBLK') {
          if (currentBlockName) {
            blocks.set(currentBlockName, currentBlockEntities);
          }
          currentBlockName = null;
          currentBlockEntities = [];
          continue;
        }
      }

      // Handle legacy POLYLINE -> VERTEX* -> SEQEND
      if (entityType === 'POLYLINE') {
        const layer = props.find((pr) => pr.code === 8)?.value || '0';
        const colorCode = props.find((pr) => pr.code === 62)?.value;
        const color = getAciColor(colorCode ? parseInt(colorCode, 10) : undefined, getLayerFallbackColor(layer));
        const flag = parseInt(props.find((pr) => pr.code === 70)?.value || '0', 10);
        const pts: Array<{ x: number; y: number }> = [];

        while (i < pairs.length) {
          if (pairs[i].code === 0) {
            const subType = pairs[i].value.toUpperCase();
            i++;
            const subProps: Array<{ code: number; value: string }> = [];
            while (i < pairs.length && pairs[i].code !== 0) {
              subProps.push(pairs[i]);
              i++;
            }
            if (subType === 'VERTEX') {
              const vx = parseFloat(subProps.find((sp) => sp.code === 10)?.value || 'NaN');
              const vy = parseFloat(subProps.find((sp) => sp.code === 20)?.value || 'NaN');
              if (Number.isFinite(vx) && Number.isFinite(vy)) {
                pts.push({ x: vx, y: vy });
              }
            } else if (subType === 'SEQEND') {
              break;
            }
          } else {
            i++;
          }
        }

        if (pts.length >= 2) {
          const polyEnt: DxfEntity = {
            id: `ent-${idCounter++}`,
            type: 'LWPOLYLINE',
            layer,
            color,
            points: pts,
            closed: (flag & 1) === 1,
          };
          if (section === 'BLOCKS' && currentBlockName) currentBlockEntities.push(polyEnt);
          else if (section === 'ENTITIES') pushEntity(polyEnt);
        }
        continue;
      }

      // Handle INSERT (expand block geometry)
      if (entityType === 'INSERT' && section === 'ENTITIES') {
        const blockName = props.find((pr) => pr.code === 2)?.value;
        const blkEnts = blockName ? blocks.get(blockName) : undefined;
        if (blkEnts && blkEnts.length > 0) {
          const dx = parseFloat(props.find((pr) => pr.code === 10)?.value || '0') || 0;
          const dy = parseFloat(props.find((pr) => pr.code === 20)?.value || '0') || 0;
          const sx = parseFloat(props.find((pr) => pr.code === 41)?.value || '1') || 1;
          const sy = parseFloat(props.find((pr) => pr.code === 42)?.value || '1') || 1;
          const rot = parseFloat(props.find((pr) => pr.code === 50)?.value || '0') || 0;
          const insLayer = props.find((pr) => pr.code === 8)?.value;
          for (const be of blkEnts) {
            pushEntity(transformEntity(be, dx, dy, sx, sy, rot, `ent-${idCounter++}`, insLayer));
          }
        }
        continue;
      }

      const ent = parseSingleEntity(entityType, props, `ent-${idCounter++}`);
      if (ent) {
        if (section === 'BLOCKS' && currentBlockName) {
          currentBlockEntities.push(ent);
        } else if (section === 'ENTITIES') {
          pushEntity(ent);
        }
      }
      continue;
    }

    i++;
  }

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

  const drawingUnit = insunitsCode !== undefined || lunitsCode !== undefined
    ? insunitsToDrawingUnit(insunitsCode, lunitsCode)
    : 'mm';

  return {
    entities,
    layers: Array.from(layerMap.values()),
    bounds: { minX, minY, maxX, maxY },
    entityCounts,
    units: drawingUnit === 'raw' ? 'mm' : drawingUnit,
    drawingUnit,
    insunitsCode,
    lunitsCode,
    layouts: ['Model', 'Layout1'],
  };
}

/**
 * Converts a parsed DXF structure into a real downloadable SVG string.
 */
export function dxfToSvg(parsed: ParsedDxf): string {
  const { minX, minY, maxX, maxY } = parsed.bounds;
  const pad = Math.max(maxX - minX, maxY - minY) * 0.08 || 10;
  const vx = minX - pad;
  const vy = -(maxY + pad);
  const vw = maxX - minX + pad * 2;
  const vh = maxY - minY + pad * 2;

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}" width="1200" height="800" style="background:#050a14">`,
  ];

  for (const e of parsed.entities) {
    if (e.type === 'LINE') {
      lines.push(
        `  <line x1="${e.x1}" y1="${-e.y1!}" x2="${e.x2}" y2="${-e.y2!}" stroke="${e.color}" stroke-width="${Math.max(0.3, vw * 0.002).toFixed(2)}" />`
      );
    } else if (e.type === 'CIRCLE') {
      lines.push(
        `  <circle cx="${e.cx}" cy="${-e.cy!}" r="${e.radius}" fill="none" stroke="${e.color}" stroke-width="${Math.max(0.3, vw * 0.002).toFixed(2)}" />`
      );
    } else if (e.type === 'LWPOLYLINE' && e.points) {
      const pts = e.points.map((p) => `${p.x},${-p.y}`).join(' ');
      lines.push(
        `  <${e.closed ? 'polygon' : 'polyline'} points="${pts}" fill="none" stroke="${e.color}" stroke-width="${Math.max(0.3, vw * 0.002).toFixed(2)}" />`
      );
    } else if (e.type === 'TEXT') {
      const safe = (e.text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      lines.push(
        `  <text x="${e.x1}" y="${-e.y1!}" fill="${e.color}" font-family="monospace" font-size="${e.height || 3}">${safe}</text>`
      );
    }
  }

  lines.push('</svg>');
  return lines.join('\n');
}

export const SAMPLE_VILLA_DXF = `0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
WALLS
62
7
70
1
10
0
20
0
10
12000
20
0
10
12000
20
8500
10
0
20
8500
0
LWPOLYLINE
8
WALLS
62
7
70
1
10
250
20
250
10
11750
20
250
10
11750
20
8250
10
250
20
8250
0
LINE
8
WALLS
62
7
10
5600
20
250
11
5600
21
8250
0
LINE
8
WALLS
62
7
10
5600
20
4400
11
11750
21
4400
0
LINE
8
WALLS
62
7
10
250
20
5200
11
3400
21
5200
0
LINE
8
DOORS
62
4
10
5600
20
1800
11
4700
21
1800
0
ARC
8
DOORS
62
4
10
5600
20
1800
40
900
50
90
51
180
0
LINE
8
DOORS
62
4
10
7600
20
4400
11
7600
21
3500
0
ARC
8
DOORS
62
4
10
7600
20
4400
40
900
50
270
51
360
0
CIRCLE
8
FURNITURE
62
5
10
2800
20
2600
40
750
0
LWPOLYLINE
8
FURNITURE
62
5
70
1
10
6800
20
5600
10
9400
20
5600
10
9400
20
7400
10
6800
20
7400
0
LWPOLYLINE
8
DIMENSIONS
62
40
70
0
10
0
20
-700
10
12000
20
-700
0
LINE
8
DIMENSIONS
62
40
10
0
20
-200
11
0
21
-950
0
LINE
8
DIMENSIONS
62
40
10
12000
20
-200
11
12000
21
-950
0
TEXT
8
DIMENSIONS
62
40
10
5300
20
-550
40
340
1
12000 mm
0
LINE
8
DIMENSIONS
62
40
10
-700
20
0
11
-700
21
8500
0
LINE
8
DIMENSIONS
62
40
10
-200
20
0
11
-950
21
0
0
LINE
8
DIMENSIONS
62
40
10
-200
20
8500
11
-950
21
8500
0
TEXT
8
DIMENSIONS
62
40
10
-2400
20
4150
40
340
1
8500 mm
0
TEXT
8
ANNOTATIONS
62
6
10
1400
20
3700
40
360
1
LIVING ROOM
0
TEXT
8
ANNOTATIONS
62
6
10
1100
20
6800
40
340
1
KITCHEN
0
TEXT
8
ANNOTATIONS
62
6
10
7200
20
6400
40
360
1
MASTER BED
0
TEXT
8
ANNOTATIONS
62
6
10
7400
20
2200
40
340
1
STUDIO / OFFICE
0
ENDSEC
0
EOF`;

export const SAMPLE_FLANGE_DXF = `0
SECTION
2
ENTITIES
0
CIRCLE
8
OUTLINE
62
7
10
0
20
0
40
120
0
CIRCLE
8
OUTLINE
62
7
10
0
20
0
40
55
0
CIRCLE
8
CENTERLINE
62
1
10
0
20
0
40
90
0
CIRCLE
8
HOLES
62
4
10
90
20
0
40
12
0
CIRCLE
8
HOLES
62
4
10
45
20
77.94
40
12
0
CIRCLE
8
HOLES
62
4
10
-45
20
77.94
40
12
0
CIRCLE
8
HOLES
62
4
10
-90
20
0
40
12
0
CIRCLE
8
HOLES
62
4
10
-45
20
-77.94
40
12
0
CIRCLE
8
HOLES
62
4
10
45
20
-77.94
40
12
0
LINE
8
CENTERLINE
62
1
10
-140
20
0
11
140
21
0
0
LINE
8
CENTERLINE
62
1
10
0
20
-140
11
0
21
140
0
TEXT
8
DIMENSIONS
62
40
10
-42
20
-158
40
12
1
PCD 180 mm
0
TEXT
8
ANNOTATIONS
62
6
10
-58
20
142
40
12
1
6x M20 BOLT FLANGE
0
ENDSEC
0
EOF`;
