// Kho sách: các sách có sẵn trên web (thư mục catalog/), bấm "Tải về" để lưu vào máy.
// Tải xong thì sách nằm trong IndexedDB như sách tự thêm → đọc offline được.
//
// Thêm sách vào kho: chép file PDF (và ảnh bìa nếu có) vào catalog/, rồi thêm một mục
// vào catalog/catalog.json. Chỉ dùng sách hết bản quyền hoặc được phép chia sẻ.
import { db } from './db.js';
import { savePdf } from './library.js';
import { $, h, fmtSize, toast } from './util.js';

const BASE = new URL('../catalog/', import.meta.url).href;
const downloading = new Map(); // id sách đang tải -> % tiến độ

async function loadCatalog() {
  try {
    const r = await fetch(BASE + 'catalog.json');
    if (!r.ok) return null;
    const data = await r.json();
    return Array.isArray(data.books) ? data.books : null;
  } catch {
    return null; // offline và chưa từng tải danh sách
  }
}

// onChange: gọi lại khi tải xong để vẽ lại thư viện
export async function renderStore(onChange) {
  const section = $('#store');
  const list = $('#store-list');
  const books = await loadCatalog();
  if (!books?.length) { section.hidden = true; return; }

  const mine = await db.getAllBooks();
  const have = new Map(mine.filter((b) => b.catalogId).map((b) => [b.catalogId, b.id]));

  list.replaceChildren(...books.map((entry) => {
    const cover = entry.cover
      ? h('img', { src: BASE + entry.cover, alt: '', loading: 'lazy' })
      : h('div', { class: 'cover-ph cover-gen' }, entry.title);
    const ownedId = have.get(entry.id);
    const pct = downloading.get(entry.id);

    let action;
    if (ownedId) {
      action = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { location.hash = `#/read/${ownedId}`; } }, 'Đọc');
    } else if (pct != null) {
      action = h('button', { class: 'btn btn-sm', disabled: true, 'data-store-id': entry.id }, `${pct}%`);
    } else {
      action = h('button', {
        class: 'btn btn-sm',
        onclick: () => download(entry, onChange),
      }, 'Tải về');
    }

    return h('li', { class: 'book store-item' },
      h('div', { class: 'book-open' },
        h('div', { class: 'cover' }, cover),
        h('div', { class: 'book-info' },
          h('div', { class: 'book-title' }, entry.title),
          entry.author && h('div', { class: 'book-meta' }, entry.author),
          entry.description && h('div', { class: 'book-desc' }, entry.description),
          h('div', { class: 'book-meta' },
            [entry.size && fmtSize(entry.size), entry.pages && `${entry.pages} trang`, ownedId && '✓ Đã tải']
              .filter(Boolean).join(' · ')),
        ),
      ),
      h('div', { class: 'store-action' }, action),
    );
  }));
  section.hidden = false;
}

async function download(entry, onChange) {
  if (downloading.has(entry.id)) return;
  if (!navigator.onLine) { toast('Cần có mạng để tải sách'); return; }
  navigator.storage?.persist?.().catch(() => {});
  downloading.set(entry.id, 0);
  renderStore(onChange);

  try {
    const res = await fetch(BASE + entry.file);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = +res.headers.get('content-length') || entry.size || 0;

    // Đọc từng phần để hiện % tiến độ
    let blob;
    if (res.body && total) {
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0, lastPct = -1;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        const pct = Math.min(99, Math.floor((got / total) * 100));
        if (pct !== lastPct) {
          lastPct = pct;
          downloading.set(entry.id, pct);
          const btn = document.querySelector(`[data-store-id="${entry.id}"]`);
          if (btn) btn.textContent = `${pct}%`;
        }
      }
      blob = new Blob(chunks, { type: 'application/pdf' });
    } else {
      blob = new Blob([await res.arrayBuffer()], { type: 'application/pdf' });
    }

    await savePdf(blob, {
      name: entry.title,
      size: blob.size,
      extra: { catalogId: entry.id, author: entry.author || '' },
    });
    toast(`Đã tải "${entry.title}" – đọc được cả khi không có mạng`);
  } catch (e) {
    console.error(e);
    toast(e?.name === 'QuotaExceededError' ? 'Hết dung lượng lưu trữ trên máy' : `Tải "${entry.title}" thất bại, thử lại sau`);
  } finally {
    downloading.delete(entry.id);
    onChange?.();
  }
}
