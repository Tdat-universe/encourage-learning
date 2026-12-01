// Lớp lưu trữ IndexedDB.
// - books: thông tin sách (tên, bìa, tiến độ, tổng thời gian) – nhẹ, để hiển thị thư viện nhanh
// - files: nội dung PDF (Blob) – tách riêng để không phải nạp cả file khi chỉ liệt kê sách
// - daily: thời gian đọc theo ngày { date: 'YYYY-MM-DD', ms, books: { [bookId]: ms } }

const DB_NAME = 'khuyenhoc-pdf';
const DB_VERSION = 2; // v2: thêm kho 'texts' (chữ đã tách cho chế độ đọc dạng chữ)
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('daily')) db.createObjectStore('daily', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('texts')) db.createObjectStore('texts', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Nếu Safari đóng kết nối bất ngờ thì lần sau mở lại
      db.onclose = () => { dbPromise = null; };
      // Bản app mới (tab khác) cần nâng cấp cấu trúc DB: đóng kết nối cũ để không chặn nó
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Chạy một giao dịch; fn nhận các object store và có thể trả về request để lấy kết quả
async function tx(stores, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const objs = (Array.isArray(stores) ? stores : [stores]).map((s) => t.objectStore(s));
    let result;
    const r = fn(...objs);
    if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
    else result = r;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  getAllBooks: () => tx('books', 'readonly', (s) => s.getAll()),
  getBook: (id) => tx('books', 'readonly', (s) => s.get(id)),
  putBook: (book) => tx('books', 'readwrite', (s) => s.put(book)),

  // Cập nhật một phần thông tin sách (đọc rồi ghi trong cùng giao dịch)
  updateBook: (id, patch) => tx('books', 'readwrite', (s) => {
    const req = s.get(id);
    req.onsuccess = () => { if (req.result) s.put({ ...req.result, ...patch }); };
  }),

  getFile: async (id) => (await tx('files', 'readonly', (s) => s.get(id)))?.blob,
  putFile: (id, blob) => tx('files', 'readwrite', (s) => s.put({ id, blob })),

  deleteBook: (id) => tx(['books', 'files', 'texts'], 'readwrite', (b, f, t) => { b.delete(id); f.delete(id); t.delete(id); }),

  // Chữ đã tách sẵn của sách (chế độ đọc dạng chữ)
  getText: (id) => tx('texts', 'readonly', (s) => s.get(id)),
  putText: (rec) => tx('texts', 'readwrite', (s) => s.put(rec)),

  getAllDaily: () => tx('daily', 'readonly', (s) => s.getAll()),
  putDaily: (rec) => tx('daily', 'readwrite', (s) => s.put(rec)),

  // Cộng thời gian đọc vào ngày + vào sách, trong một giao dịch để không mất dữ liệu
  addReading: (bookId, date, ms) => tx(['daily', 'books'], 'readwrite', (d, b) => {
    const rd = d.get(date);
    rd.onsuccess = () => {
      const rec = rd.result || { date, ms: 0, books: {} };
      rec.ms += ms;
      rec.books[bookId] = (rec.books[bookId] || 0) + ms;
      d.put(rec);
    };
    const rb = b.get(bookId);
    rb.onsuccess = () => {
      if (rb.result) b.put({ ...rb.result, totalMs: (rb.result.totalMs || 0) + ms });
    };
  }),
};
