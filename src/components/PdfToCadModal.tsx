import React, { useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Compass,
  Download,
  FileText,
  Loader2,
  Scale,
  Upload,
  X,
} from 'lucide-react';
import { DocumentItem } from '../types';
import { convertPdfPageToCad, PdfToCadResult } from '../utils/pdfToCadConverter';

interface PdfToCadModalProps {
  initialPdfDoc?: DocumentItem | null;
  availablePdfDocs?: DocumentItem[];
  onClose: () => void;
  onOpenConvertedCad: (fileName: string, dxfText: string) => void;
}

const SCALE_PRESETS = [
  { label: '1 : 100 (Floor Plan)', value: 100 },
  { label: '1 : 50 (Room Detail)', value: 50 },
  { label: '1 : 200 (Site Plan)', value: 200 },
  { label: '1 : 1 (Paper mm)', value: 1 },
];

export const PdfToCadModal: React.FC<PdfToCadModalProps> = ({
  initialPdfDoc,
  availablePdfDocs = [],
  onClose,
  onOpenConvertedCad,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string>(
    initialPdfDoc?.id || availablePdfDocs[0]?.id || ''
  );
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scaleRatio, setScaleRatio] = useState<number>(100);
  const [converting, setConverting] = useState(false);
  const [result, setResult] = useState<PdfToCadResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeDoc =
    availablePdfDocs.find((d) => d.id === selectedDocId) || initialPdfDoc || null;

  const sourceName = pickedFile?.name || activeDoc?.name || '';

  const handleConvert = async () => {
    setError(null);
    setResult(null);
    setConverting(true);

    try {
      let source: ArrayBuffer | string | null = null;
      if (pickedFile) {
        source = await pickedFile.arrayBuffer();
      } else if (activeDoc?.rawBytes && activeDoc.rawBytes.byteLength > 0) {
        source = activeDoc.rawBytes;
      } else if (activeDoc?.dataUrl) {
        source = activeDoc.dataUrl;
      }

      if (!source) {
        throw new Error('Pehle koi PDF file select karein ya Device se pick karein.');
      }

      const res = await convertPdfPageToCad(source, pageNumber, scaleRatio);
      if (res.parsed.entities.length === 0) {
        throw new Error('Is PDF page me koi line ya text detect nahi hua.');
      }
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF to CAD conversion failed.');
    } finally {
      setConverting(false);
    }
  };

  const outBaseName = (sourceName || 'Converted_Plan').replace(/\.pdf$/i, '');
  const outCadFileName = `${outBaseName}_CAD.dxf`;

  const handleDownloadDxf = () => {
    if (!result) return;
    const blob = new Blob([result.dxfText], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outCadFileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0b1322] text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) {
              setPickedFile(f);
              setResult(null);
              setError(null);
            }
          }}
        />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#070d19] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 shrink-0">
              <ArrowRightLeft className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">PDF → CAD (DWG/DXF) Converter</h3>
              <p className="text-[11px] text-slate-400 truncate">
                Real vector lines + text extract · 100% mm measure &amp; 2-point fix
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 max-h-[82dvh] overflow-y-auto">
          {/* Source PDF Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300">Source PDF File</label>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-sky-500/50 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
              >
                <Upload className="h-3 w-3" /> Pick PDF from Phone
              </button>
            </div>

            {pickedFile ? (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="truncate font-medium text-emerald-200">{pickedFile.name}</span>
                </div>
                <button
                  onClick={() => setPickedFile(null)}
                  className="text-[11px] text-slate-400 hover:text-white shrink-0 ml-2"
                >
                  Change
                </button>
              </div>
            ) : availablePdfDocs.length > 0 ? (
              <select
                value={selectedDocId}
                onChange={(e) => {
                  setSelectedDocId(e.target.value);
                  setResult(null);
                }}
                className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              >
                {availablePdfDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            ) : activeDoc ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white">
                <FileText className="h-4 w-4 text-red-400 shrink-0" />
                <span className="truncate">{activeDoc.name}</span>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-600 bg-[#050a14] py-4 text-xs text-slate-300 hover:border-sky-500"
              >
                <Upload className="h-4 w-4 text-sky-400" /> Tap to select a PDF drawing
              </button>
            )}
          </div>

          {/* Page & Initial Drawing Scale */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-400">PDF Page Number</span>
              <input
                type="number"
                min={1}
                value={pageNumber}
                onChange={(e) => setPageNumber(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-400">Print Scale (1 : N)</span>
              <input
                type="number"
                min={0.1}
                step="any"
                value={scaleRatio}
                onChange={(e) => setScaleRatio(Math.max(0.1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SCALE_PRESETS.map((p) => (
              <button
                key={p.value}
                onClick={() => setScaleRatio(p.value)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  scaleRatio === p.value
                    ? 'border-sky-400 bg-sky-600/25 text-sky-200'
                    : 'border-slate-800 bg-[#050a14] text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200/95 leading-relaxed flex items-start gap-2">
            <Scale className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Convert hone ke baad CAD Viewer me agar koi bhi measurement alag aaye, to 2 corners par measure karke red <strong>✎</strong> button se exact mm likhkar <strong>Fix Scale &amp; Save</strong> kar sakte hain!
            </span>
          </div>

          {/* Convert Action */}
          <button
            onClick={handleConvert}
            disabled={converting || !sourceName}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {converting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Extracting Vector CAD Geometry...
              </>
            ) : (
              <>
                <Compass className="h-4 w-4" /> Convert PDF to Vector CAD
              </>
            )}
          </button>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* Result Ready Card */}
          {result && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-200">
                  <div className="font-bold">CAD Drawing Ready ({outCadFileName})</div>
                  <div className="mt-0.5 text-[11px] text-emerald-300/90 font-mono">
                    Lines/Paths: {result.vectorLineCount} · Text Labels: {result.textCount} · Unit: mm
                    {result.usedRasterFallback ? ' · Scanned PDF Traced' : ' · True Vector'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    onOpenConvertedCad(outCadFileName, result.dxfText);
                    onClose();
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <Compass className="h-3.5 w-3.5" /> Open &amp; Measure
                </button>
                <button
                  onClick={handleDownloadDxf}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-[#050a14] py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 text-sky-400" /> Save .DXF File
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
