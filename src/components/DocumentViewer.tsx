import React, { useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Download,
  FileWarning,
  Home,
  RotateCw,
  ZoomIn,
  ZoomOut,
  ArrowRightLeft,
} from 'lucide-react';
import { DocumentItem } from '../types';
import { detectFormat, formatBytes } from '../utils/formatDetector';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { PdfToCadModal } from './PdfToCadModal';

interface DocumentViewerProps {
  doc: DocumentItem;
  onBack: () => void;
  onAddToHomeScreen: (doc: DocumentItem) => void;
  onOpenConverter: (doc: DocumentItem) => void;
  onOpenConvertedCad?: (fileName: string, dxfText: string) => void;
}

export const DocumentViewer: React.FC<DocumentViewerProps> = ({
  doc,
  onBack,
  onAddToHomeScreen,
  onOpenConverter,
  onOpenConvertedCad,
}) => {
  const format = detectFormat(doc.name);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pdfToCadOpen, setPdfToCadOpen] = useState(false);

  const handleDownload = () => {
    const href =
      doc.dataUrl ||
      (doc.textContent ? URL.createObjectURL(new Blob([doc.textContent], { type: 'text/plain' })) : '');
    if (!href) return;
    const a = document.createElement('a');
    a.href = href;
    a.download = doc.name;
    a.click();
    if (!doc.dataUrl) URL.revokeObjectURL(href);
  };

  return (
    <div className="flex h-full flex-col bg-[#050a14] text-slate-100">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#081020] px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{doc.name}</div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              {format.label} · {formatBytes(doc.size)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {doc.category === 'pdf' && onOpenConvertedCad && (
            <button
              onClick={() => setPdfToCadOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              <Compass className="h-3.5 w-3.5" /> PDF → CAD (Measure)
            </button>
          )}
          {doc.category === 'image' && (
            <>
              <button
                onClick={() => setZoom((z) => Math.min(5, z * 1.2))}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(0.25, z * 0.8))}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            </>
          )}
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
          {(doc.dataUrl || doc.textContent) && (
            <button
              onClick={handleDownload}
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" /> Export
            </button>
          )}
        </div>
      </div>

      {/* Viewer Body */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {doc.category === 'pdf' && (doc.rawBytes || doc.dataUrl) ? (
          <PdfCanvasViewer dataUrl={doc.dataUrl} rawBytes={doc.rawBytes} fileName={doc.name} />
        ) : doc.category === 'image' && doc.dataUrl ? (
          <div className="flex h-full w-full items-center justify-center overflow-auto bg-[#030712] p-4">
            <img
              src={doc.dataUrl}
              alt={doc.name}
              style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
              className="max-h-full max-w-full object-contain transition-transform duration-150"
            />
          </div>
        ) : doc.textContent !== undefined && format.supportStatus === 'full' ? (
          <div className="h-full overflow-auto p-4">
            <div className="mx-auto max-w-4xl rounded-xl border border-slate-800 bg-[#0b1424] p-5">
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-200">
                {doc.textContent}
              </pre>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-4">
            <div className="max-w-lg rounded-2xl border border-amber-500/30 bg-[#0b1424] p-6 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <FileWarning className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold text-white">
                {format.supportStatus === 'requires-sdk'
                  ? 'Native CAD SDK Required (.DWG / .STEP)'
                  : 'Format Not Directly Supported Offline'}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{format.engineNote}</p>
              <div className="mt-4 rounded-lg border border-slate-800 bg-[#050a14] p-3 text-left text-[11px] text-slate-400">
                <div>
                  File: <span className="text-slate-200">{doc.name}</span>
                </div>
                <div className="mt-1">
                  Detected Format:{' '}
                  <span className="text-sky-400">
                    {format.label} (.{format.extension})
                  </span>
                </div>
                <div className="mt-1">
                  Size: <span className="text-slate-200 tabular-nums">{formatBytes(doc.size)}</span>
                </div>
              </div>
              {format.convertibleTo.length > 0 && (
                <button
                  onClick={() => onOpenConverter(doc)}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" /> Open Conversion Center
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {pdfToCadOpen && onOpenConvertedCad && (
        <PdfToCadModal
          initialPdfDoc={doc}
          availablePdfDocs={[doc]}
          onClose={() => setPdfToCadOpen(false)}
          onOpenConvertedCad={onOpenConvertedCad}
        />
      )}
    </div>
  );
};
