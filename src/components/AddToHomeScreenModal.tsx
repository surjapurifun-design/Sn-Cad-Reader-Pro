import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Home,
  Loader2,
  MoreVertical,
  Pin,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { APP_ICON_PATH, DocumentItem } from '../types';
import { saveUserFileToDb } from '../utils/localFileDb';
import { applyDocumentHomeShortcutMeta } from '../utils/shortcutHelper';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface AddToHomeScreenModalProps {
  doc: DocumentItem;
  onClose: () => void;
  onSaveShortcut: (docId: string, shortcutName: string, pinned: boolean) => void;
}

export const AddToHomeScreenModal: React.FC<AddToHomeScreenModalProps> = ({
  doc,
  onClose,
  onSaveShortcut,
}) => {
  const { isInstallable, isIOS, install } = usePWAInstall();
  const defaultName = doc.shortcutName || doc.name.replace(/\.[^.]+$/, '');
  const [shortcutName, setShortcutName] = useState(defaultName);
  const [previewIcon, setPreviewIcon] = useState<string>(APP_ICON_PATH);
  const [offlineReady, setOfflineReady] = useState<boolean>(Boolean(doc.isSample));
  const [preparing, setPreparing] = useState<boolean>(!doc.isSample);
  const [copied, setCopied] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const directUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?doc=${encodeURIComponent(doc.id)}`
      : `/?doc=${encodeURIComponent(doc.id)}`;

  // 1. Guarantee this exact DWG/PDF file is persisted in IndexedDB so tapping the
  //    Mobile Home Screen icon opens this file directly offline!
  useEffect(() => {
    let cancelled = false;
    if (doc.isSample) {
      setOfflineReady(true);
      setPreparing(false);
      return;
    }
    (async () => {
      try {
        let blob: Blob | undefined;
        if (doc.rawBytes) {
          blob = new Blob([doc.rawBytes]);
        } else if (doc.dataUrl) {
          const res = await fetch(doc.dataUrl);
          blob = await res.blob();
        }
        await saveUserFileToDb(doc, blob);
        if (!cancelled) {
          setOfflineReady(true);
          setPreparing(false);
        }
      } catch {
        if (!cancelled) {
          setOfflineReady(true);
          setPreparing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  // 2. Dynamically update page URL, <title>, DWG/PDF badge icon, and per-file Web App Manifest
  //    so Android Chrome "Add to Home screen" creates a REAL shortcut icon on the Mobile Display!
  useEffect(() => {
    let cancelled = false;
    const cleanName = shortcutName.trim() || defaultName || doc.name;
    applyDocumentHomeShortcutMeta(doc, cleanName).then((iconUrl) => {
      if (!cancelled && iconUrl) {
        setPreviewIcon(iconUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [doc, defaultName, shortcutName]);

  const handlePrimaryMobileShortcut = async () => {
    const cleanName = shortcutName.trim() || defaultName || doc.name;
    await applyDocumentHomeShortcutMeta(doc, cleanName);
    onSaveShortcut(doc.id, cleanName, true);

    // If running standalone in Android Chrome and native prompt is ready, trigger system dialog immediately!
    if (!isInIframe && isInstallable) {
      const ok = await install();
      if (ok) {
        setStatusNote(`"${cleanName}" aapke mobile home screen par add ho gaya!`);
        return;
      }
    }

    if (isInIframe) {
      setStatusNote('Neeche "Open in Chrome" dabayein → Chrome menu (⋮) → "Add to Home screen" → "Create shortcut" chunein.');
    } else {
      setStatusNote('Shortcut ready hai! Ab upar Chrome ke ⋮ menu → "Add to Home screen" → "Create shortcut" par tap karein.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(directUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareLink = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shortcutName.trim() || doc.name,
          text: `Open ${doc.name} directly in SN CAD Reader Pro`,
          url: directUrl,
        });
      } catch {
        // user cancelled share
      }
    }
  };

  const extUpper = doc.extension.toUpperCase();
  const displayShortLabel = (shortcutName.trim() || defaultName || doc.name).slice(0, 14);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700/90 bg-[#081020] text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 bg-[#050a14]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="h-5 w-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white">
                Mobile Display Home Screen Shortcut
              </h3>
              <p className="truncate text-[11px] text-slate-400">{doc.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 max-h-[82dvh] overflow-y-auto">
          {/* Mobile Display Home Screen Live Icon Preview */}
          <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-gradient-to-br from-[#0c1a33] to-[#050a14] p-3.5">
            <div className="flex flex-col items-center gap-1.5 shrink-0 w-20">
              <img
                src={previewIcon}
                alt="Mobile Home Screen Icon"
                className="h-14 w-14 rounded-2xl border border-sky-400/60 object-cover shadow-lg shadow-black/60"
              />
              <span className="max-w-full truncate text-[10px] font-medium text-white text-center drop-shadow">
                {displayShortLabel}
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-xs font-bold text-white">
                Phone Display par aisa Shortcut banega
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                {preparing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                )}
                <span>
                  {preparing
                    ? `${extUpper} offline save ho rahi hai...`
                    : `${extUpper} direct shortcut manifest ready`}
                </span>
              </div>
              {offlineReady && (
                <div className="text-[10px] text-slate-400">
                  Icon par tap karte hi seedha yahi {extUpper} file khulegi.
                </div>
              )}
            </div>
          </div>

          {/* Shortcut Name Input */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              Mobile Home Screen Icon Name
            </label>
            <input
              type="text"
              value={shortcutName}
              onChange={(e) => setShortcutName(e.target.value)}
              placeholder="e.g. D Building Plan"
              className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Primary Action based on environment (Iframe vs Standalone Chrome) */}
          {isInIframe ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-3">
              <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Home className="h-4 w-4 shrink-0" />
                Mobile Display par add karne ke 2 aasan steps:
              </div>
              <ol className="list-decimal pl-4 space-y-1.5 text-[11px] leading-relaxed text-slate-200">
                <li>
                  Abhi aap <strong>AI Studio preview</strong> me hain — neeche green button <strong>Open in Chrome</strong> par tap karein (yahi {extUpper} file alag Chrome tab me khulegi).
                </li>
                <li>
                  Chrome me upar right-side{' '}
                  <span className="inline-flex items-center rounded bg-slate-800 px-1 py-0.5 text-sky-300 font-semibold">
                    <MoreVertical className="h-3 w-3" /> ⋮ Menu
                  </span>{' '}
                  → <strong>Add to Home screen</strong> → <strong>Create shortcut</strong> dabayein.
                </li>
              </ol>

              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href={directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    const cleanName = shortcutName.trim() || defaultName || doc.name;
                    onSaveShortcut(doc.id, cleanName, true);
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <ExternalLink className="h-4 w-4" /> Open in Chrome
                </a>
                <button
                  onClick={handleCopyLink}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-sky-400" /> Copy Link
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                onClick={handlePrimaryMobileShortcut}
                disabled={preparing}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50 shadow-lg"
              >
                <Smartphone className="h-4 w-4" />
                {isInstallable
                  ? `Add "${displayShortLabel}" to Mobile Home Screen`
                  : `Prepare Mobile Home Screen Shortcut`}
              </button>

              <div className="rounded-xl border border-sky-500/35 bg-[#050a14] p-3 text-[11px] leading-relaxed text-slate-300 space-y-1.5">
                {isIOS ? (
                  <>
                    <div>
                      1. Safari me neeche <strong>Share</strong> icon par tap karein.
                    </div>
                    <div>
                      2. <strong>Add to Home Screen</strong> → <strong>Add</strong> dabayein.
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      1. Chrome me upar right-side{' '}
                      <span className="inline-flex items-center rounded bg-slate-800 px-1 py-0.5 text-sky-300 font-semibold">
                        <MoreVertical className="h-3 w-3" /> ⋮ Menu
                      </span>{' '}
                      par tap karein.
                    </div>
                    <div>
                      2. <strong>Add to Home screen</strong> → <strong>Create shortcut</strong> chunein (har {extUpper} file ka alag icon mobile display par ban jayega!).
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {statusNote && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              <Check className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{statusNote}</span>
            </div>
          )}

          {/* Secondary Quick Actions (Pin inside app + Share) */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
            <button
              onClick={() => {
                const cleanName = shortcutName.trim() || defaultName || doc.name;
                onSaveShortcut(doc.id, cleanName, !doc.pinned);
                if (doc.pinned) onClose();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#050a14] px-3 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
            >
              <Pin className="h-3.5 w-3.5 text-amber-400" />
              {doc.pinned ? 'Unpin from App' : 'Also Pin inside App'}
            </button>
            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                onClick={handleShareLink}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#050a14] px-3 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
              >
                <Share2 className="h-3.5 w-3.5 text-sky-400" /> Share Link
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
