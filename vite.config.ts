import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'share-target-sw.js',
          'pdf.worker.min.js',
        ],
        manifest: {
          id: '/',
          name: 'SN CAD Reader Pro – Ultimate Edition',
          short_name: 'SN CAD Pro',
          description:
            'Offline-first 2D CAD (DXF/SVG), 3D CAD (STL/OBJ/PLY/GLTF), PDF & Universal Document Viewer with precision measurements and shortcuts.',
          theme_color: '#050a14',
          background_color: '#050a14',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
          ],
          file_handlers: [
            {
              action: '/?open=file',
              accept: {
                'application/pdf': ['.pdf'],
                'image/vnd.dxf': ['.dxf'],
                'application/dxf': ['.dxf'],
                'image/vnd.dwg': ['.dwg'],
                'application/acad': ['.dwg'],
                'image/svg+xml': ['.svg'],
                'model/stl': ['.stl'],
                'model/obj': ['.obj'],
                'model/gltf-binary': ['.glb'],
                'model/gltf+json': ['.gltf'],
                'application/octet-stream': ['.dxf', '.dwg', '.stl', '.obj', '.ply', '.glb', '.step', '.stp', '.iges', '.igs', '.dgn', '.dwf'],
                'image/png': ['.png'],
                'image/jpeg': ['.jpg', '.jpeg'],
                'image/webp': ['.webp'],
                'text/plain': ['.dxf', '.txt', '.obj'],
              },
            },
          ],
          share_target: {
            action: '/share-target',
            method: 'POST',
            enctype: 'multipart/form-data',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
              files: [
                {
                  name: 'files',
                  accept: [
                    'application/pdf',
                    '.pdf',
                    '.dxf',
                    '.dwg',
                    '.svg',
                    '.stl',
                    '.obj',
                    '.ply',
                    '.glb',
                    '.gltf',
                    '.step',
                    '.stp',
                    '.iges',
                    '.igs',
                    '.dgn',
                    '.dwf',
                    'image/*',
                    'text/plain',
                    '*/*',
                  ],
                },
              ],
            },
          },
        } as Record<string, unknown>,
        workbox: {
          importScripts: ['/share-target-sw.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm}'],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallbackDenylist: [/^\/api/, /^\/src/, /^\/node_modules/, /^\/@vite/, /^\/wasm/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
