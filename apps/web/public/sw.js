/* global self, caches */
const CACHE_PREFIX = 'progress-graph-static-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const PUBLIC_ASSETS = new Set(['/apple-touch-icon.png', '/icon-512.png', '/manifest.webmanifest']);

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode === 'navigate' || request.headers.has('Range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isBuildAsset = url.pathname.startsWith('/_next/static/');
  if (!isBuildAsset && !PUBLIC_ASSETS.has(url.pathname)) return;

  const cache = caches.open(CACHE_NAME).catch(() => null);
  const cached = cache.then((store) => store?.match(request)).catch(() => undefined);
  const network = cached.then(async (hit) => {
    if (isBuildAsset && hit) return { response: hit, fresh: false };
    const response = await fetch(request, isBuildAsset ? undefined : { cache: 'no-cache' });
    return { response, fresh: true };
  });

  event.waitUntil(network.then(async ({ response, fresh }) => {
    if (!fresh || response.status !== 200 || response.redirected || response.type !== 'basic') return;
    const cacheControl = response.headers.get('Cache-Control') ?? '';
    if (/\b(?:private|no-store)\b/i.test(cacheControl) || (isBuildAsset && !/\bimmutable\b/i.test(cacheControl))) return;
    const copy = response.clone();
    const store = await cache;
    await store?.put(request, copy);
  }).catch(() => undefined));

  event.respondWith(cached.then((hit) => hit ?? network.then(({ response }) => response)));
});
