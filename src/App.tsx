import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Box,
  Check,
  Compass,
  Copy,
  FilePlus2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Pin,
  Plus,
  Search,
  Settings as SettingsIcon,
  Share2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  APP_ICON_PATH,
  AppSettings,
  ConversionRecord,
  DocumentItem,
  FileCategory,
  UnitType,
} from './types';
import { detectFormat, formatBytes, getCategoryLabel } from './utils/formatDetector';
import { getInitialDocuments } from './utils/sampleDocs';
import {
  deleteUserFileFromDb,
  loadUserFilesFromDb,
  saveUserFileToDb,
  updateUserFileMetaInDb,
} from './utils/localFileDb';
import { Cad2DViewer } from './components/Cad2DViewer';
import { Cad3DViewer } from './components/Cad3DViewer';
import { DocumentViewer } from './components/DocumentViewer';
import { ConversionCenter } from './components/ConversionCenter';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { AddToHomeScreenModal } from './components/AddToHomeScreenModal';
import { applyDocumentHomeShortcutMeta, restoreDefaultAppMeta } from './utils/shortcutHelper';

type BottomTab = 'drawings' | 'convert' | 'settings';
type TopSegment = 'recent' | 'favorites' | 'storage';

interface LaunchParams {
  files?: Array<{ getFile: () => Promise<File> }>;
}

declare global {
  interface Window {
    launchQueue?: {
      setConsumer: (consumer: (launchParams: LaunchParams) => void) => void;
    };
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  accentColor: 'sky',
  drawingBg: '#030712',
  defaultUnit: 'mm',
  drawingScale: 1,
  decimalPlaces: 2,
  snapEnabled: true,
  snapModes: ['endpoint', 'midpoint', 'center', 'nearest'],
  showGrid: true,
  showCrosshair: true,
  language: 'Hinglish',
  lateralHeight: 3000,
};

const ANDROID_INTENT_SNIPPET = `<!-- AndroidManifest.xml: Open PDF & CAD from File Manager / WhatsApp -->
<intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <action android:name="android.intent.action.SEND" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="content" />
    <data android:scheme="file" />
    <data android:mimeType="application/pdf" />
    <data android:mimeType="image/vnd.dxf" />
    <data android:mimeType="application/dxf" />
    <data android:mimeType="image/vnd.dwg" />
    <data android:mimeType="application/acad" />
    <data android:mimeType="application/octet-stream" />
    <data android:mimeType="image/*" />
</intent-filter>`;

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [bottomTab, setBottomTab] = useState<BottomTab>('drawings');
  const [segment, setSegment] = useState<TopSegment>('recent');
  const [documents, setDocuments] = useState<DocumentItem[]>(() => {
    const savedPinned = readStorage<string[]>('sn_cad_pinned_ids', []);
    const savedFavs = readStorage<string[]>('sn_cad_fav_ids', []);
    return getInitialDocuments().map((d) => ({
      ...d,
      pinned: savedPinned.length > 0 ? savedPinned.includes(d.id) : d.pinned,
      favorite: savedFavs.length > 0 ? savedFavs.includes(d.id) : d.favorite,
    }));
  });

  const [activeDoc, setActiveDoc] = useState<DocumentItem | null>(null);
  const [converterDocId, setConverterDocId] = useState<string | undefined>(undefined);
  const [conversionHistory, setConversionHistory] = useState<ConversionRecord[]>(() =>
    readStorage<ConversionRecord[]>('sn_cad_conv_history', [])
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    readStorage<AppSettings>('sn_cad_settings', DEFAULT_SETTINGS)
  );

  const [categoryFilter, setCategoryFilter] = useState<FileCategory | 'all'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [copiedManifest, setCopiedManifest] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [shortcutModalDoc, setShortcutModalDoc] = useState<DocumentItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  const handleOpenFile = useCallback((doc: DocumentItem) => {
    const now = new Date().toISOString();
    const updated = { ...doc, lastOpened: now };
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? updated : d)));
    if (!doc.isSample) {
      void updateUserFileMetaInDb(updated);
    }
    setActiveDoc(updated);
    void applyDocumentHomeShortcutMeta(updated, updated.shortcutName || updated.name);
  }, []);

  const handleCloseViewer = useCallback(() => {
    setActiveDoc(null);
    try {
      window.history.replaceState({}, '', '/');
    } catch {
      // ignore
    }
    restoreDefaultAppMeta();
  }, []);

  const handleOpenConvertedCad = useCallback(
    (fileName: string, dxfText: string) => {
      const now = new Date().toISOString();
      const newDoc: DocumentItem = {
        id: `cad-conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        extension: 'dxf',
        category: 'cad2d',
        size: new Blob([dxfText]).size,
        lastOpened: now,
        modifiedAt: now,
        favorite: false,
        pinned: false,
        supportStatus: 'full',
        textContent: dxfText,
        collection: 'PDF Converted CAD',
      };
      setDocuments((prev) => [newDoc, ...prev]);
      setActiveDoc(newDoc);
      void applyDocumentHomeShortcutMeta(newDoc, newDoc.name);
      void saveUserFileToDb(newDoc);
      showToast(`"${fileName}" CAD Viewer me khul gaya — ab mm measure & fix kar sakte hain!`);
    },
    [showToast]
  );

  const ingestFiles = useCallback(
    async (fileList: File[], openSingle = true, sourceLabel?: string) => {
      if (fileList.length === 0) return;
      const imported: DocumentItem[] = [];
      const dbQueue: Array<{ doc: DocumentItem; blob?: Blob }> = [];

      for (const file of fileList) {
        try {
          const info = detectFormat(file.name);
          const isText = ['dxf', 'svg', 'txt', 'rtf', 'csv'].includes(info.extension);
          let textContent: string | undefined;
          let dataUrl: string | undefined;
          let rawBytes: ArrayBuffer | undefined;

          if (isText) {
            textContent = await file.text();
          } else {
            dataUrl = URL.createObjectURL(file);
            if (info.category === 'pdf' || info.extension === 'dwg') {
              rawBytes = await file.arrayBuffer();
            }
          }

          const doc: DocumentItem = {
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            extension: info.extension,
            category: info.category,
            size: file.size,
            lastOpened: new Date().toISOString(),
            modifiedAt: new Date(file.lastModified || Date.now()).toISOString(),
            favorite: false,
            pinned: false,
            supportStatus: info.supportStatus,
            textContent,
            dataUrl,
            rawBytes,
            collection: sourceLabel || 'Device Storage',
          };

          imported.push(doc);
          dbQueue.push({ doc, blob: isText ? undefined : file });
        } catch (err) {
          console.error('File read error:', err);
          showToast(`Could not read "${file.name}"`);
        }
      }

      if (imported.length === 0) return;

      setDocuments((prev) => [...imported, ...prev]);

      // Open immediately without waiting for IndexedDB persistence
      if (openSingle && imported.length === 1) {
        setActiveDoc(imported[0]);
        void applyDocumentHomeShortcutMeta(imported[0], imported[0].shortcutName || imported[0].name);
        showToast(
          sourceLabel
            ? `${sourceLabel} se "${imported[0].name}" open ho gayi`
            : `"${imported[0].name}" open ho gayi`
        );
      } else {
        setBottomTab('drawings');
        setSegment('recent');
        showToast(`${imported.length} files added to Local Drawings`);
      }

      // Persist offline in background
      for (const item of dbQueue) {
        void saveUserFileToDb(item.doc, item.blob);
      }
    },
    [showToast]
  );

  // Load persisted user files from IndexedDB on boot AND handle /?doc=<id> Home Screen shortcut deep-links
  useEffect(() => {
    let active = true;
    const deepLinkId = new URLSearchParams(window.location.search).get('doc');

    loadUserFilesFromDb().then((storedDocs) => {
      if (!active) return;

      let merged: DocumentItem[] = [];
      setDocuments((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const fresh = storedDocs.filter((d) => !existingIds.has(d.id));
        merged = [...fresh, ...prev];
        return merged;
      });

      if (deepLinkId) {
        const match =
          storedDocs.find((d) => d.id === deepLinkId) ||
          getInitialDocuments().find((d) => d.id === deepLinkId);
        if (match) {
          setActiveDoc(match);
          void applyDocumentHomeShortcutMeta(match, match.shortcutName || match.name);
        } else {
          showToast('Shortcut file not found or was removed');
        }
      }
    });
    return () => {
      active = false;
    };
  }, [showToast]);

  // Handle OS "Open With" (File Handling API launchQueue)
  useEffect(() => {
    if ('launchQueue' in window && window.launchQueue) {
      window.launchQueue.setConsumer(async (launchParams) => {
        if (!launchParams.files || launchParams.files.length === 0) return;
        const files: File[] = [];
        for (const handle of launchParams.files) {
          try {
            const f = await handle.getFile();
            files.push(f);
          } catch {
            // ignore inaccessible file handle
          }
        }
        if (files.length > 0) {
          await ingestFiles(files, true, 'Open With');
        }
      });
    }
  }, [ingestFiles]);

  // Handle Android / WhatsApp / File Manager "Share to SN CAD Reader Pro" (Web Share Target)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared') !== '1' || !('caches' in window)) return;

    (async () => {
      try {
        const cache = await caches.open('sn-cad-shared-files');
        const manifestRes = await cache.match('/shared-file/manifest.json');
        if (!manifestRes) return;
        const meta = (await manifestRes.json()) as Array<{ key: string; name: string; type: string }>;
        const sharedFiles: File[] = [];
        for (const item of meta) {
          const res = await cache.match(item.key);
          if (res) {
            const blob = await res.blob();
            sharedFiles.push(new File([blob], item.name, { type: item.type || blob.type }));
            await cache.delete(item.key);
          }
        }
        await cache.delete('/shared-file/manifest.json');
        window.history.replaceState({}, '', '/');
        if (sharedFiles.length > 0) {
          await ingestFiles(sharedFiles, true, 'Share');
        }
      } catch {
        // ignore cache error
      }
    })();
  }, [ingestFiles]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    try {
      localStorage.setItem('sn_cad_settings', JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem('sn_cad_pinned_ids', JSON.stringify(documents.filter((d) => d.pinned).map((d) => d.id)));
      localStorage.setItem('sn_cad_fav_ids', JSON.stringify(documents.filter((d) => d.favorite).map((d) => d.id)));
    } catch {
      // ignore
    }
  }, [documents]);

  useEffect(() => {
    try {
      localStorage.setItem('sn_cad_conv_history', JSON.stringify(conversionHistory));
    } catch {
      // ignore
    }
  }, [conversionHistory]);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const handleSaveShortcut = (docId: string, shortcutName: string, pinned: boolean) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const updated = { ...d, pinned, shortcutName };
        if (!d.isSample) void updateUserFileMetaInDb(updated);
        if (activeDoc?.id === docId) setActiveDoc(updated);
        if (shortcutModalDoc?.id === docId) setShortcutModalDoc(updated);
        return updated;
      })
    );
    showToast(pinned ? `"${shortcutName}" pinned & Home Shortcut ready` : 'Shortcut unpinned');
  };

  const handleOpenShortcutModal = (doc: DocumentItem) => {
    setShortcutModalDoc(doc);
  };

  const handleToggleFavorite = (doc: DocumentItem) => {
    const updated = { ...doc, favorite: !doc.favorite };
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? updated : d)));
    if (!doc.isSample) void updateUserFileMetaInDb(updated);
    if (activeDoc?.id === doc.id) setActiveDoc(updated);
  };

  const handleDeleteDoc = (doc: DocumentItem) => {
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    if (!doc.isSample) void deleteUserFileFromDb(doc.id);
    if (activeDoc?.id === doc.id) setActiveDoc(null);
    showToast(`Removed "${doc.name}"`);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      await ingestFiles(files, files.length === 1);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      await ingestFiles(files, files.length === 1);
    }
  };

  const visibleDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...documents];

    if (segment === 'favorites') {
      list = list.filter((d) => d.favorite);
    } else if (segment === 'storage' && categoryFilter !== 'all') {
      list = list.filter((d) => d.category === categoryFilter);
    }

    if (q) {
      list = list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.extension.toLowerCase().includes(q) ||
          (d.collection || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (segment === 'storage') {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'size') return b.size - a.size;
      }
      return b.lastOpened.localeCompare(a.lastOpened);
    });

    return list;
  }, [documents, segment, categoryFilter, searchQuery, sortBy]);

  const pinnedDocs = useMemo(() => documents.filter((d) => d.pinned), [documents]);

  const getCategoryIcon = (category: FileCategory) => {
    switch (category) {
      case 'cad2d':
        return <Compass className="h-5 w-5 text-sky-400" />;
      case 'cad3d':
        return <Box className="h-5 w-5 text-violet-400" />;
      case 'pdf':
        return <FileText className="h-5 w-5 text-red-400" />;
      case 'image':
        return <ImageIcon className="h-5 w-5 text-emerald-400" />;
      default:
        return <FileText className="h-5 w-5 text-slate-400" />;
    }
  };

  const copyManifestSnippet = async () => {
    try {
      await navigator.clipboard.writeText(ANDROID_INTENT_SNIPPET);
      setCopiedManifest(true);
      setTimeout(() => setCopiedManifest(false), 2000);
    } catch {
      showToast('Copy failed');
    }
  };

  // Fullscreen Document / CAD / 3D Viewer Mode
  if (activeDoc) {
    return (
      <div className="h-[100dvh] overflow-hidden bg-[#050a14] text-slate-100 flex flex-col">
        <header className="shrink-0 z-40 flex h-14 items-center justify-between border-b border-slate-800/80 bg-[#050a14] px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={APP_ICON_PATH}
              alt="SN CAD Reader Pro"
              className="h-8 w-8 rounded-lg object-cover border border-sky-500/40 shrink-0"
            />
            <span className="truncate text-sm font-bold text-white">SN CAD Reader Pro</span>
          </div>
          <PWAInstallButton compact />
        </header>

        <div className="flex-1 min-h-0">
          {['dxf', 'dwg', 'svg'].includes(activeDoc.extension.toLowerCase()) ? (
            <Cad2DViewer
              doc={activeDoc}
              settings={settings}
              pdfDocuments={documents.filter((d) => d.extension.toLowerCase() === 'pdf')}
              onBack={handleCloseViewer}
              onAddToHomeScreen={handleOpenShortcutModal}
              onOpenConvertedCad={handleOpenConvertedCad}
              onExportSuccess={(fmt, bytes) => {
                setConversionHistory((prev) => [
                  {
                    id: `exp-${Date.now()}`,
                    sourceName: activeDoc.name,
                    sourceFormat: activeDoc.extension.toUpperCase(),
                    targetFormat: fmt,
                    sourceSize: activeDoc.size,
                    outputSize: bytes,
                    status: 'completed',
                    createdAt: new Date().toLocaleTimeString(),
                  },
                  ...prev,
                ]);
                showToast(`Exported ${fmt} successfully`);
              }}
            />
          ) : activeDoc.sample3DType || ['stl', 'obj', 'ply', 'glb', 'gltf'].includes(activeDoc.extension.toLowerCase()) ? (
            <Cad3DViewer
              doc={activeDoc}
              onBack={handleCloseViewer}
              onAddToHomeScreen={handleOpenShortcutModal}
              onExportSuccess={(fmt, bytes) => {
                setConversionHistory((prev) => [
                  {
                    id: `exp-${Date.now()}`,
                    sourceName: activeDoc.name,
                    sourceFormat: activeDoc.extension.toUpperCase(),
                    targetFormat: fmt,
                    sourceSize: activeDoc.size,
                    outputSize: bytes,
                    status: 'completed',
                    createdAt: new Date().toLocaleTimeString(),
                  },
                  ...prev,
                ]);
                showToast(`Saved 3D ${fmt} snapshot`);
              }}
            />
          ) : (
            <DocumentViewer
              doc={activeDoc}
              onBack={handleCloseViewer}
              onAddToHomeScreen={handleOpenShortcutModal}
              onOpenConvertedCad={handleOpenConvertedCad}
              onOpenConverter={(d) => {
                setConverterDocId(d.id);
                handleCloseViewer();
                setBottomTab('convert');
              }}
            />
          )}
        </div>
        <OfflineIndicator />
        {shortcutModalDoc && (
          <AddToHomeScreenModal
            doc={shortcutModalDoc}
            onClose={() => setShortcutModalDoc(null)}
            onSaveShortcut={handleSaveShortcut}
          />
        )}
        {toast && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-sky-500/40 bg-[#050a14] px-4 py-2 text-xs font-medium text-sky-200 shadow-xl whitespace-nowrap">
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDrop}
      className="min-h-screen bg-[#0b111c] text-slate-100 flex flex-col"
    >
      {/* Visually-hidden Universal File Pickers (no restrictive accept attr so Android File Manager / WhatsApp / Downloads allow picking any file) */}
      <input
        id="sn-universal-file-input"
        ref={fileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={handleFileInputChange}
      />
      <input
        id="sn-folder-file-input"
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="sr-only"
        onChange={handleFileInputChange}
      />

      {/* Drag & Drop Full-Screen Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-sky-950/85 border-4 border-dashed border-sky-400 p-6">
          <div className="text-center space-y-2">
            <Upload className="mx-auto h-12 w-12 text-sky-300" />
            <div className="text-lg font-bold text-white">Drop CAD, 3D, PDF, or Image files here</div>
            <div className="text-xs text-sky-200">Opens &amp; saves offline automatically</div>
          </div>
        </div>
      )}

      {/* Top App Header: Logo + App Name + Add File / Install */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#050a14]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={APP_ICON_PATH}
              alt="SN CAD Reader Pro Logo"
              className="h-10 w-10 rounded-xl object-cover border border-sky-500/40 shrink-0 shadow-sm"
            />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-white">
                SN CAD Reader Pro
              </h1>
              <div className="text-[11px] text-sky-400/90 font-medium">Ultimate Edition · Offline</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <label
              htmlFor="sn-universal-file-input"
              className="cursor-pointer flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition-colors whitespace-nowrap"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> Add File
            </label>
          </div>
        </div>

        {/* Signature 3-Segment Control matching uploaded screenshot (Recent | Favorites | Storage) */}
        {bottomTab === 'drawings' && (
          <div className="border-t border-slate-800/70 bg-[#081020] px-4 py-2.5">
            <div className="mx-auto flex max-w-md items-center rounded-lg border border-slate-700/80 bg-[#050a14] p-0.5">
              {([
                ['recent', 'Recent'],
                ['favorites', 'Favorites'],
                ['storage', 'Storage'],
              ] as Array<[TopSegment, string]>).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setSegment(id)}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    segment === id
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Main Scrollable Workspace */}
      <main className="flex-1 min-h-0 pb-24">
        {bottomTab === 'drawings' && (
          <div className="mx-auto max-w-5xl px-4 py-4 space-y-4">
            {/* Expandable Search Bar (triggered by blue Search FAB) */}
            {searchOpen && (
              <div className="flex items-center gap-2 rounded-xl border border-sky-500/50 bg-[#050a14] px-3 py-2 shadow-lg">
                <Search className="h-4 w-4 text-sky-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search DXF, DWG, PDF, 3D models, images..."
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="text-[11px] text-slate-400 hover:text-white px-1"
                  >
                    Clear
                  </button>
                )}
                <button
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery('');
                  }}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="Close search"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Storage Tab Quick Import & Category Bar */}
            {segment === 'storage' && (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-800 bg-[#081020] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-white">Add from File Manager, WhatsApp or Device</div>
                    <div className="text-xs text-slate-400">
                      Pick PDF, DXF, DWG, SVG, STL, OBJ, GLB, Images, or any document — saved offline automatically.
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="sn-universal-file-input"
                      className="cursor-pointer flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                    >
                      <Upload className="h-3.5 w-3.5" /> Select Files
                    </label>
                    <label
                      htmlFor="sn-folder-file-input"
                      className="cursor-pointer flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-sky-400" /> Folder
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'cad2d', 'cad3d', 'pdf', 'image', 'office', 'archive'] as const).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setCategoryFilter(cat)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          categoryFilter === cat
                            ? 'bg-sky-600 text-white'
                            : 'border border-slate-800 bg-[#081020] text-slate-400 hover:text-white'
                        }`}
                      >
                        {cat === 'all' ? 'All' : getCategoryLabel(cat)}
                      </button>
                    ))}
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'date' | 'name' | 'size')}
                    className="rounded-lg border border-slate-800 bg-[#081020] px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="date">Recent</option>
                    <option value="name">Name</option>
                    <option value="size">Size</option>
                  </select>
                </div>
              </div>
            )}

            {/* Pinned Shortcuts Strip inside Recent */}
            {segment === 'recent' && pinnedDocs.length > 0 && !searchQuery && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-slate-400">Pinned Shortcuts</span>
                  <span className="text-[11px] text-slate-500 tabular-nums">{pinnedDocs.length} pinned</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {pinnedDocs.map((doc) => (
                    <button
                      key={`pin-${doc.id}`}
                      onClick={() => handleOpenFile(doc)}
                      className="flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#081020] px-3 py-2.5 text-left hover:border-sky-500/50 transition-colors"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0d1829] shrink-0">
                        {getCategoryIcon(doc.category)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-white">
                          {doc.shortcutName || doc.name}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {doc.extension.toUpperCase()} · {formatBytes(doc.size)}
                        </div>
                      </div>
                      <Pin className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Main Drawings / Files List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-400">
                  {segment === 'recent'
                    ? 'Recent Drawings & Files'
                    : segment === 'favorites'
                    ? 'Favorite Drawings'
                    : 'Local Storage Files'}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">{visibleDocs.length} items</span>
              </div>

              {visibleDocs.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 bg-[#081020]/70 px-6 py-12 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-900 text-sky-400">
                    <FolderOpen className="h-6 w-6" />
                  </div>
                  <div className="text-sm font-semibold text-slate-200">
                    {segment === 'favorites' ? 'No favorite files yet' : 'No matching drawings found'}
                  </div>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Tap the blue <strong>+</strong> button or Add File to import CAD (.dxf, .dwg, .svg), 3D (.stl, .obj, .glb), PDF, or images from File Manager or WhatsApp.
                  </p>
                  <label
                    htmlFor="sn-universal-file-input"
                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    <Plus className="h-4 w-4" /> Add File from Device
                  </label>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70 rounded-2xl border border-slate-800/90 bg-[#081020] overflow-hidden">
                  {visibleDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-[#0e1a2e] transition-colors"
                    >
                      <button
                        onClick={() => handleOpenFile(doc)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0d1829] border border-slate-800 shrink-0">
                          {getCategoryIcon(doc.category)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-white">{doc.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                            <span className="font-mono text-sky-400">{doc.extension.toUpperCase()}</span>
                            <span>·</span>
                            <span>{formatBytes(doc.size)}</span>
                            {doc.dimensions && (
                              <>
                                <span>·</span>
                                <span className="truncate">{doc.dimensions}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleToggleFavorite(doc)}
                          className={`rounded-lg p-2 hover:bg-slate-800 ${
                            doc.favorite ? 'text-amber-400' : 'text-slate-500'
                          }`}
                          title="Favorite"
                        >
                          <Star className="h-4 w-4" fill={doc.favorite ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={() => handleOpenShortcutModal(doc)}
                          className={`rounded-lg p-2 hover:bg-slate-800 ${
                            doc.pinned ? 'text-sky-400' : 'text-slate-500'
                          }`}
                          title="Add to Home Screen"
                        >
                          <Pin className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteDoc(doc)}
                          className="rounded-lg p-2 text-slate-500 hover:bg-red-950/60 hover:text-red-400"
                          title="Remove"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {bottomTab === 'convert' && (
          <ConversionCenter
            documents={documents}
            history={conversionHistory}
            initialDocId={converterDocId}
            onAddHistory={(rec) => setConversionHistory((prev) => [rec, ...prev])}
            onOpenConvertedCad={handleOpenConvertedCad}
          />
        )}

        {bottomTab === 'settings' && (
          <div className="mx-auto max-w-3xl px-4 py-6 space-y-5">
            <div>
              <h2 className="text-xl font-bold text-white">Settings &amp; Open-With Setup</h2>
              <p className="text-xs text-slate-400 mt-1">
                SN CAD Reader Pro – Ultimate Edition · Package com.sn.cadreaderpro
              </p>
            </div>

            {/* Open From WhatsApp & File Manager Card */}
            <div className="rounded-2xl border border-sky-500/30 bg-[#081020] p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 shrink-0">
                    <Share2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">
                      WhatsApp &amp; File Manager se Direct Open Karein
                    </div>
                    <div className="text-xs text-slate-400">
                      Web App Manifest File Handlers + Share Target configured
                    </div>
                  </div>
                </div>
                <PWAInstallButton compact />
              </div>

              <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  Pehle upar <strong>Install App</strong> dabakar (ya Chrome menu → <strong>Add to Home screen / Install app</strong>) is app ko apne phone me install karein.
                </li>
                <li>
                  Ab <strong>WhatsApp</strong>, <strong>File Manager</strong>, ya <strong>Downloads</strong> me koi bhi <strong>PDF, DXF, DWG, SVG, STL, OBJ, GLB</strong> file select karke <strong>Share</strong> dabayein → list me <strong>SN CAD Reader Pro</strong> suggest hoga!
                </li>
                <li>
                  Chrome/Desktop par file par right-click → <strong>Open with → SN CAD Reader Pro</strong> bhi active hai.
                </li>
              </ol>

              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400">
                    Native Android APK ke liye AndroidManifest.xml intent-filter
                  </span>
                  <button
                    onClick={copyManifestSnippet}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                  >
                    {copiedManifest ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedManifest ? 'Copied' : 'Copy XML'}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-[#050a14] p-3 font-mono text-[10px] leading-relaxed text-sky-300 border border-slate-800">
                  {ANDROID_INTENT_SNIPPET}
                </pre>
              </div>
            </div>

            {/* CAD & Measurement Preferences */}
            <div className="rounded-2xl border border-slate-800 bg-[#081020] divide-y divide-slate-800/80">
              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-sm font-medium text-white">Default Measurement Unit</div>
                  <div className="text-xs text-slate-400">2D CAD measurement tools ke liye unit</div>
                </div>
                <select
                  value={settings.defaultUnit}
                  onChange={(e) => setSettings({ ...settings, defaultUnit: e.target.value as UnitType })}
                  className="rounded-lg border border-slate-700 bg-[#050a14] px-3 py-1.5 text-xs text-white"
                >
                  {['mm', 'cm', 'm', 'km', 'in', 'ft', 'yd'].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-sm font-medium text-white">CAD Canvas Background</div>
                  <div className="text-xs text-slate-400">Model space drawing backdrop</div>
                </div>
                <select
                  value={settings.drawingBg}
                  onChange={(e) =>
                    setSettings({ ...settings, drawingBg: e.target.value as AppSettings['drawingBg'] })
                  }
                  className="rounded-lg border border-slate-700 bg-[#050a14] px-3 py-1.5 text-xs text-white"
                >
                  <option value="#030712">Deep Black</option>
                  <option value="#0f172a">Blueprint Navy</option>
                  <option value="#1e293b">Slate Gray</option>
                  <option value="#ffffff">Paper White</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-sm font-medium text-white">Decimal Precision</div>
                  <div className="text-xs text-slate-400">Measurement decimal places</div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={6}
                  value={settings.decimalPlaces}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      decimalPlaces: Math.max(0, Math.min(6, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-[#050a14] px-3 py-1.5 text-right text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-between p-4">
                <div>
                  <div className="text-sm font-medium text-white">Object Snapping</div>
                  <div className="text-xs text-slate-400">Endpoint, midpoint &amp; center snap</div>
                </div>
                <button
                  onClick={() => setSettings({ ...settings, snapEnabled: !settings.snapEnabled })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    settings.snapEnabled ? 'bg-emerald-600 text-white' : 'border border-slate-700 text-slate-400'
                  }`}
                >
                  {settings.snapEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Floating Action Buttons (matching screenshot's blue circular Search FAB + Add File FAB) */}
      {bottomTab === 'drawings' && (
        <div className="fixed bottom-20 right-4 z-30 flex flex-col items-center gap-3">
          <label
            htmlFor="sn-universal-file-input"
            title="Add File from File Manager / WhatsApp"
            aria-label="Add File"
            className="cursor-pointer flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-950/60 hover:bg-emerald-400 active:scale-95 transition-transform"
          >
            <Plus className="h-6 w-6" />
          </label>
          <button
            onClick={() => setSearchOpen((o) => !o)}
            title="Search drawings & files"
            aria-label="Search files"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500 text-white shadow-lg shadow-sky-950/60 hover:bg-sky-400 active:scale-95 transition-transform"
          >
            <Search className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Clean Bottom Navigation Bar (inspired by uploaded screenshot) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800 bg-[#050a14]/98">
        <div className="mx-auto flex max-w-5xl items-center justify-around py-2">
          <button
            onClick={() => setBottomTab('drawings')}
            className={`flex flex-col items-center gap-1 px-4 py-1 text-[11px] font-semibold transition-colors ${
              bottomTab === 'drawings' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="h-5 w-5" />
            <span>Local Drawings</span>
          </button>

          <button
            onClick={() => setBottomTab('convert')}
            className={`flex flex-col items-center gap-1 px-4 py-1 text-[11px] font-semibold transition-colors ${
              bottomTab === 'convert' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowRightLeft className="h-5 w-5" />
            <span>Convert</span>
          </button>

          <button
            onClick={() => setBottomTab('settings')}
            className={`flex flex-col items-center gap-1 px-4 py-1 text-[11px] font-semibold transition-colors ${
              bottomTab === 'settings' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SettingsIcon className="h-5 w-5" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />

      {shortcutModalDoc && (
        <AddToHomeScreenModal
          doc={shortcutModalDoc}
          onClose={() => setShortcutModalDoc(null)}
          onSaveShortcut={handleSaveShortcut}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-sky-500/40 bg-[#050a14] px-4 py-2 text-xs font-medium text-sky-200 shadow-xl whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
