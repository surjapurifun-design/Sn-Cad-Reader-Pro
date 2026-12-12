import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Loader2,
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  dataUrl: string;
  fileName: string;
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({ dataUrl, fileName }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.2);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordAttempt, setPasswordAttempt] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNeedsPassword(false);

    (async () => {
      try {
        const res = await fetch(dataUrl);
        const arrayBuffer = await res.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
          password: passwordAttempt,
        });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          void pdf.cleanup();
          return;
        }
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        setPageNumber(1);
        setLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name || '';
        if (name === 'PasswordException') {
          setNeedsPassword(true);
          setLoading(false);
        } else {
          setError(err instanceof Error ? err.message : 'PDF file could not be rendered.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
    };
  }, [dataUrl, passwordAttempt]);

  useEffect(() => {
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || loading || numPages === 0) return;

    let renderTask: pdfjsLib.RenderTask | null = null;
    let cancelled = false;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const containerWidth = containerRef.current?.clientWidth || window.innerWidth;
        const baseViewport = page.getViewport({ scale: 1, rotation });
        const fitScale = Math.max(0.5, (containerWidth - 32) / baseViewport.width);
        const effectiveScale = fitScale * scale;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: effectiveScale * dpr, rotation });
        const cssViewport = page.getViewport({ scale: effectiveScale, rotation });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        await renderTask.promise;
      } catch (err: unknown) {
        const msg = (err as { name?: string })?.name;
        if (msg !== 'RenderingCancelledException') {
          setError(err instanceof Error ? err.message : 'Error rendering PDF page.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pageNumber, scale, rotation, loading, numPages]);

  const exportPagePng = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#081020] px-3 py-2">
        <div className="flex items-center gap-1.5">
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
            <Download className="h-3.5 w-3.5" /> Page PNG
          </button>
        </div>
      </div>

      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-auto bg-[#030712] p-4 flex justify-center items-start"
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-xs text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            <span>Rendering PDF page...</span>
          </div>
        ) : error ? (
          <div className="max-w-md rounded-xl border border-red-500/40 bg-[#0b1424] p-5 text-center text-xs text-red-300">
            {error}
          </div>
        ) : (
          <canvas ref={canvasRef} className="rounded-lg shadow-2xl bg-white" />
        )}
      </div>
    </div>
  );
};
