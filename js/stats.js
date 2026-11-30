// Màn hình thống kê thời gian đọc: hôm nay, 7 ngày, tổng cộng, theo sách
import { db } from './db.js';
import { dayKey, flush } from './timer.js';
import { $, h, fmtDuration, fmtSize } from './util.js';

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export async function renderStats() {
  await flush(); // đưa đoạn đang đọc dở (nếu có) vào DB trước khi tính
  const [daily, books] = await Promise.all([db.getAllDaily(), db.getAllBooks()]);
  const byDate = Object.fromEntries(daily.map((d) => [d.date, d]));
  const total = daily.reduce((s, d) => s + d.ms, 0);

  // 7 ngày gần nhất (tính cả hôm nay)
  const days = [];
  for (let k = 6; k >= 0; k--) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - k);
    days.push({ key: dayKey(d), label: k === 0 ? 'Nay' : WEEKDAY[d.getDay()], ms: byDate[dayKey(d)]?.ms || 0 });
  }
  const week = days.reduce((s, d) => s + d.ms, 0);
  const today = days[6].ms;
  const streak = (() => { // số ngày liên tiếp có đọc
    let n = 0;
    const d = new Date();
    if (!byDate[dayKey(d)]?.ms) d.setDate(d.getDate() - 1); // hôm nay chưa đọc thì tính từ hôm qua
    while (byDate[dayKey(d)]?.ms) { n++; d.setDate(d.getDate() - 1); }
    return n;
  })();

  $('#stat-today').textContent = fmtDuration(today);
  $('#stat-week').textContent = fmtDuration(week);
  $('#stat-total').textContent = fmtDuration(total);
  $('#stat-streak').textContent = `${streak} ngày`;

  // Biểu đồ cột 7 ngày
  const max = Math.max(...days.map((d) => d.ms), 60000);
  $('#week-chart').replaceChildren(...days.map((d) =>
    h('div', { class: 'bar-col', title: `${d.key}: ${fmtDuration(d.ms)}` },
      h('div', { class: 'bar-val' }, d.ms ? `${Math.round(d.ms / 60000)}′` : ''),
      h('div', { class: 'bar-track' }, h('div', { class: 'wbar', style: `height:${(d.ms / max) * 100}%` })),
      h('div', { class: 'bar-label' }, d.label))));

  // Theo từng sách (kể cả sách đã xoá – lấy từ dữ liệu theo ngày)
  const perBook = {};
  for (const d of daily) for (const [id, ms] of Object.entries(d.books || {})) perBook[id] = (perBook[id] || 0) + ms;
  const names = Object.fromEntries(books.map((b) => [b.id, b.name]));
  const rows = Object.entries(perBook).sort((a, b) => b[1] - a[1]);
  $('#book-stats').replaceChildren(...(rows.length ? rows.map(([id, ms]) =>
    h('li', {}, h('span', {}, names[id] || '(sách đã xoá)'), h('b', {}, fmtDuration(ms))))
    : [h('li', { class: 'muted' }, 'Chưa có dữ liệu. Mở một cuốn sách để bắt đầu.')]));

  // Dung lượng đã dùng
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  $('#storage-info').textContent = est
    ? `Đã dùng ${fmtSize(est.usage || 0)}${est.quota ? ` / khoảng ${fmtSize(est.quota)}` : ''}`
      + (persisted ? ' · Đã được giữ lâu dài' : ' · Chưa được cấp lưu lâu dài')
    : '';
}
