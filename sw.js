// Service worker: lưu toàn bộ file app vào bộ nhớ đệm để mở và đọc được khi không có mạng.
// Khi sửa code, tăng VERSION để máy người dùng tải bản mới.
const VERSION = 'v9';
const CACHE = `khuyenhoc-${VERSION}`;
// PDF.js để bộ đệm riêng, không đổi khi cập nhật app (khỏi tải lại ~4 MB mỗi lần)
const PDFJS_VERSION = '4.10.38';
const LIB_CACHE = `khuyenhoc-pdfjs-${PDFJS_VERSION}`;

// File của app (đường dẫn tương đối để chạy được trong thư mục con trên GitHub Pages)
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
  './js/store.js',
  './js/textview.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/ios-icon-180.png',
  './icons/favicon-32.png',
];

// Lõi PDF.js – bắt buộc phải có
const LIB_CORE = ['./lib/pdfjs/pdf.min.mjs', './lib/pdfjs/pdf.worker.min.mjs'];

// Thêm các file vào bộ đệm, bỏ qua file đã có sẵn
async function addMissing(cacheName, urls, required) {
  const cache = await caches.open(cacheName);
  const results = await Promise.allSettled(urls.map(async (u) => {
    if (await cache.match(u)) return;
    const res = await fetch(new Request(u, { cache: 'reload' }));
    if (!res.ok) throw new Error(`${u}: ${res.status}`);
    await cache.put(u, res);
  }));
  const failed = results.filter((r) => r.status === 'rejected');
  if (required && failed.length) throw failed[0].reason; // thiếu file bắt buộc thì cài lại lần sau
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // File app: luôn tải bản mới nhất
    const cache = await caches.open(CACHE);
    await cache.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' })));
    await addMissing(LIB_CACHE, LIB_CORE, true);
    // Font chuẩn + bảng mã (cmaps) của PDF.js: cần cho PDF không nhúng font
    // hoặc có chữ Trung/Nhật/Hàn. Tải sẵn để mở sách lần đầu khi offline vẫn đúng chữ.
    try {
      const list = await (await fetch('./lib/pdfjs/files.json', { cache: 'reload' })).json();
      await addMissing(LIB_CACHE, list.map((f) => `./lib/pdfjs/${f}`), false);
    } catch { /* thiếu vài file phụ thì lúc dùng sẽ tải bù */ }
    await self.skipWaiting();
  })());
});

// Xoá bộ đệm của phiên bản cũ (giữ bộ đệm PDF.js hiện tại)
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = [CACHE, LIB_CACHE];
    for (const k of await caches.keys()) {
      if (k.startsWith('khuyenhoc-') && !keep.includes(k)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// Ưu tiên bộ đệm (chạy được khi mất mạng); file chưa có thì tải về rồi lưu lại
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Kho sách: file PDF tải thẳng từ mạng (app tự lưu vào IndexedDB, không lưu trùng ở đây)
  if (url.pathname.includes('/catalog/') && url.pathname.endsWith('.pdf')) return;

  // Danh sách kho sách: ưu tiên mạng để thấy sách mới, mất mạng thì dùng bản đã lưu
  if (url.pathname.endsWith('/catalog/catalog.json')) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req)));
    return;
  }

  if (req.mode === 'navigate') {
    // Mở app: dùng index.html trong bộ đệm (kể cả khi URL có #/read/...)
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        const target = url.pathname.includes('/lib/pdfjs/') ? LIB_CACHE : CACHE;
        caches.open(target).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});
