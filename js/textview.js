// Chế độ "Đọc dạng chữ": rút chữ khỏi PDF rồi dàn lại như sách điện tử.
// Cỡ chữ to hơn → app tự chia lại trang → số trang tăng lên.

// Tăng số này nếu đổi cách tách chữ (để app tách lại thay vì dùng bản đã lưu)
export const TEXT_VERSION = 3;

const TERMINAL = /[.!?…:;"”»)\]]$/;
// Tiêu đề: 'Chương 1', 'PHẦN MỘT', 'Hồi thứ ba', 'Chapter IV'… – phải có số/thứ tự đi kèm,
// để câu thường như 'quyển sách này…' không bị nhận nhầm.
const HEADING_WORD = /^(chương|phần|hồi|quyển|tập|chapter|part)\s+([0-9]+|[ivxlcdm]+|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|cuối|thứ\s+\S+)(\s*[:.\-–—]|\s*$)/i;
const isUpper = (t) => t === t.toUpperCase() && /\p{L}{2}/u.test(t);
// Dòng đứng riêng là tiêu đề quen thuộc
const HEADING_LINE = /^(mục lục|lời (nói đầu|giới thiệu|tựa|bạt)|phụ lục|prologue|epilogue|vào truyện)\s*$/i;

// ---------- Tách chữ thành đoạn văn ----------
// Trả về [{ t: 'nội dung', p: trang PDF (0-based), h: 1 nếu là tiêu đề }]
export async function extractParagraphs(pdf, onProgress) {
  const n = pdf.numPages;
  const pages = [];

  // 1) Gom các mảnh chữ thành từng dòng (theo toạ độ y)
  for (let p = 1; p <= n; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const lines = [];
    let cur = null;
    const push = () => { if (cur) { cur.t = cur.t.replace(/\s+/g, ' ').trim(); if (cur.t) lines.push(cur); } cur = null; };
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const [, , c, d, x, y] = it.transform;
      const hh = Math.hypot(c, d) || it.height || 10;
      if (cur && Math.abs(y - cur.y) > Math.max(hh, cur.h) * 0.5) push();
      if (it.str) {
        if (!cur) cur = { t: '', x, y, h: hh, right: x };
        // Chèn dấu cách nếu 2 mảnh chữ cách nhau
        if (cur.t && !/\s$/.test(cur.t) && !/^\s/.test(it.str) && x - cur.right > hh * 0.12) cur.t += ' ';
        cur.t += it.str;
        cur.x = Math.min(cur.x, x);
        cur.right = Math.max(cur.right, x + (it.width || 0));
        cur.h = Math.max(cur.h, hh);
      }
      if (it.hasEOL) push();
    }
    push();
    pages.push(lines);
    page.cleanup();
    if (p % 5 === 0 || p === n) onProgress?.(p, n);
  }

  // 2) Bỏ tiêu đề/chân trang lặp lại (tên sách, số trang, địa chỉ web…)
  const key = (t) => t.toLowerCase().replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
  const freq = new Map();
  for (const lines of pages) {
    for (const l of [...lines.slice(0, 2), ...lines.slice(-2)]) {
      const k = key(l.t);
      freq.set(k, (freq.get(k) || 0) + 1);
    }
  }
  const minRepeat = Math.max(3, Math.floor(n * 0.25));
  for (const lines of pages) {
    for (const idx of [0, 1, lines.length - 2, lines.length - 1]) {
      const l = lines[idx];
      if (!l) continue;
      const k = key(l.t);
      if (/^[\divxlc\s\-–—/.]+$/i.test(l.t) && l.t.length < 12) l.drop = true; // số trang
      else if (k && freq.get(k) >= minRepeat) l.drop = true;
    }
  }

  // Cỡ chữ thân bài (trung vị) để nhận ra tiêu đề chữ to
  const hs = pages.flat().map((l) => l.h).sort((a, b) => a - b);
  const bodyH = hs[Math.floor(hs.length / 2)] || 10;

  // 3) Ghép dòng thành đoạn
  const paras = [];
  let para = null, prev = null;
  const flush = () => { if (para?.t.trim()) paras.push(para); para = null; };

  pages.forEach((all, p) => {
    const lines = all.filter((l) => !l.drop);
    if (!lines.length) return;
    // Lề trái thường gặp và lề phải xa nhất của trang
    const xs = lines.map((l) => Math.round(l.x)).sort((a, b) => a - b);
    const left = xs[Math.floor(xs.length * 0.2)];
    const rights = lines.map((l) => l.right).sort((a, b) => a - b);
    const right = rights[Math.floor(rights.length * 0.9)];

    lines.forEach((l, i) => {
      const isHeading = l.t.length < 80 && (l.h > bodyH * 1.25 || HEADING_WORD.test(l.t) || HEADING_LINE.test(l.t)
        || (isUpper(l.t) && /^(chương|phần|hồi|quyển|tập|chapter|part)\s/i.test(l.t)));
      const indented = l.x > left + bodyH * 0.8;
      const prevShort = prev && prev.right < right - bodyH * 2.5;
      const bigGap = i > 0 && prev && (prev.y - l.y) > prev.h * 1.9;
      const newPara = !para || isHeading || prev?.heading || indented || bigGap
        || (prevShort && (i > 0 || TERMINAL.test(prev.t)));

      if (newPara) {
        flush();
        para = { t: l.t, p };
        if (isHeading) para.h = 1;
      } else if (/[A-Za-z]-$/.test(para.t) && /^[a-z]/.test(l.t)) {
        para.t = para.t.slice(0, -1) + l.t; // nối chữ bị ngắt bằng gạch nối
      } else {
        para.t += ' ' + l.t;
      }
      prev = { ...l, heading: isHeading };
    });
  });
  flush();
  // Ghép dấu thanh rời (vd. 'ê' + dấu huyền) thành chữ hoàn chỉnh 'ề' để hiển thị đúng
  for (const pa of paras) pa.t = pa.t.replace(/\s+(\p{M})/gu, '$1').normalize('NFC');
  return paras;
}

// ---------- Màn hình đọc dạng chữ ----------
// Để máy không nóng với sách dài: KHÔNG dàn trang cả cuốn một lúc.
// Sách được chia thành các "phần" nhỏ (~1 chương, 10–15 trang). Chỉ phần đang đọc
// nằm trên màn hình; lật quá trang cuối của phần thì nạp phần kế tiếp.
// Số trang của các phần chưa đọc tới được ước lượng theo số chữ, và tự chỉnh lại
// cho đúng khi đọc tới.

const CHUNK_CHARS = 20000;    // độ dài tối đa một phần
const CHUNK_MIN_CHARS = 6000; // gặp tiêu đề chương thì cắt phần, nếu phần đã đủ dài

export class TextView {
  // root: #text-view; cb: { onChange(page, total, paraIndex), onTap() }
  constructor(root, cb) {
    this.root = root;
    this.vp = root.querySelector('.tv-viewport');
    this.content = root.querySelector('.tv-content');
    this.cb = cb;
    this.paras = [];
    this.chunks = [];        // [{ start, end, chars }] – đoạn [start, end)
    this.measured = new Map(); // phần -> số trang thật (theo cỡ chữ & màn hình hiện tại)
    this.ci = -1;            // phần đang hiển thị
    this.els = [];           // các phần tử đoạn văn của phần đang hiển thị
    this.local = 1;          // trang trong phần
    this.step = 1;
    this.pad = 20;
    root.classList.add('tv-paged');
    this.bindTouch();
  }

  setParas(paras) {
    this.paras = paras;
    // Chia phần: cắt ở tiêu đề chương nếu phần đã đủ dài, hoặc khi quá dài
    this.chunks = [];
    let start = 0, chars = 0;
    paras.forEach((pa, i) => {
      if (i > start && (chars >= CHUNK_CHARS || (pa.h && chars >= CHUNK_MIN_CHARS))) {
        this.chunks.push({ start, end: i, chars });
        start = i; chars = 0;
      }
      chars += pa.t.length + 40; // +40: mỗi đoạn tốn thêm khoảng trống
    });
    if (start < paras.length) this.chunks.push({ start, end: paras.length, chars });
    this.measured.clear();
    this.ci = -1;
  }

  clear() {
    this.content.replaceChildren();
    this.els = []; this.paras = []; this.chunks = []; this.ci = -1;
    this.measured.clear();
  }

  setStyle({ fs, lh, ff }) {
    const s = this.content.style;
    s.fontSize = `${fs}px`;
    s.lineHeight = String(lh);
    this.content.dataset.font = ff;
  }

  setLayout() { /* chế độ chữ luôn lật trang */ }

  // ----- Ước lượng số trang -----
  charsPerPage() {
    let c = 0, p = 0;
    for (const [i, n] of this.measured) { c += this.chunks[i].chars; p += n; }
    return p ? c / p : 1200;
  }
  pagesOf(i) {
    return this.measured.get(i) ?? Math.max(1, Math.round(this.chunks[i].chars / this.charsPerPage()));
  }
  offsetOf(ci) { // số trang trước phần ci
    let s = 0;
    for (let i = 0; i < ci; i++) s += this.pagesOf(i);
    return s;
  }
  get total() { return this.offsetOf(this.chunks.length); }
  get page() { return this.offsetOf(this.ci) + this.local; }
  chunkOfPara(p) {
    let lo = 0, hi = this.chunks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.chunks[mid].start <= p) lo = mid; else hi = mid - 1; }
    return lo;
  }

  // ----- Nạp một phần lên màn hình -----
  sizeContent() {
    const vp = this.vp, c = this.content, pad = this.pad;
    const w = vp.clientWidth - pad * 2;
    c.style.width = `${w}px`;
    c.style.height = `${vp.clientHeight}px`;
    c.style.columnWidth = `${w}px`;
    c.style.columnGap = `${pad * 2}px`;
    this.step = vp.clientWidth;
  }

  loadChunk(ci) {
    if (ci === this.ci) return;
    const { start, end } = this.chunks[ci];
    const frag = document.createDocumentFragment();
    this.els = [];
    for (let i = start; i < end; i++) {
      const pa = this.paras[i];
      const el = document.createElement(pa.h ? 'h3' : 'p');
      el.textContent = pa.t;
      el.dataset.i = i;
      frag.append(el);
      this.els.push(el);
    }
    const c = this.content;
    c.style.transition = 'none';
    c.replaceChildren(frag);
    this.ci = ci;
    // Số trang thật của phần này = số cột
    this.measured.set(ci, Math.max(1, Math.round((c.scrollWidth + this.pad * 2) / this.step)));
  }

  // Dàn trang lại (sau khi đổi cỡ chữ, xoay máy…) và giữ đoạn đang đọc
  relayout(keepPara = 0) {
    this.measured.clear();
    this.ci = -1;
    this.sizeContent();
    this.goToPara(keepPara);
  }

  // Trang trong phần (1-based) chứa đầu đoạn el
  localPageOf(el) {
    const rect = [...el.getClientRects()].find((r) => r.height > 1 && r.width > 1);
    if (!rect) return Math.floor((el.offsetLeft - this.pad + 2) / this.step) + 1;
    const x = rect.left - this.content.getBoundingClientRect().left;
    return Math.floor((x + 2) / this.step) + 1;
  }

  // Đoạn đầu tiên có mặt trên trang hiện tại
  currentPara() {
    const els = this.els;
    if (!els.length) return 0;
    let lo = 0, hi = els.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.localPageOf(els[mid]) <= this.local) lo = mid; else hi = mid - 1;
    }
    while (lo > 0 && this.localPageOf(els[lo - 1]) === this.local) lo--;
    return +els[lo].dataset.i;
  }

  // Hiện trang `local` của phần đang nạp. slideFrom: 1 = trượt vào từ phải, -1 = từ trái
  show(local, { animate = false, slideFrom = 0, para = null } = {}) {
    const pages = this.measured.get(this.ci) || 1;
    this.local = Math.max(1, Math.min(local, pages));
    const c = this.content;
    const x = -(this.local - 1) * this.step;
    if (slideFrom) {
      // Sang phần mới: đặt trang ngoài màn hình rồi trượt vào
      c.style.transition = 'none';
      c.style.transform = `translateX(${x + slideFrom * this.step}px)`;
      void c.offsetWidth; // áp vị trí đầu trước khi chạy hiệu ứng
    }
    c.style.transition = animate || slideFrom ? 'transform 0.3s cubic-bezier(.25,.1,.25,1)' : 'none';
    c.style.transform = `translateX(${x}px)`;
    this.cb.onChange(this.page, this.total, para ?? this.currentPara());
  }

  goToPara(i) {
    if (!this.chunks.length) return;
    i = Math.max(0, Math.min(i, this.paras.length - 1));
    this.loadChunk(this.chunkOfPara(i));
    const el = this.els[i - this.chunks[this.ci].start];
    this.show(el ? this.localPageOf(el) : 1, { para: i });
  }

  // Nhảy tới trang n (thanh trượt / ô số trang)
  goToPage(n) {
    if (!this.chunks.length) return;
    n = Math.max(1, Math.round(n) || 1);
    let ci = 0, off = 0;
    while (ci < this.chunks.length - 1 && off + this.pagesOf(ci) < n) { off += this.pagesOf(ci); ci++; }
    this.loadChunk(ci);
    this.show(n - this.offsetOf(ci));
  }

  next() {
    if (this.local < (this.measured.get(this.ci) || 1)) this.show(this.local + 1, { animate: true });
    else if (this.ci < this.chunks.length - 1) { this.loadChunk(this.ci + 1); this.show(1, { slideFrom: 1 }); }
  }

  prev() {
    if (this.local > 1) this.show(this.local - 1, { animate: true });
    else if (this.ci > 0) { this.loadChunk(this.ci - 1); this.show(this.measured.get(this.ci), { slideFrom: -1 }); }
  }

  // Vuốt ngang để lật trang, chạm để ẩn/hiện thanh công cụ
  // Dùng pointer events: chạy cho cả ngón tay (iPhone) lẫn chuột (máy tính)
  bindTouch() {
    let sw = null, swipedAt = 0;
    this.vp.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) { sw = null; return; }
      sw = { x: e.clientX, y: e.clientY, t: Date.now() };
    });
    const end = (e) => {
      if (!sw || !e.isPrimary) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      const fast = Date.now() - sw.t < 300;
      sw = null;
      if (Math.abs(dx) > (fast ? 30 : 50) && Math.abs(dx) > Math.abs(dy) * 1.3) {
        swipedAt = Date.now();
        if (dx < 0) this.next(); else this.prev();
      }
    };
    this.vp.addEventListener('pointerup', end);
    this.vp.addEventListener('pointercancel', () => { sw = null; });
    // Chạm (không phải vuốt) → ẩn/hiện thanh công cụ
    this.vp.addEventListener('click', () => {
      if (Date.now() - swipedAt < 400) return; // cú "click" sinh ra sau khi kéo chuột
      this.cb.onTap();
    });
  }
}
