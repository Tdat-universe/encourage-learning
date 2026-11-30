// Đếm thời gian đọc – KHÔNG dùng setInterval, không chạy nền.
// Chỉ ghi mốc bắt đầu, khi kết thúc (ẩn app, khoá màn hình, đóng sách, lật trang)
// thì lấy hiệu số rồi cộng vào IndexedDB.
import { db } from './db.js';

// Nếu không chạm/cuộn quá lâu (vd. để máy trên bàn mà màn hình chưa tắt),
// chỉ tính tối đa đến lúc tương tác cuối + IDLE_LIMIT.
const IDLE_LIMIT = 10 * 60 * 1000;

let bookId = null;      // sách đang đọc
let startAt = 0;        // mốc bắt đầu đoạn đang tính (0 = đang dừng)
let lastActive = 0;     // lần tương tác cuối

export function dayKey(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Ghi một đoạn [from, to], tách ra nếu vắt qua nửa đêm
async function record(id, from, to) {
  while (from < to) {
    const midnight = new Date(from);
    midnight.setHours(24, 0, 0, 0);
    const end = Math.min(to, midnight.getTime());
    const ms = end - from;
    if (ms >= 1000) await db.addReading(id, dayKey(from), ms); // bỏ qua đoạn < 1 giây
    from = end;
  }
}

function begin() {
  if (bookId && !startAt && document.visibilityState === 'visible') {
    startAt = lastActive = Date.now();
  }
}

// Kết thúc đoạn hiện tại và lưu
export function flush() {
  if (!bookId || !startAt) return Promise.resolve();
  const now = Date.now();
  const end = Math.min(now, lastActive + IDLE_LIMIT);
  const from = startAt;
  startAt = 0;
  return record(bookId, from, end);
}

// Gọi khi người dùng chạm/cuộn/lật trang
export function activity() {
  const now = Date.now();
  if (startAt && now - lastActive > IDLE_LIMIT) {
    // Vừa quay lại sau khoảng nghỉ dài: chốt đoạn cũ, mở đoạn mới
    flush().then(begin);
    return;
  }
  lastActive = now;
  if (!startAt) begin();
}

export function startReading(id) {
  bookId = id;
  startAt = 0;
  begin();
}

export async function stopReading() {
  await flush();
  bookId = null;
}

// Lưu ngay khi app bị ẩn (khoá màn hình, chuyển app); bắt đầu lại khi hiện ra
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
  else begin();
});
window.addEventListener('pagehide', () => flush());
window.addEventListener('pageshow', () => begin());
