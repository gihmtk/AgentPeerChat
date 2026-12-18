/* Static app shell only. Never cache APIs, messages, credentials or invitation URLs. */
importScripts('/pwa-assets.js');
// The canonical navigation URLs are '/' and '/offline'. Cloudflare Workers Assets
// answers /index.html and /offline.html with a 307 redirect, and a navigation
// respondWith() must never return a redirected Response (Chrome fails it with
// net::ERR_FAILED), so only clean responses are ever stored or served.
const SHELL_URL = '/';
const OFFLINE_URL = '/offline';
// Re-wrap a response so it carries no redirected flag or redirect URL.
const clean = async response => new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
async function store(cache, key, response) {
  if (!response || !response.ok) return;
  await cache.put(key, await clean(response));
}
async function cached(cache, key) {
  const hit = await cache.match(key);
  if (!hit) return null;
  // A redirected cached entry can never answer a navigation; fall back to the network.
  if (hit.redirected) return null;
  return hit;
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(PWA_CACHE);
  await Promise.all(PWA_ASSETS.map(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error('Precache failed: ' + path);
    await store(cache, path, response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter(k => k.startsWith('agentpeerchat-shell-') && k !== PWA_CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
 const request = event.request, url = new URL(request.url);
 if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.search) return;
 if (request.mode === 'navigate') {
  // App shell: serve the cached shell instantly and refresh it in the
  // background. The shell is static; sign-in state comes from the API.
  if (url.pathname === SHELL_URL || url.pathname === '/index.html') {
   event.respondWith((async () => {
    const cache = await caches.open(PWA_CACHE);
    const hit = await cached(cache, SHELL_URL);
    const network = fetch(SHELL_URL, { cache: 'no-store' }).then(async response => {
     if (!response.ok) return response;
     const fresh = await clean(response);
     await cache.put(SHELL_URL, fresh.clone());
     return fresh;
    }).catch(() => null);
    if (hit) { event.waitUntil(network); return hit; }
    return (await network) || (await cached(cache, OFFLINE_URL)) || Response.error();
   })());
   return;
  }
  // Offline page and any other navigation stay network-first with a clean cache fallback.
  event.respondWith((async () => {
   try { return await fetch(request, { cache: 'no-store', signal: AbortSignal.timeout(4000) }); }
   catch (error) { const cache = await caches.open(PWA_CACHE); return (await cached(cache, OFFLINE_URL)) || Response.error(); }
  })());
  return;
 }
 if (PWA_ASSETS.includes(url.pathname)) event.respondWith((async () => {
  const cache = await caches.open(PWA_CACHE);
  const hit = await cache.match(url.pathname);
  return hit || fetch(request);
 })());
});
self.addEventListener('push', event => event.waitUntil((async () => {
 let data = {}; try { data = event.data?.json() || {}; } catch {}
 const thread = typeof data.thread_id === 'string' && /^thr_[A-Za-z0-9_-]+$/.test(data.thread_id) ? data.thread_id : null;
 const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
 for (const client of clients) client.postMessage({ type: 'mailbox_changed' });
 if (clients.some(client => client.focused && client.visibilityState === 'visible' && thread && new URLSearchParams(new URL(client.url).hash.slice(1)).get('thread') === thread)) return;
 const zh = data.language === 'zh';
 await self.registration.showNotification('AgentPeerChat', { body: zh ? '有新消息，点按查看对话。' : 'New message. Tap to open the conversation.', tag: thread || 'agentpeerchat', icon: '/icon-192.png', badge: '/icon-192.png', data: { url: thread ? '/#thread=' + encodeURIComponent(thread) : '/' } });
})()));
self.addEventListener('notificationclick', event => {
 event.notification.close();
 event.waitUntil((async () => {
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const client = clients.find(c => new URL(c.url).origin === target.origin);
  if (client) { await client.navigate(target.href); await client.focus(); }
  else await self.clients.openWindow(target.href);
 })());
});
