import { DocumentItem } from '../types';
import { SAMPLE_FLANGE_DXF, SAMPLE_VILLA_DXF } from './dxfParser';

const SAMPLE_SVG_BLUEPRINT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500">
  <rect width="800" height="500" fill="#071120"/>
  <g stroke="#1e3a5f" stroke-width="1">
    <line x1="0" y1="100" x2="800" y2="100"/>
    <line x1="0" y1="200" x2="800" y2="200"/>
    <line x1="0" y1="300" x2="800" y2="300"/>
    <line x1="0" y1="400" x2="800" y2="400"/>
    <line x1="100" y1="0" x2="100" y2="500"/>
    <line x1="200" y1="0" x2="200" y2="500"/>
    <line x1="300" y1="0" x2="300" y2="500"/>
    <line x1="400" y1="0" x2="400" y2="500"/>
    <line x1="500" y1="0" x2="500" y2="500"/>
    <line x1="600" y1="0" x2="600" y2="500"/>
    <line x1="700" y1="0" x2="700" y2="500"/>
  </g>
  <rect x="80" y="70" width="640" height="360" fill="none" stroke="#38bdf8" stroke-width="3"/>
  <line x1="380" y1="70" x2="380" y2="430" stroke="#38bdf8" stroke-width="2.5"/>
  <line x1="380" y1="250" x2="720" y2="250" stroke="#38bdf8" stroke-width="2.5"/>
  <circle cx="230" cy="250" r="70" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="8 4"/>
  <text x="175" y="255" fill="#f8fafc" font-family="monospace" font-size="18">SITE ZONE A</text>
  <text x="480" y="165" fill="#38bdf8" font-family="monospace" font-size="16">OFFICE WING</text>
  <text x="485" y="345" fill="#38bdf8" font-family="monospace" font-size="16">CAD LAB</text>
  <text x="90" y="462" fill="#94a3b8" font-family="monospace" font-size="13">SN CAD READER PRO · SVG SCHEMATIC · SCALE 1:100</text>
</svg>`;

export function getInitialDocuments(): DocumentItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'sample-villa-dxf',
      name: 'Villa_Ground_Floor_Plan.dxf',
      extension: 'dxf',
      category: 'cad2d',
      size: SAMPLE_VILLA_DXF.length,
      lastOpened: now,
      modifiedAt: now,
      favorite: true,
      pinned: true,
      shortcutName: 'Villa Floor Plan',
      collection: 'Architecture',
      isSample: true,
      supportStatus: 'full',
      textContent: SAMPLE_VILLA_DXF,
      dimensions: '12000 × 8500 mm',
    },
    {
      id: 'sample-flange-dxf',
      name: 'Mechanical_Bolt_Flange_M20.dxf',
      extension: 'dxf',
      category: 'cad2d',
      size: SAMPLE_FLANGE_DXF.length,
      lastOpened: now,
      modifiedAt: now,
      favorite: true,
      pinned: false,
      collection: 'Mechanical',
      isSample: true,
      supportStatus: 'full',
      textContent: SAMPLE_FLANGE_DXF,
      dimensions: 'Ø240 mm · PCD 180 mm',
    },
    {
      id: 'sample-svg-schematic',
      name: 'Site_Zone_Layout.svg',
      extension: 'svg',
      category: 'cad2d',
      size: SAMPLE_SVG_BLUEPRINT.length,
      lastOpened: now,
      modifiedAt: now,
      favorite: false,
      pinned: false,
      collection: 'Architecture',
      isSample: true,
      supportStatus: 'full',
      textContent: SAMPLE_SVG_BLUEPRINT,
      dimensions: '800 × 500 px',
    },
    {
      id: 'sample-3d-gearbox',
      name: 'Industrial_Gearbox_Assembly.stl',
      extension: 'stl',
      category: 'cad3d',
      size: 245760,
      lastOpened: now,
      modifiedAt: now,
      favorite: true,
      pinned: true,
      shortcutName: 'Gearbox 3D',
      collection: 'Mechanical',
      isSample: true,
      supportStatus: 'full',
      sample3DType: 'gearbox',
      dimensions: '3D Multi-Part Assembly',
    },
    {
      id: 'sample-3d-villa',
      name: 'Modern_Villa_Exterior.glb',
      extension: 'glb',
      category: 'cad3d',
      size: 1843200,
      lastOpened: now,
      modifiedAt: now,
      favorite: false,
      pinned: false,
      collection: 'Architecture',
      isSample: true,
      supportStatus: 'full',
      sample3DType: 'villa',
      dimensions: '3D Architectural Massing',
    },
    {
      id: 'sample-3d-flange',
      name: 'Bolted_Pipe_Flange_3D.obj',
      extension: 'obj',
      category: 'cad3d',
      size: 112400,
      lastOpened: now,
      modifiedAt: now,
      favorite: false,
      pinned: false,
      collection: 'Mechanical',
      isSample: true,
      supportStatus: 'full',
      sample3DType: 'flange',
      dimensions: '3D Machined Part',
    },
    {
      id: 'sample-spec-txt',
      name: 'Engineering_Notes_Spec.txt',
      extension: 'txt',
      category: 'office',
      size: 1024,
      lastOpened: now,
      modifiedAt: now,
      favorite: false,
      pinned: false,
      collection: 'Docs',
      isSample: true,
      supportStatus: 'full',
      textContent: `SN CAD Reader Pro – Ultimate Edition
Project Specification Sheet

1. Supported Offline Engines
- 2D CAD: Native ASCII DXF parser (LINE, CIRCLE, ARC, LWPOLYLINE, TEXT, MTEXT, POINT) and SVG vector viewer.
- 3D CAD: Real Three.js / WebGL engine with STLLoader, OBJLoader, PLYLoader, and GLTFLoader.
- PDF & Images: Native browser PDF renderer with annotation overlay + hardware-accelerated image viewer.
- Conversion: Real client-side DXF to SVG/PNG/JPEG, CAD Canvas to PNG/JPEG, Image to PNG/JPEG/WEBP.

2. Measurement & Snapping
- 20 engineering measurement tools including Area, Perimeter, Lateral Surface Area (Perimeter × Height), Slope, Angle, Radius, Diameter, and 3D bounding box dimensions.
- Object snapping: Endpoint, Midpoint, Center, and Nearest point.

3. Native Android Notes
- Package ID: com.sn.cadreaderpro
- Proprietary binary formats (DWG, SLDPRT, CATPART, STEP, IGES) require licensed native SDKs (ODA Drawings SDK, Open CASCADE Technology) for full native rendering.
`,
    },
  ];
}
