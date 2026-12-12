self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const files = formData.getAll('files');
          const cache = await caches.open('sn-cad-shared-files');
          const meta = [];
          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file && typeof file.arrayBuffer === 'function') {
              const safeName = file.name || `shared-file-${i}`;
              const key = `/shared-file/${Date.now()}-${i}-${encodeURIComponent(safeName)}`;
              await cache.put(
                key,
                new Response(file, {
                  headers: {
                    'Content-Type': file.type || 'application/octet-stream',
                    'X-File-Name': encodeURIComponent(safeName),
                    'X-File-Size': String(file.size || 0),
                  },
                })
              );
              meta.push({ key, name: safeName, type: file.type || '', size: file.size || 0 });
            }
          }
          await cache.put(
            '/shared-file/manifest.json',
            new Response(JSON.stringify(meta), {
              headers: { 'Content-Type': 'application/json' },
            })
          );
        } catch (err) {
          console.error('SN CAD Reader Pro share target error:', err);
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
  }
});
