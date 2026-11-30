// Sao lưu / khôi phục tiến độ và thống kê ra file JSON (không gồm file PDF)
import { db } from './db.js';
import { flush } from './timer.js';
import { toast } from './util.js';

export async function exportData() {
  await flush();
  const [books, daily] = await Promise.all([db.getAllBooks(), db.getAllDaily()]);
  const data = {
    app: 'khuyenhoc-pdf',
    version: 1,
    exportedAt: new Date().toISOString(),
    books: books.map(({ cover, ...b }) => b), // bỏ ảnh bìa cho nhẹ
    daily,
  };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const name = `khuyenhoc-saoluu-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], name, { type: 'application/json' });

  // Trên iPhone: mở bảng Chia sẻ để lưu vào Tệp / gửi đi
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function importData(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('File không hợp lệ'); return false; }
  if (data?.app !== 'khuyenhoc-pdf' || !Array.isArray(data.books)) { toast('Không phải file sao lưu của app'); return false; }

  const local = await db.getAllBooks();
  const idMap = {}; // id trong file -> id trên máy

  for (const b of data.books) {
    const match = local.find((l) => l.id === b.id) || local.find((l) => l.name === b.name && l.size === b.size);
    if (match) {
      idMap[b.id] = match.id;
      // Lấy tiến độ mới hơn, thời gian đọc lớn hơn
      const newer = (b.lastReadAt || 0) > (match.lastReadAt || 0);
      await db.putBook({
        ...match,
        progress: newer ? b.progress : match.progress,
        lastReadAt: Math.max(b.lastReadAt || 0, match.lastReadAt || 0),
        totalMs: Math.max(b.totalMs || 0, match.totalMs || 0),
      });
    } else {
      // Sách chưa có file trên máy: giữ thông tin, chờ người dùng thêm lại PDF
      idMap[b.id] = b.id;
      await db.putBook({ ...b, cover: null, missingFile: true });
    }
  }

  // Gộp thời gian theo ngày: lấy giá trị lớn hơn cho mỗi sách (nhập nhiều lần không bị cộng dồn)
  const localDaily = Object.fromEntries((await db.getAllDaily()).map((d) => [d.date, d]));
  for (const d of data.daily || []) {
    const rec = localDaily[d.date] || { date: d.date, ms: 0, books: {} };
    for (const [id, ms] of Object.entries(d.books || {})) {
      const lid = idMap[id] || id;
      rec.books[lid] = Math.max(rec.books[lid] || 0, ms);
    }
    rec.ms = Object.values(rec.books).reduce((s, v) => s + v, 0);
    await db.putDaily(rec);
  }
  toast('Đã nhập dữ liệu sao lưu');
  return true;
}
