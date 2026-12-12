import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Home,
  MoreVertical,
  Pin,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { APP_ICON_PATH, DocumentItem } from '../types';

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
  const defaultName = doc.shortcutName || doc.name.replace(/\.[^.]+$/, '');
  const [shortcutName, setShortcutName] = useState(defaultName);
  const [copied, setCopied] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const directUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?doc=${encodeURIComponent(doc.id)}`
      : `/?doc=${encodeURIComponent(doc.id)}`;

  // Sync browser URL & document title immediately so Android Chrome "Add to Home screen"
  // pins this exact file's direct deep-link and shortcut name.
  useEffect(() => {
    const cleanName = shortcutName.trim() || doc.name;
    try {
      window.history.replaceState({}, '', `/?doc=${encodeURIComponent(doc.id)}`);
      document.title = `${cleanName} — SN CAD`;
    } catch {
      // ignore history errors in restricted frames
    }
  }, [doc.id, doc.name, shortcutName]);

  const handleSaveAndPin = () => {
    const cleanName = shortcutName.trim() || doc.name;
    onSaveShortcut(doc.id, cleanName, true);
    try {
      window.history.replaceState({}, '', `/?doc=${encodeURIComponent(doc.id)}`);
      document.title = `${cleanName} — SN CAD`;
    } catch {
      // ignore
    }
    setSavedBanner(true);
  };

  const handleUnpin = () => {
    onSaveShortcut(doc.id, shortcutName.trim() || doc.name, false);
    onClose();
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(directUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // fallback manual select not needed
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700/90 bg-[#081020] text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5 bg-[#050a14]">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={APP_ICON_PATH}
              alt="Shortcut Icon"
              className="h-9 w-9 rounded-xl border border-sky-500/40 object-cover shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Home className="h-4 w-4 text-sky-400 shrink-0" />
                Add to Home Screen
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
        <div className="p-4 space-y-4 max-h-[80dvh] overflow-y-auto">
          {/* Shortcut Name Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Shortcut Name</label>
            <input
              type="text"
              value={shortcutName}
              onChange={(e) => setShortcutName(e.target.value)}
              placeholder="Enter shortcut name..."
              className="w-full rounded-xl border border-slate-700 bg-[#050a14] px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Primary Save/Pin Action */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleSaveAndPin}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 transition-colors"
            >
              <Pin className="h-4 w-4" />
              {doc.pinned ? 'Update Pinned Shortcut' : 'Pin & Prepare Home Shortcut'}
            </button>
            {doc.pinned && (
              <button
                onClick={handleUnpin}
                className="rounded-xl border border-slate-700 px-3 py-2.5 text-xs font-medium text-slate-300 hover:bg-red-950/50 hover:border-red-500/50 hover:text-red-300"
              >
                Unpin
              </button>
            )}
          </div>

          {savedBanner && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              <span>App ke Home par pin ho gaya aur direct shortcut link ready hai!</span>
            </div>
          )}

          {/* Phone Home Screen 2-Step Guide */}
          <div className="rounded-xl border border-sky-500/30 bg-[#050a14] p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
              <Smartphone className="h-4 w-4 shrink-0" />
              Phone ke Home Screen par Icon lagane ke 2 Steps:
            </div>

            {isInIframe ? (
              <div className="space-y-2 text-[11px] leading-relaxed text-slate-300">
                <p className="text-amber-300/95">
                  Abhi app AI Studio preview ke andar khula hai. Phone Home Screen par is file ka icon lagane ke liye:
                </p>
                <ol className="list-decimal pl-4 space-y-1.5">
                  <li>
                    Neeche <strong>Copy Direct Link</strong> dabayein aur use apne <strong>Chrome browser</strong> ke naye tab me paste karke kholein.
                  </li>
                  <li>
                    Chrome me upar right-side <MoreVertical className="inline h-3.5 w-3.5 text-sky-400" /> menu dabayein → <strong>Add to Home screen</strong> → <strong>Create shortcut / Add</strong> chunein.
                  </li>
                </ol>
              </div>
            ) : (
              <ol className="list-decimal pl-4 space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                <li>
                  Upar <strong>Pin &amp; Prepare</strong> dabayein (is file ka direct link URL me set ho chuka hai).
                </li>
                <li>
                  Ab browser me upar right-side{' '}
                  <span className="inline-flex items-center rounded bg-slate-800 px-1 py-0.5 text-sky-300 font-semibold">
                    <MoreVertical className="h-3 w-3" /> Menu
                  </span>{' '}
                  dabayein → <strong>Add to Home screen</strong> → <strong>Create shortcut / Add</strong> par tap karein.
                </li>
                <li>
                  Ab aapke phone Home Screen par <strong>{shortcutName.trim() || doc.name}</strong> ka icon ban jayega — tap karte hi seedha yahi {doc.extension.toUpperCase()} file khulegi!
                </li>
              </ol>
            )}

            {/* Direct Link Box + Actions */}
            <div className="pt-2 border-t border-slate-800/90 space-y-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#081020] px-2.5 py-1.5">
                <ExternalLink className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="truncate font-mono text-[10px] text-slate-400 flex-1">
                  {directUrl}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyLink}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0b1528] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" /> Link Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-sky-400" /> Copy Direct Link
                    </>
                  )}
                </button>
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    onClick={handleShareLink}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0b1528] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Share2 className="h-3.5 w-3.5 text-sky-400" /> Share
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
