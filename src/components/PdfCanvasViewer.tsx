import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Loader2,
  Rows3,
  Square,
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';

interface PdfCanvasViewerProps {
  dataUrl?: string;
  rawBytes?: ArrayBuffer;
  fileName: string;
}

interface PdfPageCanvasProps {
  pdf: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  containerWidth: number;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdf,
  pageNumber,
  scale,
  rotation,
  containerWidth,
  onCanvasReady,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let cancelled = false;
    setPageError(null);

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const availWidth = Math.max(240, (containerWidth || window.innerWidth) - 24);
        const baseViewport = page.getViewport({ scale: 1, rotation });
        const fitScale = availWidth / baseViewport.width;
        const effectiveScale = Math.max(0.35, fitScale * scale);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: effectiveScale * dpr, rotation });
        const cssViewport = page.getViewport({ scale: effectiveScale, rotation });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = `${Math.max(1, Math.floor(cssViewport.width))}px`;
        canvas.style.height = `${Math.max(1, Math.floor(cssViewport.height))}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        await renderTask.promise;
        if (!cancelled && onCanvasReady) {
          onCanvasReady(canvas);
        }
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name;
        if (!cancelled && name !== 'RenderingCancelledException') {
          setPageError(err instanceof Error ? err.message : 'Error rendering page');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [pdf, pageNumber, scale, rotation, containerWidth, onCanvasReady]);

  if (pageError) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-[#0b1424] px-4 py-6 text-xs text-red-300">
        Page {pageNumber}: {pageError}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
      <canvas ref={canvasRef} className="rounded-lg shadow-2xl bg-white" />
      <span className="font-mono text-[10px] text-slate-500 tabular-nums">Page {pageNumber}</span>
    </div>
  );
};

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({ dataUrl, rawBytes, fileName }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [viewMode, setViewMode] = useState<'continuous' | 'single'>('continuous');
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordAttempt, setPasswordAttempt] = useState<string | undefined>(undefined);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.round(el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadedPdf: pdfjsLib.PDFDocumentProxy | null = null;
    setLoading(true);
    setError(null);
    setNeedsPassword(false);
    setPdfDoc(null);

    (async () => {
      try {
        let bytes: Uint8Array;
        if (rawBytes && rawBytes.byteLength > 0) {
          bytes = new Uint8Array(rawBytes.slice(0));
        } else if (dataUrl) {
          const res = await fetch(dataUrl);
          const buf = await res.arrayBuffer();
          bytes = new Uint8Array(buf);
        } else {
          throw new Error('PDF file data missing.');
        }

        const loadingTask = pdfjsLib.getDocument({
          data: bytes,
          password: passwordAttempt,
        });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          void pdf.cleanup();
          return;
        }
        loadedPdf = pdf;
        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        setPageNumber(1);
        // For huge PDFs (>25 pages), default to single-page mode for instant mobile speed
        setViewMode(pdf.numPages > 25 ? 'single' : 'continuous');
        setLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name || '';
        if (name === 'PasswordException') {
          setNeedsPassword(true);
          setLoading(false);
        } else {
          setError(err instanceof Error ? err.message : 'PDF file could not be opened.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (loadedPdf) {
        void loadedPdf.cleanup();
      }
    };
  }, [dataUrl, rawBytes, passwordAttempt]);

  const exportPagePng = () => {
    const canvas = activeCanvasRef.current || containerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.pdf$/i, '')}_page_${pageNumber}.png`;
    a.click();
  };

  if (needsPassword) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPasswordAttempt(passwordInput);
          }}
          className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#0b1424] p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-amber-400">
            <Lock className="h-5 w-5" />
            <h3 className="text-sm font-bold text-white">Password Protected PDF</h3>
          </div>
          <p className="text-xs text-slate-400">Is PDF ko open karne ke liye password enter karein.</p>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Enter PDF password"
            className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500"
          >
            Unlock PDF
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* PDF Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#081020] px-3 py-2 shrink-0">
        <div className="flex items-center gap-1.5">
          {viewMode === 'single' ? (
            <>
              <button
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-35"
                title="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 font-mono text-xs text-slate-200 tabular-nums">
                {numPages > 0 ? `${pageNumber} / ${numPages}` : '—'}
              </span>
              <button
                onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                disabled={pageNumber >= numPages}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-35"
                title="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </>
          ) : (
            <span className="px-1 font-mono text-xs text-slate-300 tabular-nums">
              {numPages > 0 ? `${numPages} ${numPages === 1 ? 'Page' : 'Pages'}` : 'Loading...'}
            </span>
          )}

          {numPages > 1 && (
            <button
              onClick={() => setViewMode((m) => (m === 'continuous' ? 'single' : 'continuous'))}
              className="flex items-center gap-1 rounded-lg border border-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              title="Switch continuous / single page mode"
            >
              {viewMode === 'continuous' ? <Square className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{viewMode === 'continuous' ? 'Single' : 'Scroll'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.2).toFixed(2))))}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-200 hover:bg-slate-800"
            title="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="font-mono text-[11px] text-slate-300 tabular-nums w-11 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={() => setScale((s) => Math.min(3.5, Number((s + 0.2).toFixed(2))))}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-200 hover:bg-slate-800"
            title="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-200 hover:bg-slate-800"
            title="Rotate 90°"
          >
            <RotateCw className="h-4 w-4" />
          </button>
          <button
            onClick={exportPagePng}
            disabled={loading || numPages === 0}
            className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> PNG
          </button>
        </div>
      </div>

      {/* Canvas Pages Container */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-auto bg-[#030712] p-3 flex flex-col items-center gap-4"
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-xs text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            <span>Opening PDF...</span>
          </div>
        ) : error ? (
          <div className="max-w-md rounded-xl border border-red-500/40 bg-[#0b1424] p-5 text-center space-y-2">
            <div className="text-sm font-semibold text-red-300">PDF Open Error</div>
            <p className="text-xs text-slate-300">{error}</p>
          </div>
        ) : pdfDoc && viewMode === 'single' ? (
          <PdfPageCanvas
            pdf={pdfDoc}
            pageNumber={pageNumber}
            scale={scale}
            rotation={rotation}
            containerWidth={containerWidth}
            onCanvasReady={(c) => {
              activeCanvasRef.current = c;
            }}
          />
        ) : pdfDoc ? (
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((p) => (
            <PdfPageCanvas
              key={p}
              pdf={pdfDoc}
              pageNumber={p}
              scale={scale}
              rotation={rotation}
              containerWidth={containerWidth}
              onCanvasReady={(c) => {
                if (p === 1) activeCanvasRef.current = c;
              }}
            />
          ))
        ) : null}
      </div>
    </div>
  );
};
