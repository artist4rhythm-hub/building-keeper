// 건물 지킴이 · sw.js v3 (2026-12-31) · v3: 고친 파일을 새로 받게 함 · v2: 고친 ui.css를 새로 받게 함 · v1: 홈 화면에 설치할 수 있게 하고, 인터넷이 끊겨도 앱 틀은 열리게 한다
// 늘 새것을 먼저 받아 오고(network first), 안 될 때만 넣어 둔 것을 쓴다. 자료(Firebase)는 넣어 두지 않는다.
const CACHE = 'bk-v3';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'ui.css?v=3', 'app.js?v=3', 'icon.svg']).catch(() => { }))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
});
