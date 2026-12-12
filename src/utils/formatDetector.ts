import { FileCategory, SupportStatus } from '../types';

export interface FormatInfo {
  extension: string;
  category: FileCategory;
  label: string;
  supportStatus: SupportStatus;
  engineNote: string;
  convertibleTo: string[];
}

const FORMAT_MAP: Record<string, Omit<FormatInfo, 'extension'>> = {
  // 2D CAD
  dxf: {
    category: 'cad2d',
    label: 'AutoCAD DXF',
    supportStatus: 'full',
    engineNote: 'Built-in native ASCII DXF parser & interactive 2D vector canvas renderer.',
    convertibleTo: ['SVG', 'PNG', 'JPEG', 'JSON'],
  },
  svg: {
    category: 'cad2d',
    label: 'Scalable Vector Graphics',
    supportStatus: 'full',
    engineNote: 'Native vector SVG viewer with zoom, pan, and raster export.',
    convertibleTo: ['PNG', 'JPEG'],
  },
  dwg: {
    category: 'cad2d',
    label: 'AutoCAD DWG',
    supportStatus: 'requires-sdk',
    engineNote:
      'Proprietary binary DWG format requires ODA Drawings SDK (or licensed Teigha/LibreDWG server) for full native rendering. Convert to DXF for instant offline viewing.',
    convertibleTo: ['DXF (via ODA SDK)'],
  },
  dwf: {
    category: 'cad2d',
    label: 'Design Web Format',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires Autodesk Design Review / ODA toolkit.',
    convertibleTo: ['PDF'],
  },
  dwfx: {
    category: 'cad2d',
    label: 'DWFx Package',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires licensed XPS/DWFx engine.',
    convertibleTo: ['PDF'],
  },
  dgn: {
    category: 'cad2d',
    label: 'MicroStation DGN',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires ODA Drawings SDK for DGN.',
    convertibleTo: ['DXF'],
  },
  plt: {
    category: 'cad2d',
    label: 'HPGL Plot File',
    supportStatus: 'partial',
    engineNote: 'Basic vector plot instructions supported via conversion.',
    convertibleTo: ['SVG', 'PNG'],
  },
  hpgl: {
    category: 'cad2d',
    label: 'HPGL Graphics',
    supportStatus: 'partial',
    engineNote: 'Basic vector plot instructions supported via conversion.',
    convertibleTo: ['SVG', 'PNG'],
  },
  cgm: {
    category: 'cad2d',
    label: 'Computer Graphics Metafile',
    supportStatus: 'unsupported',
    engineNote: 'Requires specialized CGM decoder.',
    convertibleTo: [],
  },
  gbr: {
    category: 'cad2d',
    label: 'Gerber RS-274X',
    supportStatus: 'partial',
    engineNote: 'PCB vector layer format.',
    convertibleTo: ['SVG'],
  },

  // 3D CAD
  stl: {
    category: 'cad3d',
    label: 'Stereolithography 3D',
    supportStatus: 'full',
    engineNote: 'Real WebGL/Three.js STLLoader with solid, wireframe, shaded & X-ray modes.',
    convertibleTo: ['OBJ', 'PNG'],
  },
  obj: {
    category: 'cad3d',
    label: 'Wavefront OBJ',
    supportStatus: 'full',
    engineNote: 'Real WebGL/Three.js OBJLoader with bounding box & 3D measurements.',
    convertibleTo: ['STL', 'PNG'],
  },
  ply: {
    category: 'cad3d',
    label: 'Polygon File Format',
    supportStatus: 'full',
    engineNote: 'Real WebGL/Three.js PLYLoader.',
    convertibleTo: ['OBJ', 'PNG'],
  },
  glb: {
    category: 'cad3d',
    label: 'GLTF Binary 3D',
    supportStatus: 'full',
    engineNote: 'Real WebGL/Three.js GLTFLoader with PBR materials & Studio lighting.',
    convertibleTo: ['PNG'],
  },
  gltf: {
    category: 'cad3d',
    label: 'GLTF 3D Scene',
    supportStatus: 'full',
    engineNote: 'Real WebGL/Three.js GLTFLoader with PBR materials.',
    convertibleTo: ['PNG'],
  },
  step: {
    category: 'cad3d',
    label: 'STEP 3D Exchange',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires Open CASCADE Technology (OCCT / occt-import-js) WASM engine.',
    convertibleTo: ['STL', 'OBJ'],
  },
  stp: {
    category: 'cad3d',
    label: 'STEP 3D Exchange',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires Open CASCADE Technology (OCCT) engine.',
    convertibleTo: ['STL', 'OBJ'],
  },
  iges: {
    category: 'cad3d',
    label: 'IGES 3D Model',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires Open CASCADE Technology (OCCT) engine.',
    convertibleTo: ['STL'],
  },
  igs: {
    category: 'cad3d',
    label: 'IGES 3D Model',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires Open CASCADE Technology (OCCT) engine.',
    convertibleTo: ['STL'],
  },
  ifc: {
    category: 'cad3d',
    label: 'BIM IFC Model',
    supportStatus: 'requires-sdk',
    engineNote: 'Requires web-ifc / IfcOpenShell engine.',
    convertibleTo: [],
  },
  '3ds': { category: 'cad3d', label: 'Autodesk 3DS', supportStatus: 'requires-sdk', engineNote: 'Requires Assimp / TDSLoader.', convertibleTo: [] },
  fbx: { category: 'cad3d', label: 'Autodesk FBX', supportStatus: 'requires-sdk', engineNote: 'Requires FBXLoader / Assimp.', convertibleTo: [] },
  dae: { category: 'cad3d', label: 'COLLADA 3D', supportStatus: 'requires-sdk', engineNote: 'Requires ColladaLoader.', convertibleTo: [] },
  sat: { category: 'cad3d', label: 'ACIS SAT', supportStatus: 'unsupported', engineNote: 'Proprietary ACIS kernel format.', convertibleTo: [] },
  vrml: { category: 'cad3d', label: 'VRML 3D', supportStatus: 'unsupported', engineNote: 'Legacy VRML format.', convertibleTo: [] },
  x3d: { category: 'cad3d', label: 'X3D Scene', supportStatus: 'unsupported', engineNote: 'Requires X3D parser.', convertibleTo: [] },
  sldprt: { category: 'cad3d', label: 'SolidWorks Part', supportStatus: 'requires-sdk', engineNote: 'Proprietary SolidWorks format. Export to STEP/STL/OBJ.', convertibleTo: [] },
  sldasm: { category: 'cad3d', label: 'SolidWorks Assembly', supportStatus: 'requires-sdk', engineNote: 'Proprietary SolidWorks assembly. Export to STEP/OBJ.', convertibleTo: [] },
  ipt: { category: 'cad3d', label: 'Inventor Part', supportStatus: 'requires-sdk', engineNote: 'Proprietary Autodesk Inventor format.', convertibleTo: [] },
  iam: { category: 'cad3d', label: 'Inventor Assembly', supportStatus: 'requires-sdk', engineNote: 'Proprietary Autodesk Inventor format.', convertibleTo: [] },
  catpart: { category: 'cad3d', label: 'CATIA Part', supportStatus: 'requires-sdk', engineNote: 'Proprietary Dassault CATIA format.', convertibleTo: [] },
  catproduct: { category: 'cad3d', label: 'CATIA Product', supportStatus: 'requires-sdk', engineNote: 'Proprietary Dassault CATIA format.', convertibleTo: [] },
  prt: { category: 'cad3d', label: 'NX / Creo Part', supportStatus: 'requires-sdk', engineNote: 'Proprietary CAD part format.', convertibleTo: [] },
  asm: { category: 'cad3d', label: 'CAD Assembly', supportStatus: 'requires-sdk', engineNote: 'Proprietary CAD assembly format.', convertibleTo: [] },

  // PDF
  pdf: {
    category: 'pdf',
    label: 'PDF Document',
    supportStatus: 'full',
    engineNote: 'Built-in browser PDF viewer & interactive annotation workspace.',
    convertibleTo: ['PNG', 'JPEG'],
  },

  // Images
  jpg: { category: 'image', label: 'JPEG Image', supportStatus: 'full', engineNote: 'Native hardware-accelerated image viewer.', convertibleTo: ['PNG', 'WEBP', 'PDF'] },
  jpeg: { category: 'image', label: 'JPEG Image', supportStatus: 'full', engineNote: 'Native hardware-accelerated image viewer.', convertibleTo: ['PNG', 'WEBP', 'PDF'] },
  png: { category: 'image', label: 'PNG Image', supportStatus: 'full', engineNote: 'Native hardware-accelerated image viewer.', convertibleTo: ['JPEG', 'WEBP', 'PDF'] },
  bmp: { category: 'image', label: 'Bitmap Image', supportStatus: 'full', engineNote: 'Native image viewer.', convertibleTo: ['PNG', 'JPEG'] },
  webp: { category: 'image', label: 'WebP Image', supportStatus: 'full', engineNote: 'Native image viewer.', convertibleTo: ['PNG', 'JPEG'] },
  gif: { category: 'image', label: 'GIF Image', supportStatus: 'full', engineNote: 'Native animated image viewer.', convertibleTo: ['PNG'] },
  ico: { category: 'image', label: 'Icon File', supportStatus: 'full', engineNote: 'Native icon viewer.', convertibleTo: ['PNG'] },
  avif: { category: 'image', label: 'AVIF Image', supportStatus: 'full', engineNote: 'Native image viewer.', convertibleTo: ['PNG', 'JPEG'] },
  tif: { category: 'image', label: 'TIFF Image', supportStatus: 'partial', engineNote: 'Requires TIFF decoder on some browsers.', convertibleTo: ['PNG'] },
  tiff: { category: 'image', label: 'TIFF Image', supportStatus: 'partial', engineNote: 'Requires TIFF decoder on some browsers.', convertibleTo: ['PNG'] },
  heic: { category: 'image', label: 'HEIC Image', supportStatus: 'partial', engineNote: 'Native support depends on OS codec.', convertibleTo: [] },
  heif: { category: 'image', label: 'HEIF Image', supportStatus: 'partial', engineNote: 'Native support depends on OS codec.', convertibleTo: [] },

  // Office & Text
  txt: { category: 'office', label: 'Plain Text', supportStatus: 'full', engineNote: 'Built-in text reader.', convertibleTo: [] },
  rtf: { category: 'office', label: 'Rich Text', supportStatus: 'partial', engineNote: 'Displays raw text content.', convertibleTo: [] },
  doc: { category: 'office', label: 'Word Document', supportStatus: 'unsupported', engineNote: 'Requires LibreOffice/Office SDK.', convertibleTo: [] },
  docx: { category: 'office', label: 'Word DOCX', supportStatus: 'requires-sdk', engineNote: 'Requires DOCX renderer (e.g. mammoth / Android Office SDK).', convertibleTo: [] },
  xls: { category: 'office', label: 'Excel Workbook', supportStatus: 'unsupported', engineNote: 'Requires SheetJS / Office SDK.', convertibleTo: [] },
  xlsx: { category: 'office', label: 'Excel XLSX', supportStatus: 'requires-sdk', engineNote: 'Requires SheetJS / Office SDK.', convertibleTo: [] },
  ppt: { category: 'office', label: 'PowerPoint', supportStatus: 'unsupported', engineNote: 'Requires Office SDK.', convertibleTo: [] },
  pptx: { category: 'office', label: 'PowerPoint PPTX', supportStatus: 'requires-sdk', engineNote: 'Requires Office SDK.', convertibleTo: [] },
  odt: { category: 'office', label: 'OpenDocument Text', supportStatus: 'unsupported', engineNote: 'Requires ODF parser.', convertibleTo: [] },
  ods: { category: 'office', label: 'OpenDocument Sheet', supportStatus: 'unsupported', engineNote: 'Requires ODF parser.', convertibleTo: [] },
  odp: { category: 'office', label: 'OpenDocument Slides', supportStatus: 'unsupported', engineNote: 'Requires ODF parser.', convertibleTo: [] },
  epub: { category: 'office', label: 'EPUB eBook', supportStatus: 'unsupported', engineNote: 'Requires epub.js reader.', convertibleTo: [] },

  // Archives
  zip: { category: 'archive', label: 'ZIP Archive', supportStatus: 'partial', engineNote: 'Metadata detection ready. Native Android uses java.util.zip.', convertibleTo: [] },
  '7z': { category: 'archive', label: '7-Zip Archive', supportStatus: 'unsupported', engineNote: 'Requires 7z native library.', convertibleTo: [] },
  rar: { category: 'archive', label: 'RAR Archive', supportStatus: 'unsupported', engineNote: 'Requires unrar library.', convertibleTo: [] },
  tar: { category: 'archive', label: 'TAR Archive', supportStatus: 'unsupported', engineNote: 'Requires tar extractor.', convertibleTo: [] },
  gz: { category: 'archive', label: 'GZip Archive', supportStatus: 'unsupported', engineNote: 'Requires gzip extractor.', convertibleTo: [] },
};

export function detectFormat(fileName: string): FormatInfo {
  const parts = fileName.toLowerCase().split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1] : '';
  const found = FORMAT_MAP[ext];
  if (found) {
    return { extension: ext, ...found };
  }
  return {
    extension: ext || 'bin',
    category: 'other',
    label: ext ? `${ext.toUpperCase()} File` : 'Unknown File',
    supportStatus: 'unsupported',
    engineNote: 'This file format cannot be rendered natively in offline browser mode.',
    convertibleTo: [],
  };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1))} ${sizes[i]}`;
}

export function getCategoryLabel(category: FileCategory): string {
  const map: Record<FileCategory, string> = {
    cad2d: 'CAD Drawings',
    cad3d: '3D Models',
    pdf: 'PDF Documents',
    image: 'Images',
    office: 'Office Docs',
    archive: 'Archives',
    other: 'Other Files',
  };
  return map[category];
}
