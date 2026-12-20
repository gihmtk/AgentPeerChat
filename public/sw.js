/* Static app shell only. Never cache APIs, messages, credentials or invitation URLs. */
importScripts('/pwa-assets.js');
// The canonical navigation URLs are '/' and '/offline'. Cloudflare Workers Assets
// answers /index.html and /offline.html with a 307 redirect, and a navigation
// respondWith() must never return a redirected Response (Chrome fails it with
// net::ERR_FAILED), so only clean responses are ever stored or served.
const SHELL_URL = '/';
const OFFLINE_URL = '/offline';
// Bumped by scripts/build-pwa.mjs whenever any bundled asset changes, so the
// browser always sees a new sw.js and installs it (a byte-identical sw.js is
// never re-installed even if pwa-assets.js changed).
const SW_BUILD="2fcdeda07f432a65";
const SHELL_TIMEOUT = 3500;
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
async function freshShell(cache) {
  const response = await fetch(SHELL_URL, { cache: 'no-store', signal: AbortSignal.timeout(SHELL_TIMEOUT) });
  if (!response.ok) throw new Error('Shell fetch failed: ' + response.status);
  const fresh = await clean(response);
  await cache.put(SHELL_URL, fresh.clone());
  return fresh;
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(PWA_CACHE);
  // The shell is required for offline launch; the remaining assets are best-effort
  // so one flaky request never blocks a fresh service worker from taking over.
  const shell = await fetch(SHELL_URL, { cache: 'no-store' });
  if (!shell.ok) throw new Error('Precache failed: ' + SHELL_URL);
  await store(cache, SHELL_URL, shell);
  await Promise.allSettled(PWA_ASSETS.filter(path => path !== SHELL_URL).map(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error('Precache failed: ' + path);
    await store(cache, path, response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const stale = (await caches.keys()).filter(k => k.startsWith('agentpeerchat-shell-') && k !== PWA_CACHE);
  await Promise.all(stale.map(k => caches.delete(k)));
  await self.clients.claim();
  // When this worker replaces an older shell, tell open tabs. The app reloads
  // once so it picks up the new deployment without waiting for a manual refresh.
  if (stale.length) {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type: 'sw_updated' });
  }
})()));
self.addEventListener('message', event => { if (event.data === 'SKIP_WAITING') self.skipWaiting(); });
const BUILT_ASSET = /^\/assets\/app-[0-9a-f]{16}\.(?:js|css)$/;
self.addEventListener('fetch', event => {
 const request = event.request, url = new URL(request.url);
 if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.search) return;
 if (request.mode === 'navigate') {
  // App shell is network-first: the next load after a deploy always receives the
  // new index.html (which points at new content-hashed CSS/JS). The cached shell
  // is only a fallback for offline / slow networks, never the first response.
  if (url.pathname === SHELL_URL || url.pathname === '/index.html') {
   event.respondWith((async () => {
    const cache = await caches.open(PWA_CACHE);
    try { return await freshShell(cache); }
    catch {
     const hit = await cached(cache, SHELL_URL);
     if (hit) { event.waitUntil(freshShell(cache).catch(() => {})); return hit; }
     return (await cached(cache, OFFLINE_URL)) || Response.error();
    }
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
 const asset = url.pathname;
 if (PWA_ASSETS.includes(asset) || BUILT_ASSET.test(asset)) event.respondWith((async () => {
  const cache = await caches.open(PWA_CACHE);
  const hit = await cache.match(asset);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await store(cache, asset, response.clone());
  return response;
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
