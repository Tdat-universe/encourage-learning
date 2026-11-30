// Điểm khởi động: điều hướng giữa các màn hình bằng #hash
//   #/            thư viện
//   #/read/<id>   đọc sách
//   #/stats       thống kê
import { renderLibrary, addFiles } from './js/library.js';
import { initReader, openReader, closeReader, lastOpenBook } from './js/reader.js';
import { renderStats } from './js/stats.js';
import { exportData, importData } from './js/backup.js';
import { $ } from './js/util.js';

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
  else { show('library'); renderLibrary(); }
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

// --- Service worker để chạy offline ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW lỗi:', e));
  });
}
