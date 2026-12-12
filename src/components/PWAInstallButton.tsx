import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`flex items-center gap-1.5 rounded-lg bg-sky-600 font-semibold text-white hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => setShowGuide(true)}
        className={`flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/10 font-semibold text-sky-300 hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Smartphone className="h-3.5 w-3.5" />
        {isIOS ? 'Install on iOS' : 'Install App'}
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0b1424] p-5 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Install SN CAD Reader Pro</h3>
              <button
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300 list-decimal pl-4">
                <li>Safari toolbar me <strong>Share</strong> icon par tap karein.</li>
                <li>Neeche scroll karke <strong>Add to Home Screen</strong> select karein.</li>
                <li>Top-right me <strong>Add</strong> par tap karein.</li>
              </ol>
            ) : (
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300 list-decimal pl-4">
                <li>Chrome browser ke top-right me <strong>3 dots (⋮)</strong> menu kholein.</li>
                <li><strong>Install app</strong> ya <strong>Add to Home screen</strong> par tap karein.</li>
                <li>Install hone ke baad WhatsApp ya File Manager se koi bhi PDF/CAD file <strong>Share</strong> karne par <strong>SN CAD Reader Pro</strong> suggest hoga.</li>
              </ol>
            )}
            <button
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#0b1424] px-3 py-1.5 text-xs font-medium text-amber-300 shadow-lg">
      <WifiOff className="h-3.5 w-3.5 text-amber-400" />
      Offline Mode — Local files ready
    </div>
  );
};
