// يحفظ صور المنصة وملفاتها على جهاز المستخدم حتى لا تُنزَّل في كل فتح. لا يلمس بيانات الـ API.
const CACHE = 'vr-static-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('vr-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()),
));

async function save(request, response, versioned) {
  // لا نحفظ صفحة index.html التي تعود مكان ملف مفقود.
  if (!response.ok || (response.headers.get('content-type') || '').includes('text/html')) return;
  const cache = await caches.open(CACHE);
  if (versioned) {
    // نحذف الإصدارات القديمة من الصورة نفسها.
    const path = new URL(request.url).pathname;
    for (const key of await cache.keys()) if (new URL(key.url).pathname === path) await cache.delete(key);
  }
  await cache.put(request, response);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const versioned = /\/api\/(frame-image|site-image)\//.test(url.pathname) && url.searchParams.has('v');
  const asset = url.pathname.startsWith('/assets/');
  if (!versioned && !asset) return;

  event.respondWith(caches.match(request).then((hit) => {
    const network = () => fetch(request).then((response) => {
      event.waitUntil(save(request, response.clone(), versioned).catch(() => {}));
      return response;
    });
    if (!hit) return network();
    // الملفات الثابتة غير المرقّمة (مثل صور الإطارات) تُعرض فورًا وتُحدَّث في الخلفية.
    // ملفات JS و CSS أسماؤها مرقّمة فلا تحتاج تحديثًا.
    if (asset && /\.(webp|png|svg|jpe?g)$/.test(url.pathname)) event.waitUntil(network().catch(() => {}));
    return hit;
  }));
});
