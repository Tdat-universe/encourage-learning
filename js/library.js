// Màn hình thư viện: thêm / liệt kê / xoá sách
import { db } from './db.js';
import { openPdf, makeCover } from './pdf.js';
import { $, h, fmtAgo, fmtDuration, fmtSize, toast, uid } from './util.js';

const coverUrls = []; // URL ảnh bìa tạm, thu hồi khi vẽ lại để không rò bộ nhớ

export async function renderLibrary() {
  const list = $('#book-list');
  coverUrls.splice(0).forEach(URL.revokeObjectURL);
  const books = (await db.getAllBooks())
    .sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt));

  list.replaceChildren();
  $('#empty-library').hidden = books.length > 0;

  for (const b of books) {
    const pct = !b.lastReadAt ? 0 : b.pageCount ? Math.round(((b.progress?.page || 1) / b.pageCount) * 100) : 0;
    let cover;
    if (b.cover) {
      const url = URL.createObjectURL(b.cover);
      coverUrls.push(url);
      cover = h('img', { src: url, alt: '', loading: 'lazy' });
    } else {
      cover = h('div', { class: 'cover-ph' }, 'PDF');
    }

    const item = h('li', { class: 'book' + (b.missingFile ? ' missing' : '') },
      h('button', {
        class: 'book-open',
        'aria-label': `Đọc ${b.name}`,
        onclick: () => {
          if (b.missingFile) toast('Chưa có file PDF. Hãy "Thêm PDF" đúng file này để tiếp tục.');
          else location.hash = `#/read/${b.id}`;
        },
      },
        h('div', { class: 'cover' }, cover),
        h('div', { class: 'book-info' },
          h('div', { class: 'book-title' }, b.name),
          h('div', { class: 'progress' }, h('div', { class: 'progress-bar', style: `width:${pct}%` })),
          h('div', { class: 'book-meta' },
            b.missingFile ? 'Thiếu file – cần thêm lại' : `${pct}% · trang ${b.progress?.page || 1}/${b.pageCount}`),
          h('div', { class: 'book-meta' }, `${fmtAgo(b.lastReadAt)} · đã đọc ${fmtDuration(b.totalMs || 0)}`),
        ),
      ),
      h('button', {
        class: 'icon-btn danger',
        'aria-label': `Xoá ${b.name}`,
        onclick: async () => {
          if (!confirm(`Xoá "${b.name}" khỏi máy?\n(Thống kê thời gian đọc vẫn được giữ)`)) return;
          await db.deleteBook(b.id);
          try { localStorage.removeItem(`pos:${b.id}`); } catch { /* bỏ qua */ }
          window.dispatchEvent(new Event('library-changed')); // vẽ lại cả thư viện lẫn kho sách
        },
      }, '🗑'),
    );
    list.append(item);
  }
}

// Thêm các file PDF người dùng chọn
export async function addFiles(files) {
  // Xin trình duyệt giữ dữ liệu lâu dài (giảm nguy cơ iOS tự xoá)
  navigator.storage?.persist?.().catch(() => {});

  const existing = await db.getAllBooks();
  for (const file of files) {
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      toast(`Bỏ qua "${file.name}" (không phải PDF)`);
      continue;
    }
    const name = file.name.replace(/\.pdf$/i, '');
    const same = existing.find((b) => b.name === name && b.size === file.size);
    if (same && !same.missingFile) { toast(`"${name}" đã có trong thư viện`); continue; }

    toast(`Đang thêm "${name}"…`);
    try {
      // Chép sang Blob mới: Safari lưu File vào IndexedDB đôi khi lỗi
      const blob = new Blob([await file.arrayBuffer()], { type: 'application/pdf' });
      await savePdf(blob, { name, size: file.size, existing: same });
      toast(`Đã thêm "${name}" (${fmtSize(file.size)})`);
    } catch (e) {
      console.error(e);
      if (e?.name === 'QuotaExceededError') toast('Hết dung lượng lưu trữ trên máy');
      else toast(`Không mở được "${name}"`);
    }
  }
  renderLibrary();
}

// Lưu một PDF vào máy (dùng chung cho "Thêm PDF" và "Kho sách")
//   existing: sách đã có (vd. nhập từ bản sao lưu, thiếu file) → gắn file vào, giữ tiến độ cũ
export async function savePdf(blob, { name, size, existing = null, extra = {} }) {
  const pdf = await openPdf(blob);
  let cover = null;
  try { cover = await makeCover(pdf); } catch { /* không có bìa cũng được */ }
  const pageCount = pdf.numPages;
  await pdf.destroy();

  const id = existing ? existing.id : uid();
  await db.putFile(id, blob);
  await db.putBook({
    ...(existing || { id, addedAt: Date.now(), totalMs: 0, lastReadAt: 0,
      progress: { page: 1, zoom: 1, mode: 'auto', layout: 'paged' } }),
    ...extra,
    name, size, pageCount, cover, missingFile: false,
  });
  return id;
}
