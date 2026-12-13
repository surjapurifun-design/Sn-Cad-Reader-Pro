import { APP_ICON_PATH, DocumentItem } from '../types';

let activeManifestBlobUrl: string | null = null;
let originalManifestHref: string | null = null;

function getBadgeStyle(ext: string): { label: string; bg: string; fg: string } {
  const e = ext.toLowerCase();
  if (e === 'dwg') return { label: 'DWG', bg: '#0284c7', fg: '#ffffff' };
  if (e === 'dxf') return { label: 'DXF', bg: '#0ea5e9', fg: '#ffffff' };
  if (e === 'pdf') return { label: 'PDF', bg: '#dc2626', fg: '#ffffff' };
  if (['stl', 'obj', 'glb', 'gltf', 'ply', 'step', 'stp'].includes(e)) {
    return { label: '3D', bg: '#7c3aed', fg: '#ffffff' };
  }
  return { label: (e || 'DOC').slice(0, 4).toUpperCase(), bg: '#334155', fg: '#ffffff' };
}

/**
 * Generates a 192x192 PNG shortcut icon combining the SN CAD Reader Pro icon
 * with a crisp format badge (DWG / PDF / DXF / 3D) so Android Home Screen icons
 * are immediately recognizable per drawing.
 */
export async function generateShortcutBadgeIcon(extension: string): Promise<string> {
  const fallback = `${window.location.origin}${APP_ICON_PATH}`;
  if (typeof document === 'undefined') return fallback;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 192;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallback);
          return;
        }

        // Rounded icon base
        ctx.fillStyle = '#050a14';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);

        // Bold bottom-right format badge (e.g. DWG / PDF)
        const badge = getBadgeStyle(extension);
        const bw = 96;
        const bh = 42;
        const bx = size - bw - 10;
        const by = size - bh - 10;

        ctx.fillStyle = badge.bg;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = badge.fg;
        ctx.font = '800 24px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge.label, bx + bw / 2, by + bh / 2 + 1);

        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = APP_ICON_PATH;
  });
}

/**
 * Dynamically configures the page URL, <title>, icon, and Web App Manifest
 * so Android Chrome "Add to Home screen" pins THIS EXACT DWG/PDF drawing's
 * direct deep-link (/?doc=<id>) and custom name instead of the generic root app!
 */
export async function applyDocumentHomeShortcutMeta(
  doc: DocumentItem,
  shortcutName: string
): Promise<string> {
  const cleanName = shortcutName.trim() || doc.name.replace(/\.[^.]+$/, '') || doc.name;
  const origin = window.location.origin;
  const deepPath = `/?doc=${encodeURIComponent(doc.id)}`;
  const fullUrl = `${origin}${deepPath}`;

  try {
    window.history.replaceState({}, '', deepPath);
    document.title = cleanName;
  } catch {
    // ignore restricted frame history errors
  }

  const badgeIconUrl = await generateShortcutBadgeIcon(doc.extension);

  try {
    // Update favicon + apple-touch-icon + apple-mobile-web-app-title
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', cleanName.slice(0, 18));

    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) iconLink.setAttribute('href', badgeIconUrl);

    const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleIcon) appleIcon.setAttribute('href', badgeIconUrl);

    // Swap <link rel="manifest"> to a per-document manifest pointing start_url to /?doc=<id>
    let manifestEl = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (!manifestEl) {
      manifestEl = document.createElement('link');
      manifestEl.rel = 'manifest';
      document.head.appendChild(manifestEl);
    }
    if (originalManifestHref === null) {
      originalManifestHref = manifestEl.getAttribute('href') || '/manifest.webmanifest';
    }

    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }

    const dynamicManifest = {
      id: deepPath,
      name: cleanName,
      short_name: cleanName.slice(0, 16),
      description: `Direct shortcut to ${doc.name} in SN CAD Reader Pro`,
      start_url: fullUrl,
      scope: `${origin}/`,
      display: 'standalone',
      background_color: '#050a14',
      theme_color: '#050a14',
      icons: [
        {
          src: badgeIconUrl,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `${origin}/pwa-512x512.png`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any maskable',
        },
      ],
    };

    const blob = new Blob([JSON.stringify(dynamicManifest)], { type: 'application/manifest+json' });
    activeManifestBlobUrl = URL.createObjectURL(blob);
    manifestEl.setAttribute('href', activeManifestBlobUrl);
  } catch {
    // non-fatal
  }

  return badgeIconUrl;
}

/**
 * Restores the main SN CAD Reader Pro manifest, icon, and title when returning to Home.
 */
export function restoreDefaultAppMeta(): void {
  try {
    document.title = 'SN CAD Reader Pro – Ultimate Edition';
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', 'SN CAD Pro');

    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) iconLink.setAttribute('href', '/pwa-192x192.png');

    const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleIcon) appleIcon.setAttribute('href', '/apple-touch-icon.png');

    const manifestEl = document.querySelector('link[rel="manifest"]');
    if (manifestEl && originalManifestHref) {
      manifestEl.setAttribute('href', originalManifestHref);
    }
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }
  } catch {
    // ignore
  }
}
