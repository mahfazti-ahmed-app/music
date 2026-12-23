const CACHE = 'music-v4';
const SHARE_CACHE = 'share-inbox';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== SHARE_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* A song shared from another app arrives here as a multipart POST.
   Park the files in a cache, then send the app back to its start page,
   where it picks them up and imports them. */
async function handleShare(request) {
  try {
    const form = await request.formData();
    const files = [];
    for (const entry of form.entries()) {
      const v = entry[1];
      if (v && typeof v !== 'string' && typeof v.size === 'number' && v.size > 0) files.push(v);
    }
    if (files.length) {
      const cache = await caches.open(SHARE_CACHE);
      let i = 0;
      for (const f of files) {
        const raw = f.name || ('shared-' + Date.now() + '-' + i + '.mp3');
        const name = encodeURIComponent(raw);
        const key = new URL('./__shared/' + Date.now() + '-' + (i++) + '/' + name, self.location.href).href;
        await cache.put(new Request(key), new Response(f, {
          headers: { 'content-type': f.type || 'audio/mpeg', 'x-file-name': name }
        }));
      }
    }
  } catch (err) { /* fall through to the app either way */ }
  return Response.redirect(new URL('./?shared=1', self.location.href).href, 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.origin === location.origin && /\/share-target$/.test(url.pathname)) {
    e.respondWith(handleShare(req));
    return;
  }

  if (req.method !== 'GET') return;
  if (url.origin !== location.origin) return;

  // Pages: network first, so an update shows up on the next open; cache is the offline fallback.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }).then(hit => hit || caches.match('./')))
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
