// Các hàm tiện ích dùng chung

export const $ = (sel, root = document) => root.querySelector(sel);

// Tạo phần tử nhanh: h('div', { class: 'x', onclick: fn }, 'chữ', con...)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) el.append(c);
  return el;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

// 3_725_000 ms -> "1 giờ 2 phút"
export function fmtDuration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return ms > 0 ? '< 1 phút' : '0 phút';
  const hh = Math.floor(m / 60), mm = m % 60;
  return hh ? `${hh} giờ${mm ? ` ${mm} phút` : ''}` : `${mm} phút`;
}

export function fmtAgo(t) {
  if (!t) return 'Chưa đọc';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} ngày trước`;
  return new Date(t).toLocaleDateString('vi-VN');
}

export function fmtSize(b) {
  return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`;
}

// Thông báo ngắn ở cuối màn hình
let toastTimer;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
