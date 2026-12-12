import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ArrowLeft, ChevronDown, ChevronUp, Download, Home, RotateCcw } from 'lucide-react';
import { DocumentItem } from '../types';

interface Cad3DViewerProps {
  doc: DocumentItem;
  onBack: () => void;
  onAddToHomeScreen: (doc: DocumentItem) => void;
  onExportSuccess: (targetFormat: string, bytes: number) => void;
}

type RenderMode = 'shaded' | 'edges' | 'wireframe' | 'xray';
type CameraPreset = 'iso' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

function buildProceduralAssembly(type: 'gearbox' | 'villa' | 'flange'): THREE.Group {
  const group = new THREE.Group();
  group.name = type;

  const steel = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.4 });
  const accentBlue = new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.4, roughness: 0.35 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.9, roughness: 0.22 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.45 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.05, roughness: 0.85 });

  if (type === 'gearbox') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.35, 2.4), darkMetal);
    base.position.y = 0.175;
    base.name = 'Base Plate';
    base.userData.explode = new THREE.Vector3(0, -0.6, 0);
    group.add(base);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 1.8), accentBlue);
    housing.position.y = 1.1;
    housing.name = 'Gear Housing';
    housing.userData.explode = new THREE.Vector3(0, 0, 0);
    group.add(housing);

    const mainGear = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.35, 28), brass);
    mainGear.rotation.z = Math.PI / 2;
    mainGear.position.set(0.4, 1.25, 0);
    mainGear.name = 'Primary Drive Gear';
    mainGear.userData.explode = new THREE.Vector3(1.2, 0.4, 0);
    group.add(mainGear);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.2, 20), steel);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(0, 1.25, 0);
    shaft.name = 'Output Shaft';
    shaft.userData.explode = new THREE.Vector3(0, 0.8, 0);
    group.add(shaft);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.18, 1.9), darkMetal);
    cap.position.y = 1.95;
    cap.name = 'Inspection Cover';
    cap.userData.explode = new THREE.Vector3(0, 1.2, 0);
    group.add(cap);

    const boltGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.18, 6);
    [[-1.1, 0.7], [1.1, 0.7], [-1.1, -0.7], [1.1, -0.7]].forEach(([bx, bz], i) => {
      const bolt = new THREE.Mesh(boltGeo, steel);
      bolt.position.set(bx, 2.08, bz);
      bolt.name = `Mounting Bolt ${i + 1}`;
      bolt.userData.explode = new THREE.Vector3(bx * 0.3, 1.6, bz * 0.3);
      group.add(bolt);
    });
  } else if (type === 'villa') {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.25, 3.6), darkMetal);
    plinth.position.y = 0.125;
    plinth.name = 'Foundation Plinth';
    plinth.userData.explode = new THREE.Vector3(0, -0.5, 0);
    group.add(plinth);

    const groundFloor = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.3, 2.6), concrete);
    groundFloor.position.set(-0.2, 0.9, 0);
    groundFloor.name = 'Ground Floor Core';
    groundFloor.userData.explode = new THREE.Vector3(0, 0, 0);
    group.add(groundFloor);

    const upperFloor = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.1, 2.4), concrete);
    upperFloor.position.set(0.4, 2.1, 0.1);
    upperFloor.name = 'Upper Floor Suite';
    upperFloor.userData.explode = new THREE.Vector3(0.4, 0.9, 0);
    group.add(upperFloor);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.14, 2.8), darkMetal);
    roof.position.set(0.4, 2.72, 0.1);
    roof.name = 'Cantilever Roof Slab';
    roof.userData.explode = new THREE.Vector3(0.4, 1.8, 0);
    group.add(roof);

    const windowWall = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.95, 0.08), glass);
    windowWall.position.set(-0.5, 0.95, 1.32);
    windowWall.name = 'Front Glazing Curtain';
    windowWall.userData.explode = new THREE.Vector3(0, 0, 1.1);
    group.add(windowWall);

    const pool = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 1.2), accentBlue);
    pool.position.set(1.4, 0.25, 1.15);
    pool.name = 'Reflective Pool';
    pool.userData.explode = new THREE.Vector3(0.8, -0.2, 0.8);
    group.add(pool);
  } else {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.35, 36), steel);
    disc.position.y = 0.2;
    disc.name = 'Flange Plate';
    disc.userData.explode = new THREE.Vector3(0, 0, 0);
    group.add(disc);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.95, 32), darkMetal);
    hub.position.y = 0.8;
    hub.name = 'Pipe Hub Neck';
    hub.userData.explode = new THREE.Vector3(0, 0.9, 0);
    group.add(hub);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.4, 28), accentBlue);
    bore.position.y = 0.7;
    bore.name = 'Internal Bore Sleeve';
    bore.userData.explode = new THREE.Vector3(0, 1.5, 0);
    group.add(bore);

    const boltGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.55, 6);
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      const bolt = new THREE.Mesh(boltGeo, brass);
      bolt.position.set(Math.cos(ang) * 1.4, 0.45, Math.sin(ang) * 1.4);
      bolt.name = `M20 Bolt ${i + 1}`;
      bolt.userData.explode = new THREE.Vector3(Math.cos(ang) * 0.5, 0.7, Math.sin(ang) * 0.5);
      group.add(bolt);
    }
  }

  return group;
}

export const Cad3DViewer: React.FC<Cad3DViewerProps> = ({ doc, onBack, onAddToHomeScreen, onExportSuccess }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelRef = useRef<THREE.Group | null>(null);
  const basePositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());

  const [renderMode, setRenderMode] = useState<RenderMode>('shaded');
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [dockOpen, setDockOpen] = useState(true);
  const [bboxText, setBboxText] = useState('Calculating...');
  const [partCount, setPartCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || 800;
    const height = mount.clientHeight || 500;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060d1b);
    scene.fog = new THREE.Fog(0x060d1b, 18, 45);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 1000);
    camera.position.set(5.5, 4.2, 6.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    rendererRef.current = renderer;

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 0.9);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff7ed, 2.0);
    key.position.set(6, 10, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.8);
    rim.position.set(-7, 4, -6);
    scene.add(rim);

    const grid = new THREE.GridHelper(16, 16, 0x1e3a5f, 0x0f2038);
    scene.add(grid);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    const applyModel = (group: THREE.Group) => {
      if (modelRef.current) scene.remove(modelRef.current);
      const box = new THREE.Box3().setFromObject(group);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      if (maxDim > 8 || maxDim < 0.5) {
        const s = 4 / maxDim;
        group.scale.setScalar(s);
      }
      box.setFromObject(group);
      const center = new THREE.Vector3();
      box.getCenter(center);
      group.position.x -= center.x;
      group.position.z -= center.z;
      group.position.y -= box.min.y;

      basePositionsRef.current.clear();
      let count = 0;
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          count += 1;
          basePositionsRef.current.set(child.uuid, child.position.clone());
        }
      });

      const finalBox = new THREE.Box3().setFromObject(group);
      const finalSize = new THREE.Vector3();
      finalBox.getSize(finalSize);
      setBboxText(`${finalSize.x.toFixed(2)} × ${finalSize.y.toFixed(2)} × ${finalSize.z.toFixed(2)} u`);
      setPartCount(count);

      scene.add(group);
      modelRef.current = group;
      renderer.render(scene, camera);
    };

    if (doc.sample3DType) {
      applyModel(buildProceduralAssembly(doc.sample3DType));
    } else if (doc.dataUrl) {
      const ext = doc.extension.toLowerCase();
      if (ext === 'stl') {
        new STLLoader().load(
          doc.dataUrl,
          (geometry) => {
            geometry.computeVertexNormals();
            const mesh = new THREE.Mesh(
              geometry,
              new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.65, roughness: 0.3 })
            );
            const g = new THREE.Group();
            g.add(mesh);
            applyModel(g);
          },
          undefined,
          () => setErrorMsg('Could not parse STL file.')
        );
      } else if (ext === 'obj') {
        new OBJLoader().load(
          doc.dataUrl,
          (obj) => applyModel(obj),
          undefined,
          () => setErrorMsg('Could not parse OBJ file.')
        );
      } else if (ext === 'ply') {
        new PLYLoader().load(
          doc.dataUrl,
          (geometry) => {
            geometry.computeVertexNormals();
            const mesh = new THREE.Mesh(
              geometry,
              new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5, roughness: 0.35 })
            );
            const g = new THREE.Group();
            g.add(mesh);
            applyModel(g);
          },
          undefined,
          () => setErrorMsg('Could not parse PLY file.')
        );
      } else if (ext === 'glb' || ext === 'gltf') {
        new GLTFLoader().load(
          doc.dataUrl,
          (gltf) => applyModel(gltf.scene),
          undefined,
          () => setErrorMsg('Could not parse GLTF/GLB file.')
        );
      } else {
        setErrorMsg(`.${ext.toUpperCase()} requires a native CAD kernel (Open CASCADE / Assimp) to render.`);
      }
    }

    let animId = 0;
    const renderFrame = () => {
      controls.update();
      renderer.render(scene, camera);
    };
    const loop = () => {
      animId = requestAnimationFrame(loop);
      renderFrame();
    };
    if (isSoftwareGl) {
      renderFrame();
      controls.addEventListener('change', renderFrame);
    } else {
      loop();
    }

    const onResize = () => {
      const nw = mount.clientWidth || 800;
      const nh = mount.clientHeight || 500;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      renderFrame();
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
    };
  }, [doc]);

  // Apply render mode & explode
  useEffect(() => {
    const group = modelRef.current;
    if (!group) return;
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          const std = m as THREE.MeshStandardMaterial;
          std.wireframe = renderMode === 'wireframe';
          if (renderMode === 'xray') {
            std.transparent = true;
            std.opacity = 0.28;
            std.depthWrite = false;
          } else {
            std.transparent = std.color?.getHex() === 0x38bdf8 && doc.sample3DType === 'villa';
            std.opacity = std.transparent ? 0.45 : 1;
            std.depthWrite = true;
          }
          std.needsUpdate = true;
        });

        const base = basePositionsRef.current.get(mesh.uuid);
        const offset = mesh.userData.explode as THREE.Vector3 | undefined;
        if (base && offset) {
          mesh.position.copy(base).addScaledVector(offset, explodeAmount);
        }
      }
    });
    if (rendererRef.current && sceneRef.current && cameraRef.current) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [renderMode, explodeAmount, doc.sample3DType]);

  const setCameraPreset = (preset: CameraPreset) => {
    if (!cameraRef.current || !controlsRef.current) return;
    const dist = 7.5;
    const map: Record<CameraPreset, [number, number, number]> = {
      iso: [5.5, 4.2, 6.2],
      front: [0, 1.8, dist],
      back: [0, 1.8, -dist],
      left: [-dist, 1.8, 0],
      right: [dist, 1.8, 0],
      top: [0, dist + 1.5, 0.01],
      bottom: [0, -dist, 0.01],
    };
    const [x, y, z] = map[preset];
    cameraRef.current.position.set(x, y, z);
    controlsRef.current.target.set(0, 1.1, 0);
    controlsRef.current.update();
    rendererRef.current?.render(sceneRef.current!, cameraRef.current);
  };

  const handleSnapshot = () => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    rendererRef.current.render(sceneRef.current, cameraRef.current);
    const url = rendererRef.current.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name.replace(/\.[^.]+$/, '') + '_3d.png';
    a.click();
    onExportSuccess('PNG', Math.round(url.length * 0.75));
  };

  return (
    <div className="relative flex h-full flex-col bg-[#060d1b] text-slate-100">
      {/* Top Bar */}
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#081020] px-3 py-2 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{doc.name}</div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              {doc.extension.toUpperCase()} · {partCount} parts · BBox {bboxText}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onAddToHomeScreen(doc)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              doc.pinned
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-sky-500/50 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30'
            }`}
          >
            <Home className="h-3.5 w-3.5" /> Add to Home Screen
          </button>
          <button
            onClick={handleSnapshot}
            className="flex items-center gap-1 rounded-lg border border-sky-500/60 bg-sky-600/20 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-600/30"
          >
            <Download className="h-3.5 w-3.5" /> Snapshot
          </button>
        </div>
      </div>

      {/* 3D Viewport */}
      <div className="relative flex-1 min-h-0">
        <div ref={mountRef} className="h-full w-full" />

        {errorMsg && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#060d1b]/90 p-6">
            <div className="max-w-md rounded-xl border border-amber-500/40 bg-[#0b1424] p-5 text-center">
              <div className="text-sm font-semibold text-amber-300">3D Engine Notice</div>
              <p className="mt-2 text-xs text-slate-300">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Collapsible Bottom Dock */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[min(860px,95vw)] flex flex-col items-center">
          <button
            onClick={() => setDockOpen((o) => !o)}
            className="flex items-center gap-1 rounded-t-lg border border-b-0 border-slate-700/80 bg-[#081020]/95 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>
          {dockOpen && (
            <div className="w-full rounded-xl border border-slate-700/80 bg-[#081020]/95 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              {/* View Presets */}
              <div className="flex flex-wrap items-center gap-1">
                {(['iso', 'front', 'back', 'left', 'right', 'top', 'bottom'] as CameraPreset[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setCameraPreset(p)}
                    className="rounded-md border border-slate-800 px-2 py-1 text-[11px] font-medium uppercase text-slate-300 hover:bg-slate-800 hover:text-white"
                  >
                    {p}
                  </button>
                ))}
                <button
                  onClick={() => {
                    setExplodeAmount(0);
                    setCameraPreset('iso');
                  }}
                  className="ml-1 rounded-md border border-slate-800 p-1 text-slate-300 hover:bg-slate-800"
                  title="Reset camera"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Render Mode */}
              <div className="flex items-center rounded-lg border border-slate-800 bg-[#050a14] p-0.5">
                {(['shaded', 'wireframe', 'xray'] as RenderMode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => setRenderMode(m)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize ${
                      renderMode === m ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {/* Explode Slider */}
              {doc.sample3DType && (
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  Explode
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={explodeAmount}
                    onChange={(e) => setExplodeAmount(parseFloat(e.target.value))}
                    className="w-24 accent-sky-500"
                  />
                </label>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
