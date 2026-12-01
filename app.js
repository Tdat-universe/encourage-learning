// Điểm khởi động: điều hướng giữa các màn hình bằng #hash
//   #/            thư viện
//   #/read/<id>   đọc sách
//   #/stats       thống kê
import { renderLibrary, addFiles } from './js/library.js';
import { renderStore } from './js/store.js';
import { initReader, openReader, closeReader, lastOpenBook } from './js/reader.js';
import { renderStats } from './js/stats.js';
import { exportData, importData } from './js/backup.js';
import { $, toast } from './js/util.js';

const views = ['library', 'reader', 'stats'];
function show(name) {
  for (const v of views) $(`#view-${v}`).hidden = v !== name;
  document.body.dataset.view = name;
}

async function route() {
  const hash = location.hash || '#/';
  const m = hash.match(/^#\/read\/(.+)$/);
  if (m) {
    show('reader');
    await openReader(decodeURIComponent(m[1]));
    return;
  }
  await closeReader();
  if (hash === '#/stats') { show('stats'); renderStats(); }
  else { show('library'); refreshLibrary(); }
}

// --- Thư viện ---
const fileInput = $('#file-input');
$('#btn-add').onclick = () => fileInput.click();
fileInput.onchange = async () => {
  const files = [...fileInput.files];
  fileInput.value = ''; // cho phép chọn lại cùng file
  if (files.length) await addFiles(files);
};
$('#btn-stats').onclick = () => { location.hash = '#/stats'; };

// --- Thống kê & sao lưu ---
$('#btn-stats-back').onclick = () => { location.hash = '#/'; };
$('#btn-export').onclick = () => exportData();
const importInput = $('#import-input');
$('#btn-import').onclick = () => importInput.click();
importInput.onchange = async () => {
  const f = importInput.files[0];
  importInput.value = '';
  if (f && await importData(f)) renderStats();
};

initReader();
window.addEventListener('hashchange', route);

// Mở app (sau khi bị kill): nếu lúc trước đang đọc dở sách nào thì vào thẳng sách đó
const resume = lastOpenBook();
if (resume && (!location.hash || location.hash === '#/')) {
  history.replaceState(null, '', `#/read/${encodeURIComponent(resume)}`);
}
route();

// --- Chạy offline ---
// Lần đầu mở app (có mạng): service worker tải toàn bộ app về máy, xong thì báo cho người dùng
if ('serviceWorker' in navigator) {
  const firstInstall = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (firstInstall) { toast('✓ Đã tải xong – giờ đọc được cả khi không có mạng'); return; }
    // Có bản mới: tải lại ngay để dùng code mới (vị trí đang đọc đã được lưu khi trang bị đóng,
    // mở lại sẽ vào đúng sách, đúng trang)
    try { sessionStorage.setItem('justUpdated', '1'); } catch { /* bỏ qua */ }
    location.reload();
  });
  try {
    if (sessionStorage.getItem('justUpdated')) {
      sessionStorage.removeItem('justUpdated');
      setTimeout(() => toast('✓ Đã cập nhật bản mới'), 800);
    }
  } catch { /* bỏ qua */ }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW lỗi:', e));
  });
}

// Xin giữ dữ liệu lâu dài (sách trong IndexedDB) để iOS không tự xoá khi máy đầy
navigator.storage?.persist?.().catch(() => {});

// Hiện nhãn "Offline" khi mất mạng (chỉ để báo, app vẫn chạy bình thường)
const netChip = $('#net-status');
const updateNet = () => { netChip.hidden = navigator.onLine; };
window.addEventListener('online', updateNet);
window.addEventListener('offline', () => { updateNet(); toast('Đang offline – vẫn đọc được sách đã thêm'); });
updateNet();

// Vẽ lại thư viện + kho sách (gọi lại sau khi tải xong một cuốn trong kho)
function refreshLibrary() {
  renderLibrary();
  renderStore(refreshLibrary);
}
window.addEventListener('library-changed', refreshLibrary);
