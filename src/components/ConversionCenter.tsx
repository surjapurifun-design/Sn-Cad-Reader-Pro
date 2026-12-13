import React, { useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Compass,
  Download,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { ConversionRecord, DocumentItem } from '../types';
import { dxfToSvg, parseDxf } from '../utils/dxfParser';
import { convertDwgToDxf, parseDwgBuffer } from '../utils/dwgParser';
import { exportCadToVectorPdf } from '../utils/cadPdfConverter';
import { convertPdfPageToCad } from '../utils/pdfToCadConverter';
import { formatBytes } from '../utils/formatDetector';

interface ConversionCenterProps {
  documents: DocumentItem[];
  history: ConversionRecord[];
  initialDocId?: string;
  onAddHistory: (record: ConversionRecord) => void;
  onOpenConvertedCad?: (fileName: string, dxfText: string) => void;
}

export const ConversionCenter: React.FC<ConversionCenterProps> = ({
  documents,
  history,
  initialDocId,
  onAddHistory,
  onOpenConvertedCad,
}) => {
  const convertibleDocs = documents.filter(
    (d) =>
      ['dwg', 'dxf', 'pdf', 'svg', 'png', 'jpg', 'jpeg', 'webp'].includes(d.extension.toLowerCase()) &&
      (d.textContent || d.dataUrl || d.rawBytes)
  );
  const [selectedId, setSelectedId] = useState(initialDocId || convertibleDocs[0]?.id || '');
  const selectedDoc = convertibleDocs.find((d) => d.id === selectedId) || convertibleDocs[0];

  const getTargetsForExt = (ext: string) => {
    const e = ext.toLowerCase();
    if (e === 'dwg') return ['PDF', 'DXF', 'SVG'];
    if (e === 'dxf') return ['PDF', 'SVG', 'JSON'];
    if (e === 'pdf') return ['CAD (.DXF)'];
    if (e === 'svg') return ['PNG', 'JPEG'];
    return ['PNG', 'JPEG', 'WEBP'];
  };

  const availableTargets = selectedDoc ? getTargetsForExt(selectedDoc.extension) : [];
  const [target, setTarget] = useState<string>(availableTargets[0] || 'PDF');
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [pdfScaleRatio, setPdfScaleRatio] = useState<number>(100);
  const [pdfColorMode, setPdfColorMode] = useState<'original' | 'bw'>('original');
  const [pdfPaper, setPdfPaper] = useState<'auto' | 'a4' | 'a3'>('a3');
  const [quality, setQuality] = useState(0.92);
  const [converting, setConverting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [readyCadOutput, setReadyCadOutput] = useState<{ fileName: string; dxfText: string } | null>(null);

  const handleConvert = async () => {
    setStatusMsg(null);
    setErrorMsg(null);
    setReadyCadOutput(null);
    if (!selectedDoc) {
      setErrorMsg('Please select a supported source file first.');
      return;
    }

    setConverting(true);
    try {
      let blob: Blob;
      const ext = selectedDoc.extension.toLowerCase();
      const outExt = target === 'CAD (.DXF)' ? 'dxf' : target.toLowerCase();
      const outName =
        selectedDoc.name.replace(/\.[^.]+$/, '') +
        (target === 'CAD (.DXF)' ? '_CAD.dxf' : '.' + outExt);

      if (ext === 'dwg') {
        const buf =
          selectedDoc.rawBytes ||
          (selectedDoc.dataUrl ? await (await fetch(selectedDoc.dataUrl)).arrayBuffer() : null);
        if (!buf) throw new Error('DWG source bytes unavailable.');
        if (target === 'PDF') {
          const parsed = await parseDwgBuffer(buf);
          blob = exportCadToVectorPdf(parsed, {
            paperSize: pdfPaper,
            orientation: 'landscape',
            colorMode: pdfColorMode,
            background: 'white',
            includeMeasurements: false,
            includeAnnotations: false,
            title: selectedDoc.name,
          });
        } else if (target === 'DXF') {
          const dxfText = await convertDwgToDxf(buf);
          if (!dxfText) throw new Error('LibreDWG could not generate DXF for this file.');
          blob = new Blob([dxfText], { type: 'application/dxf' });
        } else {
          const parsed = await parseDwgBuffer(buf);
          blob = new Blob([dxfToSvg(parsed)], { type: 'image/svg+xml' });
        }
      } else if (ext === 'dxf' && selectedDoc.textContent) {
        const parsed = parseDxf(selectedDoc.textContent);
        if (target === 'PDF') {
          blob = exportCadToVectorPdf(parsed, {
            paperSize: pdfPaper,
            orientation: 'landscape',
            colorMode: pdfColorMode,
            background: 'white',
            includeMeasurements: false,
            includeAnnotations: false,
            title: selectedDoc.name,
          });
        } else if (target === 'SVG') {
          blob = new Blob([dxfToSvg(parsed)], { type: 'image/svg+xml' });
        } else {
          blob = new Blob([JSON.stringify(parsed, null, 2)], { type: 'application/json' });
        }
      } else if (ext === 'pdf') {
        const source = selectedDoc.rawBytes || selectedDoc.dataUrl;
        if (!source) throw new Error('PDF source bytes unavailable.');
        const res = await convertPdfPageToCad(source, pdfPage, pdfScaleRatio);
        if (res.parsed.entities.length === 0) {
          throw new Error('Is PDF page me koi line ya text detect nahi hua.');
        }
        blob = new Blob([res.dxfText], { type: 'application/dxf' });
        setReadyCadOutput({ fileName: outName, dxfText: res.dxfText });
      } else if (ext === 'svg' && selectedDoc.textContent) {
        const img = new Image();
        const svgBlob = new Blob([selectedDoc.textContent], { type: 'image/svg+xml;charset=utf-8' });
        const svgUrl = URL.createObjectURL(svgBlob);
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('SVG rasterization failed.'));
          img.src = svgUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 1200;
        canvas.height = img.height || 800;
        const ctx = canvas.getContext('2d')!;
        if (target === 'JPEG') {
          ctx.fillStyle = '#050a14';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(svgUrl);
        const mime = target === 'JPEG' ? 'image/jpeg' : 'image/png';
        blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), mime, quality));
      } else if (selectedDoc.dataUrl) {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image decoding failed.'));
          img.src = selectedDoc.dataUrl!;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        if (target === 'JPEG') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0);
        const mime = target === 'JPEG' ? 'image/jpeg' : target === 'WEBP' ? 'image/webp' : 'image/png';
        blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), mime, quality));
      } else {
        throw new Error('No source data available for client-side conversion.');
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      a.click();
      URL.revokeObjectURL(url);

      onAddHistory({
        id: `conv-${Date.now()}`,
        sourceName: selectedDoc.name,
        sourceFormat: selectedDoc.extension.toUpperCase(),
        targetFormat: outExt.toUpperCase(),
        sourceSize: selectedDoc.size,
        outputSize: blob.size,
        status: 'completed',
        createdAt: new Date().toLocaleTimeString(),
      });
      setStatusMsg(`Converted ${selectedDoc.name} → ${outName} (${formatBytes(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-white">DWG ↔ PDF &amp; File Conversion Center</h2>
        <p className="mt-1 text-xs sm:text-sm text-slate-400">
          100% Real offline DWG/DXF → Vector PDF, PDF → Vector CAD (with mm measure &amp; 2-point fix), DWG → DXF/SVG, aur Image conversion.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#081020] p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Source File</label>
            <select
              value={selectedDoc?.id || ''}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setReadyCadOutput(null);
                const next = convertibleDocs.find((d) => d.id === e.target.value);
                if (next) {
                  setTarget(getTargetsForExt(next.extension)[0]);
                }
              }}
              className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            >
              {convertibleDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.extension.toUpperCase()} · {formatBytes(d.size)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Target Format</label>
              <div className="flex flex-wrap gap-2">
                {availableTargets.map((t) => (
                  <button
                    key={t}
                    onClick={() => setTarget(t)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      target === t
                        ? 'border-sky-500 bg-sky-600 text-white'
                        : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {target === 'PDF' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Sheet</span>
                  <select
                    value={pdfPaper}
                    onChange={(e) => setPdfPaper(e.target.value as 'auto' | 'a4' | 'a3')}
                    className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1.5 text-xs text-white"
                  >
                    <option value="a3">A3</option>
                    <option value="a4">A4</option>
                    <option value="auto">Auto</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Color</span>
                  <select
                    value={pdfColorMode}
                    onChange={(e) => setPdfColorMode(e.target.value as 'original' | 'bw')}
                    className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1.5 text-xs text-white"
                  >
                    <option value="original">Color</option>
                    <option value="bw">B / W</option>
                  </select>
                </label>
              </div>
            )}

            {target === 'CAD (.DXF)' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">PDF Page</span>
                  <input
                    type="number"
                    min={1}
                    value={pdfPage}
                    onChange={(e) => setPdfPage(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Scale (1:N)</span>
                  <input
                    type="number"
                    min={0.1}
                    step="any"
                    value={pdfScaleRatio}
                    onChange={(e) => setPdfScaleRatio(Math.max(0.1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-700 bg-[#050a14] px-2 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
            )}

            {(target === 'JPEG' || target === 'WEBP') && (
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Quality ({Math.round(quality * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.4}
                  max={1}
                  step={0.02}
                  value={quality}
                  onChange={(e) => setQuality(parseFloat(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              {target === 'CAD (.DXF)'
                ? 'PDF se real vector lines aur text extract honge. Open karne ke baad aap kisi bhi wall ke 2 corners par measure karke red ✎ se exact mm scale fix & save kar sakte hain.'
                : target === 'PDF'
                ? 'DWG/DXF se 100% real sharp vector PDF banega (zoom karne par blur nahi hoga).'
                : 'Converting vector CAD geometry to raster images (PNG/JPEG) removes editable layer and entity data.'}
            </span>
          </div>

          <button
            onClick={handleConvert}
            disabled={converting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60 transition-colors"
          >
            {converting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
            {converting ? 'Converting...' : `Convert & Download ${target}`}
          </button>

          {readyCadOutput && onOpenConvertedCad && (
            <button
              onClick={() => onOpenConvertedCad(readyCadOutput.fileName, readyCadOutput.dxfText)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 transition-colors"
            >
              <Compass className="h-4 w-4" /> Open Converted CAD &amp; Measure (mm)
            </button>
          )}

          {statusMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#081020] p-5 flex flex-col">
          <h3 className="text-sm font-semibold text-white mb-3">Conversion History</h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500">No conversions run yet in this session.</p>
          ) : (
            <div className="space-y-2.5 overflow-y-auto max-h-80">
              {history.map((h) => (
                <div key={h.id} className="rounded-lg border border-slate-800 bg-[#050a14] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white truncate max-w-[160px]">{h.sourceName}</span>
                    <span className="text-sky-400 font-mono">
                      {h.sourceFormat} → {h.targetFormat}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>
                      {formatBytes(h.sourceSize)} → {formatBytes(h.outputSize)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <Download className="h-3 w-3" /> {h.createdAt}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
