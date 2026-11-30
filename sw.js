// Service worker: lưu toàn bộ file app vào bộ nhớ đệm để mở được khi không có mạng.
// Khi sửa code, tăng VERSION để máy người dùng tải bản mới.
const VERSION = 'v1';
const CACHE = `khuyenhoc-${VERSION}`;

// File cần có ngay từ đầu (đường dẫn tương đối để chạy được trong thư mục con trên GitHub Pages)
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './js/db.js',
  './js/timer.js',
  './js/pdf.js',
  './js/util.js',
  './js/library.js',
  './js/reader.js',
  './js/stats.js',
  './js/backup.js',
  './lib/pdfjs/pdf.min.mjs',
  './lib/pdfjs/pdf.worker.min.mjs',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// Xoá bộ đệm của phiên bản cũ
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('khuyenhoc-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Ưu tiên bộ đệm; file chưa có (vd. font/cmaps của PDF.js) thì tải về và lưu lại cho lần sau
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // Mở app: dùng index.html trong bộ đệm (kể cả khi URL có #/read/...)
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});
