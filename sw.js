// 오프라인에서도 열리게 앱 파일을 저장해 두는 도우미 (서비스 워커)
// 앱 파일을 고친 뒤에는 VERSION 숫자를 올려야 폰에 새 버전이 들어가요.
const VERSION = 'apple-ship-v2';
const SHELL = [
  './', './index.html', './manifest.json', './css/style.css',
  './js/app.js', './js/storage.js', './js/config.js', './js/excel.js', './js/utils.js',
  './vendor/xlsx.bundle.js', './vendor/supabase.js', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 인터넷이 되면 새 파일을 받고, 안 되면 저장해 둔 파일로 열어요
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = e.request.url;
  if (!u.startsWith(self.location.origin) && !u.includes('fonts.g')) return; // 온라인 저장소(Supabase) 요청은 건드리지 않음
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && (e.request.url.startsWith(self.location.origin) || e.request.url.includes('fonts.g'))) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
